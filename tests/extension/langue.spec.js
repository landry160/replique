// Vu le 30 nov. (épisode en VF, lecteur intégré d'un site de séries) : « Le film parle anglais », 37 extraits sur 37
// « entendus » en anglais, des sous-titres français à côté de ce qui est dit. Le générique, musical, avait été
// « entendu » en anglais ; Réplique avait retenu l'anglais (le titre du cadre, un nom de fichier, ne disait rien de la
// VF de l'onglet), puis l'imposait à Whisper, qui répondait donc toujours « anglais » : chaque réponse forcée comptait
// comme un vote. Forcé en anglais, Whisper traduisait la voix française, aussitôt retraduite en français.
import { test, expect, SERVEUR, DUREE, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

const API_INTRO_EN = SERVEUR + '/groq-intro-en/openai/v1';   // trois premiers extraits libres « entendus » en anglais
const PRECIS_FR = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'auto', langueSous: 'fr' };
const transcriptions = async () => (await journalApi()).filter((j) => j.type === 'transcription');
// Tout le son du film traité, plus rien chez Groq : l'état stable (pas un instant de passage)
const toutTraite = (fond, onglet, cadre, fin = DUREE) => expect.poll(async () => {
  const d = await envoyer(fond, onglet, { type: 'debogage' }, cadre);
  return !!d.pre && d.pre.enVol === 0 && d.pre.couverts.length > 0 && Math.max(...d.pre.couverts.map((c) => c[1])) > fin - 1.5;
}, { timeout: 130_000, intervals: [500] }).toBe(true);   // Réplique n'envoie que 18 extraits par minute (Groq gratuit : 20)

test('Épisode en VF dans un lecteur intégré, générique « entendu » en anglais : l’anglais n’est jamais imposé, le film reste en français', async ({ page, fond }) => {
  test.setTimeout(90_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: API_INTRO_EN });
  await page.goto('/pages/serie.html');
  await expect.poll(() => page.frames().some((f) => f.url().startsWith('http://localhost:4791/pages/hls.html'))).toBe(true);
  const cadre = page.frames().find((f) => f.url().startsWith('http://localhost:4791/pages/hls.html'));
  await cadre.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/serie.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toContainEqual(expect.stringContaining('localhost:4791/pages/hls.html'));
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS_FR }, 'localhost:4791/pages/hls.html');
  await cadre.evaluate(() => document.querySelector('video').play());
  await toutTraite(fond, onglet, 'localhost:4791/pages/hls.html');
  const t = await transcriptions();
  expect(t.slice(0, 2).map((j) => j.entendue)).toEqual(['english', 'english']);   // témoin : le générique « entendu » en anglais
  expect(t.filter((j) => j.langue === 'en')).toEqual([]);                        // jamais imposé
  const d = await envoyer(fond, onglet, { type: 'debogage' }, 'localhost:4791/pages/hls.html');
  expect(d.langueFilm).toBe('fr');
  expect((await envoyer(fond, onglet, { type: 'diagnostic' }, 'localhost:4791/pages/hls.html')).langueEntendue).toBe('fr');   // entendue, pas seulement devinée
  const apres = d.repliques.filter((c) => c.debut > 45);   // après les trois extraits d'intro « entendus » en anglais (0-42 s)
  expect(apres.length).toBeGreaterThan(0);
  expect(apres.filter((c) => c.texte.startsWith('['))).toEqual([]);   // la voix française n'est pas « traduite »
});

test('Langue mal retenue (aucun indice dans les titres) : l’écoute libre d’un extrait sur trois la corrige, et tout est refait', async ({ page, fond }) => {
  test.setTimeout(200_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: API_INTRO_EN });
  // Le film de test deux fois à la suite (hls-separe/long.m3u8) : assez d'extraits pour retenir, imposer, contrôler, corriger
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/long.m3u8&titre=Lecteur');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS_FR });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => { const d = await envoyer(fond, onglet, { type: 'debogage' }); return d.pre && d.pre.journal.langueCorrigee; }, { timeout: 45_000 }).toBe('en>fr');
  // Témoin : l'anglais avait bien été retenu, puis imposé, avant la correction ; et la correction est rapide : le
  // premier extrait imposé en français part dans les douze premiers (sans recompte à la contradiction : vers le quatorzième)
  const t = await transcriptions();
  expect(t.some((j) => j.langue === 'en')).toBe(true);
  const premierFr = t.findIndex((j) => j.langue === 'fr');
  expect(premierFr).toBeGreaterThan(-1);
  expect(premierFr).toBeLessThan(12);   // mesuré : 8 à 10 (sans le recompte, au moins trois extraits libres de plus)
  // Une fois tout traité : le français est retenu, et tout a été refait en français (aucune réplique « traduite »)
  await toutTraite(fond, onglet, undefined, 2 * DUREE);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect((await envoyer(fond, onglet, { type: 'diagnostic' })).langueEntendue).toBe('fr');
  expect(d.langueFilm).toBe('fr');
  expect(d.repliques.length).toBeGreaterThan(3);
  expect(d.repliques.filter((c) => c.texte.startsWith('['))).toEqual([]);
  // Le titre change sur la même vidéo (compteur de notifications) : ce n'est pas une autre vidéo, la langue reste
  await page.evaluate(() => { document.title = '(1) Lecteur'; });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).titreVu, { timeout: 6000 }).toBe('(1) Lecteur');   // témoin : vu
  expect((await envoyer(fond, onglet, { type: 'debogage' })).langueEntendue).toBe('fr');
});
