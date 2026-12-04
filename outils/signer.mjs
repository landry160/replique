// Faire signer le paquet Firefox par Mozilla (« non listé » : il n'apparaît sur aucune boutique), sans passer par le site.
// Demande du 27 nov. : « je ne veux plus passer par moi pour la signature ».
//
//   npm run signer              → fabrique les paquets, fait signer le .xpi, le vérifie, le range dans dist/
//   npm run signer -- --publier → et l'ajoute à la version GitHub v<version> (créée avant par la publication), avec
//                                  updates.json : la liste que Firefox lit chaque jour pour se mettre à jour tout seul
//   npm run signer -- --liste   → canal « listé » : la fiche publique (outils/fiche-firefox.json, CONFIDENTIALITE.md)
//                                  est envoyée d'abord, puis la version (licence MIT), revue par Mozilla (go du 1er déc.)
//
// Clés d'API de Landry (addons.mozilla.org/developers/addon/api/key/), JAMAIS dans le dépôt ni affichées :
//   fichier %USERPROFILE%\.replique\amo.json  →  { "cle": "user:12345:67", "secret": "…" }
//   ou variables d'environnement AMO_JWT_ISSUER et AMO_JWT_SECRET.
// API v5 d'addons.mozilla.org (doc lue le 27 nov.) : envoi (canal « unlisted »), validation, version, signature
// (fichier « public »), téléchargement. Chaque appel porte un jeton JWT HS256 valable une minute.
import { createHmac, randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fabriquerPaquet, ID_FIREFOX } from './paquet.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const API_DEFAUT = 'https://addons.mozilla.org/api/v5';
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// La liste des versions que Firefox lit chaque jour (adresse « update_url » du paquet, voir paquet.mjs) : la nouvelle
// version, l'adresse de son .xpi signé sur sa version GitHub, et l'empreinte de ce fichier (Firefox refuse un fichier
// qui ne correspond pas). Jointe à chaque version : « latest/download/updates.json » mène toujours à la dernière.
export const DEPOT = 'https://github.com/landry160/replique';
export function listeMisesAJour(version, signe) {
  return { addons: { [ID_FIREFOX]: { updates: [{ version, update_link: DEPOT + '/releases/download/v' + version + '/replique-' + version + '-firefox.xpi', update_hash: 'sha256:' + createHash('sha256').update(signe).digest('hex') }] } } };
}

// Jeton d'API de Mozilla : HS256, émetteur = la clé, nonce unique, valable 60 s (Mozilla accepte 5 min au plus)
export function jeton(cle, secret, maintenant = Math.floor(Date.now() / 1000)) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const tete = b64({ alg: 'HS256', typ: 'JWT' }), corps = b64({ iss: cle, jti: randomUUID(), iat: maintenant, exp: maintenant + 60 });
  return tete + '.' + corps + '.' + createHmac('sha256', secret).update(tete + '.' + corps).digest('base64url');
}

export function lireCles(fichier = join(homedir(), '.replique', 'amo.json')) {
  if (process.env.AMO_JWT_ISSUER && process.env.AMO_JWT_SECRET) return { cle: process.env.AMO_JWT_ISSUER.trim(), secret: process.env.AMO_JWT_SECRET.trim() };
  if (!existsSync(fichier)) return null;
  const j = JSON.parse(readFileSync(fichier, 'utf8').replace(/^﻿/, ''));   // Bloc-notes et PowerShell 5 ajoutent un BOM
  return j.cle && j.secret ? { cle: String(j.cle).trim(), secret: String(j.secret).trim() } : null;
}

// Lecture d'une archive zip (.xpi) : { nom → octets }. Répertoire central, puis chaque fichier (rangé ou « deflate »).
export function lireZip(octets) {
  const b = Buffer.from(octets);
  let fin = b.length - 22;
  while (fin >= 0 && b.readUInt32LE(fin) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('Archive zip illisible');
  const n = b.readUInt16LE(fin + 10), entrees = {};
  let p = b.readUInt32LE(fin + 16);
  for (let i = 0; i < n; i++) {
    const methode = b.readUInt16LE(p + 10), taille = b.readUInt32LE(p + 20), lNom = b.readUInt16LE(p + 28), lExtra = b.readUInt16LE(p + 30), lCom = b.readUInt16LE(p + 32), local = b.readUInt32LE(p + 42);
    const nom = b.toString('utf8', p + 46, p + 46 + lNom);
    const debut = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28), brut = b.subarray(debut, debut + taille);
    if (!nom.endsWith('/')) entrees[nom] = methode === 8 ? inflateRawSync(brut) : Buffer.from(brut);
    p += 46 + lNom + lExtra + lCom;
  }
  return entrees;
}

