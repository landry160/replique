// Serveur de test : pages, médias, hls.js, fichiers de l'extension, et une imitation de l'API de Groq.
// Deux adresses = deux sites différents : http://127.0.0.1:4791 et http://localhost:4791.
import http from 'node:http';
import { createReadStream, statSync, existsSync, readFileSync } from 'node:fs';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHmac } from 'node:crypto';
import { zip } from '../outils/paquet.mjs';
import { lireZip } from '../outils/signer.mjs';

const ici = dirname(fileURLToPath(import.meta.url));
const racine = join(ici, '..');
export const PORT = +(process.env.PORT || 4791);

const DOSSIERS = {
  '/pages/': join(ici, 'pages'),
  '/medias/': join(ici, 'medias'),
  '/ext/': join(racine, 'extension'),
};
const FICHIERS = {
  '/vendor/hls.min.js': join(racine, 'node_modules', 'hls.js', 'dist', 'hls.min.js'),
  // Video.js et son moteur HLS (VHS) : le lecteur le plus répandu des sites de vidéos (celui du site de séries du 30 nov.)
  '/vendor/video.min.js': join(racine, 'node_modules', 'video.js', 'dist', 'video.min.js'),
};
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.m3u8': 'application/vnd.apple.mpegurl',
  '.m4s': 'video/iso.segment', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav',
  '.srt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
};

// Journal des appels faits à la fausse API (lu par les tests)
const journal = [];

function servirFichier(req, res, chemin, enPlus = {}) {
  let st;
  try { st = statSync(chemin); } catch { res.writeHead(404).end('Introuvable'); return; }
  if (!st.isFile()) { res.writeHead(404).end('Introuvable'); return; }
  const type = TYPES[extname(chemin).toLowerCase()] || 'application/octet-stream';
  const entetes = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...enPlus };
  const plage = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (plage) {
    const debut = plage[1] ? +plage[1] : 0, fin = plage[2] ? Math.min(+plage[2], st.size - 1) : st.size - 1;
    if (debut >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
    res.writeHead(206, { ...entetes, 'Content-Range': `bytes ${debut}-${fin}/${st.size}`, 'Content-Length': fin - debut + 1 });
    createReadStream(chemin, { start: debut, end: fin }).pipe(res);
    return;
  }
  res.writeHead(200, { ...entetes, 'Content-Length': st.size });
  createReadStream(chemin).pipe(res);
}

function lireCorps(req) {
  return new Promise((ok, ko) => { const morceaux = []; req.on('data', c => morceaux.push(c)); req.on('end', () => ok(Buffer.concat(morceaux))); req.on('error', ko); });
}

function lireMultipart(corps, typeContenu) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(typeContenu || '');
  if (!m) return {};
  const sep = Buffer.from('--' + (m[1] || m[2]));
  const champs = {};
  let p = corps.indexOf(sep);
  while (p >= 0) {
    const suivant = corps.indexOf(sep, p + sep.length);
    if (suivant < 0) break;
    const partie = corps.subarray(p + sep.length + 2, suivant - 2); // retire \r\n de part et d'autre
    const finEntetes = partie.indexOf('\r\n\r\n');
    if (finEntetes > 0) {
      const entetes = partie.subarray(0, finEntetes).toString('utf8');
      const nom = /name="([^"]+)"/.exec(entetes)?.[1];
      const contenu = partie.subarray(finEntetes + 4);
      if (nom) {
        if (/filename=/.test(entetes)) champs[nom] = contenu;
        else (champs[nom] = champs[nom] === undefined ? contenu.toString('utf8') : [].concat(champs[nom], contenu.toString('utf8')));
      }
    }
    p = suivant;
  }
  return champs;
}

