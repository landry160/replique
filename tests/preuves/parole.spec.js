// Preuve n° 1 : la reconnaissance vocale gratuite de Chrome accepte le son d'une vidéo (et pas seulement le micro).
import { test, expect } from '@playwright/test';

const MOTS = ['subtitles', 'anywhere', 'file', 'tonight', 'movie', 'popcorn', 'drinks', 'voice'];

async function ecouter(page, url, secondes) {
  await page.goto(url);
  await page.click('#go');
  const limite = Date.now() + secondes * 1000;
  while (Date.now() < limite) {
    const p = await page.evaluate(() => window.__preuve);
    if (p.erreur && p.erreur !== 'no-speech') break;
    if (p.finals.length >= 6) break;
    await page.waitForTimeout(1000);
  }
  return page.evaluate(() => window.__preuve);
}

test('Chrome écrit ce que dit la vidéo, à partir de son son', async ({ page }) => {
  const p = await ecouter(page, '/pages/preuve-parole.html', 40);
  console.log('Reconnaissance sur l’ordinateur (processLocally) :', JSON.stringify(p.disponibleLocal));
  console.log('Traduction intégrée en → fr :', JSON.stringify(p.traduction));
  console.log('Événements :', p.evenements.join(' | '));
  const texte = p.finals.map(f => f.texte).join(' ').toLowerCase();
  const trouves = MOTS.filter(m => texte.includes(m));
  console.log(`Mots reconnus : ${trouves.length}/${MOTS.length} (${trouves.join(', ')})`);
  expect(p.erreur, 'erreur de reconnaissance').toBeNull();
  expect(trouves.length).toBeGreaterThanOrEqual(4);
});

test('Ça marche encore quand la vidéo est en sourdine', async ({ page }) => {
  const p = await ecouter(page, '/pages/preuve-parole.html?muet=1', 30);
  console.log('Sourdine — événements :', p.evenements.join(' | '));
  const texte = p.finals.map(f => f.texte).join(' ').toLowerCase();
  const trouves = MOTS.filter(m => texte.includes(m));
  console.log(`Sourdine — mots reconnus : ${trouves.length}/${MOTS.length}`);
  expect(p.erreur, 'erreur de reconnaissance').toBeNull();
  expect(trouves.length).toBeGreaterThanOrEqual(3);
});
