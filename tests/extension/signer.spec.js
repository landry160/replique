// Demande du 27 nov. : « ne plus passer par moi pour la signature ». outils/signer.mjs fait signer le .xpi par Mozilla
// (non listé) avec les clés d'API de Landry, puis vérifie que le fichier rendu est bien notre paquet.
// Faux addons.mozilla.org : tests/serveur.mjs (jeton JWT vérifié comme le vrai). Aucun navigateur ici.
import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { fabriquerPaquet, zip } from '../../outils/paquet.mjs';
import { signer, verifierSignature, jeton, lireZip, texteSimple, listeMisesAJour } from '../../outils/signer.mjs';
import { SERVEUR, journalApi } from './fixture.js';

const API = SERVEUR + '/amo/api/v5';
const CLES = { cle: 'user:1:1', secret: 'secret-test' };
const regler = (o) => fetch(SERVEUR + '/__amo', { method: 'POST', body: JSON.stringify(o) });
const xpiNeuf = () => fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-signer-'))).firefox.chemin;   // jamais dans dist/
const appels = async () => (await journalApi()).filter((j) => j.type.startsWith('amo-'));
const signerTest = (xpi, cles = CLES) => signer({ xpi, cles, api: API, attente: 30, journal: () => {} });

test('Signature Mozilla : envoyé non listé, validé, signé, téléchargé, et vérifié identique à notre paquet', async () => {
  await journalApi(true); await regler({});
  const xpi = xpiNeuf();
  const signe = await signerTest(xpi);
  expect(Object.keys(lireZip(signe))).toContain('META-INF/mozilla.rsa');
  expect(verifierSignature(readFileSync(xpi), signe)).toEqual([]);   // manifeste réécrit par « Mozilla » : même contenu
  const j = await appels();
  expect(j.map((x) => x.type)).toEqual(['amo-envoi', 'amo-validation', 'amo-version', 'amo-telechargement']);
  expect(j[0]).toEqual({ type: 'amo-envoi', quand: j[0].quand, canal: 'unlisted', taille: readFileSync(xpi).length });
  expect(j[2]).toEqual({ type: 'amo-version', quand: j[2].quand, guid: 'replique@landrytchouela.com', envoi: 'envoi-1' });
});

