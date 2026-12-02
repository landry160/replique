// Demande du 2 déc. : « commence les sous-titres » (ceux que YouTube a déjà). Une vidéo dont le créateur a fait les
// sous-titres : Réplique les prend, exacts et instantanés, sans IA. YouTube ne les donne qu'à son propre lecteur (jeton
// « pot ») et jamais à un navigateur piloté par des tests (vu le 2 déc.) : ici, une reproduction du lecteur
// (pages/youtube.html) et un faux /api/timedtext qui, comme le vrai, répond vide sans le jeton.
import { test, expect, ongletDe, envoyer, adressesDesCadres, texteSousTitre, journalApi, allerA } from './fixture.js';

const REPLIQUE_2 = 'Anywhere. Even without a file.';

async function ouvrir(page, fond, requete) {
  await journalApi(true);
  await page.goto('/pages/youtube.html?' + requete);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/youtube.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
const demandes = async () => (await journalApi()).filter((j) => j.type === 'timedtext');
// L'état du lecteur YouTube : ses sous-titres allumés ? son choix retenu ? caché par Réplique ?
const lecteur = (page) => page.evaluate(() => {
  const mp = document.getElementById('movie_player'), t = mp.getOption('captions', 'track');
  return { allume: !!(t && t.languageCode), collant: localStorage.getItem('yt-player-sticky-caption'), cache: [...document.querySelectorAll('style')].some((s) => /ytp-caption-window-container{visibility:hidden/.test(s.textContent)) };
});

test('YouTube, sous-titres du créateur dans la langue choisie : pris tels quels, au bon moment, sans IA ; le lecteur est remis comme avant', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=en,a.en,es');
  const e = await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'en' } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode, { timeout: 15_000 }).toBe('fichier');
  const etat = await envoyer(fond, onglet, { type: 'etat?' });
  expect(etat.message).toBe('Sous-titres de YouTube: English (creator) (16 répliques)');
  expect(e).toBeTruthy();
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
  // Une seule demande, celle du lecteur (avec son jeton), pour la piste du créateur (pas l'automatique)
  expect((await demandes()).map((d) => [d.lang, d.tlang, d.asr, d.pot])).toEqual([['en', null, false, true]]);
  // Le lecteur est remis comme avant : sous-titres de YouTube éteints, rien de retenu, rien de caché
  await expect.poll(() => lecteur(page)).toEqual({ allume: false, collant: null, cache: false });
  // Aucune écoute par l'IA
  expect((await journalApi()).filter((j) => j.type === 'transcription')).toEqual([]);
});

test('YouTube, sous-titres en français mais piste du créateur en anglais seulement : traduite par YouTube', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=en');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'fr' } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).message, { timeout: 15_000 }).toBe('Sous-titres de YouTube : anglais traduit par YouTube (16 répliques)');
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe('(fr) ' + REPLIQUE_2);
  expect((await demandes()).map((d) => [d.lang, d.tlang, d.pot])).toEqual([['en', 'fr', true]]);
  await expect.poll(() => lecteur(page)).toEqual({ allume: false, collant: null, cache: false });
});

test('YouTube, le lecteur demande par XMLHttpRequest : la copie marche aussi', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=en&xhr=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'en' } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode, { timeout: 15_000 }).toBe('fichier');
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
});

test('YouTube, sous-titres déjà allumés par la personne : Réplique prend ce que le lecteur a reçu, sans rien redemander, et les laisse allumés', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=en&cc=en');
  await expect.poll(async () => (await demandes()).length).toBe(1);   // témoin : le lecteur a chargé ses sous-titres seul
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'en' } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode, { timeout: 15_000 }).toBe('fichier');
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
  expect((await demandes()).length).toBe(1);
  expect(await lecteur(page)).toEqual({ allume: true, collant: JSON.stringify({ data: 'en' }), cache: false });
});

test('YouTube, seulement des sous-titres automatiques : Réplique ne les prend pas (l’IA fait mieux), rien n’est demandé', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=a.en');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'en' } });
  await expect.poll(async () => { const d = await envoyer(fond, onglet, { type: 'debogage' }); return d && d.youtube; }, { timeout: 15_000 }).toEqual({ v: 'film1234567', pistes: 1, choix: null });
  expect((await envoyer(fond, onglet, { type: 'etat?' })).mode).not.toBe('fichier');
  expect(await demandes()).toEqual([]);
  expect(await lecteur(page)).toEqual({ allume: false, collant: null, cache: false });
});

test('YouTube refuse les sous-titres (réponse vide, comme sans jeton) : l’IA prend le relais, le lecteur est remis comme avant', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=en&sansjeton=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'en' } });
  await expect.poll(async () => { const d = await envoyer(fond, onglet, { type: 'debogage' }); return d && d.youtube && d.youtube.repliques; }, { timeout: 15_000 }).toBe(0);
  expect((await envoyer(fond, onglet, { type: 'etat?' })).mode).not.toBe('fichier');
  expect((await demandes()).map((d) => d.pot)).toEqual([false]);
  await expect.poll(() => lecteur(page)).toEqual({ allume: false, collant: null, cache: false });
});

// Vu le 2 déc. sur le vrai YouTube : le lecteur allume parfois une piste seul (ici : la personne regarde en espagnol).
// Réplique fait charger l'anglais, puis remet la piste d'avant : les sous-titres de YouTube restent ceux qu'il y avait.
test('YouTube, sous-titres de YouTube allumés dans une autre langue : Réplique prend sa piste, puis remet celle d’avant', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, 'pistes=en,es&cc=es');
  await expect.poll(async () => (await demandes()).length).toBe(1);   // témoin : l'espagnol, chargé par le lecteur
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'en' } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode, { timeout: 15_000 }).toBe('fichier');
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
  await expect.poll(() => page.evaluate(() => (document.getElementById('movie_player').getOption('captions', 'track') || {}).languageCode)).toBe('es');
  expect((await demandes()).map((d) => d.lang)).toEqual(['es', 'en', 'es']);
  expect((await lecteur(page)).cache).toBe(false);
});