// Le fichier signé est-il bien NOTRE paquet ? Signature de Mozilla présente, mêmes fichiers, mêmes octets (le manifeste,
// que Mozilla réécrit avec les accents échappés, doit dire la même chose une fois lu).
export function verifierSignature(nonSigne, signe) {
  const a = lireZip(nonSigne), s = lireZip(signe), ecarts = [];
  if (!s['META-INF/mozilla.rsa'] || !s['META-INF/manifest.mf']) ecarts.push('pas de signature de Mozilla (META-INF)');
  for (const nom of Object.keys(a)) {
    if (!s[nom]) ecarts.push('absent : ' + nom);
    else if (nom === 'manifest.json') { if (JSON.stringify(JSON.parse(a[nom])) !== JSON.stringify(JSON.parse(s[nom]))) ecarts.push('manifeste différent'); }
    else if (!a[nom].equals(s[nom])) ecarts.push('différent : ' + nom);
  }
  for (const nom of Object.keys(s)) if (!nom.startsWith('META-INF/') && !a[nom]) ecarts.push('en trop : ' + nom);
  return ecarts;
}

// Envoi, validation, version, signature, téléchargement. Rend les octets du .xpi signé.
// Texte de la politique de confidentialité pour la fiche : le Markdown du dépôt, en texte simple (Mozilla n'affiche pas
// le Markdown) : liens « texte (adresse) », tableau en liste, sans titres ni gras.
export function texteSimple(md) {
  return md.split(/\r?\n/).filter((l) => !/^\|[-| ]+\|$/.test(l.trim()))
    .map((l) => (/^\|.*\|$/.test(l.trim()) ? '- ' + l.trim().slice(1, -1).split('|').map((x) => x.trim()).join(' · ') : l))
    .join('\n').replace(/\[([^\]]+)\]\((#[^)]*)\)/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^#+\s*/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/^---$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

export async function signer({ xpi, cles, guid = ID_FIREFOX, api = process.env.AMO_API || API_DEFAUT, attente = 4000, delaiMax = 20 * 60_000, journal = console.log, fiche = null, confidentialite = null }) {
  const auth = () => ({ Authorization: 'JWT ' + jeton(cles.cle, cles.secret) });   // un jeton neuf à chaque appel
  const limite = Date.now() + delaiMax;
  const lire = async (r, quoi) => {
    if (r.ok) return r.json();
    const detail = (await r.text().catch(() => '')).slice(0, 400);
    throw new Error(quoi + ' : Mozilla a répondu ' + r.status + (r.status === 401 || r.status === 403 ? ' (clés refusées ? vérifie le fichier de clés)' : '') + (detail ? ' — ' + detail : ''));
  };

  const canal = fiche ? 'listed' : 'unlisted';
  const adresseAddon = api + '/addons/addon/' + encodeURIComponent(guid) + '/';
  if (fiche) {
    // Une version listée exige d'abord un nom, un résumé et des catégories sur l'extension elle-même
    journal('Fiche publique : textes, catégories, page d’accueil…');
    const corps = { categories: fiche.categories, summary: fiche.summary, description: fiche.description, homepage: fiche.homepage };
    await lire(await fetch(adresseAddon, { method: 'PATCH', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }), 'Fiche');
    if (confidentialite) {
      journal('Fiche publique : politique de confidentialité…');
      await lire(await fetch(adresseAddon + 'eula_policy/', { method: 'PATCH', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ privacy_policy: { fr: confidentialite, 'en-US': confidentialite } }) }), 'Confidentialité');
    }
  }
  journal('Envoi du paquet à Mozilla (' + (fiche ? 'listé' : 'non listé') + ')…');
  const fd = new FormData();
  fd.append('upload', new Blob([readFileSync(xpi)], { type: 'application/x-xpinstall' }), basename(xpi));
  fd.append('channel', canal);
  let u = await lire(await fetch(api + '/addons/upload/', { method: 'POST', headers: auth(), body: fd }), 'Envoi');

  journal('Validation par Mozilla…');
  while (!u.processed) {
    if (Date.now() > limite) throw new Error('Mozilla n’a pas fini de valider le paquet à temps');
    await pause(attente);
    u = await lire(await fetch(api + '/addons/upload/' + u.uuid + '/', { headers: auth() }), 'Validation');
  }
  if (!u.valid) {
    const erreurs = ((u.validation && u.validation.messages) || []).filter((m) => m.type === 'error').map((m) => '- ' + (m.message || m.id)).join('\n');
    throw new Error('Mozilla refuse le paquet :\n' + (erreurs || JSON.stringify(u.validation).slice(0, 400)));
  }

  journal('Création de la version et signature…');
  const base = api + '/addons/addon/' + encodeURIComponent(guid) + '/versions/';
  // Listée : licence, notes pour la personne qui relit, et Firefox pour ordinateur seulement (jamais essayée sur Android)
  const version = fiche ? { upload: u.uuid, license: fiche.licence, approval_notes: fiche.approval_notes, compatibility: ['firefox'] } : { upload: u.uuid };
  let v = await lire(await fetch(base, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(version) }), 'Version');
  while (!(v.file && v.file.status === 'public' && v.file.url)) {
    if (v.file && v.file.status === 'disabled') throw new Error('Mozilla a refusé cette version (statut « disabled »)');
    if (Date.now() > limite) {
      if (fiche) { const e = new Error('Version envoyée sur la fiche publique ; Mozilla la relit encore (statut : ' + (v.file && v.file.status) + '). Elle paraîtra une fois acceptée.'); e.enRevue = true; throw e; }
      throw new Error('Mozilla n’a pas signé la version à temps (statut : ' + (v.file && v.file.status) + ')');
    }
    await pause(attente);
    v = await lire(await fetch(base + v.id + '/', { headers: auth() }), 'Suivi de la version');
  }

  journal('Téléchargement du fichier signé…');
  const f = await fetch(v.file.url, { headers: auth() });
  if (!f.ok) throw new Error('Téléchargement du fichier signé : Mozilla a répondu ' + f.status);
  return Buffer.from(await f.arrayBuffer());
}

