// Preuve n° 5 (30 nov.) : un film « MULTI » (VF + VO dans le même fichier) donné tel quel à Chrome. Chrome joue la
// PREMIÈRE piste de son, qu'elle soit marquée « par défaut » ou non (Chrome 158 n'a pas de choix de piste pour les
// pages : pas d'audioTracks), et Réplique décode la même. Mesuré en écoutant ce que Chrome joue (une tonalité continue
// ou une voix avec ses silences). Écartait une cause du « Réplique entend de l'anglais, on entend la VF » du 30 nov.
import { test, expect } from '@playwright/test';

async function ecouter(page, fichier) {
  await page.goto('/pages/preuve-pistes.html?fichier=' + fichier);
  await page.click('#go');   // sans un vrai clic, Chrome laisse le traitement du son en pause
  await expect.poll(() => page.evaluate(() => window.__resultat.trames), { timeout: 20_000 }).toBeGreaterThan(150);
  return page.evaluate(() => window.__resultat);
}
const joue = (r) => (r.ton > r.trames * 0.8 ? 'tonalité' : r.silences > r.trames * 0.1 ? 'voix' : 'autre');

test('Deux pistes de son dans le même fichier : Chrome joue la première, et Réplique décode la même', async ({ page }) => {
  const seule = await ecouter(page, 'voix-seule.mp4');
  expect(joue(seule)).toBe('voix');   // témoin : la mesure reconnaît une voix
  const a = await ecouter(page, 'ton-puis-voix.mp4');
  expect(a.erreurs).toEqual([]);
  expect(a.pistes.map((p) => p.langue + (p.active ? '*' : ''))).toEqual(['eng', 'fre*']);
  expect([joue(a), a.piste]).toEqual(['tonalité', 1]);   // la première (la tonalité), même si la seconde est « par défaut »
  const b = await ecouter(page, 'voix-puis-ton.mp4');
  expect([joue(b), b.piste]).toEqual(['voix', 1]);
});
