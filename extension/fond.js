// Service de fond : appels à Groq (Whisper pour la parole, GPT-OSS pour la traduction et la ponctuation),
// traduction intégrée de Chrome (document hors écran) et état des vidéos de chaque onglet pour le panneau.
const API_DEFAUT = 'https://api.groq.com/openai/v1';
const NOMS = { fr: 'français', en: 'anglais' };

// ---------- Modèles de Groq ----------
// Groq retire des modèles (doc lue le 30 nov. 2026) : llama-3.3-70b-versatile (traduction) et llama-3.1-8b-instant
// (ponctuation) sont coupés depuis le 16 août 2026. Chaque appel échouait en silence : la traduction retombait sur
// celle de Chrome, ou sur le texte d'origine (« Traduction indisponible », vu le 30 nov.). Donc, pour chaque usage,
// une liste dans l'ordre de préférence : le premier modèle que Groq propose encore (sa liste, relue une fois par
// jour), puis le suivant si Groq dit qu'un modèle n'existe plus ou qu'il a atteint sa limite (chacun a la sienne).
const MODELES = {
  parole: ['whisper-large-v3-turbo', 'whisper-large-v3'],
  traduction: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
  ponctuation: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'],
};
const JOUR = 24 * 3600 * 1000;
let modelesConnus = null;   // { api, ids: Set, quand }
async function modelesDeGroq(cle, api, relire) {
  const t = Date.now();
  if (!relire && modelesConnus && modelesConnus.api === api && t - modelesConnus.quand < JOUR) return modelesConnus.ids;
  if (!relire && !modelesConnus) {
    const d = (await chrome.storage.local.get('modelesGroq')).modelesGroq;
    if (d && d.api === api && Array.isArray(d.ids) && t - d.quand < JOUR) { modelesConnus = { api, ids: new Set(d.ids), quand: d.quand }; return modelesConnus.ids; }
  }
  try {
    const r = await fetch(api + '/models', { headers: { Authorization: 'Bearer ' + cle }, signal: await delaiMax(15_000) });
    if (!r.ok) return modelesConnus && modelesConnus.api === api ? modelesConnus.ids : null;
    const ids = ((await r.json()).data || []).map((m) => m && m.id).filter(Boolean);
    modelesConnus = { api, ids: new Set(ids), quand: t };
    await chrome.storage.local.set({ modelesGroq: { api, ids, quand: t } });
    return modelesConnus.ids;
  } catch (e) { return modelesConnus && modelesConnus.api === api ? modelesConnus.ids : null; }
}
// D'abord ceux que la liste de Groq propose ; si elle n'en propose plus, on essaie quand même dans l'ordre (une liste
// lue pendant un retrait passager ne doit pas couper la traduction pour la journée)
async function modelePour(usage, cle, api, essayes) {
  const ids = await modelesDeGroq(cle, api);
  const restants = MODELES[usage].filter((m) => !essayes.has(m));
  return (ids && restants.find((m) => ids.has(m))) || restants[0] || null;
}
// Ce que Groq a fait de chaque usage, pour le diagnostic : modèle utilisé, réussites, échecs, dernier échec (son code
// et le message de Groq, qui ne contient rien de ce qu'on regarde)
// (gardé dans la session du navigateur : le service de fond s'endort et se réveille souvent)
let suiviLu = null;   // une seule lecture, partagée (deux notes rapprochées ne s'écrasent pas)
const suiviGroq = () => suiviLu || (suiviLu = chrome.storage.session.get('suiviGroq').then((d) => d.suiviGroq || {}, () => ({})));
function noter(usage, rep, modele) {
  suiviGroq().then((tout) => {
    const s = tout[usage] = tout[usage] || { ok: 0, echecs: 0 };
    if (rep.ok) { s.ok++; s.modele = modele; } else { s.echecs++; s.dernier = rep.code; s.detail = String(rep.erreur || '').slice(0, 200); s.quand = Date.now(); }
    chrome.storage.session.set({ suiviGroq: tout }).catch(() => {});
  });
}
// Forme simple (JSON libre, sans réglage de raisonnement) : prise après un refus de Groq, pour la suite
const formeSimple = {};

