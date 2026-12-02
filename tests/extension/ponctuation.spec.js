// Demande du 24 nov. : « n'oublie pas de rajouter les ponctuations, vraiment ».
// L'écoute gratuite de Chrome rend du texte brut (« est-ce que tu viens ce soir avec nous »). Ici, une fausse
// reconnaissance, posée dans le monde du script de l'extension, dicte des phrases connues : mots provisoires
// un à un, puis la phrase finie, comme la vraie.
import { test, expect, FAUSSE_API, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

const PHRASES = ['est-ce que tu viens ce soir avec nous', 'je pense que oui'];

async function preparer(page, fond, stockage, phrases = PHRASES) {
  await reglerStockage(fond, { ...stockage, sites: { '127.0.0.1': { langueFilm: 'fr', langueSous: 'fr', moteur: 'gratuit', v: 2 } } });
  await page.goto('/pages/video.html?src=/medias/film.webm&son=1');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  // La fausse reconnaissance remplace la vraie, dans le monde isolé où vit le script de l'extension
  await fond.evaluate(async ({ onglet, phrases }) => {
    await chrome.scripting.executeScript({
      target: { tabId: onglet }, world: 'ISOLATED', args: [phrases],
      func: (phrases) => {
        class FausseReconnaissance {
          start(piste) {
            window.__fausse = { lang: this.lang, piste: !!(piste && piste.kind === 'audio') };
            let t = 400;
            for (const p of phrases) {
              const mots = p.split(' ');
              for (let i = 1; i < mots.length; i++) setTimeout(() => this.dire(mots.slice(0, i).join(' '), false), t += 90);
              setTimeout(() => this.dire(p, true), t += 150);
              t += 700;
            }
          }
          dire(texte, fini) {
            const r = [{ transcript: texte, confidence: 0.92 }];
            r.isFinal = fini;
            if (this.onresult) this.onresult({ resultIndex: 0, results: [r] });
          }
          stop() {}
          abort() {}
        }
        window.SpeechRecognition = FausseReconnaissance;
        window.webkitSpeechRecognition = FausseReconnaissance;
      },
    });
  }, { onglet, phrases });
  // Tout ce que l'affichage montre, dans l'ordre (lu dans la page, sur l'affichage lui-même)
  await page.evaluate(() => {
    window.__vus = [];
    const attente = setInterval(() => {
      const h = document.querySelector('stp-sous-titres');
      if (!h || !h.shadowRoot) return;
      clearInterval(attente);
      const lire = () => [...h.shadowRoot.querySelectorAll('.boite > span, .boite > .carte > .ligne')].map((l) => l.textContent).join(' ');
      const nouveaux = () => [...h.shadowRoot.querySelectorAll('.mot.nouveau')].map((m) => m.textContent);
      window.__fondus = {};   // texte affiché → mots apparus en fondu à ce moment-là
      new MutationObserver(() => { const t = lire(); if (t && t !== window.__vus[window.__vus.length - 1]) { window.__vus.push(t); window.__fondus[t] = nouveaux(); } })
        .observe(h.shadowRoot, { childList: true, subtree: true, characterData: true });
    }, 10);
  });
  await page.evaluate(() => document.querySelector('video').play());   // la vidéo joue avec le son : l'écoute démarre seule
  return onglet;
}
const vus = (page) => page.evaluate(() => window.__vus);
const fondus = (page) => page.evaluate(() => window.__fondus);
// Ce que la fausse reconnaissance a reçu (lu dans le monde isolé de l'extension)
const ecoute = (fond, onglet) => fond.evaluate(async (onglet) => (await chrome.scripting.executeScript({ target: { tabId: onglet }, world: 'ISOLATED', func: () => window.__fausse }))[0].result, onglet);

test('Écoute en direct sans clé : majuscule, et « ? » aux questions, « . » ailleurs', async ({ page, fond }) => {
  await preparer(page, fond, {});
  const attendu = 'Est-ce que tu viens ce soir avec nous? Je pense que oui.';
  await expect.poll(async () => (await vus(page)).at(-1), { timeout: 10_000 }).toBe(attendu);
  const tout = await vus(page);
  // Témoin : la reconnaissance a bien livré du texte brut, sans majuscule ni ponctuation
  expect(tout).toContain('est-ce que tu viens ce soir avec');
  // La phrase finie s'affiche ponctuée avant même la suivante
  expect(tout).toContain('Est-ce que tu viens ce soir avec nous?');
  // Seul le mot qui arrive apparaît en fondu ; la majuscule et le « ? » ajoutés ne refont pas apparaître la phrase
  const f = await fondus(page);
  expect(f['est-ce que tu']).toEqual(['tu']);
  expect(f['Est-ce que tu viens ce soir avec nous?']).toEqual(['nous?']);
  expect(f['Est-ce que tu viens ce soir avec nous? je']).toEqual(['je']);
});

test('Écoute en direct avec une clé Groq : la vraie ponctuation remplace la version rapide, sans changer un mot', async ({ page, fond }) => {
  await journalApi(true);
  const onglet = await preparer(page, fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  // La fausse API ajoute une virgule après le 4e mot des phrases longues et met « ? » après une espace, à la française
  const attendu = 'Est-ce que tu viens, ce soir avec nous\u202F? Je pense que oui.';
  await expect.poll(async () => (await vus(page)).at(-1), { timeout: 10_000 }).toBe(attendu);
  const tout = await vus(page);
  const rapide = tout.indexOf('Est-ce que tu viens ce soir avec nous?');
  const fine = tout.findIndex((t) => t.startsWith('Est-ce que tu viens, ce soir avec nous\u202F?'));
  expect(rapide).toBeGreaterThanOrEqual(0);   // d'abord la version rapide, tout de suite…
  expect(fine).toBeGreaterThan(rapide);       // …puis celle de Groq, à la même place
  expect((await fondus(page))[tout[fine]]).toEqual([]);   // sans rien refaire clignoter : ce sont les mêmes mots
  const ponctuations = (await journalApi()).filter((j) => j.type === 'ponctuation');
  expect(ponctuations).toHaveLength(2);
  // Un modèle que Groq propose encore (les Llama 3.x sont coupés depuis le 16 août 2026), réponse imposée par un schéma,
  // raisonnement court et pas renvoyé
  for (const j of ponctuations) expect(j).toMatchObject({ modele: 'openai/gpt-oss-20b', langue: 'fr', forme: 'schema', strict: true, raisonnement: 'low', raisonnementRendu: false });
  // La fausse reconnaissance a bien reçu la piste son de la vidéo, et la langue du film
  expect(await ecoute(fond, onglet)).toEqual({ lang: 'fr-FR', piste: true });
});

test('Écoute en direct avec une clé Groq : une réponse qui change des mots est refusée, la phrase entendue reste', async ({ page, fond }) => {
  await journalApi(true);
  const onglet = await preparer(page, fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API }, ['on se voit à neuf heures', 'je pense que oui']);
  const bilan = async () => (await envoyer(fond, onglet, { type: 'debogage' })).ponctuation;
  await expect.poll(async () => { const b = await bilan(); return b ? b.remplacees + b.gardees : 0; }, { timeout: 10_000 }).toBe(2);
  expect(await bilan()).toEqual({ demandees: 2, remplacees: 1, gardees: 1 });
  // Témoin : la fausse API a bien répondu « 21 h » à la place de « neuf heures »…
  const reponses = (await journalApi()).filter((j) => j.type === 'ponctuation').map((j) => j.texte);
  expect(reponses).toContain('On se voit à 21 h.');
  // …mais l'écran garde ce qui a été dit
  await expect.poll(async () => (await vus(page)).at(-1)).toBe('On se voit à neuf heures. Je pense que oui.');
  expect((await vus(page)).filter((t) => t.includes('21 h'))).toEqual([]);
});

// Demande du 2 déc. : le texte complet. L'écoute gratuite n'a pas de liste de répliques (elle fait défiler les mots) :
// chaque phrase finie est gardée avec l'heure de la vidéo où elle a commencé, et prend la vraie ponctuation de Groq.
test('Écoute en direct sans fichier : le texte complet garde chaque phrase finie, dans l’ordre, avec la ponctuation de Groq', async ({ page, fond, context }) => {
  await journalApi(true);
  const onglet = await preparer(page, fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API }, ['est-ce que tu viens ce soir avec nous', 'je préfère le café']);
  await expect.poll(async () => (await vus(page)).at(-1), { timeout: 10_000 }).toBe('Est-ce que tu viens, ce soir avec nous ? Je préfère le café.');
  const id = fond.url().split('/')[2];
  const texte = await context.newPage();
  await texte.goto(`chrome-extension://${id}/texte.html?onglet=${onglet}`);
  const lignes = () => texte.evaluate(() => [...document.querySelectorAll('.ligne')].map((b) => [b.querySelector('.heure').textContent, b.querySelector('.phrase').textContent]));
  await expect.poll(async () => (await lignes()).map((l) => l[1]), { timeout: 10_000 }).toEqual(['Est-ce que tu viens, ce soir avec nous ?', 'Je préfère le café.']);
  // Les heures : celles de la vidéo au début de chaque phrase (une seconde avant le premier mot entendu, jamais avant 0)
  for (const [h] of await lignes()) expect(h).toMatch(/^0:0\d$/);
  // La recherche ne tient compte ni des accents ni des majuscules, et surligne le mot tel qu'il est écrit
  await texte.fill('#chercher', 'PREFERE');
  await expect.poll(async () => (await lignes()).map((l) => l[1])).toEqual(['Je préfère le café.']);
  expect(await texte.evaluate(() => [...document.querySelectorAll('mark')].map((m) => m.textContent))).toEqual(['préfère']);
});
