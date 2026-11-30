// Preuve n° 4 (30 nov.) : le lecteur du site de séries (diagnostic : « video/mp4;codecs="avc1.64001f" » et
// « audio/mp4;codecs="mp4a.40.2" », écrits comme Video.js) — le vrai Video.js 8 (VHS) lisant un flux .ts H.264 + AAC,
// qu'il convertit lui-même avant de le donner au navigateur. Dans le vrai Chrome (seul à lire H.264 et AAC), avec les
// fichiers de l'extension : le son chargé en avance se lit, se décode et tombe à l'heure exacte de chaque réplique.
// (Video.js ne charge que le premier morceau tant que la vidéo ne joue pas, avec ou sans Réplique : mesuré.)
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const { repliques } = JSON.parse(readFileSync(join(ici, '..', 'medias', 'repliques.json'), 'utf8'));

test('Video.js, flux .ts H.264 + AAC : le son chargé en avance se décode à l’heure exacte, avant qu’on l’entende', async ({ page }) => {
  await page.goto('/pages/preuve-vjs.html');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  await page.evaluate(() => document.querySelector('video').play());
  let avance = 0;
  await expect.poll(async () => {
    const t = await page.evaluate(() => document.querySelector('video').currentTime);
    const p = await page.evaluate(() => window.__analyser());
    const fin = p.suites.length ? p.suites[p.suites.length - 1][1] : 0;
    avance = Math.max(avance, fin - t);
    return fin;
  }, { timeout: 40_000, intervals: [500] }).toBeGreaterThan(25);
  const p = await page.evaluate(() => window.__analyser());
  const ajouts = await page.evaluate(() => window.__ajouts);
  const lecteur = await page.evaluate(() => ({ erreurs: window.__lecteur.erreurs, temps: document.querySelector('video').currentTime }));
  console.log('Envois de son par Video.js :', JSON.stringify(ajouts.slice(0, 5)));
  console.log('Heure lue / retenue / place (s) :', JSON.stringify(p.mesures.slice(0, 6)));
  console.log('Son prêt :', JSON.stringify(p.suites), '| codecs :', p.codecs.join(', '), '| lecture à', lecteur.temps, 's');
  expect(lecteur.erreurs).toEqual([]);
  expect(p.erreurs).toEqual([]);
  expect(p.codecs).toContain('mp4a.40.2');
  console.log('Avance du son décodé sur la lecture : ' + avance.toFixed(1) + ' s');
  expect(avance).toBeGreaterThan(8);   // décodé bien avant qu'on l'entende
  // Chaque morceau est retenu à la place où le navigateur l'a rangé
  const places = p.mesures.filter((x) => x.place !== null);
  expect(places.length).toBeGreaterThan(3);
  for (const x of places) expect(Math.abs(x.retenue - x.place)).toBeLessThan(0.1);
  // Et le son décodé tombe sur l'heure réelle de chaque réplique
  const ecarts = repliques.filter((r) => r.debut < 24).map((r) => {
    const d = p.debutsDetectes.reduce((m, x) => (Math.abs(x - r.debut) < Math.abs(m - r.debut) ? x : m), Infinity);
    return +(d - r.debut).toFixed(3);
  });
  console.log('Écart entre le son décodé et l’heure réelle de chaque réplique (s) :', ecarts.join(' '));
  for (const e of ecarts) expect(Math.abs(e)).toBeLessThan(0.1);
});

// Le lecteur du site colle l'en-tête devant CHAQUE morceau : c'est ce que fait Video.js quand le flux a une rupture
// avant chaque morceau (mesuré ici). Et on saute en avant (comme passer le générique) : le son de la nouvelle
// position doit tomber sur ses répliques, là où le lecteur les fait entendre (défaut du décodeur trouvé le 30 nov. :
// sortie datée à la suite de l'ancienne).
test('Video.js, flux .ts à ruptures (en-tête collé devant chaque morceau) puis saut en avant : le son tombe sur ses répliques', async ({ page }) => {
  await page.goto('/pages/preuve-vjs.html?flux=/medias/hls-ts-ruptures/index.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  await page.evaluate(() => document.querySelector('video').play());
  await page.waitForFunction(() => document.querySelector('video').currentTime > 2, null, { timeout: 20_000 });
  await page.evaluate(() => { document.querySelector('video').currentTime = 50; });
  await expect.poll(async () => {
    const p = await page.evaluate(() => window.__analyser());
    return p.suites.some((s) => s[0] <= 52 && s[1] >= 62);
  }, { timeout: 40_000, intervals: [500] }).toBe(true);
  const p = await page.evaluate(() => window.__analyser());
  const ajouts = await page.evaluate(() => window.__ajouts);
  console.log('Formes des envois de son :', [...new Set(ajouts.map((a) => a.boites))].join(' | '), '| décalages :', ajouts.slice(0, 4).map((a) => a.decalage).join(' '));
  console.log('Son prêt :', JSON.stringify(p.suites));
  expect(p.erreurs).toEqual([]);
  expect(ajouts.every((a) => a.boites.startsWith('ftyp+moov+moof'))).toBe(true);   // témoin : en-tête collé partout
  // Video.js range chaque morceau à la suite du précédent (5,93 s plus loin, pas 6 : mesuré) ; on entend donc la
  // réplique là où le morceau a été rangé. Référence : l'heure de la réplique dans son morceau (morceaux de 6 s), plus
  // la place que le lecteur a donnée à ce morceau. Et chaque morceau est retenu à cette place.
  for (const x of p.mesures.filter((m) => m.place !== null)) expect(Math.abs(x.retenue - x.place)).toBeLessThan(0.1);
  const placeDuMorceau = (n) => p.mesures.filter((m) => m.place !== null).reduce((b, m) => (Math.abs(m.place - 6 * n) < Math.abs(b - 6 * n) ? m.place : b), Infinity);
  const ecarts = repliques.filter((r) => r.debut > 51 && r.debut < 62).map((r) => {
    const n = Math.floor(r.debut / 6), attendu = r.debut - 6 * n + placeDuMorceau(n);
    const d = p.debutsDetectes.reduce((m, x) => (Math.abs(x - attendu) < Math.abs(m - attendu) ? x : m), Infinity);
    return +(d - attendu).toFixed(3);
  });
  console.log('Après le saut, écart entre le son décodé et chaque réplique (s) :', ecarts.join(' '));
  expect(ecarts.length).toBeGreaterThanOrEqual(3);
  for (const e of ecarts) expect(Math.abs(e)).toBeLessThan(0.15);   // (le premier morceau après le saut : 0,08 mesuré)
});
