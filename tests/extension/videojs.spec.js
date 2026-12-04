// Vu le 30 nov. : le lecteur du site de séries écrit ses types comme Video.js (« audio/mp4;codecs="mp4a.40.2" ») et
// colle l'en-tête devant chaque morceau de son. Chaque essai sur ce site avait trouvé un nouveau défaut : les pages de
// test imitaient hls.js. Ici, le vrai Video.js 8 (VHS), avec l'extension. (Le Chromium des tests ne lit ni H.264 ni
// AAC : flux en VP9 + Opus ; le H.264 + AAC des fichiers .ts est prouvé dans le vrai Chrome, preuves/pre-ecoute-videojs.)
import { test, expect, FAUSSE_API, REPLIQUES, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };

async function ouvrir(page, fond, adresse) {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto(adresse);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  expect(await page.evaluate(() => window.__lecteur.erreurs)).toEqual([]);
  const onglet = await ongletDe(fond, adresse.split('?')[0]);
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
// Chaque réplique jusqu'à « jusqua » a un sous-titre qui commence avec elle (à 0,25 s), et le dernier morceau de son
// est retenu à la place où le navigateur l'a rangé
async function verifier(fond, onglet, depuis, jusqua) {
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    return REPLIQUES.filter((r) => r.debut >= depuis && r.debut < jusqua).every((r) => d.repliques.some((c) => Math.abs(c.debut - r.debut) <= 0.25));
  }, { timeout: 45_000, intervals: [500] }).toBe(true);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.mode).toBe('precis');
  const dm = d.pre.journal.dernierMorceau;
  expect(Math.abs(dm.heure - dm.place), 'dernier morceau : ' + JSON.stringify(dm)).toBeLessThan(0.1);
  return d;
}

// Allumée en cours de lecture : son à part, gardé avant l'activation (tout est couvert) ; image et son mélangés, rien
// n'est gardé avant (trop lourd) : la pré-écoute prend ce que le lecteur charge ensuite (ici, après 44 s), et l'écoute en
// direct couvre l'entre-deux.
for (const [nom, flux, depuis, jusqua] of [['son à part', '/medias/hls-separe/master.m3u8', 20, 40], ['image et son mélangés', '/medias/hls-opus/master.m3u8', 46, 66]]) {
  test(`Video.js (${nom}), allumée avant la lecture : chaque sous-titre avec sa voix, en avance`, async ({ page, fond }) => {
    test.setTimeout(90_000);
    const onglet = await ouvrir(page, fond, '/pages/vjs.html?flux=' + flux);
    await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
    await page.evaluate(() => document.querySelector('video').play());
    const d = await verifier(fond, onglet, 0, 24);
    expect(d.repliques.filter((c) => c.debut > 5).every((c) => c.pretA < c.debut - 0.5)).toBe(true);   // prêts avant la voix
    // Video.js colle l'en-tête devant le premier morceau : il est lu (témoin de la forme, relevée dans la page)
    expect((await page.evaluate(() => window.__ajouts))[0].boites).toMatch(/^ftyp\+moov\+.*moof/);
  });
  test(`Video.js (${nom}), allumée en cours de lecture : la suite a ses sous-titres avec la voix`, async ({ page, fond }) => {
    test.setTimeout(90_000);
    const onglet = await ouvrir(page, fond, '/pages/vjs.html?flux=' + flux);
    await page.evaluate(() => document.querySelector('video').play());
    await page.waitForFunction(() => document.querySelector('video').currentTime > 6, null, { timeout: 20_000 });
    await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
    await verifier(fond, onglet, depuis, jusqua);
  });
}

test('En-tête collé et décalage du tampon réglé avant chaque morceau (comme Video.js sur un flux à ruptures) : sous-titres avec la voix', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond, '/pages/colle.html?ruptures=1&avance=30');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  const d = await verifier(fond, onglet, 0, 24);
  expect(d.pre.journal.dernierMorceau.lue).toBeCloseTo(d.pre.journal.dernierMorceau.place, 1);   // ici l'heure lue était déjà juste
});

// Vu le 30 nov. (le même jour, en cherchant pourquoi le son décodé tombait « dans le passé ») : le décodeur de Chrome
// date sa sortie à la suite de la précédente, sans voir un saut dans le temps. Après un saut en avant dans la vidéo,
// le son de la nouvelle position était rangé juste après l'ancienne : sous-titres d'une autre scène, ou rien du tout.
test('Saut en avant dans la vidéo : le son de la nouvelle position est rangé à sa place, sous-titres avec la voix', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond, '/pages/hls.html?flux=/medias/hls-separe/master.m3u8&tampon=12');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  await page.waitForFunction(() => document.querySelector('video').currentTime > 3, null, { timeout: 20_000 });
  // Témoin : le lecteur n'a pas encore chargé la scène où l'on saute
  expect(await page.evaluate(() => { const v = document.querySelector('video'); return v.buffered.end(v.buffered.length - 1); })).toBeLessThan(45);
  await page.evaluate(() => { document.querySelector('video').currentTime = 50; });
  await verifier(fond, onglet, 51, 66);
});
