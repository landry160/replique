// Demande du 30 nov. : « un secours aussi bon que le mode précis ». Quand Réplique ne peut pas préparer les sous-titres
// d'avance, le relais passe par Whisper (le son que joue la vidéo, découpé aux pauses de la voix) : quelques secondes de
// retard, mais des phrases justes et ponctuées. Ici : une vidéo simple (pas de lecteur à lire d'avance). La fausse API
// de Groq repère les moments de parole de chaque morceau reçu et répond « Réplique entendue N. ».
import { test, expect, FAUSSE_API, SERVEUR, ongletDe, envoyer, adressesDesCadres, reglerStockage, texteSousTitre, journalApi } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };
const MESSAGE_DIRECT = 'L’IA écoute en direct : les sous-titres suivent la voix de quelques secondes.';

async function ouvrir(page, fond, adresse, api = FAUSSE_API) {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: api });
  await page.goto(adresse);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/video.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
const direct = async (fond, onglet) => (await envoyer(fond, onglet, { type: 'debogage' })).direct;

test('Vidéo qu’on ne peut pas lire d’avance, mode précis : Whisper écoute en direct, phrases ponctuées, dans l’ordre, quelques secondes après la voix', async ({ page, fond }) => {
  test.setTimeout(120_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1');
  const etat = await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  expect(etat.mode).toBe('precis');
  expect(etat.message).toBe(MESSAGE_DIRECT);
  await page.evaluate(() => document.querySelector('video').play());
  // À l'écran : la réplique de Whisper (pas un texte du navigateur), pendant la lecture
  await expect.poll(() => texteSousTitre(page), { timeout: 30_000, intervals: [200] }).toMatch(/^Réplique entendue \d+\.$/);
  await expect.poll(async () => { const x = await direct(fond, onglet); return x ? x.journal.affichees : 0; }, { timeout: 60_000, intervals: [500] }).toBeGreaterThanOrEqual(6);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.mode).toBe('precis');
  expect(d.pre).toBeNull();      // pas de pré-écoute ici : le relais tient sa place
  expect(d.repliques).toEqual([]);
  const j = d.direct.journal;
  expect(j.erreurs).toBe(0);
  // Quelques secondes de retard : la première réplique d'un morceau paraît après avoir été dite, jamais 10 s plus tard
  expect(j.retard).toBeGreaterThan(0);
  expect(j.retard).toBeLessThan(10);
  // Ce que Groq a reçu : des morceaux de 1,5 à 8 s coupés aux pauses (jamais une phrase coupée en deux : chaque
  // morceau contient des répliques entières), dans la langue du film, à un rythme sous la limite gratuite
  const extraits = (await journalApi()).filter((x) => x.type === 'transcription');
  console.log('Morceaux envoyés :', extraits.map((x) => x.duree + ' s').join(', '), '· retard', j.retard, 's');
  expect(extraits.length).toBeGreaterThanOrEqual(3);
  for (const x of extraits) {
    expect(x.duree).toBeGreaterThanOrEqual(1.4);
    expect(x.duree).toBeLessThanOrEqual(8.05);
    expect(x.langue).toBe('en');
  }
  const minutes = d.temps / 60;
  expect(extraits.length).toBeLessThanOrEqual(Math.ceil(minutes * 18) + 1);
  // Coupés dans les silences : aucun morceau ne finit au milieu d'un mot (le suivant peut commencer pile sur un mot :
  // rien n'en est coupé ; vu dans Firefox, le silence du début coupé juste avant la première réplique)
  expect(extraits.filter((x) => x.finParle)).toEqual([]);
  // Les répliques affichées se suivent dans l'ordre où elles ont été dites
  const l = d.direct.repliques.filter((c) => !c.musique);
  for (let i = 1; i < l.length; i++) expect(l[i].debut).toBeGreaterThanOrEqual(l[i - 1].debut);
});

