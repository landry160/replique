// Vu le 30 nov. sur un site de séries (lecteur intégré, changement d'épisode) : le panneau montrait « Vidéo trouvée ·
// en lecture » et « Copier le diagnostic » répondait « Aucune vidéo à diagnostiquer sur cette page ». Le site avait
// remplacé le cadre de son lecteur ; le panneau visait toujours l'ancien, qui n'existait plus. Ses choix ne
// touchaient donc plus la vidéo en cours.
import { test, expect, SRT, ongletDe, envoyer, adressesDesCadres, reglerStockage } from './fixture.js';

const cadreEpisode = (page, n) => page.frames().find((f) => f.url().includes('episode=' + n));
const cadresDe = (fond, onglet) => fond.evaluate(async (o) => Object.values((await chrome.storage.session.get('onglet-' + o))['onglet-' + o] || {}), onglet);

async function ouvrirPanneau(context, fond, onglet) {
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  return panneau;
}
async function copierDiagnostic(panneau) {
  await panneau.click('#fins summary');
  await panneau.click('#copier-diagnostic');
  await expect(panneau.locator('#etat-diagnostic')).not.toHaveText(/^(Préparation.*)?$/);
  return { message: await panneau.locator('#etat-diagnostic').textContent(), texte: await panneau.evaluate(() => navigator.clipboard.readText()) };
}

test('Le site remplace son lecteur (autre épisode) : l’ancien cadre est oublié, le panneau et le diagnostic visent le nouveau', async ({ page, fond, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await reglerStockage(fond, { cleGroq: 'gsk_test' });
  await page.goto('/pages/cadre-change.html');
  await expect.poll(() => !!cadreEpisode(page, 1)).toBe(true);
  await cadreEpisode(page, 1).waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/cadre-change.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toContainEqual(expect.stringContaining('episode=1'));
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT }, 'episode=1');
  await cadreEpisode(page, 1).evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await cadresDe(fond, onglet)).some((c) => c.url.includes('episode=1') && c.mode === 'fichier' && c.video.lecture)).toBe(true);

  await page.evaluate(() => window.episode(2));
  await expect.poll(() => !!cadreEpisode(page, 2)).toBe(true);
  await cadreEpisode(page, 2).waitForFunction(() => document.querySelector('video').readyState >= 1);
  // Le cadre retiré a dit adieu : il n'est plus dans l'état de l'onglet ; le nouveau y est
  await expect.poll(async () => (await cadresDe(fond, onglet)).map((c) => c.url.match(/episode=\d/)[0])).toEqual(['episode=2']);

  const panneau = await ouvrirPanneau(context, fond, onglet);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  await expect(panneau.locator('#texte-video')).not.toContainText('en lecture');   // l'épisode 2 n'a pas encore été lancé
  const { message, texte } = await copierDiagnostic(panneau);
  expect(message).toBe('Diagnostic copié (sans texte ni adresse de la page) : colle-le dans ta conversation.');
  expect(JSON.parse(texte)).toMatchObject({ cadre: true, video: { lecture: false } });
});