// Détecte les moments où quelqu'un parle dans un WAV 16 bits mono (trames de 20 ms).
function zonesDeParole(wav) {
  if (!wav || wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') return { duree: 0, zones: [] };
  let p = 12, taux = 16000, data = null;
  while (p + 8 <= wav.length) {
    const id = wav.toString('ascii', p, p + 4), taille = wav.readUInt32LE(p + 4);
    if (id === 'fmt ') taux = wav.readUInt32LE(p + 12);
    if (id === 'data') { data = wav.subarray(p + 8, Math.min(wav.length, p + 8 + taille)); break; }
    p += 8 + taille + (taille % 2);
  }
  if (!data) return { duree: 0, zones: [] };
  const n = Math.floor(data.length / 2), trame = Math.round(taux * 0.02), zones = [];
  let cours = null;
  // Bords de l'extrait : la parole y est-elle coupée ? (dans les 60 premières ou dernières ms)
  const bords = { debutParle: false, finParle: false };
  for (let i = 0; i + trame <= n; i += trame) {
    let e = 0; for (let j = i; j < i + trame; j++) { const v = data.readInt16LE(j * 2) / 32768; e += v * v; }
    const parle = 10 * Math.log10(e / trame + 1e-12) > -35, t = i / taux;
    if (parle && i < 3 * trame) bords.debutParle = true;
    if (parle && i + 4 * trame > n) bords.finParle = true;
    if (parle) { if (cours && t - cours.fin <= 0.35) cours.fin = t + 0.02; else { cours = { debut: t, fin: t + 0.02 }; zones.push(cours); } }
  }
  return { duree: n / taux, zones: zones.filter(z => z.fin - z.debut >= 0.2), ...bords };
}

function json(res, code, objet) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' });
  res.end(JSON.stringify(objet));
}

// /groq-nn/ : la même API, mais Whisper « entend » le premier extrait en norvégien (comme un passage de musique
// mal reconnu), puis du français. Sert à vérifier qu'une langue mal entendue ne déclenche pas de traduction.
let appelsNn = 0, appelsLents = 0, appelsDesordre = 0;
// /groq-desordre/ : chaque réplique dit de quel appel elle vient (« Morceau 2, réplique 1. ») et le premier appel répond
// 5 s en retard : le deuxième revient avant lui (l'écoute directe doit quand même afficher dans l'ordre).
// /groq-en/ : pareil, mais le premier extrait est « entendu » en anglais (l'intro musicale d'un film français).
function langueEntendue(chemin, imposee) {
  if (imposee) return { fr: 'french', en: 'english' }[imposee] || imposee;
  if (chemin.startsWith('/groq-nn/')) return appelsNn++ === 0 ? 'nynorsk' : 'french';
  if (chemin.startsWith('/groq-en/')) return appelsNn++ === 0 ? 'english' : 'french';
  // /groq-intro-en/ : les TROIS premiers extraits écoutés librement sont « entendus » en anglais (générique, musique),
  // puis du français (vu le 30 nov. sur un épisode en VF). Trois : avec deux extraits chez Groq à la fois, l'anglais
  // est sûr d'être retenu avant la première réponse française (deux faisaient de l'ordre des réponses un hasard)
  if (chemin.startsWith('/groq-intro-en/')) return appelsNn++ < 3 ? 'english' : 'french';
  // /groq-yo/ : un film en anglais avec un passage en yoruba (question du 2 déc.) : les quatre premiers extraits écoutés
  // librement sont « entendus » en anglais (assez pour retenir l'anglais malgré un titre en français, puis l'imposer), les
  // deux suivants en yoruba, puis de nouveau en anglais
  if (chemin.startsWith('/groq-yo/')) { const n = appelsNn++; return n < 4 || n >= 6 ? 'english' : 'yoruba'; }
  return 'english';
}

