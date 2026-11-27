// Service de fond : appels à Groq (Whisper pour la parole, Llama pour la traduction),
// traduction intégrée de Chrome (document hors écran) et état des vidéos de chaque onglet pour le panneau.
const API_DEFAUT = 'https://api.groq.com/openai/v1';
const MODELE_PAROLE = 'whisper-large-v3-turbo';
const MODELE_TRADUCTION = 'llama-3.3-70b-versatile';
const NOMS = { fr: 'français', en: 'anglais' };

const cleOnglet = (id) => 'onglet-' + id;

async function config() {
  const d = await chrome.storage.local.get(['cleGroq', 'apiBase']);
  return { cle: String(d.cleGroq || '').trim(), api: String(d.apiBase || API_DEFAUT).replace(/\/+$/, '') };
}

// Délai maximum de chaque appel (revue du 27 nov.) : la pré-écoute n'envoie que deux extraits à la fois ; deux appels
// bloqués la figeaient pour le reste du film. Réglable pour les tests (delaiGroq, en ms).
async function delaiMax(defaut) {
  let ms = defaut;
  try { const d = await chrome.storage.local.get('delaiGroq'); if (+d.delaiGroq > 0) ms = +d.delaiGroq; } catch (e) { /* rien */ }
  return AbortSignal.timeout(ms);
}
const tropLong = (e) => !!e && (e.name === 'TimeoutError' || e.name === 'AbortError');

// Les écritures d'état passent une à la fois (plusieurs cadres peuvent écrire en même temps)
let file = Promise.resolve();
const enFile = (fn) => { const p = file.then(fn, fn); file = p.catch(() => {}); return p; };

function enregistrerEtat(msg, exp) {
  const id = exp.tab && exp.tab.id;
  if (id === undefined || id < 0) return { ok: false };
  return enFile(async () => {
    const k = cleOnglet(id);
    const d = (await chrome.storage.session.get(k))[k] || {};
    const cadre = exp.frameId || 0;
    if (msg.etat && msg.etat.video) d[cadre] = { ...msg.etat, cadreId: cadre, maj: Date.now() };
    else delete d[cadre];
    await chrome.storage.session.set({ [k]: d });
    return { ok: true };
  });
}

chrome.tabs.onRemoved.addListener((id) => { enFile(() => chrome.storage.session.remove(cleOnglet(id))); });
chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === 'loading' && info.url) enFile(() => chrome.storage.session.remove(cleOnglet(id))); });