test('Adieu perdu (cadre disparu sans prévenir) : le panneau l’oublie et commande le lecteur vivant ; les raccourcis aussi', async ({ page, fond, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/pages/cadre.html');
  await expect.poll(() => page.frames().some((f) => f.url().startsWith('http://localhost:4791/pages/video.html'))).toBe(true);
  const cadre = page.frames().find((f) => f.url().startsWith('http://localhost:4791/pages/video.html'));
  await cadre.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/cadre.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  // Un lecteur fantôme : grand, « en lecture », allumé — il gagnerait le choix du panneau s'il était cru
  const fantome = { site: '127.0.0.1', url: 'http://localhost:4791/fantome', cadre: true, cadreId: 777, maj: Date.now(), mode: 'ia', ton: 'info', message: 'Lecteur fantôme',
    video: { largeur: 4000, hauteur: 3000, lecture: true, protege: false, temps: 50 }, reglages: { actif: true, langueSous: 'fr', source: 'ia', moteur: 'precis' } };
  const poser = () => fond.evaluate(async ({ o, f }) => { const k = 'onglet-' + o; const d = (await chrome.storage.session.get(k))[k] || {}; d[777] = f; await chrome.storage.session.set({ [k]: d }); }, { o: onglet, f: fantome });
  await poser();
  expect((await cadresDe(fond, onglet)).map((c) => c.cadreId)).toContain(777);   // témoin

  const panneau = await ouvrirPanneau(context, fond, onglet);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  await expect(panneau.locator('#statut')).not.toHaveText('Lecteur fantôme');
  await expect.poll(async () => (await cadresDe(fond, onglet)).map((c) => c.cadreId)).not.toContain(777);
  const { message } = await copierDiagnostic(panneau);
  expect(message).toBe('Diagnostic copié (sans texte ni adresse de la page) : colle-le dans ta conversation.');

  // Raccourci clavier (Alt+Maj+S) avec le fantôme revenu : il atteint le vrai lecteur, et le fantôme est oublié.
  // Panneau fermé d'abord : ouvert, c'est lui qui oublierait le fantôme (vu par mutation le 30 nov. : le raccourci
  // n'était alors jamais mis à l'épreuve).
  await panneau.close();
  await poser();
  const avant = await envoyer(fond, onglet, { type: 'etat?' }, 'localhost:4791/pages/video.html');
  expect((await cadresDe(fond, onglet)).map((c) => c.cadreId)).toContain(777);   // témoin : le fantôme est bien là
  const r = await fond.evaluate((o) => executerCommande('basculer', { id: o }), onglet);
  expect(r).not.toBeNull();
  const apres = await envoyer(fond, onglet, { type: 'etat?' }, 'localhost:4791/pages/video.html');
  expect([avant.mode, avant.reglages.actif]).toEqual(['arret', undefined]);   // témoin : il était éteint…
  expect(apres.reglages.actif).toBe(true);                                    // …le raccourci l'a allumé
  expect((await cadresDe(fond, onglet)).map((c) => c.cadreId)).not.toContain(777);
});

// Vu le 30 nov. : épisode en VF dans un lecteur intégré, « Le film parle anglais, reconnu tout seul ». Le cadre n'a
// que le titre du lecteur ; la langue se devinait alors d'après celle du navigateur (anglais). Le titre de l'onglet
// (« … VF ») le dit.
test('Lecteur intégré : la langue du film se devine d’après le titre de l’onglet (« VF »), pas celui du lecteur', async ({ page, fond }) => {
  await page.goto('/pages/cadre.html');
  await page.evaluate(() => { document.title = 'Voltron Legendary Defender - Saison 4 en streaming VF'; const f = document.querySelector('iframe'); f.src = f.src + '&recharge=1'; });
  await expect.poll(() => page.frames().some((f) => f.url().includes('recharge=1'))).toBe(true);
  await page.frames().find((f) => f.url().includes('recharge=1')).waitForFunction(() => document.querySelector('video').readyState >= 1);
  // Le cadre porte le titre du lecteur : un nom de fichier, rien de français
  await page.frames().find((f) => f.url().includes('recharge=1')).evaluate(() => { document.title = 'Voltron.Legendary.Defender.S04E01.1080p.mp4'; });
  const onglet = await ongletDe(fond, '/pages/cadre.html');
  await expect.poll(async () => (await cadresDe(fond, onglet)).filter((c) => c.url.includes('recharge=1')).length).toBe(1);
  const e = await envoyer(fond, onglet, { type: 'etat?' }, 'recharge=1');
  expect(await page.evaluate(() => navigator.language)).toMatch(/^en/);   // témoin : le navigateur est en anglais
  expect([e.langueFilm, e.langueAuto]).toEqual(['fr', true]);
});