// Modèles du faux Groq, comme le vrai au 30 nov. 2026 (doc : rate-limits, deprecations) : les Llama 3.x sont coupés
// depuis le 16 août 2026 et répondent « model_decommissioned » ; un nom inconnu, « model_not_found ». Le faux Groq
// acceptait tout modèle : c'est ce qui avait caché que la traduction et la ponctuation ne marchaient plus (30 nov.).
// POST /__groq règle : retires (modèles coupés en plus), limites ({ modèle: secondes } → 429 + retry-after),
// refuseSchema (une demande avec json_schema est refusée, 400), oublier (numéros de lignes que la traduction « oublie »,
// comme un vrai modèle qui fusionne deux lignes). Remis à zéro avec le journal.
const MODELES_ACTIFS = ['whisper-large-v3-turbo', 'whisper-large-v3', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const MODELES_COUPES = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const GROQ_DEFAUT = () => ({ retires: [], limites: {}, refuseSchema: false, oublier: [], panneTraduction: false, lenteurTraduction: 0 });
let groq = GROQ_DEFAUT();
function refusModele(res, modele) {
  const m = String(modele || '');
  if (MODELES_COUPES.includes(m) || groq.retires.includes(m)) {
    journal.push({ type: 'groq-modele-coupe', quand: Date.now(), modele: m });
    json(res, 400, { error: { message: 'The model `' + m + '` has been decommissioned and is no longer supported. Please refer to https://console.groq.com/docs/deprecations for a recommendation on which model to use instead.', type: 'invalid_request_error', code: 'model_decommissioned' } });
    return true;
  }
  if (!MODELES_ACTIFS.includes(m)) {
    journal.push({ type: 'groq-modele-inconnu', quand: Date.now(), modele: m });
    json(res, 404, { error: { message: 'The model `' + m + '` does not exist or you do not have access to it.', type: 'invalid_request_error', code: 'model_not_found' } });
    return true;
  }
  if (groq.limites[m]) {
    journal.push({ type: 'groq-limite', quand: Date.now(), modele: m });
    res.writeHead(429, { 'Content-Type': 'application/json', 'retry-after': String(groq.limites[m]) }).end(JSON.stringify({ error: { message: 'Rate limit reached for model `' + m + '`: tokens per day (TPD)', type: 'tokens', code: 'rate_limit_exceeded' } }));
    return true;
  }
  return false;
}

async function fausseApi(req, res, chemin) {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST' }).end(); return; }
  if (req.headers.authorization !== 'Bearer gsk_test') { json(res, 401, { error: { message: 'Invalid API Key', code: 'invalid_api_key' } }); return; }
  if (chemin.endsWith('/models')) {
    journal.push({ type: 'groq-liste', quand: Date.now() });
    json(res, 200, { object: 'list', data: MODELES_ACTIFS.filter((m) => !groq.retires.includes(m)).map((id) => ({ id, object: 'model', active: true })) });
    return;
  }
  if (chemin.endsWith('/audio/transcriptions')) {
    const champs = lireMultipart(await lireCorps(req), req.headers['content-type']);
    if (refusModele(res, champs.model)) return;
    // /groq-lent/ : les deux premières transcriptions ne répondent jamais (un appel bloqué ne doit pas figer la pré-écoute)
    // /groq-limite/ : chaque transcription tombe sur la limite du jour (Groq demande d'attendre 2 h)
    if (chemin.startsWith('/groq-lent/') && appelsLents++ < 2) { journal.push({ type: 'transcription-bloquee', quand: Date.now() }); return; }
    if (chemin.startsWith('/groq-limite/')) {
      journal.push({ type: 'transcription-limite', quand: Date.now() });
      res.writeHead(429, { 'Content-Type': 'application/json', 'retry-after': '7200' }).end(JSON.stringify({ error: { message: 'Rate limit reached for model whisper-large-v3-turbo: requests per day (RPD)' } }));
      return;
    }
    const { duree, zones, debutParle, finParle } = zonesDeParole(champs.file);
    const appel = chemin.startsWith('/groq-desordre/') ? ++appelsDesordre : 0;
    const dire = (i) => (appel ? ['Morceau', `${appel},`, 'réplique', `${i + 1}.`] : ['Réplique', 'entendue', `${i + 1}.`]);
    // /groq-chant/ : Whisper entoure ses répliques de notes de musique, comme il le fait sur une chanson (demande du 4 déc.)
    const chante = chemin.startsWith('/groq-chant/');
    const segments = zones.map((z, i) => ({ id: i, seek: 0, start: +z.debut.toFixed(2), end: +z.fin.toFixed(2), text: ' ' + (chante ? '♪ ' : '') + dire(i).join(' ') + (chante ? ' ♪' : ''), tokens: [], temperature: 0, avg_logprob: -0.2, compression_ratio: 1.1, no_speech_prob: 0.02 }));
    const words = zones.flatMap((z, i) => { const m = dire(i), d = (z.fin - z.debut) / m.length; return m.map((w, k) => ({ word: w, start: +(z.debut + k * d).toFixed(2), end: +(z.debut + (k + 1) * d).toFixed(2) })); });
    if (appel === 1) await new Promise((ok) => setTimeout(ok, 5000));
    const langue = langueEntendue(chemin, champs.language);
    journal.push({ type: 'transcription', quand: Date.now(), duree: +duree.toFixed(2), zones: zones.length, modele: champs.model, langue: champs.language || null, entendue: langue, debutParle, finParle, ...(appel ? { appel } : {}) });
    json(res, 200, { task: 'transcribe', language: langue, duration: duree, text: segments.map(s => s.text).join(''), segments, words });
    return;
  }
  if (chemin.endsWith('/chat/completions')) {
    const corps = JSON.parse((await lireCorps(req)).toString('utf8') || '{}');
    if (refusModele(res, corps.model)) return;
    // Comme le vrai : réglages de raisonnement de GPT-OSS seulement ; schéma JSON « strict » complet
    const rf = corps.response_format || {};
    const forme = rf.type === 'json_schema' ? 'schema' : rf.type === 'json_object' ? 'json' : 'texte';
    if (forme === 'schema' && (groq.refuseSchema || !rf.json_schema || !rf.json_schema.schema)) {
      journal.push({ type: 'groq-refus', quand: Date.now(), modele: corps.model });
      json(res, 400, { error: { message: '`response_format.json_schema` is not supported with this model', type: 'invalid_request_error', code: 'invalid_request_error' } });
      return;
    }
    if ('reasoning_effort' in corps && (!/gpt-oss/.test(corps.model) || !['low', 'medium', 'high'].includes(corps.reasoning_effort))) {
      json(res, 400, { error: { message: '`reasoning_effort` is not supported with this model', type: 'invalid_request_error' } });
      return;
    }
    const reglage = { forme, raisonnement: corps.reasoning_effort || null, raisonnementRendu: corps.include_reasoning !== false, strict: forme === 'schema' ? !!rf.json_schema.strict : null };
    const dernier = [...(corps.messages || [])].reverse().find(m => m.role === 'user');
    let demande = {}; try { demande = JSON.parse(dernier?.content || '{}'); } catch { /* texte libre */ }
    if (demande.ponctuer) {
      // Fausse ponctuation : majuscule, virgule après le 4e mot (phrases longues), « ? » (à la française, après une
      // espace) ou « . » à la fin — mêmes mots. Répond après 400 ms, comme un vrai modèle : la version rapide de
      // l'extension a le temps de s'afficher avant d'être remplacée.
      const mots = String(demande.texte || '').trim().split(/\s+/);
      if (mots.length > 7) mots[3] += ',';
      // Un vrai modèle « corrige » parfois des mots : ici « neuf heures » devient « 21 h » (autant de mots),
      // réponse que l'extension doit refuser
      let texte = mots.join(' ').replace('neuf heures', '21 h');
      texte = texte.charAt(0).toUpperCase() + texte.slice(1) + (/^est-ce/i.test(texte) ? ' ?' : '.');
      await new Promise((ok) => setTimeout(ok, 400));
      journal.push({ type: 'ponctuation', quand: Date.now(), modele: corps.model, langue: demande.langue || null, texte, ...reglage });
      json(res, 200, { choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({ texte }) }, finish_reason: 'stop' }] });
      return;
    }
    if (groq.panneTraduction) {   // règle « panneTraduction » : le service de traduction tombe, puis revient
      journal.push({ type: 'traduction-panne', quand: Date.now() });
      json(res, 503, { error: { message: 'Service Unavailable', type: 'internal_server_error' } });
      return;
    }
    if (groq.lenteurTraduction) await new Promise((ok) => setTimeout(ok, groq.lenteurTraduction));
    // Même nombre de mots que l'original (« [fr]Réplique entendue 1. »), chaque ligne avec son numéro
    const recues = (demande.lignes || []).map((l, i) => (typeof l === 'string' ? { n: i + 1, texte: l } : l));
    const lignes = recues.filter(l => !groq.oublier.includes(l.n)).map(l => ({ n: l.n, texte: `[${demande.cible || '?'}]${l.texte}` }));
    journal.push({ type: 'traduction', quand: Date.now(), lignes: lignes.length, modele: corps.model, cible: demande.cible || null, numerotees: recues.every((l, i) => l.n === i + 1), ...reglage });
    json(res, 200, { choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({ lignes }) }, finish_reason: 'stop' }] });
    return;
  }
  json(res, 404, { error: { message: 'Route inconnue' } });
}

