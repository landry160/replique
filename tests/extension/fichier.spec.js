// Étape « lecteur universel » : un fichier .srt sur n'importe quelle vidéo, au bon moment, en plein écran, dans un cadre.
import { join } from 'node:path';
import { test, expect, SRT, MEDIAS, ongletDe, envoyer, adressesDesCadres, texteSousTitre, vueSousTitre, allerA } from './fixture.js';

const REPLIQUE_2 = 'Anywhere. Even without a file.';

async function ouvrirAvecFichier(page, fond) {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const etat = await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  return { onglet, etat };
}

test('Un fichier .srt s’affiche sur la vidéo au bon moment, et le décalage le recale', async ({ page, fond }) => {
  const { onglet, etat } = await ouvrirAvecFichier(page, fond);
  expect(etat.mode).toBe('fichier');
  expect(etat.fichier).toEqual({ nom: 'film.srt', repliques: 16, recalage: 'ecoute', memorise: false });   // retenu pour ce film un instant après (voir souvenir.spec.js)

  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);

  // À la milliseconde : la réplique 2 commence à 00:00:05,290
  await allerA(page, 5.25);
  await expect.poll(() => texteSousTitre(page)).toBe('');
  await allerA(page, 5.33);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);

  // Le texte est posé sur la vidéo, en bas
  const place = await page.evaluate(() => {
    const v = document.querySelector('video').getBoundingClientRect();
    const h = document.querySelector('stp-sous-titres');
    const b = h.shadowRoot.querySelector('.boite').getBoundingClientRect();
    const r = h.getBoundingClientRect();
    return { ecart: Math.abs(r.left - v.left) + Math.abs(r.top - v.top) + Math.abs(r.width - v.width) + Math.abs(r.height - v.height), basTexte: (v.bottom - b.bottom) / v.height, largeurTexte: b.width / v.width };
  });
  expect(place.ecart).toBeLessThan(2);
  expect(place.basTexte).toBeGreaterThan(0.12);   // vidéo en pause : ses commandes sont visibles, le texte est monté
  expect(place.basTexte).toBeLessThan(0.2);
  expect(place.largeurTexte).toBeLessThan(0.95);

  await allerA(page, 8.6);   // entre deux répliques
  await expect.poll(() => texteSousTitre(page)).toBe('');

  // Fichier en retard de 2 s par rapport à la vidéo : on recale de +2 s
  await envoyer(fond, onglet, { type: 'decalage', valeur: 2 });
  await allerA(page, 7.5);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe('Do you think we can read subtitles anywhere?');
});

test('Le texte monte au-dessus des commandes du lecteur (pause, souris), puis redescend', async ({ page, fond }) => {
  const { onglet } = await ouvrirAvecFichier(page, fond);
  await allerA(page, 5.6);
  const bas = async () => (await envoyer(fond, onglet, { type: 'debogage' })).zoneBas;
  await expect.poll(bas).toBe('54px');            // 360 px × 15 % : en pause, au-dessus des commandes
  expect((await envoyer(fond, onglet, { type: 'debogage' })).styleBoite).toBe('boite signature');
  await page.mouse.move(5, 650);                   // souris hors de la vidéo
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(bas, { timeout: 6000 }).toBe('23px');   // en lecture, souris immobile : en bas (6,5 %)
  await page.mouse.move(300, 200);                 // la souris passe sur la vidéo : les commandes reviennent
  await expect.poll(bas).toBe('54px');
  // Style « contour » au choix
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { style: 'contour' } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).styleBoite).toBe('boite contour');
});

