// Vu le 30 nov. (lecteur intégré d'un site de séries, mode précis allumé en cours d'épisode) : « Pré-écoute impossible
// avec ce lecteur (format du lecteur non pris en charge) : l'IA écoute en direct. » Le format était bon : image et son
// arrivent mélangés, et Réplique ne garde rien de ce mélange avant d'être allumée (trop lourd). Le lecteur avait déjà
// chargé la suite ; plus rien n'arrivait pendant 8 s, et la pré-écoute était abandonnée pour tout l'épisode.
// Maintenant : son lisible = on attend la suite du lecteur, l'écoute en direct couvre l'attente.
import { test, expect, FAUSSE_API, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };

async function lancerPuisAllumer(page, fond, adresse, avance) {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto(adresse);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await page.evaluate(() => document.querySelector('video').play());
  // Le lecteur a chargé son avance avant qu'on allume (vidéo muette : Réplique ne part pas toute seule). « tout » :
  // jusqu'à la fin du film, pour qu'il n'arrive plus rien ensuite (vu le 30 nov. : sous la charge de la suite complète,
  // « 60 s d'avance » laissait encore des morceaux à venir, et la situation visée n'était pas réunie)
  await page.waitForFunction((a) => {
    const v = document.querySelector('video');
    if (!v.buffered.length) return false;
    const fin = v.buffered.end(v.buffered.length - 1);
    return a === 'tout' ? isFinite(v.duration) && fin >= v.duration - 0.5 : fin - v.currentTime >= a;
  }, avance, { timeout: 30_000 });
  expect((await envoyer(fond, onglet, { type: 'etat?' })).mode).toBe('arret');   // témoin : pas encore allumée
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  return onglet;
}

test('Allumée après que le lecteur a tout chargé (image et son mélangés) : pas d’abandon, l’écoute en direct en attendant la suite', async ({ page, fond }) => {
  test.setTimeout(60_000);
  const onglet = await lancerPuisAllumer(page, fond, '/pages/hls.html?flux=/medias/hls-opus/master.m3u8', 'tout');
  const messages = new Set();
  const fin = Date.now() + 13_000;   // au-delà des 8 s qui faisaient abandonner
  while (Date.now() < fin) {
    messages.add((await envoyer(fond, onglet, { type: 'etat?' })).message);
    await page.waitForTimeout(500);
  }
  const e = await envoyer(fond, onglet, { type: 'etat?' }), d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.pre && d.pre.fiches.map((f) => f.etat)).toEqual(['ok']);   // témoin : son lisible, mais rien de nouveau
  expect(d.pre.pcmRecu).toBe(false);
  expect(e.mode).toBe('precis');
  expect([...messages].filter((m) => /format|impossible/i.test(m))).toEqual([]);
  expect(messages).toContain('En attendant la suite du lecteur, l’IA écoute en direct.');
  expect(d.secours).toBe(true);
});

test('Allumée en cours de lecture, image et son mélangés : la pré-écoute prend la suite que le lecteur charge', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await lancerPuisAllumer(page, fond, '/pages/hls.html?flux=/medias/hls-opus/master.m3u8&tampon=12', 10);
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).repliques.length, { timeout: 45_000, intervals: [500] }).toBeGreaterThan(0);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.pre.pcmRecu).toBe(true);
  expect(d.mode).toBe('precis');
  expect((await journalApi()).filter((j) => j.type === 'transcription').length).toBeGreaterThan(0);
});

// Vu le 30 nov. (diagnostic de la 0.7.5, même lecteur) : son à part, 8 morceaux reçus, aucun son décodé, aucune erreur.
// Ce lecteur colle l'en-tête devant chaque morceau de son : Réplique prenait chaque envoi pour un simple en-tête
// (décodeur refait, son jeté), et le script de la page oubliait, à chaque en-tête, le son gardé avant l'activation.
async function ouvrirColle(page, fond, charge) {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/colle.html');
  await page.waitForFunction((c) => document.querySelector('video').readyState >= 1 && window.__lecteur.sonCharge >= c, charge, { timeout: 20_000 });
  expect(await page.evaluate(() => window.__lecteur.erreurs)).toEqual([]);
  const onglet = await ongletDe(fond, '/pages/colle.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}

test('En-tête collé devant chaque morceau de son : la pré-écoute lit le son (allumée avant la lecture)', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrirColle(page, fond, 8);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).repliques.length, { timeout: 45_000, intervals: [500] }).toBeGreaterThan(0);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.pre.pcmRecu).toBe(true);
  expect(d.pre.fiches.find((f) => /audio/.test(f.mime)).etat).toBe('ok');
});

test('En-tête collé devant chaque morceau : le son chargé avant l’activation est gardé, pas seulement le dernier morceau', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrirColle(page, fond, 12);   // 3 morceaux de 4 s chargés avant qu'on allume
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  // Sans lire la vidéo : seul le son gardé avant l'activation peut être couvert, du début du film
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    return d.pre && d.pre.couverts.length ? Math.min(...d.pre.couverts.map((c) => c[0])) : null;
  }, { timeout: 30_000, intervals: [500] }).toBeLessThan(1);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(Math.max(...d.pre.couverts.map((c) => c[1]))).toBeGreaterThan(8);
});