// Faux OpenSubtitles (API REST v1) : le test pose les candidats (POST /__opensubtitles), la fausse API les sert.
// Comme le vrai : sans « Api-Key », 403 ; quota épuisé, 406 au téléchargement.
let os = { candidats: [], quota: false };
async function fauxOpenSubtitles(req, res, url, chemin) {
  const cle = req.headers['api-key'] || '';
  if (chemin === '/opensubtitles/api/v1/subtitles' && req.method === 'GET') {
    journal.push({ type: 'os-recherche', quand: Date.now(), requete: url.search.slice(1), cle: !!cle, agent: req.headers['x-user-agent'] || '' });
    if (!cle) { json(res, 403, { message: 'You cannot consume this service' }); return; }
    if (os.delai) await new Promise((ok) => setTimeout(ok, os.delai));   // recherche lente : pour poser une course
    json(res, 200, { total_count: os.candidats.length, data: os.candidats.map((c) => ({ id: String(c.id), type: 'subtitle', attributes: {
      language: c.langue || 'fr', download_count: c.telechargements || 0, hearing_impaired: !!c.malentendants, ai_translated: !!c.ia, machine_translated: false,
      release: c.nom, files: [{ file_id: c.id, file_name: c.nom + '.srt' }] } })) });
    return;
  }
  if (chemin === '/opensubtitles/api/v1/download' && req.method === 'POST') {
    const corps = JSON.parse((await lireCorps(req)).toString() || '{}');
    journal.push({ type: 'os-telechargement', quand: Date.now(), id: corps.file_id, cle: !!cle });
    if (!cle) { json(res, 403, { message: 'You cannot consume this service' }); return; }
    if (os.quota) { json(res, 406, { message: 'You have downloaded your allowed 5 subtitles for 24h' }); return; }
    json(res, 200, { link: 'http://127.0.0.1:' + PORT + '/opensubtitles/fichier/' + corps.file_id, file_name: corps.file_id + '.srt', remaining: 4 });
    return;
  }
  const m = /^\/opensubtitles\/fichier\/(\d+)$/.exec(chemin);
  const c = m && os.candidats.find((x) => String(x.id) === m[1]);
  if (c) { res.writeHead(200, { 'Content-Type': 'application/x-subrip' }).end(c.texte); return; }
  json(res, 404, { message: 'introuvable' });
}