function base64VersOctets(b64) {
  const s = atob(b64), u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

async function erreurHttp(r) {
  if (r.status === 401 || r.status === 403) return { ok: false, code: 'cle', erreur: 'La clé Groq est refusée. Vérifie-la dans le panneau.' };
  if (r.status === 429) return { ok: false, code: 'limite', attente: +(r.headers.get('retry-after') || 20), erreur: 'Limite gratuite de Groq atteinte pour le moment.' };
  let detail = '';
  try { detail = (await r.json()).error.message; } catch (e) { /* rien */ }
  return { ok: false, code: 'http', erreur: 'Groq a répondu ' + r.status + (detail ? ' : ' + detail : '.') };
}

// Groq gratuit accepte 20 transcriptions par minute : on en garde 18 au plus, en attendant son tour si besoin
// (un lecteur qui a chargé 2 minutes d'avance donnerait sinon une dizaine d'extraits d'un coup).
const envois = [];
async function creneau() {
  for (;;) {
    const t = Date.now();
    while (envois.length && t - envois[0] > 60_000) envois.shift();
    if (envois.length < 18) { envois.push(t); return; }
    await new Promise((ok) => setTimeout(ok, 60_000 - (t - envois[0]) + 50));
  }
}

async function transcrire({ wav, langue }) {
  const { cle, api } = await config();
  if (!cle) return { ok: false, code: 'cle', erreur: 'Ajoute ta clé Groq dans le panneau pour le mode précis.' };
  await creneau();
  const fd = new FormData();
  fd.append('file', new Blob([base64VersOctets(wav)], { type: 'audio/wav' }), 'extrait.wav');
  fd.append('model', MODELE_PAROLE);
  fd.append('response_format', 'verbose_json');
  fd.append('timestamp_granularities[]', 'word');
  fd.append('timestamp_granularities[]', 'segment');
  fd.append('temperature', '0');
  if (langue === 'fr' || langue === 'en') fd.append('language', langue);
  let r;
  try { r = await fetch(api + '/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + cle }, body: fd, signal: await delaiMax(30_000) }); }
  catch (e) { return tropLong(e) ? { ok: false, code: 'delai', erreur: 'Groq met trop de temps à répondre : nouvel essai dans un instant.' } : { ok: false, code: 'reseau', erreur: 'Groq est injoignable : vérifie ta connexion.' }; }
  if (!r.ok) return erreurHttp(r);
  const j = await r.json();
  return { ok: true, langue: j.language || null, segments: j.segments || [], mots: j.words || [] };
}

async function traduireGroq({ de, vers, lignes }) {
  const { cle, api } = await config();
  if (!cle) return { ok: false, code: 'cle' };
  const corps = {
    model: MODELE_TRADUCTION,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: 'Tu traduis des sous-titres de film du ' + (NOMS[de] || de) + ' vers le ' + (NOMS[vers] || vers) + '. ' +
          'Réponds uniquement en JSON : {"lignes": [...]}, avec exactement une traduction par ligne reçue, dans le même ordre. ' +
          'Style de sous-titre : naturel, court, fidèle au ton et au registre. Ne fusionne pas et ne sépare pas les lignes.',
      },
      { role: 'user', content: JSON.stringify({ source: de, cible: vers, lignes }) },
    ],
  };
  let r;
  try { r = await fetch(api + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + cle, 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: await delaiMax(30_000) }); }
  catch (e) { return { ok: false, code: 'reseau' }; }
  if (!r.ok) return erreurHttp(r);
  try {
    const j = await r.json();
    const sortie = JSON.parse(j.choices[0].message.content);
    if (!Array.isArray(sortie.lignes) || sortie.lignes.length !== lignes.length) return { ok: false, code: 'format' };
    return { ok: true, lignes: sortie.lignes.map(String) };
  } catch (e) { return { ok: false, code: 'format' }; }
}

// Écoute directe : la reconnaissance gratuite de Chrome n'a pas de ponctuation ; Llama la remet,
// sans changer un mot (sinon on garde la phrase telle quelle). Modèle rapide, 25 demandes par minute au plus.
const MODELE_PONCTUATION = 'llama-3.1-8b-instant';
const demandesPonctuation = [];
async function ponctuer({ langue, texte }) {
  const { cle, api } = await config();
  if (!cle || !texte) return { ok: false, code: 'cle' };
  const t = Date.now();
  while (demandesPonctuation.length && t - demandesPonctuation[0] > 60_000) demandesPonctuation.shift();
  if (demandesPonctuation.length >= 25) return { ok: false, code: 'limite' };
  demandesPonctuation.push(t);
  const corps = {
    model: MODELE_PONCTUATION,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: 'Tu remets la ponctuation et les majuscules d’une transcription orale en ' + (NOMS[langue] || 'français') + '. ' +
          'Garde exactement les mêmes mots, dans le même ordre : n’ajoute, ne retire et ne corrige aucun mot. ' +
          'Réponds uniquement en JSON : {"texte": "..."}.',
      },
      { role: 'user', content: JSON.stringify({ ponctuer: true, langue, texte }) },
    ],
  };
  let r;
  try { r = await fetch(api + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + cle, 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: await delaiMax(30_000) }); }
  catch (e) { return { ok: false, code: 'reseau' }; }
  if (!r.ok) return erreurHttp(r);
  try {
    const sortie = String(JSON.parse((await r.json()).choices[0].message.content).texte || '').trim();
    const memesMots = (a, b) => { const n = (x) => String(x).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, ''); return n(a) === n(b); };
    if (!sortie || !memesMots(sortie, texte)) return { ok: false, code: 'mots-changes' };
    return { ok: true, texte: sortie };
  } catch (e) { return { ok: false, code: 'format' }; }
}

