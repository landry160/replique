// Demande du 2 déc. : « fais la détection des sous-titres dans l'image » (sa capture : une vidéo YouTube dont les
// sous-titres sont dessinés dans l'image, en bas ; ceux de Réplique s'y superposaient). Place « Auto » : Réplique
// regarde le bas de l'image ; des répliques déjà dessinées → les siennes passent en haut, pour toute la vidéo.
// Vidéo d'essai : pages/incruste.html (une scène dessinée, lue comme une vraie vidéo).
import { test, expect, SRT, ongletDe, envoyer, adressesDesCadres, reglerStockage } from './fixture.js';

async function ouvrir(page, fond, requete) {
  await page.goto('/pages/incruste.html?' + requete);
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v.readyState >= 2 && !v.paused; });
  const onglet = await ongletDe(fond, '/pages/incruste.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  expect((await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
  return onglet;
}
// Où est le texte de Réplique, en fraction de la hauteur de la vidéo (0 = en haut) ; null s'il n'y a rien à l'écran
const place = (page) => page.evaluate(() => {
  const h = document.querySelector('stp-sous-titres'), b = h && h.shadowRoot && h.shadowRoot.querySelector('.boite');
  if (!b || !b.textContent.trim()) return null;
  const v = document.querySelector('video').getBoundingClientRect(), r = b.getBoundingClientRect();
  return +((r.top + r.height / 2 - v.top) / v.height).toFixed(2);
});
const incrustes = async (fond, onglet) => (await envoyer(fond, onglet, { type: 'debogage' })).incrustes;

test('Sous-titres dessinés dans l’image : Réplique les remarque et met les siens en haut ; le panneau le sait', async ({ page, fond }) => {
  test.setTimeout(60_000);
  const onglet = await ouvrir(page, fond, 'texte=1');
  // Réplique ne regarde pas les 10 premières secondes (cartons d'ouverture) : rien d'analysé à 6 s
  await page.waitForFunction(() => document.querySelector('video').currentTime >= 6);
  const tot = await incrustes(fond, onglet);
  expect(tot === null || tot.echantillons === 0).toBe(true);
  await expect.poll(async () => { const x = await incrustes(fond, onglet); return x && x.detecte; }, { timeout: 45_000, intervals: [500] }).toBe(true);
  // Le texte de Réplique est dans le haut de la vidéo dès sa prochaine réplique
  await expect.poll(() => place(page), { timeout: 15_000, intervals: [200] }).not.toBeNull();
  await expect.poll(() => place(page), { timeout: 5_000 }).toBeLessThan(0.3);
  // Le panneau le sait (il l'écrit sous « Place ») ; la pastille sur la vidéo l'a dit
  expect((await envoyer(fond, onglet, { type: 'etat?' })).incruste).toBe(true);
});

test('Panneau : « Auto » coché par défaut ; la note dit que la vidéo a déjà ses sous-titres dans l’image', async ({ page, fond, context }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond, 'texte=1');
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await panneau.evaluate(() => { document.getElementById('fins').open = true; });   // « Réglages fins », où est « Place »
  await expect(panneau.locator('#position-auto')).toBeChecked({ timeout: 10_000 });
  await expect(panneau.locator('#note-place')).toBeHidden();   // témoin : rien de détecté encore
  await expect.poll(async () => { const x = await incrustes(fond, onglet); return x && x.detecte; }, { timeout: 45_000, intervals: [500] }).toBe(true);
  await panneau.reload();
  await panneau.evaluate(() => { document.getElementById('fins').open = true; });
  await expect(panneau.locator('#note-place')).toBeVisible({ timeout: 10_000 });
  await expect(panneau.locator('#position-auto')).toBeChecked();
});