// Faux addons.mozilla.org (API v5, signature « non listée ») pour outils/signer.mjs. Comme le vrai : chaque appel
// porte un jeton JWT HS256 (clé « user:1:1 », secret « secret-test », 5 min au plus), sinon 401. POST /__amo règle
// le scénario : { rejet: true } (validation refusée), { refus: true } (version refusée après coup).
let amo = { rejet: false, refus: false, envois: {} };
function jwtValide(req) {
  const m = /^JWT ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const attendue = createHmac('sha256', 'secret-test').update(m[1] + '.' + m[2]).digest('base64url');
  try {
    const tete = JSON.parse(Buffer.from(m[1], 'base64url')), corps = JSON.parse(Buffer.from(m[2], 'base64url'));
    return m[3] === attendue && tete.alg === 'HS256' && corps.iss === 'user:1:1' && corps.jti && corps.exp - corps.iat <= 300 && corps.exp >= Date.now() / 1000;
  } catch (e) { return false; }
}
async function fauxMozilla(req, res, chemin) {
  if (!jwtValide(req)) { journal.push({ type: 'amo-refuse', chemin }); json(res, 401, { detail: 'Incorrect authentication credentials.' }); return; }
  const base = '/amo/api/v5';
  if (chemin === base + '/addons/upload/' && req.method === 'POST') {
    const champs = lireMultipart(await lireCorps(req), req.headers['content-type']);
    const uuid = 'envoi-' + (Object.keys(amo.envois).length + 1);
    amo.envois[uuid] = champs.upload;
    journal.push({ type: 'amo-envoi', canal: champs.channel, taille: champs.upload ? champs.upload.length : 0 });
    json(res, 201, { uuid, channel: champs.channel, processed: false, submitted: false, valid: false, validation: null });
    return;
  }
  const u = new RegExp('^' + base + '/addons/upload/([\\w-]+)/$').exec(chemin);
  if (u && req.method === 'GET') {
    journal.push({ type: 'amo-validation' });
    json(res, 200, { uuid: u[1], processed: true, valid: !amo.rejet, validation: { messages: amo.rejet ? [{ type: 'error', message: 'Version 0.7.3 already exists.' }] : [] } });
    return;
  }
  // Fiche publique (canal « listé ») : textes et catégories, puis politique de confidentialité
  const fiche = new RegExp('^' + base + '/addons/addon/([^/]+)/(eula_policy/)?$').exec(chemin);
  if (fiche && req.method === 'PATCH') {
    const corps = JSON.parse((await lireCorps(req)).toString() || '{}');
    if (fiche[2]) journal.push({ type: 'amo-confidentialite', langues: Object.keys(corps.privacy_policy || {}), longueur: (corps.privacy_policy || {}).fr ? corps.privacy_policy.fr.length : 0 });
    else journal.push({ type: 'amo-fiche', guid: decodeURIComponent(fiche[1]), categories: corps.categories, resumes: Object.keys(corps.summary || {}), descriptions: Object.keys(corps.description || {}) });
    json(res, 200, { guid: decodeURIComponent(fiche[1]) });
    return;
  }
  const v = new RegExp('^' + base + '/addons/addon/([^/]+)/versions/(?:(\\d+)/)?$').exec(chemin);
  if (v && req.method === 'POST' && !v[2]) {
    const corps = JSON.parse((await lireCorps(req)).toString() || '{}');
    journal.push({ type: 'amo-version', guid: decodeURIComponent(v[1]), envoi: corps.upload, ...(corps.license ? { licence: corps.license, compatibilite: corps.compatibility, notes: !!corps.approval_notes } : {}) });
    json(res, 201, { id: 77, version: '0.0.0', file: { status: 'unreviewed', url: null } });
    return;
  }
  if (v && req.method === 'GET' && v[2]) {
    json(res, 200, { id: 77, file: amo.refus ? { status: 'disabled', url: null } : { status: 'public', url: 'http://127.0.0.1:' + PORT + '/amo/fichier/77.xpi' } });
    return;
  }
  if (chemin === '/amo/fichier/77.xpi') {
    // Comme Mozilla : le paquet envoyé, plus ses fichiers de signature, et le manifeste réécrit (accents échappés)
    const entrees = lireZip(Object.values(amo.envois).pop());
    const fichiers = Object.entries(entrees).map(([nom, donnees]) => ({ nom, donnees: nom === 'manifest.json' ? Buffer.from(JSON.stringify(JSON.parse(donnees)).replace(/[\u0080-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))) : donnees }));
    for (const nom of ['META-INF/cose.manifest', 'META-INF/cose.sig', 'META-INF/manifest.mf', 'META-INF/mozilla.sf', 'META-INF/mozilla.rsa']) fichiers.push({ nom, donnees: Buffer.from('fausse signature') });
    journal.push({ type: 'amo-telechargement' });
    res.writeHead(200, { 'Content-Type': 'application/x-xpinstall' }).end(zip(fichiers));
    return;
  }
  json(res, 404, { detail: 'Not found.' });
}

