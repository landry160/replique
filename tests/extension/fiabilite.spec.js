// Revue du 27 nov. : deux défauts de fiabilité de la pré-écoute (mode précis, Groq).
// 1. Aucun délai maximum sur les appels : deux transcriptions bloquées (la pré-écoute n'en envoie que deux à la fois)
//    la figeaient pour le reste du film.
// 2. La limite du jour de Groq était annoncée « reprise dans 60 s », en boucle, alors qu'elle dure des heures.
import { test, expect, SERVEUR, SRT, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };

async function ouvrir(page, fond) {
  await page.goto('/pages/webm.html');
  await page.waitForFunction(() => window.__lecteur && window.__lecteur.fini && document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/webm.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}

test('Groq ne répond pas (deux appels bloqués) : abandon après le délai, nouvel essai, la pré-écoute continue', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: SERVEUR + '/groq-lent/openai/v1', delaiGroq: 1500 });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  // Témoin : les deux premiers appels sont bien restés sans réponse
  await expect.poll(async () => (await journalApi()).filter((j) => j.type === 'transcription-bloquee').length).toBe(2);
  // Et pourtant les sous-titres arrivent : les appels bloqués ont été abandonnés puis refaits
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).repliques.length, { timeout: 30_000 }).toBeGreaterThan(3);
  expect((await journalApi()).filter((j) => j.type === 'transcription').length).toBeGreaterThan(0);
});

test('Limite du jour de Groq : l’heure de reprise est dite honnêtement, et l’écoute gratuite prend le relais', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: SERVEUR + '/groq-limite/openai/v1' });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).message, { timeout: 20_000 })
    .toMatch(/^Limite du jour de Groq atteinte : reprise vers \d{1,2} h \d{2}\. En attendant, l’écoute gratuite prend le relais\.$/);
  // L'heure annoncée est bien dans environ 2 h (ce que Groq a demandé), pas dans 60 s
  const e = await envoyer(fond, onglet, { type: 'etat?' });
  const [, h, m] = /reprise vers (\d{1,2}) h (\d{2})/.exec(e.message);
  const attendu = new Date(Date.now() + 7200 * 1000);
  const ecart = Math.abs(((+h * 60 + +m) - (attendu.getHours() * 60 + attendu.getMinutes()) + 1440) % 1440);
  expect(Math.min(ecart, 1440 - ecart)).toBeLessThanOrEqual(2);
  expect((await envoyer(fond, onglet, { type: 'debogage' })).secours).toBe(true);   // l'écoute gratuite écoute en attendant
  expect((await journalApi()).filter((j) => j.type === 'transcription-limite').length).toBeGreaterThan(0);
});

// Revue du 27 nov., point 2 : chaque échec sur un vrai site doit pouvoir se réparer. « Copier le diagnostic » donne
// l'état de Réplique sans rien de ce que la personne regarde.
test('Diagnostic : copié depuis le panneau, sans texte, ni nom de fichier, ni adresse ou titre de la page, ni clé', async ({ page, fond, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await reglerStockage(fond, { cleGroq: 'gsk_test' });
  const onglet = await ouvrir(page, fond);
  await page.evaluate(() => { document.title = 'Film Secret (2021) - Regarder en VF'; });
  await envoyer(fond, onglet, { type: 'fichier', nom: 'mon-fichier-prive.srt', texte: SRT });
  // Témoin : tout cela, l'extension le connaît bien
  const e = await envoyer(fond, onglet, { type: 'etat?' });
  expect(e.fichier.nom).toBe('mon-fichier-prive.srt');
  expect(e.url).toContain('/pages/webm.html');
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await panneau.click('#fins summary');
  await panneau.click('#copier-diagnostic');
  await expect(panneau.locator('#etat-diagnostic')).toHaveText('Diagnostic copié (sans texte ni adresse de la page) : colle-le dans ta conversation.');
  const copie = await panneau.evaluate(() => navigator.clipboard.readText());
  const d = JSON.parse(copie);
  expect(d).toMatchObject({ site: '127.0.0.1', mode: 'fichier', cles: { groq: true, opensubtitles: false }, fichier: { repliques: 16 } });
  // La version de l'extension, celle du manifeste (vu le 30 nov. : le diagnostic de la 0.7.5 disait « 0.7.3 »)
  expect(d.replique).toBe(await fond.evaluate(() => chrome.runtime.getManifest().version));
  // Un essai réel de Groq (phrase fixe) : il dit quels modèles répondent encore (défaut du 30 nov. : modèles coupés)
  expect(d.groq).toMatchObject({ cle: true, essai: { traduction: { ok: true, modele: 'openai/gpt-oss-120b' }, ponctuation: { ok: true, modele: 'openai/gpt-oss-20b' } } });
  expect(d.traductions).toEqual({ groq: 0, chrome: 0, echecs: 0, dernierGroq: null, dernierChrome: null });
  for (const interdit of ['mon-fichier-prive', 'Film Secret', '/pages/webm.html', REPLIQUES_SRT[0].texte, REPLIQUES_SRT[5].texte, 'gsk_test']) expect(copie).not.toContain(interdit);
});