test('Écoute directe en vitesse 2× : des morceaux entiers (pas des miettes), chaque réplique affichée le temps qu’elle est dite', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => { const v = document.querySelector('video'); v.playbackRate = 2; return v.play(); });
  await expect.poll(async () => { const x = await direct(fond, onglet); return x ? x.journal.affichees : 0; }, { timeout: 40_000, intervals: [500] }).toBeGreaterThanOrEqual(4);
  const extraits = (await journalApi()).filter((x) => x.type === 'transcription');
  console.log('Morceaux envoyés à 2× :', extraits.map((x) => x.duree + ' s').join(', '));
  for (const x of extraits) expect(x.duree).toBeGreaterThanOrEqual(1.4);
  // Une réplique d'environ 2 à 3 s dans le film est dite en 1 à 1,5 s à 2× : affichée sur 2 à 3 s de vidéo
  const l = (await direct(fond, onglet)).repliques.filter((c) => !c.musique);
  const durees = l.map((c) => +(c.fin - c.debut).toFixed(2));
  console.log('Durées affichées (heure de la vidéo) :', durees.join(' '));
  expect(Math.max(...durees)).toBeGreaterThan(1.8);
});

test('Écoute directe : un saut dans la vidéo efface ce qui était en route ; les répliques reprennent après le saut', async ({ page, fond }) => {
  test.setTimeout(120_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => { const x = await direct(fond, onglet); return x ? x.journal.affichees : 0; }, { timeout: 40_000, intervals: [500] }).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => { document.querySelector('video').currentTime = 60; });
  await expect.poll(async () => (await direct(fond, onglet)).repliques.every((c) => c.debut >= 59.9), { timeout: 5_000, intervals: [100] }).toBe(true);
  // Ce qui s'affiche ensuite vient d'après le saut
  await expect.poll(async () => (await direct(fond, onglet)).repliques.filter((c) => !c.musique).length, { timeout: 40_000, intervals: [500] }).toBeGreaterThan(0);
  const apres = await direct(fond, onglet);
  expect(apres.repliques.every((c) => c.debut >= 60)).toBe(true);
});

test('Écoute directe : limite du jour de Groq : une seule demande refusée, puis le navigateur prend le relais, et Réplique dit quand Whisper revient', async ({ page, fond }) => {
  test.setTimeout(90_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1', SERVEUR + '/groq-limite/openai/v1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'etat?' })).message, { timeout: 30_000, intervals: [300] }).toMatch(/^Limite du jour de Groq atteinte : reprise vers \d+ h \d\d\./);
  await page.waitForTimeout(8_000);   // la lecture continue : plus rien n'est demandé à Groq
  const refus = (await journalApi()).filter((x) => x.type === 'transcription-limite');
  expect(refus.length).toBeGreaterThanOrEqual(1);
  expect(refus.length).toBeLessThanOrEqual(2);    // deux morceaux au plus étaient déjà partis
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.direct).toBeNull();
  expect(d.mode).toBe('precis');
  const diag = await envoyer(fond, onglet, { type: 'diagnostic' });
  expect(diag.ecoute.groqEnPause).toBe(true);
  // Éteinte puis rallumée pendant la limite (relecture du 9 déc.) : le démarrage plantait sans un mot, et rien ne venait
  await envoyer(fond, onglet, { type: 'arreter' });
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).mode, { timeout: 10_000 }).toBe('gratuit');
});