// Faux YouTube (sous-titres du lecteur, 2 déc.) : comme le vrai, une réponse VIDE sans le jeton « pot » du lecteur. Le
// texte vient de film.srt (l'anglais du créateur) ; autre langue : « [es] … » ; traduit par YouTube (tlang) : « (fr) … » ;
// automatiques (kind=asr) : en minuscules, sans ponctuation. Format json3, comme le lecteur le demande.
function fauxTimedtext(res, url) {
  const q = url.searchParams, lang = q.get('lang'), tlang = q.get('tlang'), asr = q.get('kind') === 'asr', pot = !!q.get('pot');
  journal.push({ type: 'timedtext', quand: Date.now(), lang, tlang, asr, pot, fmt: q.get('fmt') });
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  if (!pot) { res.end(''); return; }
  const blocs = readFileSync(join(ici, 'medias', 'film.srt'), 'utf8').trim().split(/\r?\n\r?\n/);
  const sec = (x) => { const [h, m, s2] = x.trim().replace(',', '.').split(':'); return +h * 3600 + +m * 60 + +s2; };
  const events = blocs.map((b) => {
    const [, temps, ...texte] = b.split(/\r?\n/);
    const [d, fi] = temps.split('-->').map(sec);
    let t = texte.join('\n');
    if (asr) t = t.toLowerCase().replace(/[.,!?]/g, '');
    if (lang !== 'en') t = '[' + lang + '] ' + t;
    if (tlang) t = '(' + tlang + ') ' + t;
    return { tStartMs: Math.round(d * 1000), dDurationMs: Math.round((fi - d) * 1000), segs: [{ utf8: t }] };
  });
  res.end(JSON.stringify({ wireMagic: 'pb3', events: [{ tStartMs: 0, dDurationMs: 1, id: 1 }, ...events] }));
}

