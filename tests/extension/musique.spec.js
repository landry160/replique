// Demande du 30 nov. : « s'il y a de la musique sans mots, mettre “Musique” en encadré, ou mieux, plus haut de gamme » ;
// et « ça a écrit une phrase qui n'a jamais été dite, c'était juste de la musique ». Le film de test a une mélodie
// continue de 70 à 90 s, entre deux répliques (64,03 s et 96,01 s). La fausse API de Groq y « entend » des répliques,
// avec la même assurance que sur la voix (comme le vrai Whisper sur de la musique) : c'est au son de trancher.
import { test, expect, FAUSSE_API, DUREE, REPLIQUES, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi, allerA } from './fixture.js';

const PRECIS_FR = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'fr', langueSous: 'fr' };
const vue = (page) => page.evaluate(() => {
  const h = document.querySelector('stp-sous-titres'), r = h && h.shadowRoot;
  if (!r) return null;
  const carte = r.querySelector('.carte.musique'), barre = r.querySelector('.egaliseur i');
  return {
    musique: !!carte, etiquette: carte ? carte.querySelector('.etiquette').textContent : null, barres: r.querySelectorAll('.egaliseur i').length,
    pause: r.querySelector('.zone').classList.contains('pause'), animation: barre ? getComputedStyle(barre).animationPlayState : null,
    texte: [...r.querySelectorAll('.boite .ligne')].map((l) => l.textContent).join(' '),
  };
});

test('Musique sans parole : aucune phrase inventée, l’indicateur « Musique » à sa place ; les répliques autour restent', async ({ page, fond }) => {
  test.setTimeout(120_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/hls.html?flux=/medias/hls-musique/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS_FR });
  await page.evaluate(() => document.querySelector('video').play());
  // Tout le son traité, plus rien chez Groq
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    return !!d.pre && d.pre.enVol === 0 && d.pre.couverts.length > 0 && Math.max(...d.pre.couverts.map((c) => c[1])) > DUREE - 1.5;
  }, { timeout: 90_000, intervals: [500] }).toBe(true);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.pre.journal.ecartees).toBeGreaterThanOrEqual(1);   // témoin : la fausse API a bien « entendu » des répliques sur la musique
  const parole = d.repliques.filter((c) => !c.musique), musique = d.repliques.filter((c) => c.musique);
  expect(parole.filter((c) => c.debut > 70.5 && c.debut < 89.5)).toEqual([]);   // rien d'inventé sur la musique
  // la musique est repérée de bout en bout (en plages successives : un extrait fait 14 s au plus)…
  const trous = []; for (let t = 72; t <= 88; t += 0.5) if (!musique.some((c) => c.debut <= t && c.fin >= t)) trous.push(t);
  expect(trous, JSON.stringify(musique)).toEqual([]);
  expect(musique.every((c) => c.debut > 66 && c.fin < 96.5)).toBe(true);         // …là, et pas ailleurs
  for (const r of REPLIQUES.filter((x) => x.debut > 50)) {                       // les répliques autour restent
    expect(parole.some((c) => Math.abs(c.debut - r.debut) <= 0.25), 'réplique à ' + r.debut + ' s').toBe(true);
  }
  // À l'écran, en pause : l'indicateur dans la musique (barres arrêtées) ; une réplique avant
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, 80);
  await expect.poll(async () => (await vue(page)).musique).toBe(true);
  expect(await vue(page)).toMatchObject({ etiquette: 'Musique', barres: 4, pause: true, animation: 'paused', texte: '' });
  await allerA(page, 64.5);
  await expect.poll(async () => (await vue(page)).musique).toBe(false);
  expect((await vue(page)).texte).toMatch(/^Réplique entendue/);
});