// Un film n'a presque jamais de vrai silence (ambiance, vent, salle) : ici, un bruit rose vers -43 dB sous tout le film.
// Les pauses de la voix restent des pauses (nettement sous la voix) : sans cela, tout partirait en morceaux de 8 s.
test('Écoute directe sous un bruit de fond : coupée quand même aux pauses de la voix, jamais au milieu d’un mot', async ({ page, fond }) => {
  test.setTimeout(120_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film-bruit.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  const parles = async () => (await journalApi()).filter((x) => x.type === 'transcription' && x.zones > 0);
  await expect.poll(async () => (await parles()).length, { timeout: 60_000, intervals: [500] }).toBeGreaterThanOrEqual(5);
  const extraits = await parles();
  console.log('Morceaux sous le bruit :', extraits.map((x) => x.duree + ' s').join(', '));
  expect(extraits.filter((x) => x.duree < 7).length).toBeGreaterThanOrEqual(Math.ceil(extraits.length * 0.6));
  expect(extraits.filter((x) => x.finParle)).toEqual([]);
});

const musiqueAffichee = (page) => page.evaluate(() => {
  const h = document.querySelector('stp-sous-titres');
  return !!(h && h.shadowRoot && h.shadowRoot.querySelector('.carte.musique'));
});

test('Écoute directe : une musique tenue n’est pas envoyée à Whisper ; l’indicateur « Musique » la remplace', async ({ page, fond }) => {
  test.setTimeout(120_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film-musique.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  // Juste avant la mélodie (70 à 90 s), après la réplique de 64 à 66 s
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 67.5; return v.play(); });
  await expect.poll(() => musiqueAffichee(page), { timeout: 30_000, intervals: [200] }).toBe(true);
  const avant = (await journalApi()).filter((x) => x.type === 'transcription').length;
  await page.waitForFunction(() => document.querySelector('video').currentTime > 89, null, { timeout: 30_000 });
  expect((await journalApi()).filter((x) => x.type === 'transcription').length).toBe(avant);   // rien demandé pendant la mélodie
  const d = await direct(fond, onglet);
  expect(d.journal.musiques).toBeGreaterThanOrEqual(1);   // témoin : un morceau de musique pure, jamais envoyé
  expect(d.repliques.filter((c) => !c.musique && c.debut > 70 && c.debut < 90)).toEqual([]);
});

// Demande du 1er déc. : « il y a une musique en fond, il y a des paroles, mais ça met quand même “Musique” au lieu des
// paroles ; les paroles doivent toujours primer ». Film : les répliques dans une pièce qui résonne, une nappe d'accords
// 3 dB sous la voix tout le long, puis 30 s de nappe seule (outils/film-fond.mjs).
test('Écoute directe, paroles sur une musique de fond : chaque morceau parlé va à Whisper, jamais « Musique » sur une parole ; la musique seule reste reconnue', async ({ page, fond }) => {
  test.setTimeout(150_000);
  const reps = (await (await fetch(SERVEUR + '/medias/repliques.json')).json()).repliques;
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film-fond.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 30; return v.play(); });
  await page.waitForFunction(() => document.querySelector('video').currentTime > 88, null, { timeout: 90_000 });
  // Tout ce qui a été dit jusqu'à 85 s est revenu (la nappe seule ne part pas chez Whisper : elle est reconnue aussitôt)
  await expect.poll(async () => (await direct(fond, onglet)).repliques.some((c) => c.dit && c.dit[1] > 85), { timeout: 15_000 }).toBe(true);
  const d = await direct(fond, onglet);
  const parlees = reps.filter((r) => r.debut > 30.5 && r.fin < 87);
  const musiques = d.repliques.filter((c) => c.musique), paroles = d.repliques.filter((c) => !c.musique);
  console.log('Paroles', paroles.length, '· plages « Musique »', musiques.map((c) => c.dit.join('–')).join(', '), '· journal', JSON.stringify(d.journal));
  // Aucune plage « Musique » ne chevauche une réplique dite (heures où c'était dit : l'écran les montre quelques secondes après)
  expect(musiques.filter((m) => reps.some((r) => m.dit[0] < r.fin - 0.1 && m.dit[1] > r.debut + 0.1))).toEqual([]);
  // Les répliques sont transcrites : chacune (sauf celles qu'un morceau trop vieux a fait sauter) a sa parole à l'écran
  const couvertes = parlees.filter((r) => paroles.some((c) => c.dit[0] < r.fin && c.dit[1] > r.debut));
  console.log('Sans parole affichée :', parlees.filter((r) => !couvertes.includes(r)).map((r) => r.n + ' (' + r.debut + ' s)').join(', ') || 'aucune');
  expect(parlees.length).toBeGreaterThanOrEqual(6);
  expect(couvertes.length).toBe(parlees.length - d.journal.perimes);
  // Témoin : la nappe seule (la longue pause entre les deux dernières répliques) est reconnue comme musique, sans rien
  // demander à Whisper
  const [avant, apres] = reps.slice(-2);
  expect(d.journal.musiques).toBeGreaterThanOrEqual(1);
  expect(musiques.some((m) => m.dit[0] >= avant.fin - 0.5 && m.dit[1] <= apres.debut)).toBe(true);
});