// Demande du 24 nov. : « chaque ligne est une plaque à part ; chez Netflix, Disney ou YouTube, c'est collé »,
// et un style nouveau, plus beau, aux couleurs cuivre, pour se démarquer.
test('Style « Signature » par défaut : les deux lignes sur une seule plaque cuivrée, en Inter ; « Sur fond » collé et « Contour » au choix', async ({ page, fond }) => {
  const { onglet } = await ouvrirAvecFichier(page, fond);
  await allerA(page, 3.0);   // réplique 1 : 45 caractères, donc deux lignes
  await expect.poll(() => texteSousTitre(page)).toBe('Do you think we can read subtitles anywhere?');
  let vue = await vueSousTitre(page);
  expect(vue.classes).toEqual(['boite', 'signature']);
  expect(vue.cartes).toBe(1);
  expect(vue.lignes).toEqual(['Do you think we can', 'read subtitles anywhere?']);
  const carte = await page.evaluate(() => {
    const r = document.querySelector('stp-sous-titres').shadowRoot, c = r.querySelector('.carte');
    const b = c.getBoundingClientRect(), cs = getComputedStyle(c);
    return {
      dedans: [...r.querySelectorAll('.ligne')].every((l) => { const x = l.getBoundingClientRect(); return x.top >= b.top && x.bottom <= b.bottom + 0.5; }),
      fond: cs.backgroundImage, bord: cs.borderTopColor, police: cs.fontFamily,
    };
  });
  expect(carte.dedans).toBe(true);                        // les deux lignes dans la même plaque
  expect(carte.fond).toMatch(/linear-gradient/);
  expect(carte.bord).toBe('rgba(233, 163, 95, 0.26)');    // le liseré cuivré
  expect(carte.police).toMatch(/^"STP Inter"/);
  // La police Inter livrée avec l'extension est bien chargée par la page
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'STP Inter').map((f) => f.status).join(','))).toBe('loaded');

  // « Sur fond » : une plaque par ligne, collées l'une à l'autre (comme YouTube)
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { style: 'boite' } });
  await expect.poll(async () => (await vueSousTitre(page)).classes).toEqual(['boite', 'fond']);
  vue = await vueSousTitre(page);
  expect(vue.cartes).toBe(0);
  expect(vue.lignes).toEqual(['Do you think we can', 'read subtitles anywhere?']);
  const ecart = await page.evaluate(() => {
    const [a, b] = [...document.querySelector('stp-sous-titres').shadowRoot.querySelectorAll('.boite > span')].map((s) => s.getBoundingClientRect());
    return b.top - a.bottom;
  });
  expect(Math.abs(ecart)).toBeLessThan(1);

  // « Contour » : le blanc contouré classique
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { style: 'contour' } });
  await expect.poll(async () => (await vueSousTitre(page)).classes).toEqual(['boite', 'contour']);
  expect((await vueSousTitre(page)).lignes).toEqual(['Do you think we can', 'read subtitles anywhere?']);
});

test('En plein écran, les sous-titres restent sur l’image', async ({ page, fond }) => {
  await ouvrirAvecFichier(page, fond);
  await allerA(page, 5.6);

  // Plein écran du lecteur (le cas de la plupart des sites)
  await page.click('#pe-lecteur');
  await page.waitForFunction(() => !!document.fullscreenElement);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement.contains(document.querySelector('stp-sous-titres')))).toBe(true);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
  const taille = await page.evaluate(() => document.querySelector('stp-sous-titres').getBoundingClientRect().width);
  expect(taille).toBeGreaterThan(900);

  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => !document.fullscreenElement);

  // Plein écran de la vidéo elle-même : le texte passe par la piste de sous-titres du navigateur
  await page.click('#pe-video');
  await page.waitForFunction(() => document.fullscreenElement === document.querySelector('video'));
  await expect.poll(() => page.evaluate(() => {
    const p = [...document.querySelector('video').textTracks].find((t) => t.label === 'Réplique');
    return p && p.mode === 'showing' && p.activeCues ? [...p.activeCues].map((c) => c.text).join(' ') : null;
  })).toBe(REPLIQUE_2);

  // Retour à la normale : l'affichage par-dessus revient
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => !document.fullscreenElement);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
});

test('Le lecteur d’un autre site, dans un cadre, a aussi ses sous-titres', async ({ page, fond }) => {
  await page.goto('/pages/cadre.html');
  await expect.poll(() => page.frames().some((f) => f.url().startsWith('http://localhost:4791/pages/video.html'))).toBe(true);
  const cadre = page.frames().find((f) => f.url().startsWith('http://localhost:4791/pages/video.html'));
  await cadre.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/cadre.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toContainEqual(expect.stringContaining('localhost:4791/pages/video.html'));

  const etat = await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT }, 'localhost:4791/pages/video.html');
  expect(etat.cadre).toBe(true);
  expect(etat.site).toBe('127.0.0.1');   // réglages rangés sous le site qu'on visite, pas sous celui du lecteur
  await allerA(cadre, 5.6);
  await expect.poll(() => texteSousTitre(cadre)).toBe(REPLIQUE_2);
  expect(await page.evaluate(() => !!document.querySelector('stp-sous-titres'))).toBe(false);
});

