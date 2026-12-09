// Ce que tous les morceaux partagent : réglages, langue du film, état dit au panneau.
// Le script de la page est découpé par métier (dossier page/, dans l'ordre du manifeste ; contenu.js lance le tout).
// Chaque morceau range dans P ce que les autres utilisent. P.x : ce qui change en route (P.reglages, P.cleGroq…),
// ou ce qu'un morceau chargé plus tard apporte ; le reste est pris en haut du fichier.
(() => {
  'use strict';
  const STP = globalThis.STP;
  // Déjà actif dans ce cadre ? Après une mise à jour de l'extension, l'ancien script est coupé de Chrome :
  // le panneau en réinjecte un, qui doit repartir à neuf.
  if (STP) STP.page = null;   // déjà actif : les morceaux suivants ne font rien
  if (!STP || (typeof STP.contenuActif === 'function' && STP.contenuActif())) return;
  STP.contenuActif = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const P = STP.page = {};
  document.querySelectorAll('stp-sous-titres').forEach((n) => n.remove());

  const F = STP.FREQ;
  // actif : true = allumé par la personne sur ce site, false = éteint par elle, absent = selon « s'active tout seul »
  const DEFAUTS = { actif: undefined, langueSous: /^en/i.test(navigator.language || '') ? 'en' : 'fr', langueFilm: 'auto', source: 'auto', moteur: 'gratuit', decalage: 0, taille: 1, style: 'signature', deuxLangues: false, position: 'auto' };
  const enCadre = window.top !== window;
  // Le site visité (celui de l'onglet), même depuis le cadre d'un lecteur intégré : Chrome le donne (ancestorOrigins) ;
  // Firefox aussi depuis peu (151 l'a ; pas les versions plus anciennes, dès 140) : sinon on le demande au service de
  // fond (voir chargerReglages). Le test Firefox du lecteur intégré coupe ancestorOrigins pour garder ce cas couvert.
  let siteConnu = !enCadre;
  P.site = (() => {
    try { const ao = location.ancestorOrigins; if (ao && ao.length) { siteConnu = true; return new URL(ao[ao.length - 1]).hostname || 'local'; } } catch (e) { /* rien */ }
    return location.hostname || 'local';
  })();
  // L'écoute gratuite demande la reconnaissance vocale du navigateur, branchée sur le son de la vidéo (Chrome).
  // Sans elle, l'IA écoute avec la clé Groq (pré-écoute) ; un fichier marche partout.
  P.ecouteGratuitePossible = typeof (window.SpeechRecognition || window.webkitSpeechRecognition) === 'function'
    && typeof HTMLMediaElement.prototype.captureStream === 'function';
  // Firefox 162 a une reconnaissance « sur l'ordinateur » seulement (pas de service en ligne), et chaque langue se
  // télécharge d'abord. Langue absente, elle accepte le son puis échoue sans un mot (vu le 25 nov. : « L'IA écoute… »
  // et rien d'autre). Donc, dans Firefox : écoute gratuite seulement si une langue est installée, et alors sur
  // l'ordinateur ; sinon, comme avant (clé Groq, OpenSubtitles ou fichier).
  // Les langues se téléchargent depuis le panneau (un clic de la personne : Firefox l'exige) ; on revérifie ensuite.
  const firefox = /\bFirefox\//.test(navigator.userAgent);
  P.reconnaissanceLocale = false;
  P.languesFirefox = null;   // Firefox : { 'fr-FR': 'available' | 'downloadable' | 'downloading' | 'unavailable', 'en-US': … }
  async function verifierEcoute() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const base = typeof SR === 'function' && typeof HTMLMediaElement.prototype.captureStream === 'function';
    if (!firefox || !base) return;
    try {
      if (typeof SR.available !== 'function') { P.ecouteGratuitePossible = false; return; }
      const codes = ['fr-FR', 'en-US'];
      // 5 s au plus (vu le 7 déc. : Firefox ne répondait parfois jamais ; Réplique attendait cette réponse avant de
      // démarrer, et le panneau restait sur « Téléchargement… ») : sans réponse, pas d'écoute gratuite
      const etats = await Promise.race([
        Promise.all(codes.map((l) => SR.available({ langs: [l], processLocally: true }))),
        new Promise((ok, ko) => setTimeout(() => ko(new Error('Firefox ne répond pas')), 5000)),
      ]);
      P.languesFirefox = Object.fromEntries(codes.map((l, i) => [l, etats[i]]));
      P.reconnaissanceLocale = etats.includes('available');
      P.ecouteGratuitePossible = P.reconnaissanceLocale;
    } catch (e) { P.ecouteGratuitePossible = false; }
  }
  const verificationEcoute = verifierEcoute();

  P.reglages = { ...DEFAUTS };
  // Lecteur intégré : le titre du cadre est celui du lecteur (souvent un nom de fichier, ou rien) ; celui de l'onglet
  // dit le film et sa langue (« … VF »). Vu le 30 nov. : épisode en VF « reconnu » en anglais (langue du navigateur).
  let titreOnglet = '';
  P.cleGroq = false;
  P.groqPauseJusqua = 0;    // limite du jour de Groq atteinte : rien ne lui est demandé avant cette heure
  P.cleOS = false;          // clé OpenSubtitles : trouver le fichier d'un film tout seul
  P.osDureeMin = 1200;      // on ne cherche que pour une vidéo longue (film, épisode) : 20 min
  P.autoGlobal = true;   // « s'active tout seul sur chaque vidéo » (réglage général)
  // jeton : annule un démarrage en cours quand un autre commence ; eteint : la PERSONNE a éteint (panneau)
  const C = { video: null, affichage: null, mode: 'arret', fichier: null, ia: new STP.Repliques(), live: null, pre: null, secours: null, message: '', ton: 'info', boucle: 0, dernierTexte: null, jeton: 0, eteint: false, aRapporte: false, langueEntendue: null, votesLangue: { fr: 0, en: 0 }, souris: 0, titre: '', pret: false };

  // Demande au script de la page de garder le son en mémoire dès maintenant (site déjà activé en mode précis)
  const garder = () => { try { window.postMessage({ __soustitres: 'garder' }, '*'); } catch (e) { /* rien */ } };

  const vivante = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  function versFond(msg) {
    if (!vivante()) return Promise.resolve(null);
    try { return chrome.runtime.sendMessage(msg).catch(() => null); } catch (e) { return Promise.resolve(null); }
  }

  // Un extrait de son pour le service de fond. Firefox garde chaque message dans deux processus jusqu'à son prochain
  // grand ménage, sans en compter le poids : en texte, un film de 2 h y laissait des centaines de Mo (mesuré le 9 déc.,
  // outils/memoire-firefox.mjs). Un Blob, lui, ne voyage pas dans le message, et son poids est compté : la mémoire
  // plafonne. La messagerie de Chrome n'accepte que du texte, et n'a pas ce défaut.
  // L'adresse de l'extension dit le vrai navigateur (un Chrome peut se présenter comme Firefox sur les pages).
  const messagerieFirefox = /^moz-extension:/.test(chrome.runtime.getURL(''));
  const sonPourFond = (pcm) => { const u8 = STP.wav16(pcm); return messagerieFirefox ? new Blob([u8], { type: 'audio/wav' }) : STP.enBase64(u8); };

  async function chargerReglages() {
    await verificationEcoute;
    try {
      if (!siteConnu) { const r = await versFond({ type: 'site?' }); if (r && r.site) P.site = r.site; siteConnu = true; }
      if (enCadre) { const r = await versFond({ type: 'titre?' }); titreOnglet = (r && r.titre) || ''; }
      const d = await chrome.storage.local.get(['sites', 'defauts', 'cleGroq', 'auto', 'cleOpenSubtitles', 'osDureeMin']);
      P.cleOS = !!String(d.cleOpenSubtitles || '').trim();
      if (+d.osDureeMin >= 0) P.osDureeMin = +d.osDureeMin;   // réglable pour les tests (vidéos courtes)
      const duSite = { ...((d.sites || {})[P.site] || {}) };
      // Réglages de la version 0.1 : « actif: false » y voulait dire « pas encore allumé »,
      // pas « éteint par la personne » ; seul un choix fait avec la 0.2 (v: 2) empêche de partir tout seul.
      if (duSite.v !== 2 && duSite.actif === false) delete duSite.actif;
      P.reglages = { ...DEFAUTS, ...(d.defauts || {}), ...duSite };
      if (P.reglages.position === 'bas' && !duSite.positionChoisie) P.reglages.position = 'auto';   // « En bas » d'origine (0.8.6 à 0.8.8), pas choisi
      P.cleGroq = !!String(d.cleGroq || '').trim();
      P.autoGlobal = d.auto !== false;
    } catch (e) { /* extension rechargée */ }
  }
  try {
    chrome.storage.onChanged.addListener((ch, zone) => {
      if (zone !== 'local') return;
      if (ch.cleGroq) P.cleGroq = !!String(ch.cleGroq.newValue || '').trim();
      if (ch.cleOpenSubtitles) P.cleOS = !!String(ch.cleOpenSubtitles.newValue || '').trim();
      if (ch.auto) P.autoGlobal = ch.auto.newValue !== false;
      if (ch.films && C.pret) P.verifierFilmGarde();
    });
  } catch (e) { /* extension rechargée */ }

  // S'allumer tout seul ? Oui si la personne l'a allumé sur ce site, jamais si elle l'a éteint ;
  // sinon selon « s'active tout seul », et seulement pour une vidéo qui joue avec le son (pas les aperçus muets).
  function demarrageAuto(v) {
    if (!v) return false;
    if (P.reglages.actif === true) return true;
    if (P.reglages.actif === false || !P.autoGlobal) return false;
    return !v.muted && v.volume > 0;
  }

  // Ce que les titres disent de la langue du film : celui de l'onglet d'abord (« … VF » sans « VOST » : doublé en
  // français), puis celui du cadre du lecteur (souvent un nom de fichier) ; null s'ils ne disent rien
  function indiceLangue() {
    const titres = (titreOnglet + ' ' + document.title).trim();
    if (/\bVF[FQI]?\b/i.test(titres) && !/\bVOST/i.test(titres)) return 'fr';
    return STP.devinerLangue(titreOnglet) || STP.devinerLangue(document.title) || null;
  }

  // Langue du film entendue par Whisper, retenue quand elle se confirme, puis imposée à Whisper. Seule une écoute
  // LIBRE compte : imposée, Whisper répond ce qu'on lui impose (défaut vu le 30 nov. : une intro musicale « entendue »
  // en anglais sur un épisode en VF, l'anglais retenu, puis imposé et « confirmé » 37 fois sur 37 ; Whisper forcé en
  // anglais traduisait la voix française, aussitôt retraduite en français : des phrases à côté de ce qui est dit).
  // Retenue : deux extraits de plus que l'autre langue (quatre si les titres disent l'autre langue), ou dès qu'elle
  // égale l'autre si les titres la disent. Un extrait libre qui la contredit la fait réécouter librement.
  function voterLangue(l, libre) {
    if (!libre || (l !== 'fr' && l !== 'en')) return;
    const v = C.votesLangue, autre = l === 'fr' ? 'en' : 'fr', indice = indiceLangue();
    // Contredite par une écoute libre : on recompte depuis là (deux extraits suffisent pour corriger)
    if (C.langueEntendue && C.langueEntendue !== l) { C.langueEntendue = null; v.fr = 0; v.en = 0; }
    if (!C.srcVotes && C.video) C.srcVotes = C.video.currentSrc || C.video.src || '';   // la vidéo dont on parle
    v[l]++;
    if (v[l] - v[autre] >= (indice === autre ? 4 : 2) || (indice === l && v[l] >= v[autre])) C.langueEntendue = l;
  }
  function oublierLangueEntendue() { C.langueEntendue = null; C.votesLangue = { fr: 0, en: 0 }; C.langueImposee = null; C.srcVotes = null; C.autreLangue = null; }

  // Passage dans une autre langue (question du 2 déc. : « il écrit les mots qu’il pense qu’on dit, mais c’était même pas
  // ça ») : un extrait écouté librement, avec une voix, que Whisper n’entend ni en français ni en anglais. Ses répliques
  // deviennent « [en yoruba] » (rien si Whisper doute), sans traduction ; les extraits suivants sont écoutés librement
  // (imposer l’anglais y ferait inventer des mots anglais) jusqu’au retour du français ou de l’anglais.
  // Rend les répliques à afficher à la place, ou null si l’extrait est en français ou en anglais.
  function autreLangueEntendue(rep, libre, reps) {
    if (!libre || !reps.length) return null;
    const entendue = STP.langueCourte(rep.langue);
    if (!entendue || entendue === 'fr' || entendue === 'en') { C.autreLangue = null; return null; }
    const code = STP.codeLangue(rep.langue);
    C.autreLangue = code || '?';
    return STP.marquerAutreLangue(reps, code, P.reglages.langueSous);
  }

  // Langue du film : choisie dans le panneau, sinon entendue par Whisper, sinon devinée d'après les titres
  function langueDuFilm() {
    if (P.reglages.langueFilm === 'fr' || P.reglages.langueFilm === 'en') return P.reglages.langueFilm;
    if (C.langueEntendue) return C.langueEntendue;
    const meta = (s) => { const m = document.querySelector(s); return m ? (m.getAttribute('content') || '') : ''; };
    return indiceLangue()
      || STP.devinerLangue(meta('meta[property="og:title"]') + ' ' + meta('meta[name="description"]'))
      || (/^en/i.test(navigator.language || '') ? 'en' : 'fr');
  }

  // ---------- État visible (panneau et puce sur la vidéo) ----------
  function etat(ton, message, puce = true) {
    C.ton = ton; C.message = message;
    if (puce && C.affichage && message) C.affichage.signaler(message, ton === 'erreur' || ton === 'alerte' ? 6000 : 3800);
    rapporter();
  }
  function etatPublic() {
    const v = C.video, r = v ? v.getBoundingClientRect() : null;
    return {
      site: P.site, url: location.href.slice(0, 300), cadre: enCadre,
      video: v ? { largeur: Math.round(r.width), hauteur: Math.round(r.height), lecture: !v.paused, protege: !!v.mediaKeys, temps: +v.currentTime.toFixed(1) } : null,
      reglages: { ...P.reglages }, mode: C.mode, message: C.message, ton: C.ton, cle: P.cleGroq,
      langueFilm: langueDuFilm(), langueAuto: !(P.reglages.langueFilm === 'fr' || P.reglages.langueFilm === 'en'), auto: P.autoGlobal, ecouteGratuite: P.ecouteGratuitePossible, languesFirefox: P.languesFirefox,
      fichier: C.fichier ? { nom: C.fichier.nom, repliques: C.fichier.repliques.taille, recalage: C.recalage ? C.recalage.etat : null, ...(C.fichier.trouve ? { trouve: true } : {}), ...(C.fichier.souvenir ? { souvenir: true } : {}), memorise: !!C.fichier.memorise } : null,
      cleOS: P.cleOS, recherche: C.recherche ? { etat: C.recherche.etat, titre: C.recherche.titre.titre, essais: C.recherche.essais } : null,
      ia: { repliques: C.ia.taille, avance: C.pre ? +C.pre.avance().toFixed(1) : null },
      incruste: !!(C.incrustes && C.incrustes.video === C.video && C.incrustes.detecte),
    };
  }
  let minuterieRapport = 0, dernierRapport = 0;
  function rapporter(maintenant) {
    if (!C.video && !C.aRapporte) return;
    const t = Date.now();
    if (!maintenant && t - dernierRapport < 600) {
      if (!minuterieRapport) minuterieRapport = setTimeout(() => { minuterieRapport = 0; rapporter(true); }, 600);
      return;
    }
    dernierRapport = t;
    C.aRapporte = true;
    versFond({ type: 'etat', etat: etatPublic() });
  }
  // Le site retire ce cadre (autre épisode, autre lecteur) ou on quitte la page : le panneau et les raccourcis ne
  // doivent plus le viser (défaut vu le 30 nov. : ils commandaient le lecteur d'avant, qui n'existait plus). Le
  // panneau vérifie aussi qu'un cadre répond avant de le croire (cet adieu peut se perdre).
  addEventListener('pagehide', () => { if (C.aRapporte) versFond({ type: 'etat', etat: { video: null } }); });
  addEventListener('pageshow', (e) => { if (e.persisted && C.video) rapporter(true); });   // page revenue du cache

  Object.assign(P, { F, enCadre, firefox, verifierEcoute, C, garder, vivante, versFond, sonPourFond, chargerReglages,
    demarrageAuto, voterLangue, oublierLangueEntendue, autreLangueEntendue, langueDuFilm, etat, etatPublic, rapporter });
})();