export function demarrer(port = PORT) {
  const serveur = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const chemin = decodeURIComponent(url.pathname);
      if (chemin === '/__sante') { res.writeHead(200).end('ok'); return; }
      if (chemin === '/__journal') { const copie = journal.slice(); if (url.searchParams.has('vider')) { journal.length = 0; appelsNn = 0; appelsLents = 0; appelsDesordre = 0; groq = GROQ_DEFAUT(); } json(res, 200, copie); return; }
      if (chemin === '/__groq' && req.method === 'POST') { groq = { ...GROQ_DEFAUT(), ...JSON.parse((await lireCorps(req)).toString() || '{}') }; json(res, 200, { ok: true }); return; }
      if (/^\/groq(-nn|-en|-intro-en|-lent|-limite|-desordre|-yo|-chant)?\//.test(chemin)) { await fausseApi(req, res, chemin); return; }
      if (chemin === '/__opensubtitles' && req.method === 'POST') { os = { candidats: [], quota: false, ...JSON.parse((await lireCorps(req)).toString() || '{}') }; json(res, 200, { ok: true }); return; }
      if (chemin.startsWith('/opensubtitles/')) { await fauxOpenSubtitles(req, res, url, chemin); return; }
      if (chemin === '/api/timedtext') { fauxTimedtext(res, url); return; }
      if (chemin === '/__amo' && req.method === 'POST') { amo = { rejet: false, refus: false, envois: {}, ...JSON.parse((await lireCorps(req)).toString() || '{}') }; json(res, 200, { ok: true }); return; }
      if (chemin.startsWith('/amo/')) { await fauxMozilla(req, res, chemin); return; }
      // Faux GitHub (dépôt public) : « dernière version » renvoie vers la page de la version ; le journal note si une
      // session (cookie) est arrivée : Réplique ne doit jamais en envoyer. ?absent=1 : page introuvable.
      if (chemin === '/depot/releases/latest') {
        const session = /(?:^|;\s*)session_depot=ok(?:;|$)/.test(req.headers.cookie || '');
        journal.push({ type: 'versions', quand: Date.now(), session });
        if (url.searchParams.get('absent')) { res.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>Not Found</h1>'); return; }
        res.writeHead(302, { Location: '/depot/releases/tag/v' + (url.searchParams.get('v') || '9.9.9') }).end();
        return;
      }
      if (chemin.startsWith('/depot/releases/tag/')) { res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Version</h1>'); return; }
      // La liste des mises à jour de Firefox (jointe à une version seulement avec le .xpi signé) ; ?absent=1 : pas encore là
      if (chemin === '/depot/updates.json') {
        journal.push({ type: 'liste-maj', quand: Date.now() });
        if (url.searchParams.get('absent')) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not Found'); return; }
        const v = url.searchParams.get('v') || '9.9.9';
        json(res, 200, { addons: { 'replique@landrytchouela.com': { updates: [{ version: v, update_link: 'http://127.0.0.1:' + PORT + '/depot/replique-' + v + '-firefox.xpi' }] } } });
        return;
      }
      // Le lecteur de test, servi avec les règles d'écriture strictes de YouTube (Trusted Types)
      if (chemin === '/pages/video-tt.html') { servirFichier(req, res, join(ici, 'pages', 'video.html'), { 'Content-Security-Policy': "require-trusted-types-for 'script'" }); return; }
      if (FICHIERS[chemin]) { servirFichier(req, res, FICHIERS[chemin]); return; }
      for (const [prefixe, dossier] of Object.entries(DOSSIERS)) {
        if (chemin.startsWith(prefixe)) {
          const cible = normalize(join(dossier, chemin.slice(prefixe.length)));
          if (!cible.startsWith(dossier)) { res.writeHead(403).end(); return; }
          servirFichier(req, res, cible);
          return;
        }
      }
      res.writeHead(404).end('Introuvable');
    } catch (e) {
      res.writeHead(500).end(String(e && e.stack || e));
    }
  });
  return new Promise(ok => serveur.listen(port, () => ok(serveur)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  demarrer().then(() => console.log(`Serveur de test : http://127.0.0.1:${PORT}/pages/ (et http://localhost:${PORT})`));
  if (!existsSync(join(ici, 'medias', 'repliques.json'))) console.warn('Médias absents : lance « npm run medias ».');
}
