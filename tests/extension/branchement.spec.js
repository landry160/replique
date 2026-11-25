// Cas réel du 24 nov. : la vidéo était ouverte AVANT l'installation (ou la mise à jour) de l'extension.
// Chrome ne met pas les scripts d'une extension dans les pages déjà ouvertes : le panneau doit les brancher lui-même.
import { join } from 'node:path';
import { test, expect, MEDIAS, ongletDe, texteSousTitre, allerA } from './fixture.js';

// Désactive ou réactive l'extension comme une personne, par l'interrupteur de chrome://extensions.
// (chrome.runtime.reload() laisse l'extension désactivée quand elle est chargée en ligne de commande.)
async function interrupteurExtension(context, activer) {
  const p = await context.newPage();
  await p.goto('chrome://extensions');
  const bascule = p.locator('extensions-item #enableToggle');
  await expect(bascule).toHaveCount(1);
  if ((await bascule.getAttribute('aria-pressed')) !== String(activer)) await bascule.click();
  await expect(bascule).toHaveAttribute('aria-pressed', String(activer));
  await p.close();
}

test('Vidéo ouverte avant la mise à jour de l’extension : le panneau la trouve quand même', async ({ page, context, fond }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const id = fond.url().split('/')[2];
  const onglet = await ongletDe(fond, '/pages/video.html');

  // Extension coupée puis remise (comme une mise à jour) : les scripts déjà dans la page sont coupés de Chrome,
  // et Chrome n'en remet pas dans les onglets déjà ouverts.
  await interrupteurExtension(context, false);
  await interrupteurExtension(context, true);
  const outil = await context.newPage();
  await outil.goto(`chrome-extension://${id}/traduction.html`);
  const avant = await outil.evaluate(async (o) => { try { await chrome.tabs.sendMessage(o, { type: 'etat?' }); return 'branchée'; } catch (e) { return 'débranchée'; } }, onglet);
  expect(avant).toBe('débranchée');   // témoin : on est bien dans le cas à réparer
  await outil.close();

  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');

  // Et tout marche ensuite : un fichier, le texte sur la vidéo
  await panneau.click('label[for="source-fichier"]');
  await panneau.setInputFiles('#choix-fichier', join(MEDIAS, 'film.srt'));
  await expect(panneau.locator('#nom-fichier')).toContainText('film.srt (16 répliques)');
  await page.bringToFront();
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe('Anywhere. Even without a file.');
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('stp-sous-titres').length)).toBe(1);
});

test('Page où Chrome interdit les extensions : le panneau le dit clairement', async ({ context, fond }) => {
  const id = fond.url().split('/')[2];
  const interdite = await context.newPage();
  await interdite.goto('chrome://version');
  const onglet = await ongletDe(fond, 'chrome://version');
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#vide-titre')).toHaveText('Chrome ne laisse pas les extensions agir sur cette page.');
  await expect(panneau.locator('#interrupteur')).toBeDisabled();
});
