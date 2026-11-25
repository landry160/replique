// Demande d'origine (24 nov.) : « souvent, les sous-titres ne suivent pas directement la vidéo, ce qui me dérange ».
// Un fichier .srt mal calé se recale tout seul sur la voix du film : décalage, et vitesse d'un fichier fait pour une
// autre cadence d'images. Sans IA ni clé : on repère les moments où quelqu'un parle.
import { test, expect, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, texteSousTitre, allerA, srtMalCale, texteDuFichier, srtSansRapport } from './fixture.js';

const debogage = (fond, onglet) => envoyer(fond, onglet, { type: 'debogage' });

async function ouvrir(page, fond, adresse, morceau, pret) {
  await page.goto(adresse);
  await page.waitForFunction(pret, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, morceau);
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}

// Le texte affiché au début de la réplique k (vidéo en pause) est bien le sien, alors que le fichier brut, lui,
// montrerait autre chose à ce moment-là (témoin : le test distingue un fichier calé d'un fichier qui ne l'est pas)
async function verifierAffichage(page, srt, k) {
  const r = REPLIQUES_SRT[k], t = r.debut + 0.3;
  expect(texteDuFichier(srt, t)).not.toBe(r.texte);
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, t);
  await expect.poll(() => texteSousTitre(page)).toBe(r.texte);
}

test('Recalage : fichier en retard de 2,4 s, son déjà chargé par le lecteur (comme YouTube) : recalé avant la première réplique', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '/pages/webm.html', '/pages/webm.html', () => window.__lecteur && window.__lecteur.fini);
  const srt = srtMalCale(1, -2.4);
  const etat = await envoyer(fond, onglet, { type: 'fichier', nom: 'en-retard.srt', texte: srt });
  expect(etat.fichier).toEqual({ nom: 'en-retard.srt', repliques: 16, recalage: 'ecoute', memorise: false });
  await expect.poll(async () => (await debogage(fond, onglet)).recalage.etat, { timeout: 20_000 }).toBe('cale');
  const d = await debogage(fond, onglet);
  expect(d.recalage.source).toBe('pre-ecoute');
  expect(d.decalage).toBeCloseTo(-2.4, 1);
  expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.05);
  expect(d.echelle).toBe(1);
  expect(d.temps).toBeLessThan(1);   // la vidéo n'a pas encore joué : recalé avant d'entendre la première réplique
  expect(d.message).toBe('Calé sur la voix : −2,4 s');
  await verifierAffichage(page, srt, 5);
});

test('Recalage : fichier fait pour 25 images/s sur un film à 23,976, et en avance : vitesse et décalage retrouvés', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '/pages/hls.html?flux=/medias/hls-separe/master.m3u8', '/pages/hls.html', () => document.querySelector('video').readyState >= 1);
  await page.evaluate(() => document.querySelector('video').play());   // le lecteur charge le son en avance
  const a = 23.976 / 25, srt = srtMalCale(a, 0.9);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'pal.srt', texte: srt });
  await expect.poll(async () => (await debogage(fond, onglet)).recalage.etat, { timeout: 30_000 }).toBe('cale');
  const d = await debogage(fond, onglet);
  expect(d.echelle).toBeCloseTo(a, 6);
  expect(Math.abs(d.decalage - 0.9)).toBeLessThanOrEqual(0.05);
  await verifierAffichage(page, srt, 14);   // vers 80 s : sans la vitesse, l'écart y serait de plus de 3 s
});

test('Recalage : vidéo simple (sans pré-écoute) : recalé en écoutant la lecture ; recalé ensuite à la main, il ne bouge plus', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1', '/pages/video.html', () => document.querySelector('video').readyState >= 2);
  const srt = srtMalCale(1, -2.4);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'en-retard.srt', texte: srt });
  await page.evaluate(() => { const v = document.querySelector('video'); v.playbackRate = 2; return v.play(); });
  await expect.poll(async () => (await debogage(fond, onglet)).recalage.etat, { timeout: 45_000, intervals: [1000] }).toBe('cale');
  const d = await debogage(fond, onglet);
  expect(d.recalage.source).toBe('lecture');
  expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.2);
  await verifierAffichage(page, srt, 12);

  // La personne recale ensuite d'une seconde (bouton du panneau) : elle garde la main
  const r = await envoyer(fond, onglet, { type: 'decalage', valeur: d.decalage + 1 });
  expect(r.reglages.decalage).toBeCloseTo(d.decalage + 1, 2);
  const m = await debogage(fond, onglet);
  expect(m.recalage.etat).toBe('manuel');
  // La lecture continue 12 s de film, de quoi recaler plusieurs fois (le recalage vient de le faire en moins)…
  const t0 = await page.evaluate(() => { const v = document.querySelector('video'); v.play(); return v.currentTime; });
  await page.waitForFunction((t0) => document.querySelector('video').currentTime > t0 + 12, t0, { timeout: 20_000 });
  // …mais rien ne vient défaire son choix
  const apres = await debogage(fond, onglet);
  expect(apres.decalage).toBeCloseTo(d.decalage + 1, 2);
  expect(apres.recalage.essais).toBe(m.recalage.essais);
});

test('Panneau : le fichier choisi se cale tout seul sous nos yeux, et « +0,1 » part du décalage trouvé', async ({ page, fond, context }) => {
  const onglet = await ouvrir(page, fond, '/pages/webm.html', '/pages/webm.html', () => window.__lecteur && window.__lecteur.fini);
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await panneau.click('#fins summary');
  await expect(panneau.locator('#decalage')).toHaveText('0,0 s');   // témoin : rien n'est encore recalé
  await panneau.click('label[for="source-fichier"]');
  await panneau.setInputFiles('#choix-fichier', { name: 'en-retard.srt', mimeType: 'text/plain', buffer: Buffer.from(srtMalCale(1, -2.4)) });
  // Le panneau reste ouvert : le calage trouvé par la page y apparaît de lui-même
  await expect(panneau.locator('#nom-fichier')).toHaveText('Fichier chargé : en-retard.srt (16 répliques) · calé sur la voix', { timeout: 20_000 });
  await expect(panneau.locator('#decalage')).toHaveText('−2,4 s');
  const auto = (await debogage(fond, onglet)).decalage;
  await panneau.click('.nudge button[data-pas="0.1"]');
  await expect(panneau.locator('#decalage')).toHaveText('−2,3 s');
  const d = await debogage(fond, onglet);
  expect(d.decalage).toBeCloseTo(auto + 0.1, 5);   // à partir du décalage trouvé, pas de zéro
  expect(d.recalage.etat).toBe('manuel');
  await expect(panneau.locator('#nom-fichier')).toContainText('recalé à la main');
});

test('Recalage : fichier sans rapport avec le film : rien n’est déplacé', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '/pages/webm.html', '/pages/webm.html', () => window.__lecteur && window.__lecteur.fini);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'autre-film.srt', texte: srtSansRapport() });
  // Témoin : tout le son a été analysé et le calcul a tranché « non »
  await expect.poll(async () => { const d = await debogage(fond, onglet); return d.recalage.dernier && d.recalage.dernier.raison; }, { timeout: 20_000 }).toBeTruthy();
  const d = await debogage(fond, onglet);
  expect(d.recalage.etat).toBe('ecoute');
  expect(d.decalage).toBe(0);
  expect(d.echelle).toBe(1);
});