// Un appel pour un usage : faire(modele, cle, api, simple) lance la requête. Le modèle suivant si celui-ci n'existe
// plus ou a atteint sa limite ; une limite de quelques secondes sur tous, on attend une fois ; une demande refusée,
// on la refait une fois sous la forme simple.
async function appelGroq(usage, faire, options = {}) {
  const { cle, api } = await config();
  if (!cle) return { ok: false, code: 'cle', erreur: 'Ajoute ta clé Groq dans le panneau pour le mode précis.' };
  const essayes = new Set();
  let echec = null, attenteFaite = false;
  for (let tour = 0; tour < 3 * MODELES[usage].length + 3; tour++) {
    const m = await modelePour(usage, cle, api, essayes);
    if (!m) {
      // Tous essayés : une limite de quelques secondes (par minute) se patiente, une fois
      if (options.attendre !== false && echec && echec.code === 'limite' && echec.attente <= 8 && !attenteFaite) {
        attenteFaite = true; essayes.clear();
        await new Promise((ok) => setTimeout(ok, echec.attente * 1000 + 200));
        continue;
      }
      break;
    }
    essayes.add(m);
    let r;
    try { r = await faire(m, cle, api, !!formeSimple[usage]); }
    catch (e) {
      echec = tropLong(e) ? { ok: false, code: 'delai', erreur: 'Groq met trop de temps à répondre : nouvel essai dans un instant.' } : { ok: false, code: 'reseau', erreur: 'Groq est injoignable : vérifie ta connexion.' };
      break;
    }
    if (r.ok) return { ok: true, reponse: r, modele: m };   // la réussite se note une fois la réponse lue
    const e = await erreurHttp(r);
    if (e.code === 'modele') { echec = e; await modelesDeGroq(cle, api, true); continue; }   // sa liste a changé : relue
    if (e.code === 'limite') { echec = !echec || echec.code !== 'limite' || e.attente < echec.attente ? e : echec; continue; }
    if (e.code === 'requete' && !formeSimple[usage] && usage !== 'parole') { formeSimple[usage] = true; essayes.delete(m); echec = e; continue; }
    echec = e;
    break;
  }
  echec = echec || { ok: false, code: 'modele', erreur: 'Groq ne propose plus de modèle pour cela.' };
  noter(usage, echec);
  return echec;
}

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
    if (!(msg.etat && msg.etat.video && msg.etat.video.lecture)) await appliquerMiseAJour();   // pause, fin, vidéo fermée
    return { ok: true };
  });
}

chrome.tabs.onRemoved.addListener((id) => { enFile(async () => { await chrome.storage.session.remove(cleOnglet(id)); await appliquerMiseAJour(); }); });
chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === 'loading' && info.url) enFile(async () => { await chrome.storage.session.remove(cleOnglet(id)); await appliquerMiseAJour(); }); });

