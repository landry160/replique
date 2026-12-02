// Demande du 30 nov. (capture : la petite fenêtre de Chrome, sans sous-titres) : « en Picture in Picture, il n'y a pas de
// sous-titres… il faudrait les grossir, sans prendre la place de l'image ». La petite fenêtre ne montre que l'image de la
// vidéo : Réplique y met une copie, avec les sous-titres dans une bande sous l'image.
import { test, expect, SRT, ongletDe, envoyer, adressesDesCadres } from './fixture.js';

async function ouvrir(page, fond) {
  await page.goto('/pages/video.html?src=/medias/film.webm&son=1');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  expect((await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
  return onglet;
}
// Ce que montre la petite fenêtre : la copie y est-elle, quelle taille, et la bande du bas a-t-elle du texte clair ?
const fenetre = (page) => page.evaluate(() => {
  const e = document.pictureInPictureElement, v = document.querySelector('#v');
  if (!e) return { aucune: true };
  if (e === v) return { originale: true };
  const c = document.createElement('canvas'); c.width = e.videoWidth; c.height = e.videoHeight;
  if (!c.width) return { vide: true };
  const g = c.getContext('2d'); g.drawImage(e, 0, 0);
  const hv = Math.round(c.height / 1.26), bande = g.getImageData(0, hv + 4, c.width, c.height - hv - 8).data, haut = g.getImageData(0, 0, c.width, hv - 4).data;
  let clairs = 0; for (let i = 0; i < bande.length; i += 4) if (bande[i] > 200 && bande[i + 1] > 200 && bande[i + 2] > 200) clairs++;
  let clairsHaut = 0; for (let i = 0; i < haut.length; i += 4) if (haut[i] > 200 && haut[i + 1] > 200 && haut[i + 2] > 200) clairsHaut++;
  return { copie: true, largeur: c.width, hauteur: c.height, clairs, clairsHaut, videoEnPause: v.paused };
});

test('Petite fenêtre : la copie avec les sous-titres prend la place de la vidéo ; le texte est dans une bande sous l’image, au bon moment', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond);
  await page.evaluate(() => document.querySelector('#v').play());
  await page.evaluate(() => document.querySelector('#v').requestPictureInPicture());
  await expect.poll(async () => (await fenetre(page)).copie, { timeout: 10_000 }).toBe(true);
  const f = await fenetre(page);
  expect(f.largeur).toBe(640);
  expect(f.hauteur).toBe(360 + Math.round(360 * 0.26));   // la bande s'ajoute sous l'image, rien n'est caché
  // Une réplique (1,6 à 3,9 s, puis 5,3 à 7,7 s) : du texte clair dans la bande, jamais sur l'image
  await expect.poll(async () => (await fenetre(page)).clairs, { timeout: 15_000, intervals: [100] }).toBeGreaterThan(300);
  expect((await fenetre(page)).clairsHaut).toBeLessThan(50);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.pip.actif).toBe(true);
  expect(d.pip.texte).not.toBe('');
  // Un saut entre deux répliques (12,3 s : la suivante est à 14,2 s) : la bande se vide
  await page.evaluate(() => { document.querySelector('#v').currentTime = 12.3; });
  await expect.poll(async () => (await fenetre(page)).clairs, { timeout: 3_000, intervals: [100] }).toBeLessThan(20);
  // Un saut dans une réplique (5,6 s) : son texte arrive
  await page.evaluate(() => { document.querySelector('#v').currentTime = 5.6; });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).pip.texte, { timeout: 10_000, intervals: [200] }).toBe('Anywhere. Even without a file.');
  await expect.poll(async () => (await fenetre(page)).clairs, { timeout: 10_000, intervals: [200] }).toBeGreaterThan(300);
});