// Le programme : fabriquer, signer, vérifier, ranger (et publier sur demande)
async function principal() {
  const publier = process.argv.includes('--publier'), liste = process.argv.includes('--liste');
  const cles = lireCles();
  if (!cles) {
    console.error('Clés d’API de Mozilla introuvables.\nCrée-les sur https://addons.mozilla.org/developers/addon/api/key/ puis range-les dans\n  ' + join(homedir(), '.replique', 'amo.json') + '  →  { "cle": "user:…", "secret": "…" }');
    process.exit(2);
  }
  const p = fabriquerPaquet(undefined, { liste });   // la fiche publique : sans adresse de mises à jour (Mozilla les fait)
  const v = p.version, xpi = p.firefox.chemin;
  const fiche = liste ? JSON.parse(readFileSync(join(RACINE, 'outils', 'fiche-firefox.json'), 'utf8')) : null;
  const confidentialite = liste ? texteSimple(readFileSync(join(RACINE, 'CONFIDENTIALITE.md'), 'utf8')) : null;
  let signe;
  try { signe = await signer({ xpi, cles, fiche, confidentialite }); }
  catch (e) { if (e.enRevue) { console.log(e.message); process.exit(0); } throw e; }
  const ecarts = verifierSignature(readFileSync(xpi), signe);
  if (ecarts.length) { console.error('Le fichier rendu par Mozilla ne correspond pas à notre paquet :\n- ' + ecarts.join('\n- ')); process.exit(3); }
  const nonSigne = xpi.replace(/\.xpi$/, '-non-signe.xpi');
  renameSync(xpi, nonSigne);
  writeFileSync(xpi, signe);
  console.log('Signé par Mozilla et vérifié : ' + basename(xpi) + ' (' + signe.length + ' octets ; non signé gardé à côté)');
  const joints = [xpi];
  if (!liste) {
    const maj = join(dirname(xpi), 'updates.json');
    writeFileSync(maj, JSON.stringify(listeMisesAJour(v, signe), null, 2) + '\n');
    joints.push(maj);
    console.log('Liste des mises à jour de Firefox : ' + basename(maj) + ' (version ' + v + ')');
  }
  if (publier) {
    const gh = ['gh', join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages/GitHub.cli_Microsoft.Winget.Source_8wekyb3d8bbwe/bin/gh.exe')]
      .find((c) => spawnSync(c, ['--version'], { encoding: 'utf8' }).status === 0);
    if (!gh) { console.error('GitHub CLI (gh) introuvable : ajoute le fichier à la main.'); process.exit(4); }
    const r = spawnSync(gh, ['release', 'upload', 'v' + v, ...joints, '--clobber', '--repo', 'landry160/replique'], { encoding: 'utf8', cwd: RACINE });
    if (r.status !== 0) { console.error('Ajout à la version v' + v + ' impossible : ' + (r.stderr || r.stdout)); process.exit(5); }
    console.log('Ajouté à la version GitHub v' + v + ' : ' + joints.map((j) => basename(j)).join(', ') + '.');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) principal().catch((e) => { console.error(e.message); process.exit(1); });