// Les versions 0.8.6 à 0.8.8 enregistraient « En bas » (le réglage d'origine) avec les autres choix : il devient « Auto ».
// Un « En bas » choisi dans le panneau (marqué) reste « En bas ».
test('Place enregistrée « En bas » sans l’avoir choisie (0.8.6 à 0.8.8) : devient « Auto » ; choisie : reste « En bas »', async ({ page, fond }) => {
  for (const [enregistre, attendu] of [[{ position: 'bas' }, 'auto'], [{ position: 'bas', positionChoisie: true }, 'bas'], [{ position: 'haut' }, 'haut']]) {
    await reglerStockage(fond, { sites: { '127.0.0.1': { actif: true, langueSous: 'en', v: 2, ...enregistre } } });
    await page.goto('/pages/incruste.html');
    const onglet = await ongletDe(fond, '/pages/incruste.html');
    await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
    await expect.poll(async () => { const e = await envoyer(fond, onglet, { type: 'etat?' }); return e && e.reglages.position; }, { timeout: 10_000 }).toBe(attendu);
  }
});

test('Pas de sous-titres dans l’image (une scène très contrastée) ou un texte fixe en bas (un logo) : Réplique reste en bas', async ({ page, fond }) => {
  test.setTimeout(150_000);
  for (const requete of ['', 'logo=1']) {
    const onglet = await ouvrir(page, fond, requete);
    // Témoin : Réplique a bien regardé l'image, longtemps (au moins 20 fois)
    await expect.poll(async () => { const x = await incrustes(fond, onglet); return x ? x.echantillons : 0; }, { timeout: 50_000, intervals: [500] }).toBeGreaterThanOrEqual(20);
    expect((await incrustes(fond, onglet)).detecte).toBe(false);
    await expect.poll(() => place(page), { timeout: 15_000, intervals: [200] }).not.toBeNull();
    expect(await place(page)).toBeGreaterThan(0.6);
  }
});

test('Place choisie « En bas » : Réplique ne regarde plus l’image et reste en bas, même avec des sous-titres dessinés', async ({ page, fond }) => {
  test.setTimeout(60_000);
  const onglet = await ouvrir(page, fond, 'texte=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { position: 'bas', positionChoisie: true } });
  const avant = await incrustes(fond, onglet);
  const vus = avant ? avant.echantillons : 0;
  await page.waitForTimeout(12_000);
  const apres = await incrustes(fond, onglet);
  expect(apres ? apres.echantillons : 0).toBe(vus);   // plus aucun regard sur l'image
  await expect.poll(() => place(page), { timeout: 15_000, intervals: [200] }).not.toBeNull();
  expect(await place(page)).toBeGreaterThan(0.6);
});

// Vu le 3 déc. : une vidéo tirée d'un flux (appel vidéo, caméra : srcObject), sans son. L'écoute gratuite s'y branchait
// (captureStream), n'y trouvait pas de son, abandonnait sans refermer : captureStream y rend les pistes mêmes de la
// vidéo, et le navigateur, en faisant le ménage, arrêtait la vidéo vers 20 s. Réplique écoute maintenant des copies.
test('Vidéo tirée d’un flux, sans son (appel vidéo, caméra) : Réplique allumée ne la fige pas', async ({ page, fond }) => {
  test.setTimeout(90_000);
  await page.goto('/pages/incruste.html');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v.readyState >= 2 && !v.paused; });
  const onglet = await ongletDe(fond, '/pages/incruste.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, moteur: 'gratuit', position: 'bas', positionChoisie: true } });
  // Témoin : l'écoute a bien essayé, et n'a pas trouvé de son
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).message, { timeout: 15_000 }).toBe('Aucun son à écouter pour l’instant : lance la vidéo.');
  // La vidéo continue bien au-delà de 20 s, et sa piste d'image reste vivante
  await page.waitForFunction(() => document.querySelector('video').currentTime >= 34, null, { timeout: 45_000, polling: 500 });
  expect(await page.evaluate(() => document.querySelector('video').srcObject.getVideoTracks()[0].readyState)).toBe('live');
});