// ---------- Firefox se met à jour tout seul, jamais en plein film (3 déc.) ----------
// Le paquet Firefox dit où trouver les nouvelles versions (update_url) : Firefox regarde chaque jour et installe la
// nouvelle tout seul. Vu le 3 déc. : il la pose aussitôt, et les sous-titres du film en cours repartent de zéro (la
// pré-écoute perd tout le son déjà chargé). Réplique lui demande donc d'attendre (onUpdateAvailable) tant qu'une vidéo
// joue avec ses sous-titres : la nouvelle version s'installe à la pause, quand la vidéo se ferme, par « Relancer » dans
// le panneau, ou au prochain démarrage de Firefox. Retenue dans la session : la partie de fond peut s'endormir entre-temps.
// Chrome et Edge n'en reçoivent pas (extension chargée depuis un dossier : « Mettre à jour Réplique », puis « Relancer »).
async function videoEnCours() {
  const tout = await chrome.storage.session.get(null);
  return Object.keys(tout).some((k) => k.startsWith('onglet-')
    && Object.values(tout[k] || {}).some((c) => c && c.video && c.video.lecture && c.mode && c.mode !== 'arret'));
}
async function appliquerMiseAJour() {
  const { majPrete } = await chrome.storage.session.get('majPrete');
  if (!majPrete || await videoEnCours()) return false;
  chrome.runtime.reload();   // Firefox pose la nouvelle version en relançant l'extension
  return true;
}
if (chrome.runtime.onUpdateAvailable) {
  chrome.runtime.onUpdateAvailable.addListener((d) => {
    enFile(async () => { await chrome.storage.session.set({ majPrete: (d && d.version) || '?' }); await appliquerMiseAJour(); });
  });
}

function base64VersOctets(b64) {
  const s = atob(b64), u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

// Codes de Groq (doc et réponses réelles) : model_decommissioned (400), model_not_found (404), model_permission_…
// (modèle bloqué) ; json_validate_failed (le modèle n'a pas rendu de JSON valable) ; 429 + retry-after (limite).
async function erreurHttp(r) {
  let e = {};
  try { e = (await r.json()).error || {}; } catch (x) { /* pas de JSON */ }
  const detail = String(e.message || ''), code = String(e.code || '');
  if (/^model_/.test(code) || /\bmodel\b.*\b(decommissioned|does not exist|not found|blocked)\b/i.test(detail)) {
    return { ok: false, code: 'modele', erreur: 'Ce modèle de Groq n’existe plus' + (detail ? ' : ' + detail : '.') };
  }
  if (r.status === 401 || r.status === 403) return { ok: false, code: 'cle', erreur: 'La clé Groq est refusée. Vérifie-la dans le panneau.' };
  if (r.status === 429) return { ok: false, code: 'limite', attente: +(r.headers.get('retry-after') || 20), erreur: 'Limite gratuite de Groq atteinte pour le moment.' };
  if (code === 'json_validate_failed') return { ok: false, code: 'format', erreur: 'Réponse de Groq mal formée.' };
  // Une requête refusée (paramètre que ce modèle n'accepte pas) : on réessaie une fois sous la forme la plus simple
  if (r.status === 400) return { ok: false, code: 'requete', erreur: 'Groq a refusé la demande' + (detail ? ' : ' + detail : '.') };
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

// Le relais (écoute directe pendant que la pré-écoute rattrape) passe après elle : au-delà de 10 transcriptions dans
// la minute, il saute son tour au lieu d'attendre (une phrase en retard ne servirait plus) ; la pré-écoute garde ses 8.
// Vu le 1er déc. : sans cette priorité, le relais ralentissait la pré-écoute qu'il devait couvrir.
const PART_DU_RELAIS = 10;
async function transcrire({ wav, langue, relais }) {
  const { cle } = await config();
  if (!cle) return { ok: false, code: 'cle', erreur: 'Ajoute ta clé Groq dans le panneau pour le mode précis.' };
  if (relais) {
    const t = Date.now();
    while (envois.length && t - envois[0] > 60_000) envois.shift();
    if (envois.length >= PART_DU_RELAIS) return { ok: false, code: 'occupe', erreur: 'La pré-écoute passe d’abord.' };
  }
  await creneau();
  // Chrome : du texte (base64) ; Firefox : déjà un fichier (voir sonPourFond, page/etat.js)
  const son = typeof wav === 'string' ? new Blob([base64VersOctets(wav)], { type: 'audio/wav' }) : wav;
  const rep = await appelGroq('parole', async (m, cle, api) => {
    const fd = new FormData();
    fd.append('file', son, 'extrait.wav');
    fd.append('model', m);
    fd.append('response_format', 'verbose_json');
    fd.append('timestamp_granularities[]', 'word');
    fd.append('timestamp_granularities[]', 'segment');
    fd.append('temperature', '0');
    if (langue === 'fr' || langue === 'en') fd.append('language', langue);
    return fetch(api + '/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + cle }, body: fd, signal: await delaiMax(30_000) });
  });
  if (!rep.ok) return rep;
  try {
    const j = await rep.reponse.json();
    noter('parole', { ok: true }, rep.modele);
    return { ok: true, langue: j.language || null, segments: j.segments || [], mots: j.words || [] };
  } catch (e) { return conclure('parole', { ok: false, code: 'format', erreur: 'Réponse de Groq mal formée.' }); }
}

// Conversation (traduction, ponctuation) : réponse en JSON imposée par un schéma (forme complète) ; GPT-OSS raisonne
// avant de répondre : raisonnement court, et pas renvoyé. Forme simple (JSON libre) après un refus de Groq.
const SCHEMA_LIGNES = {
  type: 'object', additionalProperties: false, required: ['lignes'],
  properties: { lignes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['n', 'texte'], properties: { n: { type: 'integer' }, texte: { type: 'string' } } } } },
};
const SCHEMA_TEXTE = { type: 'object', additionalProperties: false, required: ['texte'], properties: { texte: { type: 'string' } } };
function corpsChat(m, simple, nom, schema, messages, temperature) {
  const c = { model: m, temperature, messages };
  if (simple) return { ...c, response_format: { type: 'json_object' } };
  c.response_format = { type: 'json_schema', json_schema: { name: nom, strict: true, schema } };
  if (/gpt-oss/.test(m)) { c.reasoning_effort = 'low'; c.include_reasoning = false; }
  return c;
}
async function posterJson(api, cle, corps) {
  return fetch(api + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + cle, 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: await delaiMax(30_000) });
}
const contenuDe = async (rep) => JSON.parse((await rep.reponse.json()).choices[0].message.content);
const conclure = (usage, rep, modele) => { noter(usage, rep, modele); return rep; };

