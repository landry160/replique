// Le panneau qui s'ouvre avec l'icône de l'extension.
import { test, expect, ongletDe, envoyer, adressesDesCadres } from './fixture.js';

// Demande du 24 nov. (capture) : « je n'aime pas comment le switch est fait, il est décalé ». La pastille était placée
// par rapport au bouton entier, alors que son rail la contient : trop basse, collée au bord droit.
test('Panneau : la pastille des interrupteurs est centrée dans son rail, éteint comme allumé', async ({ page, fond, context }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  await panneau.click('#fins summary');   // le petit interrupteur « S'active tout seul » est dans les réglages fins
  // Marges de la pastille dans son rail, en pixels
  const marges = (sel) => panneau.evaluate((sel) => {
    const t = document.querySelector(sel + ' .track').getBoundingClientRect(), k = document.querySelector(sel + ' .knob').getBoundingClientRect();
    return [k.top - t.top, t.bottom - k.bottom, k.left - t.left, t.right - k.right].map((x) => Math.round(x * 2) / 2);
  }, sel);
  // Grand interrupteur, éteint : 3 px en haut, en bas et à gauche
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'false');
  expect((await marges('#interrupteur')).slice(0, 3)).toEqual([3, 3, 3]);
  // Petit interrupteur, allumé par défaut : 3 px en haut, en bas et à droite (une fois glissé)
  await expect(panneau.locator('#auto')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => { const m = await marges('#auto'); return [m[0], m[1], m[3]]; }).toEqual([3, 3, 3]);
  // Grand interrupteur, allumé
  await panneau.click('#interrupteur');
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => { const m = await marges('#interrupteur'); return [m[0], m[1], m[3]]; }).toEqual([3, 3, 3]);
});

// Défaut vu le 24 nov. (suite complète, machine chargée) : un état envoyé par la page PENDANT que le panneau
// enregistre un choix effaçait ce choix. On pose ici cette course exprès, sans dépendre de la vitesse de la machine :
// l'enregistrement du panneau est retenu, la page envoie son état (encore « pas allumé »), puis on relâche.
test('Panneau : un état de la page arrivé pendant l’enregistrement n’efface pas « allumé »', async ({ page, fond, context }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'false');

  // Le panneau lit ses réglages enregistrés avant d'écrire : cette lecture-là est retenue jusqu'au signal.
  // Et on compte les états de la page qu'il a lus.
  await panneau.evaluate(() => {
    const local = chrome.storage.local, session = chrome.storage.session;
    const lireLocal = local.get.bind(local), lireSession = session.get.bind(session);
    window.__retenue = null; window.__etatsLus = 0;
    local.get = async (cles) => {
      const r = await lireLocal(cles);
      if (Array.isArray(cles) && cles.includes('sites')) await new Promise((ok) => { window.__retenue = ok; });
      return r;
    };
    session.get = async (cles) => { const r = await lireSession(cles); window.__etatsLus++; return r; };
  });

  await panneau.click('#interrupteur');
  await expect.poll(() => panneau.evaluate(() => typeof window.__retenue)).toBe('function');   // l'enregistrement est en cours
  const lusAvant = await panneau.evaluate(() => window.__etatsLus);
  // La page envoie son état (elle n'a pas encore reçu le choix : « pas allumé »)
  await page.evaluate(() => document.querySelector('video').dispatchEvent(new Event('pause')));
  await expect.poll(() => panneau.evaluate(() => window.__etatsLus), { timeout: 5000 }).toBeGreaterThan(lusAvant);   // témoin : le panneau l'a lu
  await panneau.evaluate(() => window.__retenue());

  // Le choix de la personne tient : interrupteur allumé, choix gardé pour le site, et la page s'est allumée
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await fond.evaluate(async () => (await chrome.storage.local.get('sites')).sites || {}))['127.0.0.1']?.actif).toBe(true);
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode).not.toBe('arret');
});