test('Le panneau trouve la vidéo, se souvient du site et charge un fichier', async ({ page, fond, context }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/video.html');
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'false');
  await expect(panneau.locator('#style-signature')).toBeChecked();   // le style Signature est celui par défaut

  await panneau.click('label[for="source-fichier"]');
  await expect(panneau.locator('#bloc-fichier')).toBeVisible();
  await panneau.setInputFiles('#choix-fichier', join(MEDIAS, 'film.srt'));
  await expect(panneau.locator('#nom-fichier')).toContainText('film.srt (16 répliques)');
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'true');

  await page.bringToFront();
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);

  // Les choix sont gardés pour ce site
  const sites = await fond.evaluate(async () => (await chrome.storage.local.get('sites')).sites);
  expect(sites['127.0.0.1']).toMatchObject({ actif: true, source: 'fichier' });

  // Le panneau montre la vraie source, et « L'IA écoute » repasse vraiment à l'IA, même avec un fichier chargé
  await panneau.bringToFront();
  await expect(panneau.locator('#source-fichier')).toBeChecked();
  await expect(panneau.locator('#bloc-ia')).toBeHidden();
  await panneau.click('label[for="source-ia"]');
  await expect(panneau.locator('#bloc-ia')).toBeVisible();
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).mode).toBe('gratuit');

  // L'interrupteur éteint tout
  await panneau.click('#interrupteur');
  await expect(panneau.locator('#interrupteur')).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => texteSousTitre(page)).toBeNull();
  await expect(panneau.locator('#statut')).toContainText('Éteint pour ce site');
  const apres = await fond.evaluate(async () => (await chrome.storage.local.get('sites')).sites);
  expect(apres['127.0.0.1']).toMatchObject({ actif: false, v: 2 });
});

test('Page aux règles d’écriture strictes, comme YouTube : le texte s’affiche quand même', async ({ page, fond }) => {
  await page.goto('/pages/video-tt.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  // Témoin : la page refuse bien innerHTML sans Trusted Types
  expect(await page.evaluate(() => { try { document.body.appendChild(document.createElement('div')).innerHTML = '<b>x</b>'; return 'accepté'; } catch (e) { return 'refusé'; } })).toBe('refusé');
  const onglet = await ongletDe(fond, '/pages/video-tt.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
});

test('Un fichier déposé sur la vidéo est pris tout de suite', async ({ page }) => {
  await page.goto('/pages/video.html?src=/medias/film.webm');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  await page.waitForTimeout(300);
  await page.evaluate((texte) => {
    const v = document.querySelector('video'), r = v.getBoundingClientRect();
    const dt = new DataTransfer();
    dt.items.add(new File([texte], 'film.srt', { type: 'application/x-subrip' }));
    const options = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    v.dispatchEvent(new DragEvent('dragover', options));
    v.dispatchEvent(new DragEvent('drop', options));
  }, SRT);
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
});

// Question du 2 déc. (capture : une vidéo qui a déjà ses sous-titres dans l'image, au bas) : réglage « Place », en haut.
test('Place « En haut » : les sous-titres passent en haut de la vidéo, au-dessus de ceux déjà dans l’image ; « En bas » les ramène', async ({ page, fond }) => {
  const { onglet } = await ouvrirAvecFichier(page, fond);
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toBe(REPLIQUE_2);
  // Où est le texte, en fraction de la hauteur de la vidéo (0 = en haut, 1 = en bas)
  const place = () => page.evaluate(() => {
    const v = document.querySelector('video').getBoundingClientRect();
    const b = document.querySelector('stp-sous-titres').shadowRoot.querySelector('.boite').getBoundingClientRect();
    return { haut: +((b.top - v.top) / v.height).toFixed(2), bas: +((b.bottom - v.top) / v.height).toFixed(2) };
  });
  const avant = await place();
  expect(avant.haut).toBeGreaterThan(0.6);   // témoin : en bas par défaut
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { position: 'haut' } });
  await expect.poll(async () => (await place()).bas, { timeout: 5_000 }).toBeLessThan(0.3);
  expect((await place()).haut).toBeGreaterThan(0.02);   // pas collé au bord
  expect(await texteSousTitre(page)).toBe(REPLIQUE_2);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { position: 'bas' } });
  await expect.poll(async () => (await place()).haut, { timeout: 5_000 }).toBeGreaterThan(0.6);
});