// La traduction intégrée de Chrome vit dans un document hors écran (les cadres d'autres sites n'y ont pas toujours accès)
let creation = null;
async function documentTraduction() {
  if (chrome.runtime.getContexts) {
    const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (ctx.length) return;
  }
  if (!creation) {
    creation = chrome.offscreen.createDocument({
      url: 'traduction.html',
      reasons: ['DOM_PARSER'],
      justification: 'Traduire les sous-titres avec la traduction intégrée de Chrome, sur l’ordinateur.',
    }).catch((e) => { if (!/single offscreen|only a single|already/i.test(String(e && e.message))) throw e; })
      .finally(() => { creation = null; });
  }
  await creation;
}
async function traduireLocal({ de, vers, textes }) {
  if (!chrome.offscreen) return { ok: false, code: 'indisponible' };   // Firefox : pas de traduction intégrée
  try {
    await documentTraduction();
    const r = await chrome.runtime.sendMessage({ cible: 'traduction', de, vers, textes });
    return r || { ok: false, code: 'indisponible' };
  } catch (e) { return { ok: false, code: 'indisponible', erreur: String(e && e.message || e) }; }
}

async function testerCle({ cle }) {
  const { api } = await config();
  try {
    const r = await fetch(api + '/models', { headers: { Authorization: 'Bearer ' + String(cle || '').trim() }, signal: await delaiMax(15_000) });
    if (r.ok) return { ok: true };
    return erreurHttp(r);
  } catch (e) { return { ok: false, code: 'reseau', erreur: 'Groq est injoignable : vérifie ta connexion.' }; }
}

// ---------- OpenSubtitles : trouver le fichier de sous-titres d'un film (demande du 25 nov.) ----------
// La clé de la personne (gratuite, « API consumer » sur opensubtitles.com) reste dans son navigateur.
// Le service exige les paramètres en minuscules et dans l'ordre alphabétique (sinon il redirige).
const OS_DEFAUT = 'https://api.opensubtitles.com/api/v1';
async function configOS() {
  const d = await chrome.storage.local.get(['cleOpenSubtitles', 'apiOpenSubtitles']);
  return { cle: String(d.cleOpenSubtitles || '').trim(), api: String(d.apiOpenSubtitles || OS_DEFAUT).replace(/\/+$/, '') };
}
// Le nom de l'application : un navigateur remplace « User-Agent » par le sien ; OpenSubtitles lit alors « X-User-Agent »
const AGENT_OS = () => 'Replique v' + chrome.runtime.getManifest().version;
const enTetesOS = (cle) => ({ 'Api-Key': cle, 'User-Agent': AGENT_OS(), 'X-User-Agent': AGENT_OS(), Accept: 'application/json' });
const requeteOS = (p) => Object.keys(p).filter((k) => p[k] !== null && p[k] !== undefined && p[k] !== '').sort()
  .map((k) => k + '=' + encodeURIComponent(String(p[k]).toLowerCase())).join('&');
function codeOS(r) { return r.status === 401 || r.status === 403 ? 'cle' : r.status === 406 || r.status === 429 ? 'quota' : 'http-' + r.status; }

async function chercherSousTitres({ titre, annee, saison, episode, langue }, _exp, cleEssai) {
  const { cle: cleRangee, api } = await configOS();
  const cle = cleEssai || cleRangee;
  if (!cle) return { ok: false, code: 'sans-cle' };
  const p = { query: titre, languages: langue, year: annee };
  if (saison) { p.season_number = saison; p.episode_number = episode; }
  let r;
  try { r = await fetch(api + '/subtitles?' + requeteOS(p), { headers: enTetesOS(cle), signal: await delaiMax(20_000) }); } catch (e) { return { ok: false, code: 'reseau' }; }
  if (!r.ok) return { ok: false, code: codeOS(r) };
  const j = await r.json().catch(() => ({}));
  // Les meilleurs d'abord : pas de traduction automatique, sans descriptions des sons, les plus téléchargés
  const candidats = (j.data || []).map((d) => d.attributes || {})
    .filter((a) => a.files && a.files[0] && !a.ai_translated && !a.machine_translated && String(a.language || '').toLowerCase().startsWith(langue))
    .map((a) => ({ id: a.files[0].file_id, nom: a.release || a.files[0].file_name || 'OpenSubtitles', telechargements: +a.download_count || 0, malentendants: !!a.hearing_impaired }))
    .sort((x, y) => (x.malentendants - y.malentendants) || (y.telechargements - x.telechargements))
    .slice(0, 5);
  return { ok: true, candidats };
}

