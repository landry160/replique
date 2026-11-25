// Preuve n° 2 : dans le vrai Chrome, le son AAC (le plus courant sur les sites) chargé en avance par un lecteur
// de streaming se lit et se décode AVANT qu'on l'entende, avec l'heure exacte de chaque réplique.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const { repliques } = JSON.parse(readFileSync(join(ici, '..', 'medias', 'repliques.json'), 'utf8'));

test('Le son AAC chargé en avance est décodé, à l’heure exacte, avant la lecture', async ({ page }) => {
  await page.goto('/pages/preuve-pre-ecoute.html?flux=/medias/hls-aac/master.m3u8');
  // La vidéo n'est PAS lancée : tout ce qui suit vient du son que le lecteur a chargé en avance.
  await expect.poll(async () => {
    const p = await page.evaluate(() => window.__analyser());
    return p.suites.length ? p.suites[p.suites.length - 1][1] : 0;
  }, { timeout: 30_000 }).toBeGreaterThan(25);
  const p = await page.evaluate(() => window.__analyser());
  const temps = await page.evaluate(() => document.getElementById('v').currentTime);
  console.log('Codecs :', p.codecs.join(', '), '| échantillons :', p.echantillons, '| son prêt :', JSON.stringify(p.suites), '| lecture à', temps, 's');
  expect(p.erreurs).toEqual([]);
  expect(p.codecs).toContain('mp4a.40.2');
  expect(temps).toBeLessThan(0.5);
  const ecarts = [];
  for (const r of repliques.filter((r) => r.debut < 24)) {
    const d = p.debutsDetectes.reduce((m, x) => (Math.abs(x - r.debut) < Math.abs(m - r.debut) ? x : m), Infinity);
    ecarts.push(+(d - r.debut).toFixed(3));
  }
  console.log('Écart entre le son décodé et l’heure réelle de chaque réplique (s) :', ecarts.join(' '));
  for (const e of ecarts) expect(Math.abs(e)).toBeLessThan(0.1);
});
