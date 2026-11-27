// Essai sur de vrais sites, le 27 nov. : sur Internet Archive, Réplique ne voyait pas la vidéo. Son lecteur la met
// dans un composant à « ombre » (shadow DOM) : invisible pour document.querySelectorAll, et ses événements (playing…)
// ne sortent pas de l'ombre. Page de test : tests/pages/ombre.html.
import { test, expect, SRT, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, texteSousTitre } from './fixture.js';

// Ce que Réplique annonce d'elle-même (sans lui poser de question : « etat? » cherche aussi dans les ombres)
const annonce = (fond, onglet) => fond.evaluate(async (id) => Object.values((await chrome.storage.session.get('onglet-' + id))['onglet-' + id] || {})[0] || null, onglet);

test('Ombre : la vidéo d’un lecteur à ombre est trouvée et Réplique s’allume toute seule à la lecture', async ({ page, fond }) => {
  await page.goto('/pages/ombre.html?son=1');
  await page.waitForFunction(() => { const v = document.querySelector('lecteur-ombre').shadowRoot.querySelector('video'); return v && v.readyState >= 1; });
  const onglet = await ongletDe(fond, '/pages/ombre.html');
  expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(0);   // témoin : invisible pour la page
  await expect.poll(async () => { const a = await annonce(fond, onglet); return a && a.video ? a.mode : null; }, { timeout: 10_000 }).toBe('arret');
  await page.evaluate(() => document.querySelector('lecteur-ombre').shadowRoot.querySelector('video').play());
  await expect.poll(async () => (await annonce(fond, onglet) || {}).mode, { timeout: 10_000 }).toBe('gratuit');
});

test('Ombre : vidéo créée plus tard et qui démarre seule, sans qu’on demande rien : trouvée, et Réplique s’allume', async ({ page, fond }) => {
  // Comme Internet Archive : la vidéo n'arrive dans l'ombre qu'après coup (ici 2,5 s), et joue aussitôt
  await page.goto('/pages/ombre.html?son=1&auto=1&tard=2500');
  const onglet = await ongletDe(fond, '/pages/ombre.html');
  await page.waitForFunction(() => { const v = document.querySelector('lecteur-ombre').shadowRoot.querySelector('video'); return v && v.currentTime > 0.5; }, null, { timeout: 15_000 });
  await expect.poll(async () => (await annonce(fond, onglet) || {}).mode, { timeout: 10_000 }).toBe('gratuit');
});

test('Ombre : un fichier déposé s’affiche sur la vidéo du lecteur à ombre, au bon moment', async ({ page, fond }) => {
  await page.goto('/pages/ombre.html');
  const onglet = await ongletDe(fond, '/pages/ombre.html');
  await expect.poll(() => adressesDesCadres(fond, onglet), { timeout: 10_000 }).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  const c = REPLIQUES_SRT[3];
  await page.evaluate((t) => new Promise((ok) => { const v = document.querySelector('lecteur-ombre').shadowRoot.querySelector('video'); v.addEventListener('seeked', () => setTimeout(ok, 200), { once: true }); v.currentTime = t; }), c.debut + 0.3);
  await expect.poll(() => texteSousTitre(page)).toBe(c.texte);
});