// Chaque ligne porte un numéro : une ligne oubliée ou fusionnée par le modèle n'en décale pas d'autres
async function traduireGroq({ de, vers, lignes }) {
  const consigne = 'Tu traduis des sous-titres de film du ' + (NOMS[de] || de) + ' vers le ' + (NOMS[vers] || vers) + '. '
    + 'Chaque ligne reçue a un numéro n : rends exactement une traduction par numéro, sans fusionner ni séparer les lignes. '
    + 'Style de sous-titre : naturel, court, fidèle au ton et au registre.';
  const json = ' Réponds uniquement en JSON : {"lignes": [{"n": 1, "texte": "…"}]}.';
  const entree = JSON.stringify({ source: de, cible: vers, lignes: lignes.map((texte, i) => ({ n: i + 1, texte })) });
  const rep = await appelGroq('traduction', (m, cle, api, simple) => posterJson(api, cle, corpsChat(m, simple, 'sous_titres', SCHEMA_LIGNES,
    [{ role: 'system', content: consigne + (simple ? json : '') }, { role: 'user', content: entree }], 0.2)));
  if (!rep.ok) return rep;
  try {
    const sortie = await contenuDe(rep);
    const parNumero = new Map((Array.isArray(sortie.lignes) ? sortie.lignes : []).map((l) => [Number(l && l.n), String((l && l.texte) || '').trim()]));
    const traduites = lignes.map((_, i) => parNumero.get(i + 1) || '');
    const manquantes = traduites.filter((t) => !t).length;
    if (manquantes * 2 > lignes.length) return conclure('traduction', { ok: false, code: 'format', erreur: manquantes + ' ligne(s) sur ' + lignes.length + ' sans traduction.' });
    return conclure('traduction', { ok: true, lignes: traduites.map((t, i) => t || lignes[i]), manquantes, modele: rep.modele }, rep.modele);
  } catch (e) { return conclure('traduction', { ok: false, code: 'format', erreur: 'Réponse de Groq mal formée.' }); }
}

