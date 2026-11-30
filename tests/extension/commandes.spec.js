// Vu le 30 nov. (site de séries) : le texte se posait sur la barre de lecture du lecteur. Réplique montait le texte de
// 15 % de la hauteur quand les commandes étaient « probablement » visibles ; celles de ce lecteur en font 22 %.
// Maintenant les commandes affichées sont mesurées, et le texte se pose juste au-dessus.
import { test, expect, SRT, ongletDe, envoyer, adressesDesCadres, texteSousTitre, allerA } from './fixture.js';

const place = (page) => page.evaluate(() => {
  const v = document.querySelector('video').getBoundingClientRect(), c = document.getElementById('commandes').getBoundingClientRect();
  const b = document.querySelector('stp-sous-titres').shadowRoot.querySelector('.boite').getBoundingClientRect();
  return { texteBas: Math.round(b.bottom), commandesHaut: Math.round(c.top), videoBas: Math.round(v.bottom), hauteur: Math.round(v.height) };
});

test('Commandes du lecteur affichées (22 % de la hauteur) : le texte se pose au-dessus ; effacées : il redescend', async ({ page, fond }) => {
  await page.goto('/pages/commandes.html');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
  const onglet = await ongletDe(fond, '/pages/commandes.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'film.srt', texte: SRT });
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).not.toBe('');
  // En pause, commandes affichées : le texte finit au-dessus de la barre de lecture
  await expect.poll(async () => { const p = await place(page); return p.texteBas <= p.commandesHaut - 2; }).toBe(true);
  const p1 = await place(page);
  expect(p1.videoBas - p1.commandesHaut).toBeGreaterThan(0.15 * p1.hauteur);   // témoin : plus hautes que les 15 % d'avant
  // Commandes effacées, lecture, souris hors de la vidéo : le texte redescend en bas de l'image
  await page.mouse.move(5, 650);
  await page.evaluate(() => { window.cacher(); document.querySelector('video').play(); });
  await expect.poll(async () => { const p = await place(page); return (p.videoBas - p.texteBas) / p.hauteur; }, { timeout: 6000 }).toBeLessThan(0.1);
  // Elles reviennent : le texte remonte au-dessus
  await page.evaluate(() => window.montrer());
  await expect.poll(async () => { const p = await place(page); return p.texteBas <= p.commandesHaut - 2; }).toBe(true);
});
