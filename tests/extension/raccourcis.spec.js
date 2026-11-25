// Raccourcis clavier (Alt+Maj+S, R, ←, → ; modifiables dans chrome://extensions/shortcuts). Chrome les remet au
// service de fond, qui les transmet à la vidéo de l'onglet actif : ici, on appelle ce même service.
// (Le Chromium des tests ne déclenche pas les raccourcis du navigateur lui-même : seul ce dernier maillon n'est pas joué.)
import { test, expect, SRT, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, allerA, texteSousTitre } from './fixture.js';

const commande = (fond, nom) => fond.evaluate((nom) => executerCommande(nom), nom);
const temps = (page) => page.evaluate(() => document.querySelector('video').currentTime);
const puce = (page) => page.evaluate(() => document.querySelector('stp-sous-titres').shadowRoot.querySelector('.puce.visible')?.textContent || '');

async function videoAvecFichier(page, fond, son = '') {
  await page.goto('/pages/video.html?src=/medias/film.webm' + son);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  return onglet;
}

test('Raccourci « revoir la réplique » : au début de la réplique en cours, ou de la précédente si elle vient de commencer', async ({ page, fond }) => {
  await videoAvecFichier(page, fond);
  const r = REPLIQUES_SRT[4], avant = REPLIQUES_SRT[3];
  // Au milieu de la réplique 5 : retour à son début (un peu avant), et la lecture reprend
  await allerA(page, r.debut + 2);
  await expect.poll(() => texteSousTitre(page)).toBe(r.texte);   // témoin : on est bien dans cette réplique
  await commande(fond, 'rejouer');
  await expect.poll(() => temps(page)).toBeGreaterThan(r.debut - 0.45);
  expect(await temps(page)).toBeLessThan(r.debut);
  expect(await page.evaluate(() => document.querySelector('video').paused)).toBe(false);
  expect(await puce(page)).toBe('↺ Réplique rejouée');
  // Elle vient à peine de commencer : retour à la précédente
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, r.debut + 0.5);
  await commande(fond, 'rejouer');
  await expect.poll(() => temps(page)).toBeLessThan(avant.debut);
  expect(await temps(page)).toBeGreaterThan(avant.debut - 0.45);
});

test('Raccourcis « plus tôt » et « plus tard » : le texte se recale d’un dixième de seconde', async ({ page, fond }) => {
  const onglet = await videoAvecFichier(page, fond);
  await commande(fond, 'plus-tard');
  await commande(fond, 'plus-tard');
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).decalage).toBeCloseTo(0.2, 5);
  expect(await puce(page)).toBe('Décalage : +0,2 s');
  await commande(fond, 'plus-tot');
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).decalage).toBeCloseTo(0.1, 5);
});

test('Raccourci « allumer / éteindre » : comme l’interrupteur, et retenu pour le site', async ({ page, fond }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm&son=1');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await page.evaluate(() => document.querySelector('video').play());
  const mode = async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode;
  const site = async () => ((await fond.evaluate(async () => (await chrome.storage.local.get('sites')).sites)) || {})['127.0.0.1'];
  await expect.poll(mode).toBe('gratuit');   // parti tout seul (vidéo avec le son)
  await commande(fond, 'basculer');
  await expect.poll(mode).toBe('arret');
  await expect.poll(async () => (await site())?.actif).toBe(false);
  await commande(fond, 'basculer');
  await expect.poll(mode).toBe('gratuit');
  await expect.poll(async () => (await site())?.actif).toBe(true);
});

test('Raccourci dans un lecteur intégré (cadre d’un autre site) : il atteint bien la vidéo', async ({ page, fond }) => {
  await page.goto('/pages/cadre.html');
  await expect.poll(() => page.frames().some((f) => f.url().startsWith('http://localhost:4791/pages/video.html'))).toBe(true);
  const cadre = page.frames().find((f) => f.url().startsWith('http://localhost:4791/pages/video.html'));
  await cadre.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/cadre.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toContainEqual(expect.stringContaining('localhost:4791/pages/video.html'));
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT }, 'localhost:4791/pages/video.html');
  await commande(fond, 'plus-tard');
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' }, 'localhost:4791/pages/video.html')).decalage).toBeCloseTo(0.1, 5);
});

test('Panneau : les raccourcis sont listés avec leurs touches', async ({ page, fond, context }) => {
  await videoAvecFichier(page, fond);
  const onglet = await ongletDe(fond, '/pages/video.html');
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await panneau.click('#fins summary');
  const lignes = panneau.locator('#liste-raccourcis li');
  await expect(lignes).toHaveCount(4);
  await expect(lignes).toHaveText([
    'Alt+Maj+SAllumer ou éteindre les sous-titres',
    'Alt+Maj+RRevoir la dernière réplique',
    'Alt+Maj+←Sous-titres plus tôt (0,1 s)',
    'Alt+Maj+→Sous-titres plus tard (0,1 s)',
  ]);
  await expect(panneau.locator('#changer-raccourcis')).toBeVisible();
});