// Écoute directe : la reconnaissance gratuite de Chrome n'a pas de ponctuation ; un modèle rapide la remet, sans
// changer un mot (sinon on garde la phrase telle quelle). 25 demandes par minute au plus ; pas d'attente : la version
// rapide est déjà affichée.
const demandesPonctuation = [];
async function ponctuer({ langue, texte }) {
  const { cle } = await config();
  if (!cle || !texte) return { ok: false, code: 'cle' };
  const t = Date.now();
  while (demandesPonctuation.length && t - demandesPonctuation[0] > 60_000) demandesPonctuation.shift();
  if (demandesPonctuation.length >= 25) return { ok: false, code: 'limite' };
  demandesPonctuation.push(t);
  const consigne = 'Tu remets la ponctuation et les majuscules d’une transcription orale en ' + (NOMS[langue] || 'français') + '. '
    + 'Garde exactement les mêmes mots, dans le même ordre : n’ajoute, ne retire et ne corrige aucun mot.';
  const rep = await appelGroq('ponctuation', (m, cle, api, simple) => posterJson(api, cle, corpsChat(m, simple, 'ponctuation', SCHEMA_TEXTE,
    [{ role: 'system', content: consigne + (simple ? ' Réponds uniquement en JSON : {"texte": "…"}.' : '') }, { role: 'user', content: JSON.stringify({ ponctuer: true, langue, texte }) }], 0)), { attendre: false });
  if (!rep.ok) return rep;
  try {
    const sortie = String((await contenuDe(rep)).texte || '').trim();
    const memesMots = (a, b) => { const n = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); return n(a) === n(b); };
    if (!sortie || !memesMots(sortie, texte)) return conclure('ponctuation', { ok: false, code: 'mots-changes', erreur: 'Le modèle a changé des mots : phrase gardée telle quelle.' });
    return conclure('ponctuation', { ok: true, texte: sortie, modele: rep.modele }, rep.modele);
  } catch (e) { return conclure('ponctuation', { ok: false, code: 'format', erreur: 'Réponse de Groq mal formée.' }); }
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
// Un cadre qui n'existe plus (le site a remplacé son lecteur : changement d'épisode, autre lecteur) ne répond plus :
// on l'oublie, pour que le panneau et les raccourcis visent le lecteur vivant (défaut vu le 30 nov.).
function oublierCadre({ onglet, cadre }) {
  return enFile(async () => {
    const k = cleOnglet(onglet);
    const d = (await chrome.storage.session.get(k))[k] || {};
    if (!(cadre in d)) return { ok: true };
    delete d[cadre];
    await chrome.storage.session.set({ [k]: d });
    return { ok: true };
  });
}
const scoreCadre = (c) => c.video.largeur * c.video.hauteur * (c.video.lecture ? 2 : 1) * (c.mode !== 'arret' ? 4 : 1);

async function executerCommande(nom, onglet) {
  const tab = onglet && onglet.id >= 0 ? onglet : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!tab || tab.id === undefined) return null;
  const k = cleOnglet(tab.id);
  const cadres = Object.values((await chrome.storage.session.get(k))[k] || {}).filter((c) => c && c.video).sort((a, b) => scoreCadre(b) - scoreCadre(a));
  for (const c of cadres) {
    try { return await chrome.tabs.sendMessage(tab.id, { type: 'commande', nom }, { frameId: c.cadreId }); }
    catch (e) { await oublierCadre({ onglet: tab.id, cadre: c.cadreId }); }   // cadre disparu : le suivant
  }
  return null;
}
if (chrome.commands) chrome.commands.onCommand.addListener((nom, onglet) => { executerCommande(nom, onglet); });

