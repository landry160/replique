// Demande du 25 nov. : « deux langues à la fois » (la personne qui apprend une langue : « je veux lire la phrase
// originale et sa traduction ensemble »). L'autre langue s'affiche au-dessus de la réplique, en plus petit.
import { test, expect, FAUSSE_API, SRT, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, reglerStockage, allerA, journalApi } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };

// Ce qui est affiché : la ligne de l'autre langue, et les lignes de la réplique principale
const vue = (page) => page.evaluate(() => {
  const h = document.querySelector('stp-sous-titres'), r = h && h.shadowRoot;
  if (!r) return null;
  const autre = r.querySelector('.autre');
  return { autre: autre ? autre.textContent : null, principale: [...r.querySelectorAll('.carte > .ligne:not(.autre)')].map((l) => l.textContent).join(' ') };
});

async function ouvrir(page, fond, adresse, morceau) {
  await page.goto(adresse);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, morceau);
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}

test('Deux langues : avec un fichier anglais, sa traduction française s’affiche au-dessus ; l’interrupteur la retire', async ({ page, fond, context }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm', '/pages/video.html');
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  const c = REPLIQUES_SRT[4];
  await allerA(page, c.debut + 0.3);
  // Témoin : sans le réglage, une seule langue
  await expect.poll(() => vue(page)).toEqual({ autre: null, principale: c.texte });

  // L'interrupteur, dans les réglages fins du panneau
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await panneau.click('#fins summary');
  await expect(panneau.locator('#deux-langues')).toHaveAttribute('aria-checked', 'false');
  await panneau.click('#deux-langues');
  await expect(panneau.locator('#deux-langues')).toHaveAttribute('aria-checked', 'true');
  // Le fichier est en anglais (deviné à ses répliques) : l'autre langue est le français (le faux Groq écrit « [fr] »)
  await expect.poll(() => vue(page), { timeout: 15_000 }).toEqual({ autre: '[fr]' + c.texte, principale: c.texte });
  const trad = (await journalApi()).filter((j) => j.type === 'traduction');
  expect(trad[0]).toMatchObject({ cible: 'fr' });
  expect(Math.max(...trad.map((j) => j.lignes))).toBeLessThanOrEqual(30);   // par lots, en avance de la lecture
  // Réglage retenu comme les autres (pour le site, et par défaut)
  expect((await fond.evaluate(() => chrome.storage.local.get('defauts'))).defauts.deuxLangues).toBe(true);

  // On l'éteint : retour à une seule langue
  await panneau.click('#deux-langues');
  await expect.poll(() => vue(page)).toEqual({ autre: null, principale: c.texte });
});

test('Deux langues : pré-écoute traduite de l’anglais : la phrase d’origine au-dessus, sans traduction de plus', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  const onglet = await ouvrir(page, fond, '/pages/hls.html?flux=/medias/hls-separe/master.m3u8', '/pages/hls.html');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueSous: 'fr', deuxLangues: true } });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).repliques.length, { timeout: 30_000 }).toBeGreaterThan(3);
  await page.evaluate(() => document.querySelector('video').pause());
  const r = (await envoyer(fond, onglet, { type: 'debogage' })).repliques[1];
  await allerA(page, r.debut + 0.2);
  await expect.poll(() => vue(page)).toEqual({ autre: r.orig, principale: r.texte });
  expect(r.texte).toBe('[fr]' + r.orig);
  // L'original vient de la pré-écoute : aucune traduction vers l'anglais n'est demandée pour l'afficher (la pré-écoute,
  // elle, peut continuer de traduire vers le français ce qu'elle entend d'avance)
  const cibles = (await journalApi()).filter((j) => j.type === 'traduction').map((j) => j.cible);
  expect(cibles.length).toBeGreaterThan(0);
  expect(cibles.filter((x) => x !== 'fr')).toEqual([]);
});

test('Deux langues : sans traduction possible (ni clé Groq ni traduction intégrée), le panneau le dit', async ({ page, fond }) => {
  await reglerStockage(fond, { defauts: { langueSous: 'fr', deuxLangues: true } });
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm', '/pages/video.html');
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  const c = REPLIQUES_SRT[4];
  await allerA(page, c.debut + 0.3);
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).message, { timeout: 15_000 })
    .toBe('Deux langues : la traduction n’est pas disponible ici (il faut une clé Groq, ou la traduction intégrée de Chrome).');
  expect(await vue(page)).toEqual({ autre: null, principale: c.texte });   // la réplique, elle, reste là
});
