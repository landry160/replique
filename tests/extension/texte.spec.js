// Demande du 2 déc. : « vas-y texte complet ». Tout le texte de la vidéo, chaque phrase à l'heure où elle est dite ; un
// clic y ramène la vidéo ; la phrase en cours est suivie ; une recherche filtre. Dans le panneau latéral du navigateur
// (ici ouvert dans un onglet, avec ?onglet= : le panneau latéral ne s'ouvre pas dans un navigateur piloté).
import { test, expect, SRT, FAUSSE_API, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi, allerA, REPLIQUES_SRT } from './fixture.js';

async function ouvrirVideo(page, fond, adresse = '/pages/video.html?src=/medias/film.webm') {
  await page.goto(adresse);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
async function ouvrirTexte(context, fond, onglet, taille) {
  const id = fond.url().split('/')[2];
  const texte = await context.newPage();
  if (taille) await texte.setViewportSize(taille);   // avant l'ouverture : la taille du panneau dès le début
  await texte.goto(`chrome-extension://${id}/texte.html?onglet=${onglet}`);
  return texte;
}
// Ce que montre la page du texte complet
const vue = (texte) => texte.evaluate(() => ({
  vide: document.getElementById('vide').hidden ? null : document.getElementById('vide-titre').textContent,
  lignes: [...document.querySelectorAll('.ligne')].map((b) => b.querySelector('.heure').textContent + ' ' + b.querySelector('.phrase').textContent),
  courante: (document.querySelector('.ligne[aria-current="true"] .phrase') || {}).textContent || null,
  suivre: !document.getElementById('suivre').hidden,
  trouvees: document.getElementById('trouvees').hidden ? null : document.getElementById('trouvees').textContent,
  marques: [...document.querySelectorAll('mark')].map((m) => m.textContent),
}));

test('Texte complet, fichier .srt : toutes les phrases à leur heure, la phrase en cours mise en avant, un clic y ramène la vidéo', async ({ page, fond, context }) => {
  const onglet = await ouvrirVideo(page, fond);
  expect((await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
  await allerA(page, 5.6);
  const texte = await ouvrirTexte(context, fond, onglet);
  await expect.poll(async () => (await vue(texte)).lignes.length, { timeout: 10_000 }).toBe(16);
  const v = await vue(texte);
  expect(v.vide).toBeNull();
  expect(v.lignes.slice(0, 3)).toEqual(['0:01 Do you think we can read subtitles anywhere?', '0:05 Anywhere. Even without a file.', '0:09 Then let\'s start tonight.']);
  expect(v.courante).toBe('Anywhere. Even without a file.');
  // Un clic sur la 7e phrase : la vidéo y va, et c'est elle qui est mise en avant
  await texte.locator('.ligne').nth(6).click();
  await expect.poll(() => page.evaluate(() => +document.querySelector('video').currentTime.toFixed(2))).toBeCloseTo(REPLIQUES_SRT[6].debut, 1);
  await expect.poll(async () => (await vue(texte)).courante).toBe(REPLIQUES_SRT[6].texte);
  // La vidéo avance : la phrase en cours suit
  await allerA(page, REPLIQUES_SRT[9].debut + 0.3);
  await expect.poll(async () => (await vue(texte)).courante).toBe(REPLIQUES_SRT[9].texte);
  // Sous-titres décalés d'une seconde (plus tard) : les heures du texte complet suivent
  await envoyer(fond, onglet, { type: 'decalage', valeur: 1 });
  await expect.poll(async () => (await vue(texte)).lignes[1]).toBe('0:06 Anywhere. Even without a file.');
});

test('Texte complet : la recherche filtre (sans tenir compte des accents ni des majuscules) et surligne ; Échap l’efface', async ({ page, fond, context }) => {
  const onglet = await ouvrirVideo(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  const texte = await ouvrirTexte(context, fond, onglet);
  await expect.poll(async () => (await vue(texte)).lignes.length, { timeout: 10_000 }).toBe(16);
  await texte.fill('#chercher', 'SUBTITLES');
  await expect.poll(async () => (await vue(texte)).trouvees).toMatch(/^\d+ phrases?$/);
  const v = await vue(texte);
  const attendues = REPLIQUES_SRT.filter((r) => /subtitles/i.test(r.texte)).length;
  expect(v.lignes.length).toBe(attendues);
  expect(v.trouvees).toBe(attendues === 1 ? '1 phrase' : attendues + ' phrases');
  expect(v.marques.every((m) => m.toLowerCase() === 'subtitles')).toBe(true);
  await texte.fill('#chercher', 'zzz');
  await expect.poll(async () => (await vue(texte)).trouvees).toBe('Aucune phrase ne contient « zzz ».');
  await texte.press('#chercher', 'Escape');
  await expect.poll(async () => (await vue(texte)).lignes.length).toBe(16);
  expect((await vue(texte)).trouvees).toBeNull();
});

test('Texte complet : défiler soi-même arrête le suivi ; « Suivre la vidéo » le reprend', async ({ page, fond, context }) => {
  const onglet = await ouvrirVideo(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  await envoyer(fond, onglet, { type: 'decalage', valeur: 0 });   // calé à la main : les heures ne bougent plus pendant le test
  await allerA(page, REPLIQUES_SRT[12].debut + 0.3);
  const texte = await ouvrirTexte(context, fond, onglet, { width: 360, height: 600 });   // la liste défile
  await expect.poll(async () => (await vue(texte)).courante, { timeout: 10_000 }).toBe(REPLIQUES_SRT[12].texte);
  expect((await vue(texte)).suivre).toBe(false);   // témoin : le suivi est actif, pas de bouton
  const enVue = () => texte.evaluate(() => { const b = document.querySelector('.ligne[aria-current="true"]').getBoundingClientRect(), l = document.getElementById('liste').getBoundingClientRect(); return b.top >= l.top && b.bottom <= l.bottom; });
  // La liste est immobile (le retour en douceur vers la phrase en cours est fini ; sur une machine chargée, il dure
  // plus d'une seconde, et un défilement fait pendant ce temps était repris par l'animation : vu le 2 déc.)
  const immobile = async () => { const a = await texte.evaluate(() => document.getElementById('liste').scrollTop); await texte.waitForTimeout(400); return a === await texte.evaluate(() => document.getElementById('liste').scrollTop); };
  await expect.poll(enVue, { timeout: 5_000 }).toBe(true);   // la phrase en cours est amenée dans la vue
  await expect.poll(immobile, { timeout: 10_000 }).toBe(true);
  await texte.waitForTimeout(1000);
  // Un tour de molette arrête le suivi (le navigateur piloté ne fait pas toujours défiler la liste à la molette : vu le
  // 2 déc., 3 fois sur 4 ; le défilement lui-même est vérifié juste après)
  await texte.mouse.move(180, 250);
  await texte.mouse.wheel(0, -400);
  await expect.poll(async () => (await vue(texte)).suivre).toBe(true);
  await texte.click('#suivre');
  await expect.poll(async () => (await vue(texte)).suivre).toBe(false);
  await expect.poll(enVue, { timeout: 5_000 }).toBe(true);
  await expect.poll(immobile, { timeout: 10_000 }).toBe(true);
  await texte.waitForTimeout(1000);
  // La personne fait défiler la liste (barre de défilement, clavier) : le suivi s'arrête, la phrase sort de la vue…
  await texte.evaluate(() => { document.getElementById('liste').scrollTop = 0; });
  await expect.poll(async () => (await vue(texte)).suivre).toBe(true);
  expect(await enVue()).toBe(false);   // témoin : la phrase en cours n'est plus visible
  // …et la liste ne revient pas d'elle-même
  await texte.waitForTimeout(1500);
  expect((await vue(texte)).suivre).toBe(true);
  expect(await enVue()).toBe(false);
  // « Suivre la vidéo » la ramène
  await texte.click('#suivre');
  await expect.poll(async () => (await vue(texte)).suivre).toBe(false);
  await expect.poll(enVue, { timeout: 5_000 }).toBe(true);
  await expect.poll(immobile, { timeout: 10_000 }).toBe(true);
  // Le panneau rétrécit (la personne change sa taille) : la phrase en cours reste en vue
  await texte.setViewportSize({ width: 360, height: 300 });
  await expect.poll(enVue, { timeout: 5_000 }).toBe(true);
});

test('Texte complet : Réplique éteinte, la page le dit ; pas de vidéo, la page le dit', async ({ page, fond, context }) => {
  const onglet = await ouvrirVideo(page, fond);
  await envoyer(fond, onglet, { type: 'arreter' });
  const texte = await ouvrirTexte(context, fond, onglet);
  await expect.poll(async () => (await vue(texte)).vide, { timeout: 10_000 }).toBe('Réplique est éteinte sur cette vidéo.');
  const sans = await ouvrirTexte(context, fond, 999999);
  await expect.poll(async () => (await vue(sans)).vide, { timeout: 10_000 }).toBe('Aucune vidéo ici.');
});

test('Texte complet, écoute en direct : les phrases arrivent au fil de l’écoute, à l’heure où elles ont été dites (pas celle de leur affichage)', async ({ page, fond, context }) => {
  test.setTimeout(120_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  const onglet = await ouvrirVideo(page, fond, '/pages/video.html?src=/medias/film.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' } });
  await page.evaluate(() => document.querySelector('video').play());
  const texte = await ouvrirTexte(context, fond, onglet);
  // Trois RÉPLIQUES dans le texte complet (une ligne « ♪ Musique » peut s'y glisser : elle ne compte pas)
  await expect.poll(async () => (await vue(texte)).lignes.filter((l) => /Réplique entendue/.test(l)).length, { timeout: 60_000, intervals: [500] }).toBeGreaterThanOrEqual(3);
  const d = (await envoyer(fond, onglet, { type: 'debogage' })).direct;
  const dites = d.repliques.filter((c) => !c.musique).map((c) => c.dit[0]);
  const heures = (await vue(texte)).lignes.filter((l) => /Réplique entendue/.test(l)).map((l) => l.split(' ')[0]);
  const enHeure = (s) => { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  expect(heures.length).toBeGreaterThanOrEqual(3);
  expect(heures.slice(0, 3)).toEqual(dites.slice(0, 3).map(enHeure));
  // … et plus tôt que leur affichage (quelques secondes de retard à l'écran)
  expect(d.repliques[0].debut).toBeGreaterThan(d.repliques[0].dit[0]);
});

test('Panneau : « Texte complet » ouvre le panneau latéral du navigateur (seulement quand Réplique est allumée)', async ({ page, fond, context }) => {
  const onglet = await ouvrirVideo(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  // Le vrai panneau latéral ne s'ouvre pas dans un navigateur piloté : l'appel est observé
  await panneau.addInitScript(() => { window.__ouvertures = []; const vrai = chrome.sidePanel.open; chrome.sidePanel.open = (o) => { window.__ouvertures.push(o); return Promise.resolve(); }; window.close = () => { window.__ferme = true; }; void vrai; });
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-complet')).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => panneau.evaluate(() => chrome.windows.getCurrent().then((w) => w.id))).toBeTruthy();
  await panneau.waitForTimeout(300);
  await panneau.click('#texte-complet');
  await expect.poll(() => panneau.evaluate(() => window.__ouvertures.length)).toBe(1);
  const [o] = await panneau.evaluate(() => window.__ouvertures);
  expect(o.windowId).toBe(await panneau.evaluate(() => chrome.windows.getCurrent().then((w) => w.id)));
  expect(await panneau.evaluate(() => window.__ferme === true)).toBe(true);
  // Réplique éteinte : pas de bouton (il n'y aurait rien à lire)
  await panneau.click('#interrupteur');
  await expect(panneau.locator('#texte-complet')).toBeHidden();
});