// Pour « Copier le diagnostic » : un essai réel de Groq avec une phrase fixe (rien de ce qu'on regarde), et ce que
// Groq a fait depuis l'ouverture du navigateur. Dit tout de suite si un modèle a disparu ou si une demande est refusée.
async function verifierGroq() {
  const { cle, api } = await config();
  if (!cle) return { cle: false };
  const ids = await modelesDeGroq(cle, api, true);
  const [t, p] = await Promise.all([
    traduireGroq({ de: 'fr', vers: 'en', lignes: ['Bonjour, on se voit demain ?'] }),
    ponctuer({ langue: 'fr', texte: 'bonjour on se voit demain' }),
  ]);
  const resume = (r) => (r.ok ? { ok: true, modele: r.modele } : { ok: false, code: r.code, erreur: String(r.erreur || '').slice(0, 200) });
  return {
    cle: true,
    listeLue: !!ids,
    modeles: Object.fromEntries(Object.entries(MODELES).map(([u, l]) => [u, l.filter((m) => !ids || ids.has(m))])),
    essai: { traduction: resume(t), ponctuation: resume(p) },
    formeSimple: { ...formeSimple },
    depuisOuverture: await suiviGroq(),
  };
}

// ---------- Mode précis dès que la clé Groq est là (demande du 30 nov. : « plus simple ») ----------
// Tous les sites retenus et les réglages par défaut passent en « Précis » ; on peut encore choisir « Gratuit » sur un site
// ensuite (ce choix-là reste). Fait une fois : quand la clé est enregistrée, ou à la mise à jour pour une clé déjà là.
async function precisPartout() {
  const d = await chrome.storage.local.get(['sites', 'defauts']);
  const sites = d.sites || {};
  for (const s of Object.keys(sites)) sites[s] = { ...sites[s], moteur: 'precis' };
  await chrome.storage.local.set({ sites, defauts: { ...(d.defauts || {}), moteur: 'precis' }, precisAvecCle: true });
  return { ok: true };
}
// À l'installation d'une nouvelle version : une clé déjà là allume le précis, une seule fois (un « Gratuit » choisi
// ensuite sur un site reste)
async function migrerPrecis() {
  try {
    const d = await chrome.storage.local.get(['cleGroq', 'precisAvecCle']);
    if (String(d.cleGroq || '').trim() && !d.precisAvecCle) await precisPartout();
  } catch (e) { /* rien : le panneau le refera à la prochaine clé */ }
}
chrome.runtime.onInstalled.addListener(migrerPrecis);

