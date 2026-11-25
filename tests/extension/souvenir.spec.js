// Demande du 25 nov. : « se souvenir de chaque film » (accord donné : gardé dans le navigateur, sur l'ordinateur
// seulement, avec « Oublier ce film »). En revenant sur un film, son fichier et son décalage reviennent tout seuls.
import { test, expect, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, reglerStockage, texteSousTitre, allerA, srtMalCale, texteDuFichier } from './fixture.js';

const TITRE = 'Mon Film (2019) - Regarder en VF | Lecteur';
const CLE = 'film:mon film|2019||fr';
const SRT = srtMalCale(1, -2.4);

// Le lecteur façon YouTube (son déjà chargé), avec le titre d'un film
async function ouvrir(page, fond) {
  await page.goto('/pages/webm.html');
  await page.waitForFunction(() => window.__lecteur && window.__lecteur.fini && document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  await page.evaluate((t) => { document.title = t; }, TITRE);
  const onglet = await ongletDe(fond, '/pages/webm.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
const films = (fond) => fond.evaluate(async () => (await chrome.storage.local.get('films')).films || {});
const etat = (fond, onglet) => envoyer(fond, onglet, { type: 'etat?' });

test('Se souvenir : un fichier déposé et recalé revient tout seul, au bon décalage ; « Oublier ce film » l’efface', async ({ page, fond, context }) => {
  await reglerStockage(fond, { defauts: { langueSous: 'fr' } });
  let onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'en-retard.srt', texte: SRT });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).recalage.etat, { timeout: 20_000 }).toBe('cale');
  // Retenu pour ce film : son titre, l'année, la langue des sous-titres ; le fichier et le décalage trouvé par la voix
  await expect.poll(async () => { const f = (await films(fond))[CLE]; return f ? f.nom + ' · ' + f.decalage.toFixed(1) + ' · ' + f.manuel : null; }).toBe('en-retard.srt · -2.4 · false');
  expect((await films(fond))[CLE].texte).toBe(SRT);

  // On revient sur le film (la page est rechargée) : rien à déposer, rien à recaler
  onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier && e.fichier.souvenir ? e.message : null; }).toBe('Retrouvé : en-retard.srt (décalage −2,4 s)');
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.05);
  // Et le bon texte au bon moment (le fichier brut, lui, montrerait autre chose)
  const c = REPLIQUES_SRT[6], t = c.debut + 0.3;
  expect(texteDuFichier(SRT, t)).not.toBe(c.texte);
  await allerA(page, t);
  await expect.poll(() => texteSousTitre(page)).toBe(c.texte);

  // « Oublier ce film », dans le panneau
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#oublier-film')).toBeVisible();
  await expect(panneau.locator('#note-os')).toHaveText(/^Retrouvé \(déjà vu\) : en-retard\.srt · /);
  await panneau.click('#oublier-film');
  await expect.poll(async () => Object.keys(await films(fond))).toEqual([]);
  await expect.poll(async () => (await etat(fond, onglet)).fichier).toBe(null);
  await expect(panneau.locator('#oublier-film')).toBeHidden();
});

test('Se souvenir : un décalage réglé à la main est gardé tel quel, sans recalage par-dessus', async ({ page, fond }) => {
  await reglerStockage(fond, { defauts: { langueSous: 'fr' } });
  let onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'en-retard.srt', texte: SRT });
  // D'abord retenu tel que déposé (sinon ce premier enregistrement, retardé, emporterait le réglage et cacherait un oubli)
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier && e.fichier.memorise; }).toBe(true);
  await envoyer(fond, onglet, { type: 'decalage', valeur: 1.5 });   // la personne a tranché
  await expect.poll(async () => { const f = (await films(fond))[CLE]; return f ? [f.decalage, f.manuel] : null; }).toEqual([1.5, true]);
  onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier && e.fichier.souvenir ? e.fichier.recalage : null; }).toBe('manuel');
  // Témoin : le même fichier, laissé au recalage (test précédent), part à −2,4 s ; ici il reste où la personne l'a mis
  expect((await envoyer(fond, onglet, { type: 'debogage' })).decalage).toBe(1.5);
});

test('Se souvenir : 40 films au plus, le plus ancien s’oublie d’abord', async ({ page, fond }) => {
  const anciens = {};
  for (let i = 0; i < 40; i++) anciens['film:ancien ' + i + '|||fr'] = { nom: 'ancien-' + i + '.srt', texte: '1\n00:00:01,000 --> 00:00:02,000\nx\n', decalage: 0, echelle: 1, manuel: false, origine: 'depose', vu: 1000 + i };
  await reglerStockage(fond, { defauts: { langueSous: 'fr' }, films: anciens });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'en-retard.srt', texte: SRT });
  await expect.poll(async () => Object.keys(await films(fond)).includes(CLE)).toBe(true);
  const f = await films(fond);
  expect(Object.keys(f)).toHaveLength(40);
  expect(f['film:ancien 0|||fr']).toBeUndefined();   // le plus ancien
  expect(f['film:ancien 1|||fr']).toBeDefined();
});

test('Se souvenir : film retrouvé, sous-titres passés en anglais : le fichier français est laissé de côté', async ({ page, fond }) => {
  await reglerStockage(fond, { defauts: { langueSous: 'fr' } });
  let onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'fichier', nom: 'en-retard.srt', texte: SRT });
  await expect.poll(async () => !!(await films(fond))[CLE]).toBe(true);
  onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier && e.fichier.souvenir ? e.fichier.nom : null; }).toBe('en-retard.srt');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, langueSous: 'en' } });
  await expect.poll(async () => (await etat(fond, onglet)).fichier).toBe(null);   // rien de retenu en anglais pour ce film
  expect(Object.keys(await films(fond))).toEqual([CLE]);                           // le français reste retenu
});
