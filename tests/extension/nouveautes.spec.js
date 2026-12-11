// Le coin d'aide du panneau (module « nouveautes » de l'atelier) : la fenêtre des nouveautés s'ouvre une fois par
// version (image et repère compris), la visite trouve chaque cible, « Signaler » part à la porte des tickets du portail
// (ici une fausse porte : jamais le vrai portail), et rien de tout ça ne lève d'erreur.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ongletDe, adressesDesCadres, EXTENSION } from './fixture.js';

const fichier = JSON.parse(readFileSync(join(EXTENSION, 'nouveautes', 'nouveautes.json'), 'utf8'));
const VERSION = JSON.parse(readFileSync(join(EXTENSION, 'manifest.json'), 'utf8')).version;
const TICKETS = 'https://mprlnedrtwhiikedyzjm.supabase.co/functions/v1/tickets';

/** Le panneau d'une vidéo, ouvert avec la version vue voulue (null : rien en mémoire). */
async function panneauDe({ page, fond, context }, vu) {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  const erreurs = [];
  panneau.on('pageerror', (e) => erreurs.push(e.message));
  // Une fois par onglet : efface la mémoire du module, puis pose la version vue.
  await panneau.addInitScript((v) => {
    if (sessionStorage.getItem('nv-essai')) return;
    sessionStorage.setItem('nv-essai', '1');
    for (const k of Object.keys(localStorage)) if (k.startsWith('replique.nv.')) localStorage.removeItem(k);
    if (v) localStorage.setItem('replique.nv.vu', JSON.stringify(v));
  }, vu);
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}&nv-essai=1`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  return { panneau, erreurs };
}

test('Nouveautés : une personne qui revient les voit une fois, l’image et son repère compris', async ({ page, fond, context }) => {
  const f = { page, fond, context };
  const { panneau, erreurs } = await panneauDe(f, '0.8.18');
  const fenetre = panneau.locator('dialog.nv-fenetre[open]');
  await expect(fenetre).toBeVisible({ timeout: 10_000 });
  await expect(fenetre).toContainText(fichier.versions[0].pages[0].titre);
  await expect.poll(() => fenetre.locator('.nv-capture img').evaluate((i) => i.complete && i.naturalWidth), { timeout: 5000 }).toBeGreaterThan(0);
  await expect(fenetre.locator('.nv-repere')).toBeVisible();
  await panneau.keyboard.press('Escape');
  await expect(fenetre).toHaveCount(0);
  expect(await panneau.evaluate(() => localStorage.getItem('replique.nv.vu'))).toBe(JSON.stringify(VERSION));
  await panneau.reload();
  await expect(panneau.locator('#aide')).toBeVisible();
  await panneau.waitForTimeout(1500);
  await expect(panneau.locator('dialog.nv[open]')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('Nouveautés : le « ? » est dans l’en-tête du panneau, la visite trouve chaque cible', async ({ page, fond, context }) => {
  const f = { page, fond, context };
  const { panneau, erreurs } = await panneauDe(f, VERSION);
  const aide = panneau.locator('#aide');
  const [a, s] = [await aide.boundingBox(), await panneau.locator('#interrupteur').boundingBox()];
  expect(Math.abs((a.y + a.height / 2) - (s.y + s.height / 2)), 'à la hauteur de l’interrupteur').toBeLessThan(4);
  await aide.click();
  await expect(panneau.getByRole('menuitem', { name: /Signaler/ })).toBeVisible();
  await panneau.getByRole('menuitem', { name: /Visite guidée/ }).click();
  const bulle = panneau.locator('.nv-bulle');
  for (const [i, etape] of fichier.visites[0].etapes.entries()) {
    await expect(panneau.locator('#nv-v-titre'), `étape « ${etape.id} »`).toHaveText(etape.titre, { timeout: 6000 });
    await expect(panneau.locator(`[data-visite="${etape.cible}"]`)).toBeVisible();
    await bulle.getByRole('button', { name: i === fichier.visites[0].etapes.length - 1 ? 'Terminé' : /Suivant/ }).click();
  }
  await expect(bulle).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('Signaler : le message part à la porte des tickets avec l’app « replique » et rend un numéro', async ({ page, fond, context }) => {
  const f = { page, fond, context };
  const { panneau, erreurs } = await panneauDe(f, VERSION);
  let corps = null;
  await f.context.route(TICKETS, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
    corps = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ numero: 'REP-7' }) });
  });
  await panneau.locator('#aide').click();
  await panneau.getByRole('menuitem', { name: /Signaler/ }).click();
  await panneau.locator('#nv-s-msg').fill('Les sous-titres ne viennent pas sur ce site.');
  await panneau.getByRole('button', { name: /^Envoyer/ }).click();
  await expect(panneau.getByText('REP-7')).toBeVisible({ timeout: 10_000 });
  expect(corps.app).toBe('replique');
  expect(corps.message).toContain('ne viennent pas');
  expect(corps.courriel ?? '').toBe('');
  expect(erreurs).toEqual([]);
});