// Un fichier en UTF-8 de préférence ; sinon l'encodage des vieux .srt (Windows-1252)
function decoderTexte(octets) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(octets); } catch (e) { return new TextDecoder('windows-1252').decode(octets); }
}
async function telechargerSousTitres({ id }) {
  const { cle, api } = await configOS();
  if (!cle) return { ok: false, code: 'sans-cle' };
  try {
    const r = await fetch(api + '/download', { method: 'POST', headers: { ...enTetesOS(cle), 'Content-Type': 'application/json' }, body: JSON.stringify({ file_id: id }), signal: await delaiMax(20_000) });
    if (!r.ok) return { ok: false, code: codeOS(r) };
    const j = await r.json().catch(() => ({}));
    if (!j.link) return { ok: false, code: 'quota' };
    const f = await fetch(j.link, { signal: await delaiMax(20_000) });
    if (!f.ok) return { ok: false, code: 'http-' + f.status };
    return { ok: true, texte: decoderTexte(new Uint8Array(await f.arrayBuffer())), restants: j.remaining ?? null };
  } catch (e) { return { ok: false, code: 'reseau' }; }
}
// Vérifier une clé avant de l'enregistrer : une petite recherche (ne coûte aucun téléchargement)
async function testerCleOS({ cle }) {
  const r = await chercherSousTitres({ titre: 'inception', langue: 'en' }, null, String(cle || '').trim());
  if (r.ok) return { ok: true };
  return { ok: false, code: r.code, erreur: r.code === 'cle' ? 'Clé refusée par OpenSubtitles.' : r.code === 'reseau' ? 'OpenSubtitles est injoignable : vérifie ta connexion.' : 'OpenSubtitles ne répond pas (' + r.code + ').' };
}

// La police des sous-titres, en octets (base64) pour la page : voir chargerPolice dans contenu.js. Lue une fois.
let policeEnCache = null;
async function policeInter() {
  if (!policeEnCache) {
    const u8 = new Uint8Array(await (await fetch(chrome.runtime.getURL('polices/inter-latin.woff2'))).arrayBuffer());
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    policeEnCache = btoa(s);
  }
  return { b64: policeEnCache };
}

// Raccourcis clavier (chrome://extensions/shortcuts) : envoyés au cadre qui a la vidéo principale de l'onglet actif
async function executerCommande(nom, onglet) {
  const tab = onglet && onglet.id >= 0 ? onglet : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!tab || tab.id === undefined) return null;
  const k = cleOnglet(tab.id);
  let meilleur = null, max = -1;
  for (const c of Object.values((await chrome.storage.session.get(k))[k] || {})) {
    if (!c || !c.video) continue;
    const s = c.video.largeur * c.video.hauteur * (c.video.lecture ? 2 : 1) * (c.mode !== 'arret' ? 4 : 1);
    if (s > max) { max = s; meilleur = c; }
  }
  if (!meilleur) return null;
  try { return await chrome.tabs.sendMessage(tab.id, { type: 'commande', nom }, { frameId: meilleur.cadreId }); } catch (e) { return null; }
}
if (chrome.commands) chrome.commands.onCommand.addListener((nom, onglet) => { executerCommande(nom, onglet); });

const TRAITEMENTS = {
  etat: enregistrerEtat,
  transcrire,
  'traduire-groq': traduireGroq,
  ponctuer,
  'traduire-local': traduireLocal,
  'tester-cle': testerCle,
  'police?': policeInter,
  'chercher-st': (msg) => chercherSousTitres(msg),
  'telecharger-st': telechargerSousTitres,
  'tester-cle-os': testerCleOS,
  // Le titre de l'onglet, pour le script d'un lecteur intégré (le titre du cadre est souvent celui du lecteur)
  'titre?': (msg, exp) => ({ titre: (exp.tab && exp.tab.title) || '' }),
  // Le site de l'onglet, pour le script d'un lecteur intégré (Firefox ne le donne pas dans un cadre)
  'site?': (msg, exp) => { try { return { site: new URL(exp.tab.url).hostname || 'local' }; } catch (e) { return { site: null }; } },
};

chrome.runtime.onMessage.addListener((msg, exp, repondre) => {
  if (!msg || msg.cible || !TRAITEMENTS[msg.type]) return;
  Promise.resolve(TRAITEMENTS[msg.type](msg, exp))
    .then(repondre, (e) => repondre({ ok: false, code: 'interne', erreur: String(e && e.message || e) }));
  return true;
});
