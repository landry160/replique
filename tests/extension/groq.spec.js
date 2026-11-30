// Vu le 30 nov. (« les sous-titres n'ont pas l'air de marcher », French Stream, épisode en VF, sous-titres en anglais) :
// « Traduction indisponible pour l'instant ». Groq a coupé le 16 août 2026 les deux modèles de Réplique pour traduire
// (llama-3.3-70b-versatile) et ponctuer (llama-3.1-8b-instant) : chaque appel échouait, et le faux Groq des tests
// acceptait n'importe quel modèle. Il répond maintenant comme le vrai (tests/serveur.mjs). Réplique prend, pour chaque
// usage, le premier modèle d'une liste que Groq propose encore, et le suivant si un modèle disparaît ou atteint sa limite.
// Ces tests appellent directement le service de fond (fond.js : traduireGroq, ponctuer, transcrire, verifierGroq).
import { test, expect, SERVEUR, journalApi, ongletDe, envoyer, adressesDesCadres } from './fixture.js';

const regler = (o) => fetch(SERVEUR + '/__groq', { method: 'POST', body: JSON.stringify(o) });
const appels = async (...types) => (await journalApi()).filter((j) => types.includes(j.type)).map(({ quand, ...j }) => j);
const traduire = (fond, lignes = ['Bonjour.', 'À demain.']) => fond.evaluate((l) => traduireGroq({ de: 'fr', vers: 'en', lignes: l }), lignes);

test.beforeEach(async ({ fond }) => {
  await journalApi(true);   // remet aussi le faux Groq à zéro
  await fond.evaluate(() => chrome.storage.local.set({ cleGroq: 'gsk_test' }));
});
test.afterEach(async () => { await regler({}); });

test('Traduction : GPT-OSS 120B, réponse imposée par un schéma strict, raisonnement court et pas renvoyé, lignes numérotées', async ({ fond }) => {
  const r = await traduire(fond);
  expect(r).toEqual({ ok: true, lignes: ['[en]Bonjour.', '[en]À demain.'], manquantes: 0, modele: 'openai/gpt-oss-120b' });
  expect(await appels('traduction', 'groq-liste')).toEqual([
    { type: 'groq-liste' },   // la liste des modèles de Groq, lue d'abord
    { type: 'traduction', lignes: 2, modele: 'openai/gpt-oss-120b', cible: 'en', numerotees: true, forme: 'schema', raisonnement: 'low', raisonnementRendu: false, strict: true },
  ]);
});

test('Modèle que Groq ne propose plus : le suivant de la liste, sans essai perdu', async ({ fond }) => {
  await regler({ retires: ['openai/gpt-oss-120b'] });
  expect(await traduire(fond)).toMatchObject({ ok: true, modele: 'openai/gpt-oss-20b' });
  expect((await appels('traduction', 'groq-modele-coupe')).map((j) => j.type + ' ' + j.modele)).toEqual(['traduction openai/gpt-oss-20b']);
});

test('Modèle coupé après la lecture de la liste : Groq dit « decommissioned », on relit sa liste et on passe au suivant, puis droit à lui', async ({ fond }) => {
  expect(await traduire(fond)).toMatchObject({ ok: true, modele: 'openai/gpt-oss-120b' });   // témoin : liste lue, 120B prend
  await journalApi(true);
  await regler({ retires: ['openai/gpt-oss-120b'] });
  expect(await traduire(fond)).toMatchObject({ ok: true, modele: 'openai/gpt-oss-20b' });
  expect((await appels('traduction', 'groq-modele-coupe', 'groq-liste')).map((j) => j.type + (j.modele ? ' ' + j.modele : ''))).toEqual([
    'groq-modele-coupe openai/gpt-oss-120b', 'groq-liste', 'traduction openai/gpt-oss-20b',
  ]);
  await journalApi(true);
  await regler({ retires: ['openai/gpt-oss-120b'] });
  expect(await traduire(fond)).toMatchObject({ ok: true, modele: 'openai/gpt-oss-20b' });
  expect((await appels('traduction', 'groq-modele-coupe', 'groq-liste')).map((j) => j.type)).toEqual(['traduction']);
});

test('Limite du jour d’un modèle : le suivant prend le relais (chaque modèle a la sienne) ; tous à leur limite : l’attente la plus courte est dite', async ({ fond }) => {
  await regler({ limites: { 'openai/gpt-oss-120b': 3600 } });
  expect(await traduire(fond)).toMatchObject({ ok: true, modele: 'openai/gpt-oss-20b' });
  expect((await appels('traduction', 'groq-limite')).map((j) => j.type + ' ' + j.modele)).toEqual(['groq-limite openai/gpt-oss-120b', 'traduction openai/gpt-oss-20b']);
  await regler({ limites: { 'openai/gpt-oss-120b': 3600, 'openai/gpt-oss-20b': 600 } });
  expect(await traduire(fond)).toMatchObject({ ok: false, code: 'limite', attente: 600 });
});