// ---------- Une nouvelle version existe-t-elle ? (demande du 30 nov.) ----------
// Vu le 30 nov. : une mise à jour de Chrome n'avait pas pris, et rien ne le disait. La page « dernière version » du
// dépôt (public depuis le 1er déc.) redirige vers …/releases/tag/vX.Y.Z. Sans la session GitHub de la personne
// (credentials: 'omit' : rien de son compte ne part). Une fois par jour au plus ; sans réponse (hors ligne), rien.
const ADRESSE_VERSIONS = 'https://github.com/landry160/replique/releases/latest';
function versionPlusRecente(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
// Firefox (vu le 7 déc.) : une version GitHub peut exister avant que Mozilla ait signé son .xpi (la 0.8.13 est partie en
// relecture manuelle) : le panneau annonçait une mise à jour que Firefox ne pouvait pas installer. Firefox lit donc la
// liste des mises à jour (updates.json, jointe seulement avec le .xpi signé) : la version qu'elle donne, il peut
// l'installer. Paquet de la boutique de Mozilla (sans adresse de mises à jour) : Mozilla s'en charge, rien n'est annoncé.
async function versionFirefox(gecko, d) {
  const adresse = d.adresseMaj || gecko.update_url;
  if (!adresse) return null;
  const r = await fetch(adresse, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  const j = r.ok ? await r.json() : null;
  const u = j && j.addons && j.addons[gecko.id] && (j.addons[gecko.id].updates || []).slice(-1)[0];
  if (!u || !/^\d+\.\d+\.\d+$/.test(String(u.version))) return null;
  return { version: u.version, adresse: (d.adresseVersions || ADRESSE_VERSIONS).replace(/\/latest$/, '/tag/v' + u.version) };
}
async function nouvelleVersion() {
  const manifeste = chrome.runtime.getManifest(), actuelle = manifeste.version;
  const gecko = (manifeste.browser_specific_settings || {}).gecko;
  const d = await chrome.storage.local.get(['versionVue', 'adresseVersions', 'adresseMaj']);
  let vue = d.versionVue;
  if (!vue || !(Date.now() - vue.quand < 24 * 3600_000)) {
    vue = { quand: Date.now(), version: null, adresse: null };
    try {
      if (gecko) {
        const f = await versionFirefox(gecko, d);
        if (f) vue = { quand: Date.now(), ...f };
      } else {
        const r = await fetch(d.adresseVersions || ADRESSE_VERSIONS, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        const m = r.ok && /\/releases\/tag\/v?(\d+\.\d+\.\d+)\/?$/.exec(r.url);
        if (m) vue = { quand: Date.now(), version: m[1], adresse: r.url };
      }
    } catch (e) { /* hors ligne : on réessaiera demain */ }
    await chrome.storage.local.set({ versionVue: vue });
  }
  const neuve = !!vue.version && versionPlusRecente(vue.version, actuelle);
  // Firefox a déjà la nouvelle version et attend la fin de la vidéo pour la poser : le panneau propose « Relancer »
  const { majPrete } = await chrome.storage.session.get('majPrete');
  return { ok: true, actuelle, version: neuve ? vue.version : null, adresse: neuve ? vue.adresse : null, prete: majPrete || null };
}

const TRAITEMENTS = {
  etat: enregistrerEtat,
  'precis-partout': precisPartout,
  'version?': nouvelleVersion,
  transcrire,
  'traduire-groq': traduireGroq,
  ponctuer,
  'traduire-local': traduireLocal,
  'tester-cle': testerCle,
  'police?': policeInter,
  'chercher-st': (msg) => chercherSousTitres(msg),
  'telecharger-st': telechargerSousTitres,
  'tester-cle-os': testerCleOS,
  'oublier-cadre': oublierCadre,
  'verifier-groq': verifierGroq,
  // Le titre de l'onglet, pour le script d'un lecteur intégré (le titre du cadre est souvent celui du lecteur)
  'titre?': (msg, exp) => ({ titre: (exp.tab && exp.tab.title) || '' }),
  // Le site de l'onglet, pour le script d'un lecteur intégré (Firefox ne le donne pas dans un cadre)
  'site?': (msg, exp) => { try { return { site: new URL(exp.tab.url).hostname || 'local' }; } catch (e) { return { site: null }; } },
  // Firefox : la piste de sous-titres que Réplique donne à sa petite fenêtre reste transparente sur la page (Réplique
  // y affiche déjà les siens). Posé par l'extension : les règles de sécurité d'un site ne peuvent pas le bloquer.
  'cue-transparent': async (msg, exp) => {
    if (!exp.tab) return { ok: false };
    await chrome.scripting.insertCSS({ target: { tabId: exp.tab.id, frameIds: [exp.frameId || 0] }, css: 'video[data-stp-piste]::cue { color: transparent !important; background: transparent !important; text-shadow: none !important; outline: none !important; }' });
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((msg, exp, repondre) => {
  if (!msg || msg.cible || !TRAITEMENTS[msg.type]) return;
  Promise.resolve(TRAITEMENTS[msg.type](msg, exp))
    .then(repondre, (e) => repondre({ ok: false, code: 'interne', erreur: String(e && e.message || e) }));
  return true;
});
