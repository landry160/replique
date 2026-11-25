// Demande du 24 nov. : « il faut que ça s'active automatiquement dès que ça détecte une vidéo »,
// et que la langue du film soit reconnue toute seule.
import { test, expect, ongletDe, envoyer, adressesDesCadres, reglerStockage } from './fixture.js';

async function ouvrir(page, fond, requete) {
  await page.goto('/pages/video.html?src=/medias/film.webm' + requete);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
// La vidéo joue vraiment (l'événement « playing » est passé) ; le choix de s'allumer se fait à ce moment-là
async function lire(page) {
  await page.evaluate(() => document.querySelector('video').play());
  await page.waitForFunction(() => document.querySelector('video').currentTime > 0.5);
}
const mode = async (fond, onglet) => (await envoyer(fond, onglet, { type: 'etat?' })).mode;

test('S’active tout seul quand une vidéo joue avec le son', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '&son=1');
  expect(await mode(fond, onglet)).toBe('arret');   // témoin : rien avant la lecture
  await lire(page);
  await expect.poll(() => mode(fond, onglet)).toBe('gratuit');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('stp-sous-titres'))).toBe(true);
});

test('Un aperçu muet ne déclenche rien ; s’il retrouve le son, oui', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '');
  await lire(page);
  // L'événement « playing » est passé et la décision est prise sur le moment : une seconde de marge suffit
  await page.waitForTimeout(1000);
  expect(await mode(fond, onglet)).toBe('arret');
  await page.evaluate(() => { document.querySelector('video').muted = false; });
  await expect.poll(() => mode(fond, onglet)).toBe('gratuit');
});

test('Éteint sur ce site par la personne : il ne repart plus tout seul', async ({ page, fond }) => {
  await reglerStockage(fond, { sites: { '127.0.0.1': { actif: false, v: 2 } } });
  const onglet = await ouvrir(page, fond, '&son=1');
  await lire(page);
  await page.waitForTimeout(1000);
  expect(await mode(fond, onglet)).toBe('arret');
});

// Cas réel du 24 nov. : YouTube avait été enregistré par la 0.1 avec « actif: false » (son état de départ),
// et la 0.2 le prenait pour un « éteint exprès » : plus de départ tout seul.
test('Réglages laissés par la version 0.1 : ils n’empêchent pas de partir tout seul', async ({ page, fond }) => {
  await reglerStockage(fond, { sites: { '127.0.0.1': { actif: false, langueFilm: 'fr', moteur: 'gratuit', source: 'auto' } } });
  const onglet = await ouvrir(page, fond, '&son=1');
  await lire(page);
  await expect.poll(() => mode(fond, onglet)).toBe('gratuit');
});

test('Le lecteur retire puis remet la vidéo (comme YouTube entre deux vidéos) : il repart quand même tout seul', async ({ page, fond }) => {
  const onglet = await ouvrir(page, fond, '&son=1');
  await page.evaluate(() => { window.__v = document.querySelector('video'); window.__v.remove(); });
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(0);   // témoin : l'extension a vu la vidéo partir
  await page.evaluate(() => document.getElementById('lecteur').appendChild(window.__v));
  await lire(page);
  await expect.poll(() => mode(fond, onglet)).toBe('gratuit');
});

test('« S’active tout seul » coupé dans les réglages : plus rien de lui-même', async ({ page, fond }) => {
  await reglerStockage(fond, { auto: false });
  const onglet = await ouvrir(page, fond, '&son=1');
  await lire(page);
  await page.waitForTimeout(1000);
  expect(await mode(fond, onglet)).toBe('arret');
});

test('La langue du film est reconnue d’après le titre de la vidéo', async ({ page, fond }) => {
  const titreFr = 'Talk-show: Homme, ajuste ton portrait à la vérité afin d’enfanter ta destinée - YouTube';
  let onglet = await ouvrir(page, fond, '&son=1&titre=' + encodeURIComponent(titreFr));
  await lire(page);
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).reconnaissance).toBe('fr-FR');
  expect((await envoyer(fond, onglet, { type: 'etat?' })).langueFilm).toBe('fr');

  onglet = await ouvrir(page, fond, '&son=1&titre=' + encodeURIComponent('How to read subtitles anywhere - YouTube'));
  await lire(page);
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).reconnaissance).toBe('en-US');
});