test('Écoute directe : Groq répond dans le désordre (le premier morceau en retard) : les répliques s’affichent quand même dans l’ordre où elles ont été dites', async ({ page, fond }) => {
  test.setTimeout(120_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1', SERVEUR + '/groq-desordre/openai/v1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  const numero = (c) => +/^Morceau (\d+),/.exec(c.texte)[1];
  const numeros = async () => { const x = await direct(fond, onglet); return x ? x.repliques.filter((c) => !c.musique).map(numero) : []; };
  await expect.poll(async () => new Set(await numeros()).size, { timeout: 40_000, intervals: [300] }).toBeGreaterThanOrEqual(3);
  // Témoin : le deuxième morceau est bien revenu de Groq avant le premier
  expect((await journalApi()).filter((x) => x.type === 'transcription').map((x) => x.appel).slice(0, 2)).toEqual([2, 1]);
  const ordre = await numeros();
  console.log('Ordre affiché :', ordre.join(' '));
  for (let i = 1; i < ordre.length; i++) expect(ordre[i]).toBeGreaterThanOrEqual(ordre[i - 1]);
});

test('Écoute directe, langue du film reconnue toute seule : imposée une fois confirmée (un morceau sur trois écouté librement), et traduite', async ({ page, fond }) => {
  test.setTimeout(120_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueFilm: 'auto', langueSous: 'fr' } });
  await page.evaluate(() => { const v = document.querySelector('video'); v.playbackRate = 2; return v.play(); });
  const transcriptions = async () => (await journalApi()).filter((x) => x.type === 'transcription');
  await expect.poll(async () => (await transcriptions()).length, { timeout: 60_000, intervals: [500] }).toBeGreaterThanOrEqual(8);
  const langues = (await transcriptions()).map((x) => x.langue);
  console.log('Langue demandée à Whisper :', langues.map(String).join(' '));
  expect(langues.slice(0, 2)).toEqual([null, null]);   // d'abord, Whisper reconnaît seul
  const premiere = langues.indexOf('en');
  expect(premiere).toBeGreaterThan(0);                   // confirmée : imposée…
  expect(langues.slice(premiere)).toContain(null);       // …sauf un morceau sur trois, écouté librement
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.langueEntendue).toBe('en');
  const l = d.direct.repliques.filter((c) => !c.musique);
  expect(l.length).toBeGreaterThan(0);
  for (const c of l) expect(c.texte).toMatch(/^\[fr\]Réplique entendue \d+\.$/);
});

