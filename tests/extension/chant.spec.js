// Demande du 4 déc. : « est-ce que tu peux reconnaître quand c'est juste de la musique, ou un film avec de la musique ?
// YouTube met vraiment le symbole de la musique : ça dit que les paroles sont des paroles de musique. » Comme YouTube et
// Netflix : « ♪ les paroles ♪ » quand on chante ; « Musique » quand il n'y a que de la musique (musique.spec) ; un
// dialogue sur une musique reste un dialogue (ecoute-directe.spec, unites.spec).
import { test, expect, FAUSSE_API, SERVEUR, DUREE, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi, allerA } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };
// Ce que montre la réplique à l'écran (style Signature) : texte des lignes, notes, italique, couleur des notes
const vue = (page) => page.evaluate(() => {
  const h = document.querySelector('stp-sous-titres'), r = h && h.shadowRoot;
  const carte = r && r.querySelector('.boite > .carte');
  if (!carte) return null;
  const ligne = carte.querySelector('.ligne:not(.autre)'), note = carte.querySelector('.note');
  return {
    chant: carte.classList.contains('chant'), musique: carte.classList.contains('musique'),
    texte: [...carte.querySelectorAll('.ligne:not(.autre)')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()).join(' / '),
    notes: carte.querySelectorAll('.note').length, mots: carte.querySelectorAll('.mot').length,
    italique: ligne ? getComputedStyle(ligne).fontStyle : null, couleurNote: note ? getComputedStyle(note).color : null,
  };
});

// Film de test : une voix synthétique qui CHANTE a cappella (outils/film-chant.mjs). La fausse API de Groq y « entend »
// des répliques, sans notes de musique : c'est au son de dire qu'elles sont chantées (elles tiennent leurs notes).
test('Une voix qui chante : ses répliques s’affichent entre deux notes ♪, en italique, et le texte complet le dit aussi', async ({ page, fond, context }) => {
  test.setTimeout(90_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/video.html?src=/medias/film-chant.webm&son=1');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  // Vidéo qu'on ne peut pas lire d'avance : Whisper écoute en direct ; des répliques reviennent
  await expect.poll(async () => { const d = await envoyer(fond, onglet, { type: 'debogage' }); return d.direct ? d.direct.repliques.filter((c) => !c.musique).length : 0; }, { timeout: 45_000 }).toBeGreaterThanOrEqual(3);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  const paroles = d.direct.repliques.filter((c) => !c.musique);
  expect(paroles.every((c) => c.chant), JSON.stringify(paroles)).toBe(true);
  expect(d.direct.journal.chantees).toBeGreaterThanOrEqual(3);
  // À l'écran : la réplique entre deux notes cuivrées, en italique ; les mots restent des mots (le mot allumé les suit)
  await expect.poll(() => vue(page), { timeout: 20_000 }).toMatchObject({ chant: true });
  const vu = await vue(page);
  expect(vu.texte).toMatch(/^♪ Réplique entendue \d+\. ♪$/);
  expect(vu).toMatchObject({ notes: 2, mots: 3, italique: 'italic', couleurNote: 'rgb(233, 163, 95)', musique: false });
  // Le texte complet (panneau latéral) : les mêmes paroles, entre deux notes
  const id = fond.url().split('/')[2];
  const texte = await context.newPage();
  await texte.goto(`chrome-extension://${id}/texte.html?onglet=${onglet}`);
  await expect.poll(() => texte.evaluate(() => [...document.querySelectorAll('.ligne.chant .phrase')].map((p) => p.textContent)), { timeout: 10_000 })
    .toContainEqual(expect.stringMatching(/^♪ Réplique entendue \d+\. ♪$/));
});

// Whisper entoure souvent lui-même de notes les paroles qu'il entend chantées. Sur une musique, Réplique écartait toute
// phrase (30 nov. : « une phrase jamais dite, c'était juste de la musique ») et affichait « Musique » : des paroles
// chantées y disparaissaient. Avec les notes de Whisper, elles sont gardées, chantées. Même film que musique.spec (une
// mélodie de 70 à 90 s), mais le faux Whisper dit « chanté » (/groq-chant/) : musique.spec reste le témoin sans notes.
test('Whisper dit « chanté » (♪) : les paroles sur la musique sont gardées et affichées entre deux notes, au lieu de « Musique »', async ({ page, fond }) => {
  test.setTimeout(120_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: SERVEUR + '/groq-chant/openai/v1' });
  await page.goto('/pages/hls.html?flux=/medias/hls-musique/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueFilm: 'fr', langueSous: 'fr' } });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    return !!d.pre && d.pre.enVol === 0 && d.pre.couverts.length > 0 && Math.max(...d.pre.couverts.map((c) => c[1])) > DUREE - 1.5;
  }, { timeout: 90_000, intervals: [500] }).toBe(true);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  const surMelodie = d.repliques.filter((c) => !c.musique && c.debut > 70.5 && c.debut < 89.5);
  expect(surMelodie.length).toBeGreaterThanOrEqual(1);
  expect(surMelodie.every((c) => c.chant)).toBe(true);
  expect(d.pre.journal.ecartees || 0).toBe(0);
  // À l'écran, en pause dans la mélodie : les paroles, entre deux notes ; pas la plaque « Musique »
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, 80);
  await expect.poll(async () => { const x = await vue(page); return x && x.texte; }, { timeout: 15_000 }).toMatch(/^♪ Réplique entendue \d+\. ♪$/);
  expect((await vue(page)).musique).toBe(false);
});
