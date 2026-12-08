// Demande du 30 nov. : « plus simple : passer en mode précis tout seul dès que ta clé Groq est enregistrée, et afficher
// dans le panneau qu'une nouvelle version existe. La mise à jour Chrome qui n'avait pas pris aujourd'hui montre que
// c'est utile. »
import { test, expect, SERVEUR, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

async function ouvrirPanneau(page, fond, context) {
  await page.goto('/pages/video.html?src=/medias/film.webm&son=1');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  return { onglet, panneau };
}
const mode = async (fond, onglet) => (await envoyer(fond, onglet, { type: 'etat?' })).mode;

test('Clé Groq enregistrée dans le panneau : le mode précis s’allume tout seul, ici et sur les sites retenus ; « Gratuit » reste à un clic', async ({ page, fond, context }) => {
  await reglerStockage(fond, { sites: { 'exemple.org': { moteur: 'gratuit', langueSous: 'fr', v: 2 } }, defauts: { moteur: 'gratuit', langueSous: 'en' } });
  const { onglet, panneau } = await ouvrirPanneau(page, fond, context);
  await expect(panneau.locator('#moteur-gratuit')).toBeChecked();   // témoin : en gratuit au départ
  await panneau.click('#interrupteur');
  await expect.poll(() => mode(fond, onglet)).toBe('gratuit');
  await panneau.click('#fins summary');
  await panneau.click('#changer-cle');
  await panneau.fill('#cle', 'gsk_test');
  await panneau.click('#enregistrer-cle');
  await expect(panneau.locator('#moteur-precis')).toBeChecked();
  await expect.poll(() => mode(fond, onglet)).toBe('precis');
  const s = await fond.evaluate(() => chrome.storage.local.get(['sites', 'defauts', 'cleGroq']));
  expect(s.cleGroq).toBe('gsk_test');
  expect(s.defauts.moteur).toBe('precis');                 // les sites à venir
  expect(s.sites['exemple.org'].moteur).toBe('precis');    // les sites déjà retenus
  expect(s.sites['127.0.0.1'].moteur).toBe('precis');      // celui-ci
  // « Gratuit » reste à un clic, et ce choix-là tient
  await panneau.click('label[for="moteur-gratuit"]');
  await expect.poll(() => mode(fond, onglet)).toBe('gratuit');
  expect((await fond.evaluate(() => chrome.storage.local.get('sites'))).sites['127.0.0.1'].moteur).toBe('gratuit');
});

// Une vraie mise à jour ne se rejoue pas ici (Chrome ne relance pas une extension chargée en ligne de commande : mesuré
// le 30 nov., elle ne revient pas). On appelle ce que Chrome appelle à la mise à jour, et on vérifie qu'il l'appelle.
test('Mise à jour avec une clé Groq déjà là : le mode précis s’allume une fois, partout ; un « Gratuit » choisi ensuite reste', async ({ fond }) => {
  const lire = () => fond.evaluate(() => chrome.storage.local.get(['sites', 'defauts', 'precisAvecCle']));
  expect(await fond.evaluate(() => chrome.runtime.onInstalled.hasListener(migrerPrecis))).toBe(true);
  // Sans clé : rien ne change
  await reglerStockage(fond, { sites: { 'exemple.org': { moteur: 'gratuit', v: 2 } }, defauts: { moteur: 'gratuit' } });
  await fond.evaluate(() => migrerPrecis());
  expect(await lire()).toEqual({ sites: { 'exemple.org': { moteur: 'gratuit', v: 2 } }, defauts: { moteur: 'gratuit' } });
  // Avec une clé : précis partout, une fois
  await reglerStockage(fond, { cleGroq: 'gsk_test' });
  await fond.evaluate(() => migrerPrecis());
  expect(await lire()).toEqual({ sites: { 'exemple.org': { moteur: 'precis', v: 2 } }, defauts: { moteur: 'precis' }, precisAvecCle: true });
  // « Gratuit » choisi ensuite sur ce site : la mise à jour suivante n'y touche pas
  await reglerStockage(fond, { sites: { 'exemple.org': { moteur: 'gratuit', v: 2 } } });
  await fond.evaluate(() => migrerPrecis());
  expect((await lire()).sites['exemple.org'].moteur).toBe('gratuit');
});

// Dépôt public depuis le 1er déc. : la page des versions se lit SANS la session GitHub de la personne.
test('Nouvelle version : page introuvable, rien ; sinon une ligne qui mène à la version, sans jamais envoyer la session GitHub ; plus ancienne, rien ; une fois par jour', async ({ page, fond, context }) => {
  await journalApi(true);
  // La personne est connectée à GitHub dans ce navigateur (cookie « Lax » comme celui de GitHub)
  await context.addCookies([{ name: 'session_depot', value: 'ok', url: SERVEUR, sameSite: 'Lax' }]);
  // 1. Page introuvable (hors ligne, dépôt déplacé) : rien ne s'affiche
  await fond.evaluate((a) => chrome.storage.local.set({ adresseVersions: a }), SERVEUR + '/depot/releases/latest?absent=1');
  let { panneau } = await ouvrirPanneau(page, fond, context);
  await expect.poll(async () => (await journalApi()).filter((j) => j.type === 'versions').length).toBe(1);   // témoin : la page a bien été lue
  await panneau.waitForTimeout(300);
  await expect(panneau.locator('#nouvelle-version')).toBeHidden();
  // 2. La page répond : la ligne paraît et mène à la page de la version
  await fond.evaluate((a) => chrome.storage.local.set({ adresseVersions: a }).then(() => chrome.storage.local.remove('versionVue')), SERVEUR + '/depot/releases/latest');   // le lendemain
  await panneau.reload();
  await expect(panneau.locator('#nouvelle-version')).toBeVisible();
  await expect(panneau.locator('#texte-version')).toHaveText('Réplique 9.9.9 est disponible');
  await expect(panneau.locator('#nouvelle-version .aller')).toHaveText('Mettre à jour');
  // Vu le 8 déc. : dans Chrome, « Mettre à jour » ouvrait seulement la page de GitHub, et rien ne se passait. Chrome ne
  // met jamais à jour une extension chargée depuis un dossier : le premier clic dit quoi faire (le raccourci du bureau),
  // sans ouvrir d'onglet ; la page de la version reste à un second clic (pour qui n'a pas le raccourci).
  const onglets = context.pages().length;
  await panneau.click('#nouvelle-version');
  await expect(panneau.locator('#texte-version')).toHaveText('Double-clique « Mettre à jour Réplique » sur ton bureau');
  await expect(panneau.locator('#nouvelle-version .aller')).toHaveText('GitHub');
  expect(context.pages().length).toBe(onglets);
  const [onglet] = await Promise.all([context.waitForEvent('page'), panneau.click('#nouvelle-version')]);
  await expect.poll(() => onglet.url()).toBe(SERVEUR + '/depot/releases/tag/v9.9.9');
  expect((await journalApi()).filter((j) => j.type === 'versions').map((j) => j.session)).toEqual([false, false]);   // jamais la session
  // 3. Une fois par jour : rouvrir le panneau ne redemande rien
  await panneau.reload();
  await expect(panneau.locator('#nouvelle-version')).toBeVisible();
  expect((await journalApi()).filter((j) => j.type === 'versions').length).toBe(2);
  // 4. La version en ligne n'est pas plus récente : rien
  await fond.evaluate((a) => chrome.storage.local.set({ adresseVersions: a }).then(() => chrome.storage.local.remove('versionVue')), SERVEUR + '/depot/releases/latest?v=0.0.1');
  await panneau.reload();
  await expect.poll(async () => (await journalApi()).filter((j) => j.type === 'versions').length).toBe(3);
  await panneau.waitForTimeout(300);
  await expect(panneau.locator('#nouvelle-version')).toBeHidden();
});

// Chrome et Edge : le script « Mettre à jour Réplique » (outils/mettre-a-jour.ps1) remplace les fichiers ; l'extension
// tourne encore sur l'ancienne version. Le panneau, lui, est relu depuis le disque : il le voit et propose de relancer.
test('Fichiers déjà remplacés par une version plus récente : le panneau propose « Relancer », qui relance l’extension', async ({ page, fond, context }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  // Le manifeste « sur le disque » est celui d'une version plus récente ; la relance est observée au lieu d'être faite
  // (Chrome ne relance pas une extension chargée en ligne de commande)
  await panneau.addInitScript(() => {
    const lire = window.fetch.bind(window);
    window.fetch = (u, o) => (String(u).endsWith('/manifest.json') ? Promise.resolve(new Response(JSON.stringify({ name: 'Réplique', version: '9.9.10' }))) : lire(u, o));
    window.__relances = 0;
    chrome.runtime.reload = () => { window.__relances++; };
  });
  await panneau.goto(`chrome-extension://${id}/panneau.html`);
  await expect(panneau.locator('#texte-version')).toHaveText('Réplique 9.9.10 est prête');
  await expect(panneau.locator('#nouvelle-version .aller')).toHaveText('Relancer');
  await panneau.click('#nouvelle-version');
  expect(await panneau.evaluate(() => window.__relances)).toBe(1);
  // Témoin : sans fichiers plus récents (et la version en ligne pas plus récente), rien
  await fond.evaluate((a) => chrome.storage.local.set({ adresseVersions: a }).then(() => chrome.storage.local.remove('versionVue')), SERVEUR + '/depot/releases/latest?v=0.0.1');
  const autre = await context.newPage();
  await autre.goto(`chrome-extension://${id}/panneau.html`);
  await autre.waitForTimeout(800);
  await expect(autre.locator('#nouvelle-version')).toBeHidden();
});

// Vu le 8 déc. : le raccourci du bureau remplace les fichiers pendant que le panneau est ouvert. Le panneau le voit tout
// seul (sans le rouvrir) et passe à « Relancer ».
test('Chrome : nouvelle version annoncée, fichiers remplacés panneau ouvert : « Relancer » paraît sans rouvrir le panneau', async ({ page, fond, context }) => {
  await journalApi(true);
  await page.goto('/pages/video.html?src=/medias/film.webm');
  const id = fond.url().split('/')[2];
  await fond.evaluate((a) => chrome.storage.local.set({ adresseVersions: a }).then(() => chrome.storage.local.remove('versionVue')), SERVEUR + '/depot/releases/latest');
  const panneau = await context.newPage();
  // Le manifeste « sur le disque » est d'abord le vrai ; window.__disque le remplace (le raccourci a fini)
  await panneau.addInitScript(() => {
    const lire = window.fetch.bind(window);
    window.__disque = null;
    window.fetch = (u, o) => (String(u).endsWith('/manifest.json') && window.__disque ? Promise.resolve(new Response(JSON.stringify({ name: 'Réplique', version: window.__disque }))) : lire(u, o));
    window.__relances = 0;
    chrome.runtime.reload = () => { window.__relances++; };
  });
  await panneau.goto(`chrome-extension://${id}/panneau.html`);
  await expect(panneau.locator('#texte-version')).toHaveText('Réplique 9.9.9 est disponible');   // témoin : annoncée, pas prête
  await panneau.click('#nouvelle-version');
  await expect(panneau.locator('#texte-version')).toHaveText('Double-clique « Mettre à jour Réplique » sur ton bureau');
  await panneau.evaluate(() => { window.__disque = '9.9.9'; });
  await expect(panneau.locator('#texte-version')).toHaveText('Réplique 9.9.9 est prête', { timeout: 6000 });
  await expect(panneau.locator('#nouvelle-version .aller')).toHaveText('Relancer');
  await panneau.click('#nouvelle-version');
  expect(await panneau.evaluate(() => window.__relances)).toBe(1);
});

// Firefox (3 déc.) : il a déjà téléchargé la nouvelle version, mais attend la fin de la vidéo pour la poser (voir le test
// Firefox « se met à jour tout seul »). Le panneau le dit, et « Relancer » la pose tout de suite.
test('Nouvelle version déjà téléchargée, qui attend la fin de la vidéo : le panneau propose « Relancer »', async ({ page, fond, context }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  const id = fond.url().split('/')[2];
  // La version en ligne n'est pas plus récente, les fichiers non plus : seule l'attente peut faire paraître la ligne
  await fond.evaluate((a) => chrome.storage.local.set({ adresseVersions: a }).then(() => chrome.storage.local.remove('versionVue')), SERVEUR + '/depot/releases/latest?v=0.0.1');
  await fond.evaluate(() => chrome.storage.session.set({ majPrete: '9.9.11' }));
  const panneau = await context.newPage();
  await panneau.addInitScript(() => { window.__relances = 0; chrome.runtime.reload = () => { window.__relances++; }; });
  await panneau.goto(`chrome-extension://${id}/panneau.html`);
  await expect(panneau.locator('#texte-version')).toHaveText('Réplique 9.9.11 est prête');
  await expect(panneau.locator('#nouvelle-version .aller')).toHaveText('Relancer');
  await panneau.click('#nouvelle-version');
  expect(await panneau.evaluate(() => window.__relances)).toBe(1);
});