// Vu le 1er déc. (campagne du bouclier) : le relais puisait dans les 18 transcriptions par minute de la pré-écoute, et
// la ralentissait juste quand elle devait rattraper. La pré-écoute passe d'abord : au-delà de 10 dans la minute, le
// relais saute son tour (sans attendre), la pré-écoute, elle, est toujours servie.
test('Le relais laisse passer la pré-écoute : au-delà de 10 transcriptions dans la minute, il saute son tour', async ({ fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  const r = await fond.evaluate(async () => {
    const pcm = new Int16Array(1600), b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
    const e = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
    e(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); e(8, 'WAVE'); e(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); e(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    const wav = btoa(String.fromCharCode(...new Uint8Array(b)));
    const codes = [];
    codes.push((await transcrire({ wav, langue: 'en', relais: true })).ok);                  // fenêtre vide : le relais passe
    for (let i = 0; i < 9; i++) await transcrire({ wav, langue: 'en' });                     // la pré-écoute : 10 en tout
    codes.push((await transcrire({ wav, langue: 'en', relais: true })).code);                // le relais cède
    codes.push((await transcrire({ wav, langue: 'en' })).ok);                                // la pré-écoute passe encore
    return codes;
  });
  expect(r).toEqual([true, 'occupe', true]);
  expect((await journalApi()).filter((x) => x.type === 'transcription').length).toBe(11);   // la demande cédée n'est jamais partie
});

// Question du 2 déc. : un film en anglais avec un passage en yoruba. Avant : l'anglais, retenu puis imposé à Whisper,
// lui faisait écrire des mots anglais inventés, et l'extrait écouté librement (en yoruba) était traduit comme de
// l'anglais. Maintenant : « [en yoruba] », jamais traduit, et les extraits suivants sont écoutés librement jusqu'au
// retour de l'anglais.
test('Écoute directe, passage dans une autre langue : « [en yoruba] » au lieu de mots inventés, écoute libre jusqu’au retour de l’anglais', async ({ page, fond }) => {
  test.setTimeout(200_000);
  const onglet = await ouvrir(page, fond, '/pages/video.html?src=/medias/film.webm&son=1', SERVEUR + '/groq-yo/openai/v1');
  expect((await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueFilm: 'auto', langueSous: 'fr' } })).mode).toBe('precis');
  await page.evaluate(() => document.querySelector('video').play());
  // Témoin : Whisper a bien « entendu » du yoruba, puis l'anglais est revenu
  await expect.poll(async () => { const j = await journalApi(); const t = j.filter((x) => x.type === 'transcription'); const i = t.findIndex((x) => x.entendue === 'yoruba'); return i >= 0 && t.slice(i).some((x) => !x.langue && x.entendue === 'english'); }, { timeout: 140_000, intervals: [1000] }).toBe(true);
  await expect.poll(async () => (await direct(fond, onglet)).journal.autreLangue || 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  const d = await direct(fond, onglet);
  const marques = d.repliques.filter((c) => c.autreLangue);
  expect(marques.length).toBeGreaterThanOrEqual(1);
  for (const c of marques) expect(c.texte).toBe('[en yoruba]');
  // Le reste : les phrases anglaises, traduites en français comme avant
  expect(d.repliques.filter((c) => !c.autreLangue && !c.musique).length).toBeGreaterThan(0);
  // Après le premier extrait en yoruba, l'écoute est libre (sans langue imposée) au moins deux fois sur les trois
  // suivants (avant : une fois sur trois seulement, le contrôle habituel)
  const t = (await journalApi()).filter((x) => x.type === 'transcription');
  const i = t.findIndex((x) => x.entendue === 'yoruba');
  expect(t.slice(0, i).some((x) => x.langue === 'en')).toBe(true);   // témoin : l'anglais était bien imposé avant le passage
  expect(t.slice(i + 1, i + 4).filter((x) => !x.langue).length, JSON.stringify(t.map((x) => [x.langue, x.entendue]))).toBeGreaterThanOrEqual(2);
  // L'anglais revenu (un extrait libre l'entend), il est de nouveau imposé : l'écoute libre ne dure que le passage
  await expect.poll(async () => { const u = (await journalApi()).filter((x) => x.type === 'transcription'); const k = u.findIndex((x, n) => n > i && !x.langue && x.entendue === 'english'); return k > 0 && u.slice(k + 1).some((x) => x.langue === 'en'); }, { timeout: 40_000, intervals: [1000] }).toBe(true);
});