test('Demande refusée par Groq (réglage non accepté) : refaite une fois sous la forme simple, gardée ensuite', async ({ fond }) => {
  await regler({ refuseSchema: true });
  expect(await traduire(fond)).toMatchObject({ ok: true, lignes: ['[en]Bonjour.', '[en]À demain.'], modele: 'openai/gpt-oss-120b' });
  expect((await appels('traduction', 'groq-refus')).map((j) => j.type + (j.forme ? ' ' + j.forme : ''))).toEqual(['groq-refus', 'traduction json']);
  await journalApi(true);
  await regler({ refuseSchema: true });
  expect(await traduire(fond)).toMatchObject({ ok: true });
  expect((await appels('traduction', 'groq-refus')).map((j) => j.type + (j.forme ? ' ' + j.forme : ''))).toEqual(['traduction json']);
});

test('Une ligne oubliée par le modèle ne décale pas les autres (numéros) ; plus de la moitié oubliées : échec dit', async ({ fond }) => {
  await regler({ oublier: [2] });
  expect(await traduire(fond, ['Un.', 'Deux.', 'Trois.'])).toMatchObject({ ok: true, lignes: ['[en]Un.', 'Deux.', '[en]Trois.'], manquantes: 1 });
  await regler({ oublier: [1, 2] });
  expect(await traduire(fond, ['Un.', 'Deux.', 'Trois.'])).toMatchObject({ ok: false, code: 'format' });
});

test('Ponctuation : GPT-OSS 20B ; coupé après la lecture de la liste : 120B', async ({ fond }) => {
  const ponctuer = () => fond.evaluate(() => ponctuer({ langue: 'fr', texte: 'est-ce que tu viens ce soir' }));
  expect(await ponctuer()).toMatchObject({ ok: true, texte: 'Est-ce que tu viens ce soir ?', modele: 'openai/gpt-oss-20b' });
  await regler({ retires: ['openai/gpt-oss-20b'] });
  expect(await ponctuer()).toMatchObject({ ok: true, modele: 'openai/gpt-oss-120b' });
  expect((await appels('ponctuation')).map((j) => j.modele + ' ' + j.forme + ' ' + j.raisonnement)).toEqual(['openai/gpt-oss-20b schema low', 'openai/gpt-oss-120b schema low']);
});

test('Transcription : Whisper turbo ; coupé : Whisper large v3', async ({ fond }) => {
  // Une demi-seconde de silence en WAV 16 kHz (la fausse API n'y trouve aucune parole : on regarde le modèle)
  const transcrire = () => fond.evaluate(() => {
    const n = 8000, b = new DataView(new ArrayBuffer(44 + 2 * n)), mot = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    mot(0, 'RIFF'); b.setUint32(4, 36 + 2 * n, true); mot(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
    b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); mot(36, 'data'); b.setUint32(40, 2 * n, true);
    const u8 = new Uint8Array(b.buffer); let s = ''; for (const x of u8) s += String.fromCharCode(x);
    return transcrire({ wav: btoa(s), langue: 'fr' });
  });
  expect(await transcrire()).toMatchObject({ ok: true });
  await regler({ retires: ['whisper-large-v3-turbo'] });
  expect(await transcrire()).toMatchObject({ ok: true });
  expect((await appels('transcription')).map((j) => j.modele)).toEqual(['whisper-large-v3-turbo', 'whisper-large-v3']);
});

test('Essai de Groq pour le diagnostic : il dit quels modèles répondent, et pourquoi un usage échoue', async ({ fond }) => {
  const v = await fond.evaluate(() => verifierGroq());
  expect(v).toMatchObject({
    cle: true, listeLue: true,
    modeles: { parole: ['whisper-large-v3-turbo', 'whisper-large-v3'], traduction: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'], ponctuation: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'] },
    essai: { traduction: { ok: true, modele: 'openai/gpt-oss-120b' }, ponctuation: { ok: true, modele: 'openai/gpt-oss-20b' } },
  });
  expect(JSON.stringify(v)).not.toContain('gsk_test');
  // Plus aucun modèle de conversation : l'échec est dit, avec le code de Groq
  await regler({ retires: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] });
  const w = await fond.evaluate(() => verifierGroq());
  expect(w.modeles.traduction).toEqual([]);
  expect(w.essai.traduction).toMatchObject({ ok: false, code: 'modele' });
  expect(w.depuisOuverture.traduction).toMatchObject({ dernier: 'modele' });
});

test('Pré-écoute avec traduction : Groq ne traduit plus, puis de nouveau ; l’alerte s’en va quand la traduction remarche', async ({ page, fond }) => {
  test.setTimeout(90_000);
  await regler({ retires: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8&tampon=12');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'fr' } });
  await page.evaluate(() => document.querySelector('video').play());
  const message = async () => (await envoyer(fond, onglet, { type: 'etat?' })).message;
  await expect.poll(message, { timeout: 30_000, intervals: [300] }).toBe('Traduction indisponible pour l’instant : texte original affiché.');
  await regler({});
  await expect.poll(message, { timeout: 40_000, intervals: [300] }).toBe('La traduction remarche.');
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.repliques.some((c) => c.texte.startsWith('[fr]'))).toBe(true);
  expect(d.repliques.some((c) => !c.texte.startsWith('[fr]'))).toBe(true);   // celles d'avant, restées en anglais
});
