// Vu le 30 nov. (lecteur intégré d'un site de séries, mode précis allumé en cours d'épisode) : « Pré-écoute impossible
// avec ce lecteur (format du lecteur non pris en charge) : l'IA écoute en direct. » Le format était bon : image et son
// arrivent mélangés, et Réplique ne garde rien de ce mélange avant d'être allumée (trop lourd). Le lecteur avait déjà
// chargé la suite ; plus rien n'arrivait pendant 8 s, et la pré-écoute était abandonnée pour tout l'épisode.
// Maintenant : son lisible = on attend la suite du lecteur, l'écoute en direct couvre l'attente.
import { test, expect, FAUSSE_API, REPLIQUES, ongletDe, envoyer, adressesDesCadres, reglerStockage, journalApi } from './fixture.js';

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
  // Avec une clé Groq, ce relais passe par Whisper (demande du 30 nov.) : il a déjà envoyé le son joué
  expect(d.direct).not.toBeNull();
  expect(d.direct.journal.extraits).toBeGreaterThan(0);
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
  // Sans lire la vidéo : seul le son gardé avant l'activation peut être couvert, du début du film… jusqu'au-delà de 8 s.
  // Les deux lus ensemble, à la fin : vu le 7 déc. (bouclier), lire la fin au premier extrait couvert la ratait parfois
  // (le dernier morceau, encore en cours de rangement à l'activation, part une fois rangé : son extrait arrive après)
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    if (!d.pre || !d.pre.couverts.length) return null;
    return { debut: Math.min(...d.pre.couverts.map((c) => c[0])) < 1, auDela8: Math.max(...d.pre.couverts.map((c) => c[1])) > 8 };
  }, { timeout: 30_000, intervals: [500] }).toEqual({ debut: true, auDela8: true });
});

// Diagnostic de la 0.7.6 (même lecteur) : son décodé, mais aucun extrait envoyé (« morceaux: 0 ») : son mal daté.
// En mode « sequence » (morceaux datés de zéro, rangés à la suite), l'heure lue avait un morceau de retard (mesuré :
// 4 s). Réplique retient la place où le navigateur range chaque morceau. (L'alignement par réplique la plus proche ne
// voyait pas ce décalage : un morceau de retard retombait sur une autre réplique.)
test('Lecteur en mode « sequence », morceaux datés de zéro : chaque sous-titre tombe avec la voix', async ({ page, fond }) => {
  test.setTimeout(90_000);
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/colle.html?sequence=1&avance=30');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1 && window.__lecteur.sonCharge >= 24, null, { timeout: 20_000 });
  expect(await page.evaluate(() => window.__lecteur.erreurs)).toEqual([]);
  const onglet = await ongletDe(fond, '/pages/colle.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).repliques.filter((c) => c.debut < 22).length, { timeout: 45_000, intervals: [500] })
    .toBeGreaterThanOrEqual(REPLIQUES.filter((r) => r.debut < 20).length);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  // Pour le diagnostic : l'heure lue dans le dernier morceau, sa place rangée par le navigateur, l'heure de la vidéo
  const dm = d.pre.journal.dernierMorceau;
  expect(dm).toEqual({ lue: expect.any(Number), heure: expect.any(Number), place: expect.any(Number), video: expect.any(Number) });
  expect(Math.abs(dm.lue - dm.place)).toBeGreaterThan(3);      // témoin : l'heure écrite dans le morceau est fausse…
  expect(Math.abs(dm.heure - dm.place)).toBeLessThan(0.05);    // …la place réelle est retenue
  for (const r of REPLIQUES.filter((x) => x.debut < 20)) {
    const c = d.repliques.reduce((m, x) => (Math.abs(x.debut - r.debut) < Math.abs(m.debut - r.debut) ? x : m), { debut: Infinity });
    expect(Math.abs(c.debut - r.debut), 'réplique à ' + r.debut + ' s').toBeLessThanOrEqual(0.3);
  }
});

// Vu le 4 déc., en cherchant pourquoi « En-tête collé » (videojs.spec) échouait parfois sous charge : Réplique allumée
// PENDANT que le navigateur range un morceau de son. Le script de la page envoyait ce morceau tout de suite, avant de
// savoir où le navigateur l'avait rangé, et sa place ne suivait jamais. Avec un lecteur dont les heures écrites ne disent
// pas la place (mode « sequence », morceaux datés de zéro, ruptures), son son et ses sous-titres tombaient ailleurs.
// Ici, la page fait elle-même, au milieu du rangement, ce que fait l'extension en s'allumant (même message, envoyé
// d'un coup) : l'ordre des événements est certain, sans dépendre de la charge.
test('Réplique allumée pendant que le navigateur range un morceau de son : le morceau part avec la place où il a été rangé', async ({ page }) => {
  await page.goto('/pages/unites.html');
  const r = await page.evaluate(async () => {
    const lire = (u) => fetch(u).then((x) => x.arrayBuffer());
    const [init, seg] = await Promise.all([lire('/medias/hls-separe/audio/init.mp4'), lire('/medias/hls-separe/audio/seg002.m4s')]);
    const v = document.createElement('video');
    document.body.append(v);
    const ms = new MediaSource();
    v.src = URL.createObjectURL(ms);
    await new Promise((ok) => ms.addEventListener('sourceopen', ok, { once: true }));
    const sb = ms.addSourceBuffer('audio/mp4; codecs="opus"');
    const range = () => new Promise((ok) => sb.addEventListener('updateend', ok, { once: true }));
    sb.mode = 'sequence';   // le navigateur range à la suite : l'heure écrite dans le morceau (8 s) ne dit pas sa place (0 s)
    sb.appendBuffer(init);
    await range();
    sb.appendBuffer(seg);   // le morceau part au navigateur…
    // … et Réplique s'allume pendant qu'il le range : la poignée de main du script de l'extension, d'un coup
    const recus = [], canal = new MessageChannel();
    canal.port1.onmessage = (e) => recus.push(e.data);
    window.dispatchEvent(new MessageEvent('message', { data: { __soustitres: 'port' }, source: window, ports: [canal.port2] }));
    const pendant = sb.updating;   // témoin : le rangement n'était pas fini
    await range();
    await new Promise((ok) => setTimeout(ok, 300));
    const b = sb.buffered;
    return { pendant, bonjour: recus.some((m) => m.kind === 'hello'), rangee: b.length ? [b.start(0), b.end(b.length - 1)] : null,
      morceaux: recus.filter((m) => m.kind === 'data' && !m.init).map((m) => m.place || null) };
  });
  expect(r.pendant).toBe(true);
  expect(r.bonjour).toBe(true);   // témoin : la poignée de main a bien été prise
  expect(r.rangee[0]).toBeLessThan(0.1);   // témoin : rangé au début, pas à l'heure écrite (8 s)
  expect(r.morceaux).toHaveLength(1);
  expect(r.morceaux[0]).not.toBeNull();
  expect(r.morceaux[0].debut).toBeCloseTo(r.rangee[0], 2);
  expect(r.morceaux[0].fin).toBeCloseTo(r.rangee[1], 2);
});