// Go du 1er déc. : une fiche publique sur la boutique de Firefox. La fiche (textes, catégories, confidentialité) part
// AVANT la version : Mozilla refuse une version listée sans nom, résumé ni catégories.
test('Fiche publique Firefox : textes et catégories, puis confidentialité, puis la version listée (licence MIT, Firefox seulement)', async () => {
  await journalApi(true); await regler({});
  const fiche = JSON.parse(readFileSync(new URL('../../outils/fiche-firefox.json', import.meta.url), 'utf8'));
  const confidentialite = texteSimple(readFileSync(new URL('../../CONFIDENTIALITE.md', import.meta.url), 'utf8'));
  expect(confidentialite).not.toMatch(/\*\*|\]\(|^#/m);   // du texte simple : ni gras, ni liens Markdown, ni titres
  expect(confidentialite).toContain('Groq (https://groq.com/privacy-policy/)');
  const signe = await signer({ xpi: xpiNeuf(), cles: CLES, api: API, attente: 30, journal: () => {}, fiche, confidentialite });
  expect(Object.keys(lireZip(signe))).toContain('META-INF/mozilla.rsa');
  const j = await appels();
  expect(j.map((x) => x.type)).toEqual(['amo-fiche', 'amo-confidentialite', 'amo-envoi', 'amo-validation', 'amo-version', 'amo-telechargement']);
  expect(j[0]).toMatchObject({ guid: 'replique@landrytchouela.com', categories: { firefox: ['photos-music-videos', 'language-support'] }, resumes: ['fr', 'en-US'], descriptions: ['fr', 'en-US'] });
  expect(j[1]).toMatchObject({ langues: ['fr', 'en-US'] });
  expect(j[1].longueur).toBeGreaterThan(1500);
  expect(j[2].canal).toBe('listed');
  expect(j[4]).toMatchObject({ licence: 'MIT', compatibilite: ['firefox'], notes: true });
  // Les textes de la fiche tiennent dans les limites de Mozilla (résumé : 250 caractères) et ne nomment aucun site de films
  for (const t of Object.values(fiche.summary)) expect(t.length).toBeLessThanOrEqual(250);
  expect(JSON.stringify([fiche.summary, fiche.description])).not.toMatch(/stream(?!ing platform)|pirat|french-stream/i);
});

test('Signature Mozilla : paquet refusé à la validation (version déjà envoyée) : le message de Mozilla est dit, rien d’autre n’est fait', async () => {
  await journalApi(true); await regler({ rejet: true });
  await expect(signerTest(xpiNeuf())).rejects.toThrow('Mozilla refuse le paquet :\n- Version 0.7.3 already exists.');
  expect((await appels()).map((x) => x.type)).toEqual(['amo-envoi', 'amo-validation']);
});

test('Signature Mozilla : mauvaises clés : refus clair, dès l’envoi', async () => {
  await journalApi(true); await regler({});
  await expect(signerTest(xpiNeuf(), { cle: 'user:1:1', secret: 'mauvais-secret' })).rejects.toThrow(/^Envoi : Mozilla a répondu 401 \(clés refusées \? vérifie le fichier de clés\)/);
  expect((await appels()).map((x) => x.type)).toEqual(['amo-refuse']);
});

test('Signature Mozilla : version refusée après coup : erreur claire, rien n’est téléchargé', async () => {
  await journalApi(true); await regler({ refus: true });
  await expect(signerTest(xpiNeuf())).rejects.toThrow('Mozilla a refusé cette version (statut « disabled »)');
  expect((await appels()).map((x) => x.type)).not.toContain('amo-telechargement');
});

test('Vérification du fichier signé : un fichier changé, ou une signature absente, sont repérés', () => {
  const xpi = readFileSync(xpiNeuf()), entrees = lireZip(xpi);
  const avec = (changer) => zip(Object.entries(changer({ ...entrees })).map(([nom, donnees]) => ({ nom, donnees })));
  const signature = { 'META-INF/manifest.mf': Buffer.from('x'), 'META-INF/mozilla.rsa': Buffer.from('x') };
  expect(verifierSignature(xpi, avec((e) => ({ ...e, ...signature })))).toEqual([]);   // témoin : intact, signé
  expect(verifierSignature(xpi, avec((e) => ({ ...e, ...signature, 'contenu.js': Buffer.from('// autre code') })))).toEqual(['différent : contenu.js']);
  expect(verifierSignature(xpi, avec((e) => ({ ...e, ...signature, 'espion.js': Buffer.from('') })))).toEqual(['en trop : espion.js']);
  expect(verifierSignature(xpi, avec((e) => e))).toEqual(['pas de signature de Mozilla (META-INF)']);
});

test('Jeton de Mozilla : HS256, émis par la clé, valable 60 s, un nonce neuf à chaque fois', () => {
  const [a, b] = [jeton('user:1:1', 's', 1000), jeton('user:1:1', 's', 1000)];
  const lire = (t) => t.split('.').slice(0, 2).map((x) => JSON.parse(Buffer.from(x, 'base64url')));
  const [tete, corps] = lire(a);
  expect(tete).toEqual({ alg: 'HS256', typ: 'JWT' });
  expect({ iss: corps.iss, iat: corps.iat, exp: corps.exp }).toEqual({ iss: 'user:1:1', iat: 1000, exp: 1060 });
  expect(lire(b)[1].jti).not.toBe(corps.jti);
});

// Le 3 déc. : la liste que Firefox lit chaque jour (update_url du paquet) pour se mettre à jour tout seul. Écrite après la
// signature et jointe à la version GitHub avec le .xpi signé : son adresse doit être celle de ce fichier, et son
// empreinte celle du fichier SIGNÉ (Firefox refuse un fichier qui ne correspond pas).
test('Liste des mises à jour de Firefox : la version, l’adresse du .xpi joint à sa version GitHub, l’empreinte du fichier signé', () => {
  const p = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-signer-')));
  const signe = Buffer.from('un fichier .xpi signé par Mozilla');
  const l = listeMisesAJour(p.version, signe);
  expect(Object.keys(l.addons)).toEqual(['replique@landrytchouela.com']);
  const [u, ...autres] = l.addons['replique@landrytchouela.com'].updates;
  expect(autres).toEqual([]);
  expect(u.version).toBe(p.version);
  expect(u.update_link).toBe('https://github.com/landry160/replique/releases/download/v' + p.version + '/' + basename(p.firefox.chemin));
  expect(u.update_hash).toBe('sha256:' + createHash('sha256').update(signe).digest('hex'));
  expect(u.update_hash).not.toBe('sha256:' + createHash('sha256').update(readFileSync(p.firefox.chemin)).digest('hex'));   // pas celle du non signé
});