test('Petite fenêtre : la copie suit la vidéo image par image ; pause et lecture de la petite fenêtre sont celles du vrai lecteur ; fermée, plus rien ne tourne', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond);
  await page.evaluate(() => document.querySelector('#v').play());
  await page.evaluate(() => document.querySelector('#v').requestPictureInPicture());
  await expect.poll(async () => (await fenetre(page)).copie, { timeout: 10_000 }).toBe(true);
  // Les images arrivent au rythme de la vidéo (24 par seconde). Mesuré le 30 nov. dans un Chromium visible, en passant
  // à un autre onglet : Chrome garde la page « visible » tant que sa vidéo est dans la petite fenêtre, ~22 images par
  // seconde pendant 30 s (le navigateur de test invisible ne sait pas cacher une page)
  const avant = await envoyer(fond, onglet, { type: 'debogage' });
  await page.waitForTimeout(2000);
  const apres = await envoyer(fond, onglet, { type: 'debogage' });
  expect(apres.pip.images - avant.pip.images).toBeGreaterThan(35);
  // Pause dans la petite fenêtre → le vrai lecteur s'arrête ; lecture → il repart
  await page.evaluate(() => document.pictureInPictureElement.pause());
  await expect.poll(() => page.evaluate(() => document.querySelector('#v').paused)).toBe(true);
  await page.evaluate(() => document.pictureInPictureElement.play());
  await expect.poll(() => page.evaluate(() => document.querySelector('#v').paused)).toBe(false);
  // Pause dans la page → la petite fenêtre aussi
  await page.evaluate(() => document.querySelector('#v').pause());
  await expect.poll(() => page.evaluate(() => document.pictureInPictureElement.paused)).toBe(true);
  // Fermée : plus rien ne tourne, la copie est retirée
  await page.evaluate(() => document.exitPictureInPicture());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).pip).toBeNull();
  expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(1);
});

// Question du 2 déc. : « si je désactive l'extension, est-ce que ça doit enlever la barre noire et tout ? » Oui : Réplique
// éteinte, la vraie vidéo reprend sa place dans la petite fenêtre, sans bande, et continue de jouer.
test('Petite fenêtre : Réplique éteinte pendant la petite fenêtre : la vraie vidéo y revient, sans bande, et joue toujours', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond);
  await page.evaluate(() => document.querySelector('#v').play());
  await page.evaluate(() => document.querySelector('#v').requestPictureInPicture());
  await expect.poll(async () => (await fenetre(page)).copie, { timeout: 10_000 }).toBe(true);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: false } });
  await expect.poll(async () => (await fenetre(page)), { timeout: 10_000 }).toEqual({ originale: true });
  expect(await page.evaluate(() => ({ videos: document.querySelectorAll('video').length, lecture: !document.querySelector('#v').paused }))).toEqual({ videos: 1, lecture: true });
  expect((await envoyer(fond, onglet, { type: 'debogage' })).pip).toBeNull();
});

// Extension désactivée ou relancée (chrome://extensions, bouton « Relancer ») : Chrome laisse tourner l'ancien script
// de la page, coupé de l'extension. Il retire tout ce qu'il a posé, et rend la petite fenêtre à la vraie vidéo.
test('Petite fenêtre : extension coupée pendant la petite fenêtre : la vraie vidéo y revient, sans bande, et les sous-titres de la page partent', async ({ page, fond }) => {
  test.setTimeout(90_000);
  await ouvrir(page, fond);
  await page.evaluate(() => document.querySelector('#v').play());
  await page.evaluate(() => document.querySelector('#v').requestPictureInPicture());
  await expect.poll(async () => (await fenetre(page)).copie, { timeout: 10_000 }).toBe(true);
  expect(await page.evaluate(() => !!document.querySelector('stp-sous-titres'))).toBe(true);   // témoin
  await fond.evaluate(() => chrome.runtime.reload()).catch(() => {});
  await expect.poll(async () => (await fenetre(page)), { timeout: 15_000 }).toEqual({ originale: true });
  await expect.poll(() => page.evaluate(() => ({ videos: document.querySelectorAll('video').length, sousTitres: !!document.querySelector('stp-sous-titres'), lecture: !document.querySelector('#v').paused })), { timeout: 5_000 }).toEqual({ videos: 1, sousTitres: false, lecture: true });
});
