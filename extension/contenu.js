// Script de l'extension dans chaque page (et chaque cadre) : trouve la vidéo, affiche les sous-titres
// sur l'image, en plein écran aussi, et les obtient d'un fichier, de l'écoute gratuite de Chrome
// ou de la pré-écoute (le son déjà chargé par le lecteur, transcrit par Whisper avant qu'on l'entende).
(() => {
  'use strict';
  const STP = globalThis.STP;
  // Déjà actif dans ce cadre ? Après une mise à jour de l'extension, l'ancien script est coupé de Chrome :
  // le panneau en réinjecte un, qui doit repartir à neuf.
  if (!STP || (typeof STP.contenuActif === 'function' && STP.contenuActif())) return;
  STP.contenuActif = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  document.querySelectorAll('stp-sous-titres').forEach((n) => n.remove());

  const F = STP.FREQ;
  // actif : true = allumé par la personne sur ce site, false = éteint par elle, absent = selon « s'active tout seul »
  const DEFAUTS = { actif: undefined, langueSous: /^en/i.test(navigator.language || '') ? 'en' : 'fr', langueFilm: 'auto', source: 'auto', moteur: 'gratuit', decalage: 0, taille: 1, style: 'signature', deuxLangues: false, position: 'auto' };
  const enCadre = window.top !== window;
  // Le site visité (celui de l'onglet), même depuis le cadre d'un lecteur intégré : Chrome le donne (ancestorOrigins) ;
  // Firefox aussi depuis peu (151 l'a ; pas les versions plus anciennes, dès 140) : sinon on le demande au service de
  // fond (voir chargerReglages). Le test Firefox du lecteur intégré coupe ancestorOrigins pour garder ce cas couvert.
  let siteConnu = !enCadre;
  let site = (() => {
    try { const ao = location.ancestorOrigins; if (ao && ao.length) { siteConnu = true; return new URL(ao[ao.length - 1]).hostname || 'local'; } } catch (e) { /* rien */ }
    return location.hostname || 'local';
  })();
  // L'écoute gratuite demande la reconnaissance vocale du navigateur, branchée sur le son de la vidéo (Chrome).
  // Sans elle, l'IA écoute avec la clé Groq (pré-écoute) ; un fichier marche partout.
  let ecouteGratuitePossible = typeof (window.SpeechRecognition || window.webkitSpeechRecognition) === 'function'
    && typeof HTMLMediaElement.prototype.captureStream === 'function';
  // Firefox 162 a une reconnaissance « sur l'ordinateur » seulement (pas de service en ligne), et chaque langue se
  // télécharge d'abord. Langue absente, elle accepte le son puis échoue sans un mot (vu le 25 nov. : « L'IA écoute… »
  // et rien d'autre). Donc, dans Firefox : écoute gratuite seulement si une langue est installée, et alors sur
  // l'ordinateur ; sinon, comme avant (clé Groq, OpenSubtitles ou fichier).
  // Les langues se téléchargent depuis le panneau (un clic de la personne : Firefox l'exige) ; on revérifie ensuite.
  const firefox = /\bFirefox\//.test(navigator.userAgent);
  let reconnaissanceLocale = false;
  let languesFirefox = null;   // Firefox : { 'fr-FR': 'available' | 'downloadable' | 'downloading' | 'unavailable', 'en-US': … }
  async function verifierEcoute() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const base = typeof SR === 'function' && typeof HTMLMediaElement.prototype.captureStream === 'function';
    if (!firefox || !base) return;
    try {
      if (typeof SR.available !== 'function') { ecouteGratuitePossible = false; return; }
      const codes = ['fr-FR', 'en-US'];
      // 5 s au plus (vu le 7 déc. : Firefox ne répondait parfois jamais ; Réplique attendait cette réponse avant de
      // démarrer, et le panneau restait sur « Téléchargement… ») : sans réponse, pas d'écoute gratuite
      const etats = await Promise.race([
        Promise.all(codes.map((l) => SR.available({ langs: [l], processLocally: true }))),
        new Promise((ok, ko) => setTimeout(() => ko(new Error('Firefox ne répond pas')), 5000)),
      ]);
      languesFirefox = Object.fromEntries(codes.map((l, i) => [l, etats[i]]));
      reconnaissanceLocale = etats.includes('available');
      ecouteGratuitePossible = reconnaissanceLocale;
    } catch (e) { ecouteGratuitePossible = false; }
  }
  const verificationEcoute = verifierEcoute();

  let reglages = { ...DEFAUTS };
  // Lecteur intégré : le titre du cadre est celui du lecteur (souvent un nom de fichier, ou rien) ; celui de l'onglet
  // dit le film et sa langue (« … VF »). Vu le 30 nov. : épisode en VF « reconnu » en anglais (langue du navigateur).
  let titreOnglet = '';
  let cleGroq = false;
  let groqPauseJusqua = 0;    // limite du jour de Groq atteinte : rien ne lui est demandé avant cette heure
  let cleOS = false;          // clé OpenSubtitles : trouver le fichier d'un film tout seul
  let osDureeMin = 1200;      // on ne cherche que pour une vidéo longue (film, épisode) : 20 min
  let autoGlobal = true;   // « s'active tout seul sur chaque vidéo » (réglage général)
  // jeton : annule un démarrage en cours quand un autre commence ; eteint : la PERSONNE a éteint (panneau)
  const C = { video: null, affichage: null, mode: 'arret', fichier: null, ia: new STP.Repliques(), live: null, pre: null, secours: null, message: '', ton: 'info', boucle: 0, dernierTexte: null, jeton: 0, eteint: false, aRapporte: false, langueEntendue: null, votesLangue: { fr: 0, en: 0 }, souris: 0, titre: '', pret: false };

  // Demande au script de la page de garder le son en mémoire dès maintenant (site déjà activé en mode précis)
  const garder = () => { try { window.postMessage({ __soustitres: 'garder' }, '*'); } catch (e) { /* rien */ } };

  const vivante = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  function versFond(msg) {
    if (!vivante()) return Promise.resolve(null);
    try { return chrome.runtime.sendMessage(msg).catch(() => null); } catch (e) { return Promise.resolve(null); }
  }

  async function chargerReglages() {
    await verificationEcoute;
    try {
      if (!siteConnu) { const r = await versFond({ type: 'site?' }); if (r && r.site) site = r.site; siteConnu = true; }
      if (enCadre) { const r = await versFond({ type: 'titre?' }); titreOnglet = (r && r.titre) || ''; }
      const d = await chrome.storage.local.get(['sites', 'defauts', 'cleGroq', 'auto', 'cleOpenSubtitles', 'osDureeMin']);
      cleOS = !!String(d.cleOpenSubtitles || '').trim();
      if (+d.osDureeMin >= 0) osDureeMin = +d.osDureeMin;   // réglable pour les tests (vidéos courtes)
      const duSite = { ...((d.sites || {})[site] || {}) };
      // Réglages de la version 0.1 : « actif: false » y voulait dire « pas encore allumé »,
      // pas « éteint par la personne » ; seul un choix fait avec la 0.2 (v: 2) empêche de partir tout seul.
      if (duSite.v !== 2 && duSite.actif === false) delete duSite.actif;
      reglages = { ...DEFAUTS, ...(d.defauts || {}), ...duSite };
      if (reglages.position === 'bas' && !duSite.positionChoisie) reglages.position = 'auto';   // « En bas » d'origine (0.8.6 à 0.8.8), pas choisi
      cleGroq = !!String(d.cleGroq || '').trim();
      autoGlobal = d.auto !== false;
    } catch (e) { /* extension rechargée */ }
  }
  try {
    chrome.storage.onChanged.addListener((ch, zone) => {
      if (zone !== 'local') return;
      if (ch.cleGroq) cleGroq = !!String(ch.cleGroq.newValue || '').trim();
      if (ch.cleOpenSubtitles) cleOS = !!String(ch.cleOpenSubtitles.newValue || '').trim();
      if (ch.auto) autoGlobal = ch.auto.newValue !== false;
      if (ch.films && C.pret) verifierFilmGarde();
    });
  } catch (e) { /* extension rechargée */ }

  // S'allumer tout seul ? Oui si la personne l'a allumé sur ce site, jamais si elle l'a éteint ;
  // sinon selon « s'active tout seul », et seulement pour une vidéo qui joue avec le son (pas les aperçus muets).
  function demarrageAuto(v) {
    if (!v) return false;
    if (reglages.actif === true) return true;
    if (reglages.actif === false || !autoGlobal) return false;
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
    return STP.marquerAutreLangue(reps, code, reglages.langueSous);
  }

  // Langue du film : choisie dans le panneau, sinon entendue par Whisper, sinon devinée d'après les titres
  function langueDuFilm() {
    if (reglages.langueFilm === 'fr' || reglages.langueFilm === 'en') return reglages.langueFilm;
    if (C.langueEntendue) return C.langueEntendue;
    const meta = (s) => { const m = document.querySelector(s); return m ? (m.getAttribute('content') || '') : ''; };
    return indiceLangue()
      || STP.devinerLangue(meta('meta[property="og:title"]') + ' ' + meta('meta[name="description"]'))
      || (/^en/i.test(navigator.language || '') ? 'en' : 'fr');
  }

  // ---------- Trouver la vidéo principale ----------
  function toutesLesVideos(profond) {
    const liste = Array.from(document.getElementsByTagName('video'));
    if ((profond || !liste.length) && document.body) {
      const pile = [document.body];
      let n = 0;
      while (pile.length && n < 6000) {
        const el = pile.pop(); n++;
        if (el.shadowRoot) { for (const v of el.shadowRoot.querySelectorAll('video')) { liste.push(v); brancherOmbre(v); } pile.push(...el.shadowRoot.children); }
        pile.push(...el.children);
      }
    }
    return [...new Set(liste)];
  }
  // Vidéo dans un composant à « ombre » (shadow DOM), comme le lecteur d'Internet Archive (vu le 27 nov.) : ses
  // événements (playing, pause…) ne sortent pas de l'ombre, nos écouteurs du document ne les entendent pas. On les
  // pose sur la vidéo elle-même, une fois.
  const ombresBranchees = new WeakSet();
  function brancherOmbre(v) {
    if (ombresBranchees.has(v)) return;
    ombresBranchees.add(v);
    for (const [type, f] of Object.entries(ECOUTEURS_VIDEO)) v.addEventListener(type, f);
  }
  function score(v) {
    const r = v.getBoundingClientRect();
    if (r.width < 160 || r.height < 90) return 0;
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    let s = Math.max(w * h, 1);
    if (!v.paused && !v.ended) s *= 2;
    if (v.readyState >= 2) s *= 1.2;
    return s;
  }
  function videoPrincipale(profond) {
    let meilleure = null, max = 0;
    for (const v of toutesLesVideos(profond)) { const s = score(v); if (s > max) { max = s; meilleure = v; } }
    return meilleure;
  }
  function surVideo(profond) {
    // Pendant les sous-titres, on garde la même vidéo tant qu'elle est là (pas de saut vers une pub ou un aperçu)
    const garder = C.video && C.video.isConnected && C.mode !== 'arret' && score(C.video) > 0;
    const v = garder ? C.video : videoPrincipale(profond);
    if (v !== C.video) {
      const avant = C.video;
      C.video = v;
      if (v && C.mode !== 'arret' && avant) demarrer();
      else if (v && peutDemarrerSeul(v)) demarrer();   // trouvée alors qu'elle joue déjà (vidéo dans une ombre, trouvée tard)
      if (!v && avant) arreter(true);
      rapporter(true);
    }
    return C.video;
  }

  // ---------- L'affichage sur l'image ----------
  function contient(a, b) { let n = b; while (n) { if (n === a) return true; n = n.parentNode || n.host; } return false; }
  function pleinEcran() { let el = document.fullscreenElement; while (el && el.shadowRoot && el.shadowRoot.fullscreenElement) el = el.shadowRoot.fullscreenElement; return el; }

  // Un mot sans sa ponctuation ni ses majuscules (pour reconnaître un mot déjà affiché)
  const motNu = (m) => String(m || '').toLowerCase().replace(/[^\p{L}\p{N}'’-]/gu, '');

  class Affichage {
    constructor() {
      const hote = this.hote = document.createElement('stp-sous-titres');
      hote.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;display:block;';
      const ombre = hote.attachShadow({ mode: 'open' });
      // Construit élément par élément. (Les règles Trusted Types d'une page comme YouTube ne s'appliquent pas
      // aux scripts d'extension — vérifié le 24 nov. —, mais l'affichage n'a pas besoin d'innerHTML de toute façon.)
      const style = document.createElement('style');
      // Style « Signature » (par défaut, aux couleurs cuivre de Verbe) : les deux lignes réunies sur une même plaque
      // de verre brun, liseré cuivré ; en pré-écoute, le mot prononcé s'allume en cuivre, les mots à venir sont estompés.
      // Styles au choix : « fond » (une plaque par ligne) et « contour » (blanc contouré classique).
      // Le texte monte quand les commandes du lecteur sont visibles.
      style.textContent =
        '.zone{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;padding:0 5% 7%;box-sizing:border-box;overflow:hidden;transition:padding-bottom .25s ease}' +
        '.boite{display:flex;flex-direction:column;align-items:center;gap:.14em;max-width:88%;text-align:center;color:#fff;' +
        'font:600 var(--taille,22px)/1.3 "STP Inter","Segoe UI Variable Display","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;letter-spacing:.004em}' +
        '.boite:empty{display:none}.boite > span{display:block}.boite.fond{gap:0}' +
        '.boite.fond > span{background:rgba(16,12,10,.74);padding:.05em .45em .09em;border-radius:.2em;' +
        'text-shadow:0 1px 2px rgba(0,0,0,.45)}' +
        '.boite.contour > span{text-shadow:0 0 2px #000,0 0 3px #000,0 1px 4px rgba(0,0,0,.85)}' +
        '.carte{display:inline-block;padding:.32em .95em .4em;border-radius:.62em;color:#F7F1EC;' +
        'background:linear-gradient(180deg,rgba(30,22,17,.7),rgba(16,12,10,.8));border:1px solid rgba(233,163,95,.26);' +
        'box-shadow:0 12px 34px rgba(0,0,0,.36),inset 0 1px 0 rgba(255,255,255,.07);-webkit-backdrop-filter:blur(14px) saturate(130%);backdrop-filter:blur(14px) saturate(130%)}' +
        '.carte .ligne{display:block;text-shadow:0 1px 2px rgba(0,0,0,.35)}' +
        // Deux langues à la fois : l'autre langue au-dessus, plus petite et plus douce (la réplique principale reste lisible)
        '.autre{display:block;font-size:.74em;font-weight:500;color:rgba(247,241,236,.74);letter-spacing:.01em;margin-bottom:.12em}' +
        '.boite.fond > span.autre,.boite.contour > span.autre{color:#E9E1DA}' +
        '.carte.entree{animation:stp-entree .2s cubic-bezier(.2,.7,.2,1)}' +
        '.mot.nouveau{animation:stp-mot .24s ease-out}' +
        '.suivi .mot{color:rgba(247,241,236,.6);transition:color .14s ease,text-shadow .14s ease}' +
        '.suivi .mot.dit{color:#F7F1EC}' +
        '.suivi .mot.courant{color:#F5C99D;text-shadow:0 0 16px rgba(233,163,95,.55),0 1px 2px rgba(0,0,0,.4)}' +
        '@keyframes stp-entree{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}' +
        '@keyframes stp-mot{from{opacity:0}to{opacity:1}}' +
        '.puce{position:absolute;top:12px;left:12px;max-width:72%;font:600 13px/1.35 "STP Inter","Segoe UI",system-ui,sans-serif;color:#F7F1EC;background:rgba(22,16,12,.8);' +
        'border:1px solid rgba(233,163,95,.3);padding:7px 12px;border-radius:999px;opacity:0;transform:translateY(-4px);transition:opacity .25s,transform .25s}' +
        '.puce.visible{opacity:1;transform:none}' +
        '.depot{position:absolute;inset:8px;border:2px dashed rgba(245,201,157,.85);border-radius:14px;display:none;align-items:center;justify-content:center;' +
        'font:600 18px/1.3 "STP Inter","Segoe UI",system-ui,sans-serif;color:#fff;background:rgba(182,95,39,.26);text-shadow:0 1px 3px #000}' +
        '.depot.visible{display:flex}' +
        // De la musique, sans parole (demande du 30 nov.) : une petite plaque discrète, barres cuivrées qui bougent au
        // rythme lent d'un égaliseur, le mot en italique ; arrêtées en pause
        '.carte.musique{display:inline-flex;align-items:center;gap:.55em;padding:.28em .85em .32em;font-size:.8em;font-weight:500;font-style:italic;letter-spacing:.02em;color:rgba(247,241,236,.84)}' +
        '.egaliseur{display:inline-flex;align-items:flex-end;gap:.14em;height:.95em}' +
        '.egaliseur i{display:block;width:.18em;height:.35em;border-radius:.09em;background:linear-gradient(180deg,#F5C99D,#C9773A);animation:stp-eg 1.15s ease-in-out infinite}' +
        '.egaliseur i:nth-child(2){animation-delay:-.45s}.egaliseur i:nth-child(3){animation-delay:-.8s}.egaliseur i:nth-child(4){animation-delay:-.25s}' +
        '.zone.pause .egaliseur i{animation-play-state:paused}' +
        '@keyframes stp-eg{0%,100%{height:.3em}50%{height:.95em}}' +
        '.boite > span.musique{font-style:italic;opacity:.9}' +
        // Paroles chantées (demande du 4 déc.) : en italique, entre deux notes cuivrées (hors des mots : le mot allumé suit)
        '.carte.chant .ligne,.boite > span.chant{font-style:italic}' +
        '.carte.chant .note{color:#E9A35F;font-style:normal;font-weight:600}' +
        '@media (prefers-reduced-motion:reduce){.puce,.suivi .mot{transition:none}.carte.entree,.mot.nouveau{animation:none}.egaliseur i{animation:none;height:.6em}}';
      const element = (classe, texte) => { const el = document.createElement('div'); el.className = classe; if (texte) el.textContent = texte; return el; };
      this.zone = element('zone');
      this.boite = element('boite');
      this.puce = element('puce');
      this.puce.setAttribute('role', 'status');
      this.depot = element('depot', 'Dépose le fichier de sous-titres ici');
      this.zone.append(this.boite, this.puce, this.depot);
      ombre.append(style, this.zone);
      this.natif = false; this.taille = 1; this.style = 'signature'; this.place = '';
      this.mots = null; this.spans = []; this.motCourant = -2; this.derniersMots = []; this.aRedessiner = true;
    }
    suivre(video) {
      if (this.video !== video) { this.retirerNatif(); this.video = video; this.place = ''; }
      this.monter();
    }
    monter() {
      const fs = pleinEcran();
      if (fs && fs === this.video) {
        this.natif = true;
        this.hote.style.display = 'none';
        if (!this.hote.isConnected) document.documentElement.appendChild(this.hote);
        return;
      }
      if (this.natif) { this.natif = false; this.retirerNatif(); }
      const parent = fs && contient(fs, this.video) ? fs : document.documentElement;
      if (this.hote.parentNode !== parent) parent.appendChild(this.hote);
      this.place = '';
    }
    // Hauteur des commandes du lecteur réellement affichées au bas de la vidéo (barre de lecture, boutons), mesurée au
    // plus 4 fois par seconde : ce qui est visible par-dessus la vidéo, en remontant depuis le bas tant qu'il y en a.
    // Vu le 30 nov. : commandes plus hautes que les 15 % prévus, texte posé sur la barre de lecture du lecteur.
    mesurerCommandes(r) {
      const t = performance.now();
      if (t - (this.mesureA || 0) < 250) return this.commandes || 0;
      this.mesureA = t;
      const vus = new Map();
      const visible = (el) => {
        if (vus.has(el)) return vus.get(el);
        let ok = true;
        for (let e = el; e && e.nodeType === 1 && ok; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.15) ok = false;
        }
        vus.set(el, ok);
        return ok;
      };
      // Un élément de commande à ce point : par-dessus la vidéo, visible, pas un voile de toute la hauteur
      const commandeEn = (x, y) => {
        for (const el of document.elementsFromPoint(x, y)) {
          if (el === this.video || el === this.hote || el.contains(this.video)) return null;   // dessous : la vidéo et ses cadres
          const b = el.getBoundingClientRect();
          if (b.height < 2 || b.height > r.height * 0.45 || b.width < 8) continue;
          if (visible(el)) return b;
        }
        return null;
      };
      let haut = 0, vides = 0;
      try {
        for (let k = 1; k <= 20 && vides < 2; k++) {   // de 2 % à 40 % de la hauteur, depuis le bas
          const y = r.bottom - r.height * 0.02 * k;
          const b = commandeEn(r.left + r.width * 0.5, y) || commandeEn(r.left + r.width * 0.25, y) || commandeEn(r.left + r.width * 0.75, y);
          if (b) { vides = 0; haut = Math.max(haut, r.bottom - Math.max(b.top, r.top)); } else vides++;
        }
      } catch (e) { /* rien */ }
      this.commandes = Math.min(haut, r.height * 0.45);
      return this.commandes;
    }
    positionner() {
      if (this.natif || !this.video) return;
      const r = this.video.getBoundingClientRect(), s = this.hote.style;
      if (r.width < 40 || r.height < 30) { if (s.display !== 'none') s.display = 'none'; this.place = ''; return; }
      // Commandes du lecteur : mesurées quand le lecteur dessine les siennes ; sinon (commandes du navigateur, ou que la
      // mesure ne voit pas) on les suppose visibles en pause ou quand la souris vient de bouger sur la vidéo
      const commandes = this.mesurerCommandes(r);
      const releve = this.video.paused || Date.now() - C.souris < 2600;
      if (this.zone.classList.contains('pause') !== this.video.paused) this.zone.classList.toggle('pause', this.video.paused);   // l'égaliseur s'arrête en pause
      const enHaut = this.position === 'haut' || (this.position === 'auto' && !!this.incruste);
      const cle = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), this.taille, releve, this.style, Math.round(commandes)].join(',');
      if (cle === this.place) return;
      this.place = cle;
      s.display = 'block';
      s.left = r.left + 'px'; s.top = r.top + 'px'; s.width = r.width + 'px'; s.height = r.height + 'px';
      const px = Math.max(15, Math.min(40, r.height * 0.045)) * (this.taille || 1);
      this.zone.style.setProperty('--taille', px.toFixed(1) + 'px');
      // En haut (réglage « Place ») : pour une vidéo qui a déjà ses sous-titres dans l'image, au bas (question du 2 déc.)
      if (enHaut) {
        this.zone.style.justifyContent = 'flex-start';
        this.zone.style.paddingTop = Math.round(r.height * 0.06) + 'px';
        this.zone.style.paddingBottom = '0px';
      } else {
        this.zone.style.justifyContent = '';
        this.zone.style.paddingTop = '';
        const bas = commandes ? commandes + r.height * 0.025 : r.height * (releve ? 0.15 : 0.065);
        this.zone.style.paddingBottom = Math.round(Math.max(r.height * 0.065, bas)) + 'px';
      }
      const style = { contour: 'contour', boite: 'fond' }[this.style] || 'signature';
      if (!this.boite.classList.contains(style)) { this.boite.classList.remove('signature', 'fond', 'contour'); this.boite.classList.add(style); this.aRedessiner = true; }
    }
    // cue : la réplique (pré-écoute), avec l'heure de chaque mot quand on la connaît
    // De la musique, sans parole : l'indicateur (dans la langue des sous-titres)
    afficherMusique(langue) {
      const mot = langue === 'en' ? 'Music' : 'Musique';
      if (this.natif) { this.texteNatif('♪ ' + mot + ' ♪'); return; }
      this.boite.lang = langue || '';
      this.mots = null; this.motCourant = -2; this.derniersMots = [];
      this.boite.classList.remove('suivi');
      if (this.style !== 'signature') { const sp = document.createElement('span'); sp.className = 'musique'; sp.textContent = '♪ ' + mot + ' ♪'; this.boite.replaceChildren(sp); return; }
      const carte = document.createElement('div');
      carte.className = 'carte musique' + (this.boite.childElementCount ? '' : ' entree');
      carte.setAttribute('role', 'img'); carte.setAttribute('aria-label', mot);
      const barres = document.createElement('span');
      barres.className = 'egaliseur';
      barres.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 4; i++) barres.append(document.createElement('i'));
      const libelle = document.createElement('span');
      libelle.className = 'etiquette';
      libelle.textContent = mot;
      carte.append(barres, libelle);
      this.boite.replaceChildren(carte);
    }
    afficher(texte, langue, cue, autre, chant) {
      if (cue && cue.musique) { this.afficherMusique(langue); return; }
      if (this.natif) { this.texteNatif(texteFenetre(texte, autre, chant)); return; }
      this.boite.lang = langue || '';
      const lignes = STP.couperLignes(texte);
      this.mots = null; this.motCourant = -2;
      this.boite.classList.remove('suivi');
      if (!lignes.length) { this.boite.replaceChildren(); this.derniersMots = []; return; }
      // Deux langues : la même réplique dans l'autre langue, au-dessus (jamais découpée en mots : le mot allumé reste sur la principale)
      const ligneAutre = (balise) => { if (!autre) return []; const el = document.createElement(balise); el.className = (balise === 'div' ? 'ligne ' : '') + 'autre'; el.lang = langue === 'fr' ? 'en' : 'fr'; el.textContent = chant ? '♪ ' + autre + ' ♪' : autre; return [el]; };
      if (this.style !== 'signature') {
        this.boite.replaceChildren(...ligneAutre('span'), ...(chant ? lignesChantees(lignes) : lignes).map((l) => { const sp = document.createElement('span'); sp.textContent = l; if (chant) sp.className = 'chant'; return sp; }));
        this.derniersMots = [];
        return;
      }
      const etaitVide = !this.boite.childElementCount;
      const carte = document.createElement('div');
      carte.className = 'carte' + (chant ? ' chant' : '') + (etaitVide ? ' entree' : '');
      const spans = [];
      carte.append(...ligneAutre('div'));
      const note = () => { const n = document.createElement('span'); n.className = 'note'; n.setAttribute('aria-hidden', 'true'); n.textContent = '♪'; return n; };
      lignes.forEach((l, k) => {
        const ligne = document.createElement('div');
        ligne.className = 'ligne';
        if (chant && k === 0) ligne.append(note(), ' ');
        l.split(' ').forEach((m, i) => { if (i) ligne.append(' '); const sp = document.createElement('span'); sp.className = 'mot'; sp.textContent = m; ligne.append(sp); spans.push(sp); });
        if (chant && k === lignes.length - 1) ligne.append(' ', note());
        carte.append(ligne);
      });
      // Écoute en direct : seuls les mots nouveaux apparaissent en fondu. Le texte qui défile, un mot corrigé
      // ou une ponctuation ajoutée (« bonjour » → « Bonjour, ») ne refont pas clignoter ce qui était déjà là.
      const textes = spans.map((s) => motNu(s.textContent)), avant = this.derniersMots;
      if (!etaitVide && !cue && avant.length) {
        let deja = 0;
        for (let o = 0; o < avant.length && deja < textes.length; o++) {
          let n = 0;
          while (o + n < avant.length && n < textes.length && avant[o + n] === textes[n]) n++;
          if (n > deja) deja = n;
        }
        for (let i = deja; i < spans.length; i++) spans[i].classList.add('nouveau');
      }
      this.derniersMots = textes;
      this.boite.replaceChildren(carte);
      // Le mot prononcé s'allume : seulement avec l'heure de chaque mot, et sans traduction (mots différents)
      if (cue && cue.mots && !cue.orig && cue.mots.length === spans.length) { this.mots = cue.mots; this.spans = spans; this.boite.classList.add('suivi'); }
    }
    suivreMots(t) {
      if (!this.mots) return;
      let k = -1;
      for (let i = 0; i < this.mots.length; i++) { if (this.mots[i].t0 <= t + 0.04) k = i; else break; }
      if (k === this.motCourant) return;
      this.motCourant = k;
      this.spans.forEach((sp, i) => { sp.classList.toggle('dit', i < k); sp.classList.toggle('courant', i === k); });
    }
    texteNatif(texte) {
      const v = this.video;
      if (!v) return;
      try {
        if (!this.piste || this.pisteDe !== v) { this.piste = v.addTextTrack('subtitles', 'Réplique', reglages.langueSous); this.pisteDe = v; }
        this.piste.mode = 'showing';
        if (this.cue) { try { this.piste.removeCue(this.cue); } catch (e) { /* déjà retirée */ } this.cue = null; }
        if (texte) {
          const t = v.currentTime;
          this.cue = new VTTCue(Math.max(0, t - 0.05), t + 600, STP.couperLignes(texte).join('\n'));
          this.piste.addCue(this.cue);
        }
      } catch (e) { /* piste impossible */ }
    }
    retirerNatif() {
      if (!this.piste) return;
      if (this.cue) { try { this.piste.removeCue(this.cue); } catch (e) { /* rien */ } this.cue = null; }
      try { this.piste.mode = 'disabled'; } catch (e) { /* rien */ }
    }
    signaler(message, duree = 3800) {
      if (!message) return;
      this.puce.textContent = message;
      this.puce.classList.add('visible');
      clearTimeout(this.minuteriePuce);
      this.minuteriePuce = setTimeout(() => this.puce.classList.remove('visible'), duree);
    }
    zoneDepot(visible) { this.depot.classList.toggle('visible', !!visible); }
    detruire() { this.retirerNatif(); this.hote.remove(); }
  }

  // La police Inter de Verbe, ajoutée à la page pour les sous-titres (sinon la police du système prend le relais).
  // Le jeu « latin » suffit au français et à l'anglais (é, à, ç, œ, guillemets, tirets…).
  // Ses octets viennent du service de fond, pas d'une adresse : le Chrome récent refusait de la charger dans une page
  // YouTube depuis l'adresse de l'extension (« Unsafe attempt to load URL », vu le 27 nov. dans le vrai Chrome).
  // Sans adresse, rien à refuser ; et aucun fichier de l'extension n'est visible des sites.
  let policePrete = false;
  function chargerPolice() {
    if (policePrete) return;
    policePrete = true;
    versFond({ type: 'police?' }).then((r) => {
      if (!r || !r.b64) return;
      const plage = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
      const f = new FontFace('STP Inter', STP.depuisBase64(r.b64).buffer, { weight: '400 900', unicodeRange: plage, display: 'swap' });
      document.fonts.add(f);
      f.load().catch(() => { /* police refusée : celle du système prend le relais */ });
    }).catch(() => { /* rien */ });
  }

  function assurerAffichage() {
    if (!C.video) return null;
    chargerPolice();
    if (!C.affichage) C.affichage = new Affichage();
    C.affichage.taille = +reglages.taille || 1;
    C.affichage.style = reglages.style;
    C.affichage.position = reglages.position;
    C.affichage.incruste = !!(C.incrustes && C.incrustes.video === C.video && C.incrustes.detecte);
    C.affichage.suivre(C.video);
    C.affichage.positionner();
    return C.affichage;
  }

  document.addEventListener('fullscreenchange', () => { if (C.affichage) { C.affichage.monter(); C.dernierTexte = null; } }, true);

  // ---------- Ce qui s'affiche à chaque instant ----------
  // Ce qui s'affiche au temps t : { texte, cue } (cue = la réplique de la pré-écoute, avec l'heure de ses mots)
  function texteA(t) {
    if (C.mode === 'fichier') { const c = C.fichier && C.fichier.repliques.active(t, C.fichier.echelle || 1, +reglages.decalage || 0); return { texte: c ? c.texte : '', cue: null, autre: c ? autreTexte(c, C.fichier) : null }; }
    if (C.mode === 'precis') {
      const c = C.ia.active(t, 1, +reglages.decalage || 0);
      if (c && c.musique) {   // de la musique, sans parole… sauf si le relais en direct y a entendu des paroles : elles priment
        const r = C.secours ? C.secours.affichageA(t) : null;
        if (r && r.texte && !(r.cue && r.cue.musique)) return r;
        return { texte: '♪', cue: c };
      }
      if (c) return { texte: c.texte, cue: c, autre: autreTexte(c, null), chant: !!c.chant };
      // Rien de prêt ici : l'écoute en direct prend le relais. Sauf là où la pré-écoute a déjà tout entendu : c'est un
      // silence, et une phrase du relais, dite plus tôt, y serait de trop.
      if (C.secours && !(C.pre && C.pre.couvre(t - (+reglages.decalage || 0)))) return C.secours.affichageA(t);
      return { texte: '', cue: null };
    }
    if (C.mode === 'gratuit' && C.live) return C.live.affichageA(t);
    return { texte: '', cue: null };
  }
  function boucle() {
    C.boucle = 0;
    if (C.mode === 'arret' || !C.video || !C.affichage) return;
    if (!C.video.isConnected) { surVideo(); return; }
    C.affichage.positionner();
    const t = C.video.currentTime, { texte, cue, autre = null, chant = false } = texteA(t);
    // Redessiner quand le texte change, quand une autre réplique commence (même texte, autres heures de mots),
    // quand sa traduction arrive (deux langues), ou quand le style change
    // (deux plages de musique qui se suivent restent le même indicateur : pas de nouvelle entrée en fondu)
    const memeMusique = cue && cue.musique && C.derniereCue && C.derniereCue.musique;
    if (texte !== C.dernierTexte || (cue !== C.derniereCue && !memeMusique) || autre !== C.dernierAutre || chant !== C.dernierChant || C.affichage.aRedessiner) {
      C.dernierTexte = texte; C.derniereCue = cue; C.dernierAutre = autre; C.dernierChant = chant; C.affichage.aRedessiner = false;
      C.affichage.afficher(texte, reglages.langueSous, cue, texte ? autre : null, chant);
    }
    C.affichage.suivreMots(t - (+reglages.decalage || 0));
    if (firefox) texteFirefox.poser(C.video, texteFenetre(texte, autre, chant));
    C.boucle = requestAnimationFrame(boucle);
  }

  // ---------- Firefox : les sous-titres dans SA petite fenêtre (demande du 1er déc.) ----------
  // La petite fenêtre de Firefox affiche elle-même le texte d'une piste « subtitles » de la vidéo en mode « showing »
  // (PictureInPictureChild.sys.mjs, setActiveTextTrack) et, sur YouTube, celui du conteneur de sous-titres du lecteur
  // (#ytp-caption-window-container .captions-text .caption-visual-line, adaptateur youtube.js de Firefox). Réplique
  // tient les deux à jour avec ce qu'elle affiche. Sur la page : piste transparente (::cue, posé par l'extension) et
  // copie YouTube cachée, donc rien en double. Une piste ajoutée ne se retire pas : une seule par vidéo, réutilisée.
  const pistesFirefox = new WeakMap();
  const texteFirefox = {
    video: null, piste: null, cue: null, texte: '', boite: null,
    poser(video, texte) {
      if (video !== this.video) { this.quitter(); this.video = video; }
      const t = video.currentTime;
      const couvre = !this.cue || (t >= this.cue.startTime && t < this.cue.endTime);
      if (texte === this.texte && couvre) return;
      this.texte = texte;
      try {
        if (!this.piste) {
          this.piste = pistesFirefox.get(video) || video.addTextTrack('subtitles', 'Réplique', reglages.langueSous || 'fr');
          pistesFirefox.set(video, this.piste);
          video.setAttribute('data-stp-piste', '');
          versFond({ type: 'cue-transparent' });
        }
        if (this.piste.mode !== 'showing') this.piste.mode = 'showing';
        if (this.cue) { this.piste.removeCue(this.cue); this.cue = null; }
        if (texte) {
          this.cue = new VTTCue(Math.max(0, t - 0.05), t + 86400, texte.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
          this.piste.addCue(this.cue);
        }
      } catch (e) { /* piste impossible sur ce lecteur : la page garde ses sous-titres */ }
      this.youtube(video, texte);
    },
    youtube(video, texte) {
      const lecteur = video.closest('#movie_player, #shorts-player');
      const conteneur = lecteur && lecteur.querySelector('#ytp-caption-window-container');
      if (!conteneur) { this.retirerBoite(); return; }
      if (!this.boite || this.boite.parentNode !== conteneur) {
        this.retirerBoite();
        this.boite = document.createElement('div');
        this.boite.className = 'captions-text';
        this.boite.setAttribute('data-stp', '');
        this.boite.style.display = 'none';
        conteneur.appendChild(this.boite);   // après ceux de YouTube : ses propres sous-titres, s'ils sont allumés, passent avant
      }
      // Des lignes neuves (pas un texte modifié) : l'adaptateur de Firefox n'écoute que les ajouts et les retraits
      this.boite.replaceChildren(...(texte ? texte.split('\n') : []).map((l) => { const s = document.createElement('span'); s.className = 'caption-visual-line'; s.textContent = l; return s; }));
    },
    retirerBoite() { if (this.boite) { this.boite.remove(); this.boite = null; } },
    quitter() {
      try { if (this.piste) { if (this.cue) this.piste.removeCue(this.cue); this.piste.mode = 'disabled'; } } catch (e) { /* rien */ }
      if (this.video) this.video.removeAttribute('data-stp-piste');
      this.retirerBoite();
      this.piste = null; this.cue = null; this.texte = ''; this.video = null;
    },
  };
  // Paroles chantées (demande du 4 déc.) : « ♪ » au début de la première ligne et à la fin de la dernière, comme YouTube
  // et Netflix (le texte de la réplique, lui, reste sans notes : traduction, mot allumé)
  const lignesChantees = (lignes) => lignes.map((l, i) => (i === 0 ? '♪ ' : '') + l + (i === lignes.length - 1 ? ' ♪' : ''));
  // Le texte pour la petite fenêtre de Firefox et le plein écran : les lignes affichées (et la traduction au-dessus)
  const texteFenetre = (texte, autre, chant) => {
    if (!texte) return '';
    let lignes = texte === '♪' ? ['♪ ' + (reglages.langueSous === 'en' ? 'Music' : 'Musique') + ' ♪'] : STP.couperLignes(texte);
    if (chant && texte !== '♪') { lignes = lignesChantees(lignes); if (autre) autre = '♪ ' + autre + ' ♪'; }
    return (autre ? [autre, ...lignes] : lignes).join('\n');
  };
  const lancerBoucle = () => { if (!C.boucle) C.boucle = requestAnimationFrame(boucle); };

  // ---------- Sous-titres déjà dans l'image (demande du 2 déc.) ----------
  // Place « Auto » : tant que Réplique tourne et que la vidéo joue, un regard sur le bas de l'image toutes les 0,7 s,
  // sur l'ordinateur (rien n'est gardé ni envoyé). Des répliques déjà dessinées dans l'image (lib/incruste.js) : celles
  // de Réplique passent en haut, pour toute la vidéo. Image d'un autre site qui ne se laisse pas relire : rien à faire.
  const INCRUSTE = { pas: 700, part: 0.38, largeur: 480 };
  class Incrustes {
    constructor(video) {
      this.video = video; this.src = video.currentSrc || ''; this.suivi = new STP.SuiviIncruste();
      this.impossible = false; this.echantillons = 0;
      this.toile = document.createElement('canvas');
      this.g = this.toile.getContext('2d', { willReadFrequently: true });
    }
    get detecte() { return this.suivi.detecte; }
    regarder() {
      const v = this.video;
      if (this.impossible || this.suivi.detecte || v.paused || v.readyState < 2 || document.hidden || v.mediaKeys) return;
      // Ni les 10 premières secondes ni les 30 dernières : cartons d'ouverture et générique de fin (texte qui change,
      // centré) ne sont pas des sous-titres (vu le 2 déc. : le début d'une conférence TED)
      if (v.currentTime < 10 || (isFinite(v.duration) && v.duration - v.currentTime < 30)) return;
      const vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) return;
      const H = Math.max(8, Math.round(INCRUSTE.largeur * vh * INCRUSTE.part / vw));
      if (this.toile.width !== INCRUSTE.largeur || this.toile.height !== H) { this.toile.width = INCRUSTE.largeur; this.toile.height = H; }
      let img;
      try {
        this.g.drawImage(v, 0, vh * (1 - INCRUSTE.part), vw, vh * INCRUSTE.part, 0, 0, INCRUSTE.largeur, H);
        img = this.g.getImageData(0, 0, INCRUSTE.largeur, H);
      } catch (e) { this.impossible = true; return; }   // image d'un autre site, sans autorisation : illisible
      this.echantillons++;
      if (!this.suivi.ajouter(STP.texteIncruste(img, INCRUSTE.part), v.currentTime)) return;
      if (C.affichage && C.video === v) { C.affichage.incruste = true; C.affichage.place = ''; }
      etat('info', 'Cette vidéo a déjà ses sous-titres dans l’image : les miens passent en haut.');
    }
    debogage() { return { detecte: this.suivi.detecte, positifs: this.suivi.positifs(), renouvellements: this.suivi.renouvellements(), echantillons: this.echantillons, impossible: this.impossible }; }
  }
  setInterval(() => {
    const v = C.video;
    if (!v || C.mode === 'arret' || reglages.position !== 'auto') return;
    if (!C.incrustes || C.incrustes.video !== v || C.incrustes.src !== (v.currentSrc || '')) {
      C.incrustes = new Incrustes(v);   // une autre vidéo : on regarde de nouveau
      if (C.affichage && C.affichage.incruste) { C.affichage.incruste = false; C.affichage.place = ''; }
    }
    C.incrustes.regarder();
  }, INCRUSTE.pas);
  // Firefox : la petite fenêtre se regarde souvent depuis un autre onglet. La page cachée n'a plus d'images, donc plus
  // de requestAnimationFrame, et la piste que lit la petite fenêtre ne changeait plus : un minuteur prend le relais
  // tant que la page est cachée (un onglet qui joue du son n'est pas ralenti par Firefox).
  if (firefox) setInterval(() => { if (document.hidden && C.boucle) { cancelAnimationFrame(C.boucle); boucle(); } }, 200);
  // Extension désactivée ou retirée (chrome://extensions) : Chrome laisse tourner ce script, coupé de l'extension. Tout
  // ce qu'il a posé s'en va : sous-titres, piste, copie de la petite fenêtre (la vraie vidéo y revient, sans bande).
  const surveillance = setInterval(() => {
    if (vivante()) return;
    clearInterval(surveillance);
    try { arreter(true); } catch (e) { /* rien */ }
  }, 1000);

  // ---------- La petite fenêtre (image dans l'image) : les sous-titres y vont aussi (demande du 30 nov.) ----------
  // La petite fenêtre de Chrome ne montre que l'image de la vidéo : rien de ce qu'une extension pose par-dessus. Quand la
  // vidéo y entre, Réplique en fait une copie image par image, avec les sous-titres dessinés dans une bande sous l'image
  // (grands, ils ne cachent jamais l'image et grandissent avec la fenêtre), et la met dans la petite fenêtre à sa place :
  // Chrome permet cet échange sans nouveau clic, puisqu'une vidéo y est déjà. Les images passent par un flux (pas par
  // l'affichage de la page) : la copie continue quand l'onglet est caché, ce qui est justement le cas de la petite fenêtre.
  // Lecture et pause de la petite fenêtre restent celles du vrai lecteur.
  // Firefox (151 et plus) a la petite fenêtre standard, mais pas ces flux d'images ; une copie dessinée sur une toile y
  // marchait, mais Firefox 162 fige la page environ une fois sur trois quand une vidéo dessinée remplace l'originale dans
  // la petite fenêtre (mesuré le 1er déc., même sans Réplique) : pas de copie dans Firefox pour l'instant. Le chemin
  // « toile » reste prêt (dessiner, horloge) pour le jour où Firefox ne fige plus.
  // Le son et l'image d'une vidéo, pour les écouter ou les copier. Une vidéo tirée d'un flux (appel vidéo, caméra :
  // srcObject) : des COPIES de ses pistes. captureStream() y rend les pistes mêmes de la vidéo (même identifiant, vérifié
  // le 3 déc.) : les arrêter, ou les laisser au ramasse-miettes du navigateur, arrêtait la vidéo (figée vers 20 s).
  function fluxDe(video) {
    const s = video.srcObject;
    if (s && typeof s.getTracks === 'function') return new MediaStream(s.getTracks().filter((t) => t.readyState === 'live').map((t) => t.clone()));
    return video.captureStream();
  }
  const fluxImages = () => typeof MediaStreamTrackProcessor === 'function' && typeof MediaStreamTrackGenerator === 'function' && typeof VideoFrame === 'function';
  const petiteFenetrePossible = () => typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function' && fluxImages();
  class PetiteFenetre {
    constructor(video) { this.video = video; this.actif = false; this.images = 0; this.dernier = ''; }
    async ouvrir() {
      let piste = null;
      this.toile = document.createElement('canvas');
      this.g = this.toile.getContext('2d', { alpha: false });
      this.flux = fluxImages();
      if (this.flux) {
        try { piste = fluxDe(this.video).getVideoTracks()[0]; } catch (e) { throw new Error('lecteur d’un autre site'); }
        if (!piste) throw new Error('pas d’image');
        this.source = piste;
      } else {
        // Firefox : sans écouter la vidéo (voir stp-avant-pip) ; une image d'un autre site ne se laisse pas relire
        try { this.toile.width = 2; this.toile.height = 2; this.g.drawImage(this.video, 0, 0, 2, 2); this.g.getImageData(0, 0, 1, 1); } catch (e) { throw new Error('lecteur d’un autre site'); }
      }
      let lecteur = null, sortieCopie;
      if (this.flux) {
        lecteur = this.lecteur = new MediaStreamTrackProcessor({ track: piste }).readable.getReader();
        const generateur = new MediaStreamTrackGenerator({ kind: 'video' });
        this.ecrivain = generateur.writable.getWriter();
        sortieCopie = new MediaStream([generateur]);
      } else {
        this.dessiner(true);
        sortieCopie = this.toile.captureStream(30);
      }
      // La copie : une vidéo cachée dans la page, qui reçoit les images composées
      const copie = this.copie = document.createElement('video');
      copie.muted = true; copie.playsInline = true; copie.disablePictureInPicture = false;
      copie.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
      copie.srcObject = sortieCopie;
      document.documentElement.appendChild(copie);
      this.actif = true;
      // Première image tout de suite (la vidéo peut être en pause : sa piste n'en donne une qu'au prochain changement)
      if (lecteur) { this.boucle(lecteur); await this.premiere; } else this.horloge();
      await copie.play().catch(() => {});
      // Lecture et pause : celles du vrai lecteur, dans les deux sens
      this.surPauseCopie = () => { if (this.actif && !this.video.paused) this.video.pause(); };
      this.surLectureCopie = () => { if (this.actif && this.video.paused) this.video.play().catch(() => {}); };
      this.surPause = () => { if (this.actif && !copie.paused) copie.pause(); };
      this.surLecture = () => { if (this.actif && copie.paused) copie.play().catch(() => {}); };
      copie.addEventListener('pause', this.surPauseCopie); copie.addEventListener('play', this.surLectureCopie);
      this.video.addEventListener('pause', this.surPause); this.video.addEventListener('play', this.surLecture);
      if (this.video.paused) copie.pause();
      // Vidéo en pause (ou qui cale) : la piste ne donne plus d'image ; un saut ou un sous-titre qui change doit quand
      // même se voir dans la petite fenêtre : on recompose sur l'image affichée
      if (this.flux) this.minuterie = setInterval(() => { if (this.actif && performance.now() - this.derniereImage > 300) { try { this.composer(new VideoFrame(this.video, { timestamp: Math.round(performance.now() * 1000) }), true); } catch (e) { /* pas d'image */ } } }, 250);
      copie.addEventListener('leavepictureinpicture', () => this.fermer(), { once: true });
      await copie.requestPictureInPicture();
    }
    async boucle(lecteur) {
      let pret;
      this.premiere = new Promise((ok) => { pret = ok; });
      // Une image composée tout de suite, sur la dernière image affichée par la vidéo
      try { this.composer(new VideoFrame(this.video, { timestamp: 0 }), true); } catch (e) { /* pas encore d'image */ }
      pret();
      for (;;) {
        let r;
        try { r = await lecteur.read(); } catch (e) { break; }
        if (r.done || !this.actif) { if (r.value) r.value.close(); break; }
        await this.composer(r.value);
      }
      if (this.actif) this.fermer();
    }
    // Sans flux d'images (Firefox) : la toile est redessinée au rythme d'un ScriptProcessor (tous les ~21 ms), qui
    // continue quand l'onglet est caché, au contraire des minuteries et de l'affichage de la page
    horloge() {
      try {
        const ctx = this.ctx = new AudioContext();
        const n = this.noeud = ctx.createScriptProcessor(1024, 1, 1);
        n.onaudioprocess = () => this.dessiner();
        n.connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination);
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) { this.minuterie = setInterval(() => this.dessiner(), 33); }
    }
    dessiner(force) {
      if (!force && !this.actif) return;
      const v = this.video, t = v.currentTime, maintenant = performance.now();
      if (!force && t === this.tDessine && maintenant - (this.derniereImage || 0) < 250) return;   // rien de neuf
      if (!v.videoWidth || v.readyState < 2) return;
      this.tDessine = t; this.derniereImage = maintenant;
      const l = Math.min(1280, v.videoWidth) & ~1, h = Math.round((v.videoHeight * l) / v.videoWidth) & ~1, bande = Math.round(h * 0.26) & ~1;
      if (this.toile.width !== l || this.toile.height !== h + bande) { this.toile.width = l; this.toile.height = h + bande; }
      try { this.g.drawImage(v, 0, 0, l, h); this.bande(this.g, l, h, bande); this.images++; } catch (e) { /* image pas prête */ }
    }
    // Une image : la vidéo en haut, la bande des sous-titres en bas
    async composer(image, sansAttendre) {
      this.derniereImage = performance.now();
      try {
        const lv = image.displayWidth, hv = image.displayHeight;
        const l = Math.min(1280, lv) & ~1, h = Math.round((hv * l) / lv) & ~1, bande = Math.round(h * 0.26) & ~1;
        if (this.toile.width !== l || this.toile.height !== h + bande) { this.toile.width = l; this.toile.height = h + bande; }
        const g = this.g;
        g.drawImage(image, 0, 0, l, h);
        const ts = image.timestamp;
        image.close();
        this.bande(g, l, h, bande);
        const sortie = new VideoFrame(this.toile, { timestamp: ts });
        this.images++;
        const ecrit = this.ecrivain.write(sortie).catch(() => sortie.close());
        if (!sansAttendre) await ecrit;
      } catch (e) { try { image.close(); } catch (x) { /* déjà fermée */ } }
    }
    bande(g, l, h, bande) {
      g.fillStyle = '#120D0A';
      g.fillRect(0, h, l, bande);
      // Un filet cuivré entre l'image et la bande : l'identité de Réplique
      const filet = g.createLinearGradient(0, 0, l, 0);
      filet.addColorStop(0, 'rgba(224,144,79,0)'); filet.addColorStop(0.5, 'rgba(224,144,79,.85)'); filet.addColorStop(1, 'rgba(224,144,79,0)');
      g.fillStyle = filet;
      g.fillRect(0, h, l, Math.max(1, Math.round(bande * 0.02)));
      const { texte, cue, autre: autreBrut = null, chant = false } = texteA(this.video.currentTime);
      const langue = reglages.langueSous;
      let lignes = [], couleur = '#F4EEE9';
      if (cue && cue.musique) { lignes = ['♪ ' + (langue === 'en' ? 'Music' : 'Musique') + ' ♪']; couleur = '#E9A35F'; }
      else if (texte) lignes = chant ? lignesChantees(STP.couperLignes(texte)) : STP.couperLignes(texte);
      const autre = chant && autreBrut ? '♪ ' + autreBrut + ' ♪' : autreBrut;
      this.dernier = lignes.join(' / ');
      const deux = autre && lignes.length && !(cue && cue.musique);
      if (!lignes.length) return;
      // Deux lignes (trois avec l'autre langue) qui tiennent dans la bande, aussi grandes que possible
      const n = lignes.length + (deux ? 1 : 0);
      let taille = Math.min(bande * 0.34, (bande * 0.84) / (n * 1.18)) * (+reglages.taille || 1);
      taille = Math.min(taille, (bande * 0.84) / (n * 1.18));
      const police = (t) => (chant ? 'italic ' : '') + '600 ' + t.toFixed(1) + 'px "STP Inter","Segoe UI",system-ui,sans-serif';
      g.font = police(taille);
      const plusLarge = Math.max(...lignes.map((x) => g.measureText(x).width));
      if (plusLarge > l * 0.94) { taille *= (l * 0.94) / plusLarge; g.font = police(taille); }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const pas = taille * 1.18, haut = h + (bande - pas * n) / 2 + pas / 2;
      let y = haut;
      if (deux) {
        g.font = police(taille * 0.78); g.fillStyle = 'rgba(240,188,142,.9)';
        g.fillText(autre, l / 2, y, l * 0.94); y += pas; g.font = police(taille);
      }
      g.fillStyle = couleur;
      for (const x of lignes) { g.fillText(x, l / 2, y, l * 0.94); y += pas; }
    }
    // Réplique éteinte (ou l'extension désactivée) pendant la petite fenêtre : la vraie vidéo y reprend sa place, sans
    // la bande (question du 2 déc.). Chrome permet l'échange sans nouveau clic, puisqu'une petite fenêtre est ouverte.
    async rendre() {
      if (!this.actif) return;
      this.copie.removeEventListener('pause', this.surPauseCopie); this.copie.removeEventListener('play', this.surLectureCopie);
      if (document.pictureInPictureElement === this.copie) {
        try { await this.video.requestPictureInPicture(); } catch (e) { /* refusée : la petite fenêtre se ferme */ }
      }
      this.fermer();
    }
    fermer() {
      if (!this.actif) return;
      this.actif = false;
      clearInterval(this.minuterie);
      this.video.removeEventListener('pause', this.surPause); this.video.removeEventListener('play', this.surLecture);
      try { if (this.lecteur) this.lecteur.cancel(); } catch (e) { /* rien */ }
      try { if (this.noeud) { this.noeud.onaudioprocess = null; this.noeud.disconnect(); } if (this.ctx) this.ctx.close(); } catch (e) { /* rien */ }
      try { if (this.ecrivain) this.ecrivain.close().catch(() => {}); } catch (e) { /* rien */ }
      try { if (this.source) this.source.stop(); } catch (e) { /* rien */ }
      try { if (document.pictureInPictureElement === this.copie) document.exitPictureInPicture().catch(() => {}); } catch (e) { /* rien */ }
      this.copie.remove();
      if (C.pip === this) C.pip = null;
    }
    debogage() { return { actif: this.actif, flux: this.flux, images: this.images, texte: this.dernier, largeur: this.toile.width, hauteur: this.toile.height }; }
  }
  // La vidéo suivie entre dans la petite fenêtre : la copie avec les sous-titres prend sa place
  document.addEventListener('enterpictureinpicture', (e) => {
    const v = e.target;
    if (!C.video || v !== C.video || C.mode === 'arret' || !petiteFenetrePossible()) return;
    if (C.pip && C.pip.actif) return;
    const pip = C.pip = new PetiteFenetre(v);
    // Un court instant d'abord : la demande du lecteur se termine (Firefox la laisserait sinon en attente pour toujours,
    // et le lecteur avec elle)
    setTimeout(() => {
      if (C.pip !== pip || document.pictureInPictureElement !== v) { if (C.pip === pip) C.pip = null; return; }
      pip.ouvrir().catch((err) => {
        pip.fermer();
        etat('info', 'Petite fenêtre : sous-titres impossibles avec ce lecteur (' + ((err && err.message) || err) + ').');
      });
    }, 150);
  }, true);

  // Firefox fige la page quand une vidéo écoutée (captureStream : relais par Whisper, écoute gratuite, recalage pendant
  // la lecture) est dans la petite fenêtre (mesuré le 1er déc., Firefox 162 : sans écoute, 6 fois sur 6 sans souci ;
  // écoute ouverte, gelé 3 fois sur 4 ; écoute coupée une seconde avant, 4 sur 4 sans souci). Le script de la page
  // prévient juste avant (crochet-page.js) : les écoutes sont coupées et la demande part 0,6 s plus tard.
  // Vu le 2 déc. dans son Firefox : sur YouTube (écoute en direct), la petite fenêtre restait sans sous-titres, car
  // l'écoute restait coupée jusqu'à sa sortie. Depuis la 0.8.3, la petite fenêtre de Firefox affiche ceux de Réplique :
  // l'écoute reprend donc dès que la petite fenêtre est en place (le plantage de Firefox 162 bêta survient à son
  // ouverture, même sans Réplique).
  const REPRISE_APRES_PIP_MS = 1500;
  let capturesSuspendues = false, capturesBloquees = false;
  const reprendreCaptures = () => {
    capturesBloquees = false;
    if (!capturesSuspendues) return;
    capturesSuspendues = false;
    if (C.mode !== 'arret' && !C.eteint) demarrer();
  };
  document.addEventListener('stp-avant-pip', (e) => {
    if (!firefox || !C.video || e.target !== C.video) return;
    capturesBloquees = true;
    if (C.mode === 'arret' || (!C.secours && !C.live && !C.recalage)) return;
    capturesSuspendues = true;
    arreterSecours(); arreterLive(); arreterRecalage();
    e.preventDefault();   // le script de la page attend un instant que Firefox ait vraiment lâché l'écoute
  }, true);
  document.addEventListener('stp-apres-pip', (e) => {
    if (!firefox || e.target !== C.video) return;
    const v = e.target;
    setTimeout(reprendreCaptures, document.pictureInPictureElement === v ? REPRISE_APRES_PIP_MS : 300);   // 300 ms : demande refusée, rien n'a changé
  }, true);

  // ---------- État visible (panneau et puce sur la vidéo) ----------
  function etat(ton, message, puce = true) {
    C.ton = ton; C.message = message;
    if (puce && C.affichage && message) C.affichage.signaler(message, ton === 'erreur' || ton === 'alerte' ? 6000 : 3800);
    rapporter();
  }
  function etatPublic() {
    const v = C.video, r = v ? v.getBoundingClientRect() : null;
    return {
      site, url: location.href.slice(0, 300), cadre: enCadre,
      video: v ? { largeur: Math.round(r.width), hauteur: Math.round(r.height), lecture: !v.paused, protege: !!v.mediaKeys, temps: +v.currentTime.toFixed(1) } : null,
      reglages: { ...reglages }, mode: C.mode, message: C.message, ton: C.ton, cle: cleGroq,
      langueFilm: langueDuFilm(), langueAuto: !(reglages.langueFilm === 'fr' || reglages.langueFilm === 'en'), auto: autoGlobal, ecouteGratuite: ecouteGratuitePossible, languesFirefox,
      fichier: C.fichier ? { nom: C.fichier.nom, repliques: C.fichier.repliques.taille, recalage: C.recalage ? C.recalage.etat : null, ...(C.fichier.trouve ? { trouve: true } : {}), ...(C.fichier.souvenir ? { souvenir: true } : {}), memorise: !!C.fichier.memorise } : null,
      cleOS, recherche: C.recherche ? { etat: C.recherche.etat, titre: C.recherche.titre.titre, essais: C.recherche.essais } : null,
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

  // ---------- Deux langues à la fois (demande du 25 nov., pour qui apprend une langue) ----------
  // Au-dessus de la réplique, en plus petit : la même phrase dans l'autre langue. Pré-écoute déjà traduite : la phrase
  // d'origine suffit. Sinon (fichier, pré-écoute dans la langue choisie), les répliques sont traduites par lots, un peu
  // en avance de la lecture. Pas en écoute directe (le texte y défile mot à mot). Traduction : Groq avec la clé,
  // sinon celle de Chrome ; ni l'une ni l'autre : on le dit, une fois par minute au plus.
  const autres = new WeakMap();   // réplique → la même phrase dans l'autre langue
  const B = { enCours: false, pause: 0, langueFichier: new WeakMap() };
  const autreLangue = (l) => (l === 'fr' ? 'en' : 'fr');
  function autreTexte(c, fichier) {
    if (!reglages.deuxLangues || !c || c.musique) return null;
    if (c.orig) return c.orig;
    if (autres.has(c)) return autres.get(c);
    const liste = fichier ? fichier.repliques.liste : C.ia.liste;
    let de = reglages.langueSous;
    // Pré-écoute qui traduit (film dans l'autre langue) : la réplique pas encore traduite attend sa traduction, dont
    // l'original servira ; ne pas la prendre pour une phrase dans la langue choisie (défaut vu le 25 nov.)
    if (!fichier && langueDuFilm() !== reglages.langueSous) return null;
    if (fichier) {
      // La langue d'un fichier se devine à ses premières répliques (un fichier anglais peut servir à des sous-titres en français)
      if (!B.langueFichier.has(fichier)) B.langueFichier.set(fichier, STP.devinerLangue(liste.slice(0, 40).map((x) => x.texte).join(' ')) || reglages.langueSous);
      de = B.langueFichier.get(fichier);
    }
    traduireAutour(liste, liste.indexOf(c), de, autreLangue(de));
    return null;
  }
  async function traduireAutour(liste, i, de, vers) {
    if (B.enCours || Date.now() < B.pause || i < 0) return;
    const lot = liste.slice(i, i + 30).filter((x) => !x.orig && !x.musique && !autres.has(x));
    if (!lot.length) return;
    B.enCours = true;
    try {
      const r = await traduireRepliques(lot, de, vers, true);
      if (r) { r.forEach((x, k) => autres.set(lot[k], x.texte)); if (C.affichage) C.affichage.aRedessiner = true; }
      else { B.pause = Date.now() + 60_000; etat('alerte', 'Deux langues : la traduction n’est pas disponible ici (il faut une clé Groq, ou la traduction intégrée de Chrome).'); }
    } finally { B.enCours = false; }
  }

  // ---------- Traductions ----------
  // discret : en cas d'échec, rend null sans rien dire (l'appelant décide)
  // Pour le diagnostic : par Groq, par Chrome, échecs, et la raison du dernier échec de chacune
  const T = { groq: 0, chrome: 0, echecs: 0, dernierGroq: null, dernierChrome: null };
  const TRADUCTION_INDISPONIBLE = 'Traduction indisponible pour l’instant : texte original affiché.';
  async function traduireRepliques(reps, de, vers, discret) {
    const lignes = reps.map((c) => c.texte);
    let r = cleGroq ? await versFond({ type: 'traduire-groq', de, vers, lignes }) : null;
    if (r && r.ok) T.groq++; else if (cleGroq) T.dernierGroq = (r && r.code) || 'sans réponse';
    if (!r || !r.ok) {
      const l = await versFond({ type: 'traduire-local', de, vers, textes: lignes });
      if (l && l.ok) { r = { ok: true, lignes: l.textes }; T.chrome++; } else T.dernierChrome = (l && l.code) || 'sans réponse';
    }
    if (r && r.ok && Array.isArray(r.lignes) && r.lignes.length === lignes.length) {
      // La traduction remarche : l'alerte d'avant n'est plus vraie
      if (C.message === TRADUCTION_INDISPONIBLE) etat('info', 'La traduction remarche.', false);
      return reps.map((c, i) => ({ ...c, orig: c.texte, texte: String(r.lignes[i] || c.texte).trim() }));
    }
    T.echecs++;
    if (discret) return null;
    etat('alerte', TRADUCTION_INDISPONIBLE);
    return reps;
  }

  // ---------- Écoute gratuite : la reconnaissance vocale de Chrome branchée sur le son de la vidéo ----------
  class EcouteGratuite {
    constructor(video, options = {}) {
      this.discret = !!options.discret;   // en secours de la pré-écoute : pas de messages
      this.video = video; this.de = langueDuFilm(); this.vers = reglages.langueSous;
      // Le texte défile ligne par ligne : mots des phrases finies (ponctuées) + mots encore provisoires
      this.finaux = []; this.provisoire = []; this.defilement = new STP.Defilement(42);
      this.retires = 0; this.generation = 0;   // pour retrouver une phrase déjà affichée (ponctuation affinée)
      this.ponctuation = { demandees: 0, remplacees: 0, gardees: 0 };   // gardées : réponse refusée, la version rapide reste
      this.majA = 0; this.final = true; this.actif = false; this.erreurs = 0;
      this.file = Promise.resolve();   // les traductions s'affichent dans l'ordre des phrases
      // Pour le texte complet (2 déc.) : chaque phrase finie, avec l'heure de la vidéo où elle a commencé
      this.historique = []; this.debutPhrase = null;
    }
    async demarrer() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) throw new Error('La reconnaissance gratuite n’existe pas dans ce navigateur. Essaie le mode précis.');
      if (typeof this.video.captureStream !== 'function') throw new Error('Ce navigateur ne permet pas d’écouter le son d’une vidéo.');
      let flux;
      if (capturesBloquees) throw new Error('écoute en pause pendant la petite fenêtre');
      try { flux = fluxDe(this.video); } catch (e) { throw new Error('Ce site empêche d’écouter le son de la vidéo.'); }
      this.flux = flux;
      let piste = flux.getAudioTracks()[0];
      if (!piste) {
        piste = await new Promise((ok) => {
          const f = (e) => { if (e.track.kind === 'audio') { flux.removeEventListener('addtrack', f); ok(e.track); } };
          flux.addEventListener('addtrack', f);
          setTimeout(() => ok(null), 6000);
        });
      }
      if (!piste) throw new Error('Aucun son à écouter pour l’instant : lance la vidéo.');
      this.piste = piste; this.SR = SR; this.actif = true;
      this.lancer();
    }
    lancer() {
      if (!this.actif || this.rec) return;
      if (this.video.paused) { this.enAttente = true; return; }
      this.enAttente = false;
      const rec = this.rec = new this.SR();
      rec.lang = STP.codeReconnaissance(this.de);
      rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
      if (reconnaissanceLocale && 'processLocally' in rec) rec.processLocally = true;   // Firefox : sur l'ordinateur
      // Firefox : la langue du film doit être téléchargée (sinon la reconnaissance échoue sans un mot)
      if (languesFirefox && languesFirefox[rec.lang] !== 'available') {
        this.rec = null; this.actif = false;
        etat('alerte', 'Firefox n’a pas encore téléchargé la langue de ce film (' + (rec.lang === 'en-US' ? 'anglais' : 'français') + ') : télécharge-la depuis le panneau.');
        return;
      }
      rec.onresult = (e) => this.resultat(e);
      rec.onerror = (e) => this.erreur(e);
      rec.onend = () => { if (this.rec === rec) this.rec = null; if (this.actif) setTimeout(() => this.lancer(), this.erreurs > 2 ? 2500 : 200); };
      try { rec.start(this.piste); } catch (e) { this.rec = null; this.erreur({ error: 'demarrage' }); }
    }
    reprendre() { if (this.actif && !this.rec) this.lancer(); }
    resultat(e) {
      let nouveau = '', provisoire = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) nouveau += r[0].transcript; else provisoire += r[0].transcript; }
      nouveau = nouveau.replace(/\s+/g, ' ').trim();
      provisoire = provisoire.replace(/\s+/g, ' ').trim();
      if (!nouveau && !provisoire) return;
      // Début de la phrase dans la vidéo : au premier mot entendu (la reconnaissance a environ une seconde de retard)
      const maintenant = Math.max(0, this.video.currentTime - 1);
      if (this.debutPhrase === null) this.debutPhrase = maintenant;
      if (this.erreurs) { this.erreurs = 0; if (!this.discret) etat('info', 'L’IA écoute…', false); }
      const t = performance.now();
      if (t - this.majA > 3500) { this.finaux = []; this.defilement.reinitialiser(); this.retires = 0; this.generation++; }   // après un silence : on repart à zéro
      this.majA = t;
      const memeLangue = this.de === this.vers;
      if (nouveau) { this.finaliser(nouveau, memeLangue, this.debutPhrase); this.debutPhrase = provisoire ? maintenant : null; }
      // En traduction, on n'affiche que les phrases finies et traduites (une traduction mot à mot bougerait sans cesse)
      this.provisoire = memeLangue && provisoire ? provisoire.split(' ') : [];
      this.final = !provisoire;
    }
    // La reconnaissance gratuite n'a ni majuscules ni ponctuation. Tout de suite : majuscule, et point ou point
    // d'interrogation (« est-ce que… », « what… »). Avec une clé Groq, un modèle de Groq remet ensuite la vraie ponctuation
    // (virgules, points d'exclamation, phrases coupées), sans changer un mot ; elle remplace la phrase affichée.
    finaliser(brut, memeLangue, debut) {
      const vite = STP.ponctuer(brut, this.de);
      if (memeLangue) {
        const ref = this.ajouter(vite, debut);
        if (cleGroq) {
          this.ponctuation.demandees++;
          versFond({ type: 'ponctuer', langue: this.de, texte: brut }).then((r) => {
            if (!this.actif) return;
            if (r && r.ok && this.remplacer(ref, r.texte)) this.ponctuation.remplacees++; else this.ponctuation.gardees++;
          });
        }
        return;
      }
      // À traduire : on attend la phrase bien ponctuée, qui se traduit mieux
      const fine = cleGroq ? versFond({ type: 'ponctuer', langue: this.de, texte: brut }).then((r) => (r && r.ok ? r.texte : vite)) : Promise.resolve(vite);
      this.traduire(fine, debut);
    }
    ajouter(phrase, debut) {
      const mots = STP.mots(phrase);
      const ref = { generation: this.generation, i: this.retires + this.finaux.length, n: mots.length, h: this.historique.length };
      this.historique.push({ debut: isFinite(debut) ? debut : Math.max(0, this.video.currentTime - 2), texte: mots.join(' ') });   // comme à l'écran
      this.finaux.push(...mots);
      if (this.finaux.length > 240) { this.finaux.splice(0, 120); this.retires += 120; this.defilement.oublier(120); }
      this.majA = performance.now();
      return ref;
    }
    // Remplace une phrase déjà affichée par sa version mieux ponctuée (mêmes mots, donc même place à l'écran)
    remplacer(ref, texte) {
      const mots = STP.mots(texte);
      if (ref && this.historique[ref.h] && mots.length === ref.n) this.historique[ref.h].texte = mots.join(' ');   // le texte complet prend la version ponctuée (mêmes mots)
      if (!ref || ref.generation !== this.generation || mots.length !== ref.n) return false;
      const i = ref.i - this.retires;
      if (i < 0 || i + ref.n > this.finaux.length) return false;
      this.finaux.splice(i, ref.n, ...mots);
      return true;
    }
    traduire(phraseOuPromesse, debut) {
      this.file = this.file.then(async () => {
        const phrase = await phraseOuPromesse;
        let r = await versFond({ type: 'traduire-local', de: this.de, vers: this.vers, textes: [phrase] });
        if ((!r || !r.ok) && cleGroq) {
          const g = await versFond({ type: 'traduire-groq', de: this.de, vers: this.vers, lignes: [phrase] });
          if (g && g.ok) r = { ok: true, textes: g.lignes };
        }
        if (!this.actif) return;
        if (r && r.ok) { this.ajouter(String(r.textes[0] || phrase), debut); return; }
        if (!this.avertiTraduction && !this.discret) {
          this.avertiTraduction = true;
          etat('alerte', r && r.code === 'a-preparer'
            ? 'Traduction à préparer : ouvre le panneau et clique « Préparer la traduction ».'
            : 'Traduction indisponible : texte original affiché.');
        }
        this.ajouter(phrase, debut);
      });
    }
    texteActuel() {
      if (performance.now() - this.majA > (this.final ? 4000 : 7000)) return '';
      const mots = this.finaux.concat(this.provisoire);
      return mots.length ? this.defilement.lignes(mots).join('\n') : '';
    }
    erreur(e) {
      const code = e && e.error;
      if (code === 'no-speech' || code === 'aborted') return;
      this.erreurs++;
      if (this.discret) { if (this.erreurs >= 6) this.arreter(); return; }
      const MESSAGES = {
        network: 'La reconnaissance gratuite ne répond pas. Vérifie ta connexion, ou passe au mode précis.',
        'not-allowed': 'Chrome refuse la reconnaissance gratuite sur ce site.',
        'service-not-allowed': 'Chrome refuse la reconnaissance gratuite sur ce site.',
        'audio-capture': 'Le son de la vidéo n’a pas pu être capté.',
        'language-not-supported': 'Cette langue n’est pas reconnue par la reconnaissance gratuite.',
      };
      // Firefox ne donne souvent aucun code : on dit quoi faire plutôt que « arrêtée () »
      etat('erreur', MESSAGES[code] || (!code && firefox
        ? 'La reconnaissance de Firefox n’a rien pu écrire. Vérifie dans le panneau que la langue du film est téléchargée.'
        : 'La reconnaissance gratuite s’est arrêtée (' + code + ').'));
      if (this.erreurs >= 6) this.arreter();
    }
    arreter() {
      this.actif = false;
      try { if (this.rec) this.rec.abort(); } catch (e) { /* rien */ }
      this.rec = null;
      try { if (this.flux) this.flux.getTracks().forEach((t) => t.stop()); } catch (e) { /* rien */ }
    }
    affichageA() { return { texte: this.texteActuel(), cue: null }; }
  }

  // ---------- Écoute directe précise : le son joué, transcrit par Whisper (demande du 30 nov.) ----------
  // Quand rien ne peut être préparé d'avance (lecteur illisible ; début, saut ou allumage en cours de route, le temps que
  // la pré-écoute rattrape), le relais était la reconnaissance du navigateur : sans ponctuation, souvent fausse, absente
  // de Firefox. Ici, le son que joue la vidéo est découpé aux pauses de la voix (de 3 à 8 s) et transcrit par Whisper,
  // comme la pré-écoute : quelques secondes de retard, mais des phrases justes et ponctuées, sur n'importe quel site.
  // Chaque morceau paraît dès qu'il est prêt, dans l'ordre, au rythme où il a été dit. Une musique tenue ne part pas
  // chez Groq : l'indicateur « Musique » la remplace.
  // Morceaux de 3 à 8 s (le premier dès 1,5 s, pour un premier sous-titre plus tôt) : en moyenne une quinzaine de
  // transcriptions par minute au plus, sous les 18 que Réplique s'accorde chez Groq (voir fond.js, creneau).
  const DIRECT = { min: 3, premier: 1.5, max: 8, pause: 0.35, vieux: 12 };
  class EcouteDirecte {
    constructor(video, options = {}) {
      this.video = video; this.discret = !!options.discret; this.surLimite = options.surLimite || null;
      this.actif = false; this.enVol = 0; this.enAttente = null; this.controles = 0; this.echecs = 0; this.pauseJusqua = 0;
      this.morceau = null;   // { k0, parts, n, energies, reste } : le son en cours, à 16 kHz, posé sur l'heure de la vidéo
      this.repliques = new STP.Repliques();   // ce qui s'affiche, aux heures où ça s'affiche (décalées du retard)
      this.generation = 0; this.envoyes = 0; this.prochain = 0; this.prets = new Map(); this.finAffichee = 0; this.premier = true;
      this.pistes = new Set();
      this.journal = { extraits: 0, silences: 0, musiques: 0, ecartees: 0, perimes: 0, erreurs: 0, affichees: 0, retard: null };
      // Un saut dans la vidéo : ce qui était en route ne correspond plus à rien
      this.surSaut = () => {
        this.morceau = null; this.enAttente = null; this.repliques.vider(); this.finAffichee = 0; this.premier = true;
        this.generation++; this.envoyes = 0; this.prochain = 0; this.prets.clear();
      };
    }
    async demarrer() {
      if (typeof this.video.captureStream !== 'function') throw new Error('Ce navigateur ne permet pas d’écouter le son d’une vidéo.');
      let flux;
      if (capturesBloquees) throw new Error('écoute en pause pendant la petite fenêtre');
      try { flux = this.flux = fluxDe(this.video); } catch (e) { throw new Error('Ce site empêche d’écouter le son de la vidéo.'); }
      const ctx = this.ctx = new AudioContext();
      if (typeof ctx.createScriptProcessor !== 'function') { ctx.close(); throw new Error('Ce navigateur ne permet pas d’écouter le son d’une vidéo.'); }
      // ScriptProcessor : déconseillé, mais il marche partout sans charger de module (une page stricte bloquerait celui
      // d'un AudioWorklet) ; quelques millisecondes de calcul tous les 85 ms
      const noeud = this.noeud = ctx.createScriptProcessor(4096, 1, 1);
      noeud.onaudioprocess = (e) => this.recevoir(e.inputBuffer);
      noeud.connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination);   // muet : rien ne s'entend en double
      // Chaque piste de son de la vidéo (une nouvelle arrive quand le lecteur change de source)
      const brancher = () => {
        for (const piste of flux.getAudioTracks()) {
          if (this.pistes.has(piste.id) || !this.actif) continue;
          this.pistes.add(piste.id);
          ctx.createMediaStreamSource(new MediaStream([piste])).connect(noeud);
        }
      };
      this.actif = true;
      brancher();
      flux.addEventListener('addtrack', brancher);
      this.video.addEventListener('seeking', this.surSaut);
      // Un son qui n'a pas encore le droit de jouer (page pas encore touchée) part dès qu'il l'a
      this.minuterie = setInterval(() => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); }, 1000);
    }
    reprendre() { /* le son reprend tout seul avec la lecture */ }
    // Un bloc de son joué, ajouté au morceau en cours. Le morceau garde le temps du SON (à 2×, la voix va deux fois plus
    // vite que l'heure de la vidéo) : son heure de départ dans la vidéo et la vitesse suffisent à y replacer les répliques.
    recevoir(b) {
      if (!this.actif) return;
      if (this.video.paused || this.video.seeking) { this.couper(); return; }   // en pause : le morceau en cours part
      // Copié dans un tableau à nous : dans Firefox, celui du navigateur appartient à la page (voir plus bas, copier)
      const sr = b.sampleRate, mono = new Float32Array(b.length);
      b.copyFromChannel(mono, 0);
      const vitesse = this.video.playbackRate || 1, duree = mono.length / sr;
      const heure = this.video.currentTime - duree * vitesse;   // heure de la vidéo au début du bloc
      const m0 = this.morceau;
      // Saut dans le temps (plus que ce que la lecture explique) ou autre vitesse : un autre morceau
      if (m0 && (m0.vitesse !== vitesse || Math.abs(heure - (m0.debut + m0.son * vitesse)) > 0.4)) this.couper();
      const m = this.morceau || (this.morceau = this.nouveauMorceau(heure, vitesse));
      const g = STP.versGrille(m.son, sr, mono);   // à 16 kHz, à la suite de ce que le morceau a déjà
      m.son += duree;
      if (!g) return;
      this.ajouter(m, g.data);
      const s = m.n / F;
      if (s >= DIRECT.max) this.couper(true);
      else if (s >= (this.premier ? DIRECT.premier : DIRECT.min) && this.pauseFinale(m)) this.couper();
    }
    // debut : heure de la vidéo au début du morceau ; son : secondes de son reçues (temps réel)
    nouveauMorceau(debut, vitesse) { return { debut, vitesse, son: 0, parts: [], n: 0, energies: [], reste: null }; }
    // Le son, et l'énergie de ses trames de 20 ms au fur et à mesure (pour trouver les pauses sans tout recalculer)
    ajouter(m, data) {
      m.parts.push(data);
      m.n += data.length;
      const T = 320;
      let x = data;
      if (m.reste) { x = new Float32Array(m.reste.length + data.length); x.set(m.reste); x.set(data, m.reste.length); }
      let i = 0;
      for (; i + T <= x.length; i += T) {
        let s = 0;
        for (let j = i; j < i + T; j++) s += x[j] * x[j];
        m.energies.push(10 * Math.log10(s / T + 1e-12));
      }
      m.reste = i < x.length ? x.slice(i) : null;
    }
    // Une pause de la voix à la fin du morceau : 0,35 s nettement plus bas que la voix (15 dB sous ses moments forts), ou
    // silencieux (-46 dB). Une musique de fond ne cache donc pas les pauses entre deux phrases.
    pauseFinale(m) {
      const e = m.energies, n = Math.round(DIRECT.pause / 0.02);
      if (e.length < n + 25) return false;
      const avant = e.slice(0, e.length - n).sort((a, b) => a - b);
      const seuil = Math.max(-46, avant[Math.floor(avant.length * 0.8)] - 15);
      for (let i = e.length - n; i < e.length; i++) if (e[i] > seuil) return false;
      return true;
    }
    // Le morceau part. À 8 s sans pause, il est coupé au moment le plus calme des 2 dernières secondes (pas au milieu
    // d'un mot), et la suite commence le morceau suivant.
    couper(auPlusCalme) {
      const m = this.morceau;
      this.morceau = null;
      if (!m || m.n < 0.5 * F) return;
      let pcm = new Float32Array(m.n);
      let k = 0;
      for (const p of m.parts) { pcm.set(p, k); k += p.length; }
      if (auPlusCalme) {
        const c = STP.pointCalme(pcm, pcm.length - 2 * F, pcm.length);
        if (c > F && c < pcm.length - 0.1 * F) {
          const suite = this.nouveauMorceau(m.debut + (c / F) * m.vitesse, m.vitesse);
          suite.son = (pcm.length - c) / F;
          this.ajouter(suite, pcm.slice(c));
          this.morceau = suite;
          pcm = pcm.subarray(0, c);
        }
      }
      this.premier = false;
      this.envoyer({ pcm, debut: m.debut, vitesse: m.vitesse, fin: m.debut + (pcm.length / F) * m.vitesse });
    }
    // Chaque morceau qui compte reçoit son numéro d'ordre dès qu'il est coupé : l'affichage suit cet ordre
    envoyer(x) {
      const { pcm, debut, vitesse, fin } = x;
      if (x.seq === undefined) {
        if (!STP.voixPresente(pcm)) { this.journal.silences++; return; }
        x.seq = this.envoyes++;
        // Clairement pas une voix (musique tenue) : rien à demander à Whisper. Au moindre doute, il écoute : une voix
        // sur une musique de fond doit être transcrite (demande du 1er déc. : « les paroles priment sur la musique »)
        if (STP.pasUneVoix(pcm, 0, pcm.length)) {
          this.journal.musiques++;
          this.pret(x.seq, [{ debut, fin, texte: '', musique: true }], fin);
          return;
        }
      }
      const seq = x.seq;
      if (Date.now() < this.pauseJusqua) { this.pret(seq, [], fin); return; }   // Groq a demandé d'attendre
      // Relais : la pré-écoute qu'il couvre passe d'abord ; tant qu'elle a une demande chez Groq, il ne demande rien (au
      // démarrage, elle envoie beaucoup de petits morceaux : le relais la ralentissait, mesuré le 1er déc. sur Video.js)
      if (this.discret && C.pre && !C.pre.arrete && C.pre.enVol > 0) { this.journal.cedes = (this.journal.cedes || 0) + 1; this.pret(seq, [], fin); return; }
      if (this.enVol >= (this.discret ? 1 : 2)) {   // le plus récent attend son tour ; celui qui attendait est oublié (relais : un à la fois)
        if (this.enAttente) { this.journal.perimes++; this.pret(this.enAttente.seq, [], this.enAttente.fin); }
        this.enAttente = x;
        return;
      }
      const generation = this.generation;
      this.enVol++;
      this.journal.extraits++;
      // Langue : celle du panneau ; sinon celle retenue pour ce film, sauf un morceau sur trois écouté librement (une
      // langue mal retenue se corrige) ; sinon aucune : Whisper la reconnaît lui-même
      const choisie = reglages.langueFilm === 'fr' || reglages.langueFilm === 'en';
      const controle = !choisie && !!C.langueEntendue && ++this.controles % 3 === 0;
      const langue = choisie ? reglages.langueFilm : controle || C.autreLangue ? null : C.langueEntendue;
      versFond({ type: 'transcrire', wav: STP.enBase64(STP.wav16(pcm)), langue, relais: this.discret }).then(async (rep) => {
        this.enVol--;
        if (!this.actif) return;
        const vaut = generation === this.generation;
        if (rep && rep.code === 'occupe') { this.journal.cedes = (this.journal.cedes || 0) + 1; if (vaut) this.pret(seq, [], fin); this.suivant(); return; }   // la pré-écoute passe d'abord   // pas d'un saut dans la vidéo depuis
        if (!rep || !rep.ok) { if (vaut) this.pret(seq, [], fin); this.echec(rep); this.suivant(); return; }
        this.echecs = 0;
        // En temps du son (0 = début du morceau) : le tri voix/musique lit le son à ces heures-là
        let reps = STP.repliquesDepuisWhisper(rep.segments, rep.mots, 0);
        const tri = STP.trierVoixMusique(reps, pcm, 0);   // phrases inventées sur la musique écartées
        reps = tri.repliques;
        this.journal.ecartees += tri.ecartees;
        this.journal.chantees = (this.journal.chantees || 0) + tri.chantees;   // paroles chantées (♪), pour le diagnostic
        const entendue = STP.langueCourte(rep.langue);
        voterLangue(entendue, !langue && reps.length > 0);   // un morceau sans voix ne vote pas
        const marques = autreLangueEntendue(rep, !langue, reps);
        if (marques) { reps = marques; this.journal.autreLangue = (this.journal.autreLangue || 0) + 1; }
        const de = entendue === 'fr' || entendue === 'en' ? entendue : langueDuFilm(), vers = reglages.langueSous;
        if (!marques && reps.length && de && vers && de !== vers) reps = (await traduireRepliques(reps, de, vers, this.discret)) || reps;
        if (!this.actif) return;
        // Replacées sur l'heure de la vidéo
        const surVideo = (c) => ({ ...c, debut: debut + c.debut * vitesse, fin: debut + c.fin * vitesse });
        if (generation === this.generation) this.pret(seq, reps.concat(tri.musiques).map(surVideo), fin);
        this.suivant();
      });
    }
    suivant() {
      const a = this.enAttente;
      this.enAttente = null;
      if (!a) return;
      if (this.video.currentTime - a.fin < DIRECT.vieux * a.vitesse) this.envoyer(a);
      else { this.journal.perimes++; this.pret(a.seq, [], a.fin); }
    }
    // Les morceaux s'affichent dans l'ordre où ils ont été dits, même si Groq les rend dans le désordre
    pret(seq, cues, fin) {
      this.prets.set(seq, { cues, fin });
      while (this.prets.has(this.prochain)) {
        const p = this.prets.get(this.prochain);
        this.prets.delete(this.prochain++);
        this.montrer(p.cues, p.fin);
      }
    }
    // Le morceau paraît maintenant, au rythme où il a été dit ; à la suite du précédent s'il est encore à l'écran (sans
    // ajouter plus de 2 s de retard). Trop vieux (Groq très lent), il ne correspondrait plus à rien : écarté.
    montrer(cues, fin) {
      if (!cues.length) return;
      const t = this.video.currentTime, vitesse = this.video.playbackRate || 1;
      if (t - fin > DIRECT.vieux * vitesse) { this.journal.perimes++; return; }
      cues.sort((a, b) => a.debut - b.debut);
      const debut = Math.min(Math.max(t + 0.1, this.finAffichee), t + 2 * vitesse), d = debut - cues[0].debut;
      // dit : quand c'était dit dans la vidéo (le débogage et les tests le lisent ; l'affichage suit debut et fin)
      const affichees = cues.map((c) => ({ debut: c.debut + d, fin: c.fin + d, texte: c.texte, dit: [c.debut, c.fin], ...(c.orig ? { orig: c.orig } : {}), ...(c.musique ? { musique: true } : {}), ...(c.autreLangue ? { autreLangue: c.autreLangue } : {}), ...(c.chant ? { chant: true } : {}) }));
      this.finAffichee = affichees[affichees.length - 1].fin;
      this.journal.retard = +d.toFixed(2);
      this.journal.affichees += affichees.filter((c) => !c.musique).length;
      this.repliques.ajouter(affichees);
      this.repliques.liste = this.repliques.liste.filter((c) => c.fin > t - 60);   // rien ne s'accumule
    }
    echec(rep) {
      const code = rep && rep.code;
      this.journal.erreurs++;
      this.journal.echec = code || 'sans réponse';
      if (code === 'cle') { if (!this.discret) etat('erreur', rep.erreur || 'La clé Groq est refusée.'); this.arreter(); return; }
      if (code === 'limite') {
        const s = Math.max(5, rep.attente || 20);
        this.pauseJusqua = Date.now() + s * 1000;
        // Limite du jour : l'écoute du navigateur prend le relais (voir demarrerSecours)
        if (s > 120) { groqPauseJusqua = this.pauseJusqua; this.arreter(); if (this.surLimite) this.surLimite(this.pauseJusqua); return; }
        if (!this.discret) etat('alerte', 'Limite gratuite de Groq atteinte : reprise dans ' + Math.round(s) + ' s.');
        return;
      }
      if (++this.echecs >= 2 && !this.discret) etat('alerte', (rep && rep.erreur) || 'Groq ne répond pas : nouvel essai dans un instant.');
    }
    // Ce qui s'affiche au temps t (sans mot allumé : les heures sont décalées du retard)
    affichageA(t) {
      const c = this.repliques.active(t);
      if (!c) return { texte: '', cue: null };
      if (c.musique) return { texte: '♪', cue: c };
      return { texte: c.texte, cue: null, autre: reglages.deuxLangues && c.orig ? c.orig : null, chant: !!c.chant };
    }
    debogage() {
      return {
        journal: { ...this.journal }, enVol: this.enVol,
        repliques: this.repliques.liste.map((c) => ({ debut: +c.debut.toFixed(2), fin: +c.fin.toFixed(2), texte: c.texte, dit: c.dit ? c.dit.map((x) => +x.toFixed(2)) : null, ...(c.musique ? { musique: true } : {}), ...(c.autreLangue ? { autreLangue: c.autreLangue } : {}), ...(c.chant ? { chant: true } : {}) })),
      };
    }
    arreter() {
      this.actif = false;
      clearInterval(this.minuterie);
      this.video.removeEventListener('seeking', this.surSaut);
      try { if (this.noeud) { this.noeud.onaudioprocess = null; this.noeud.disconnect(); } } catch (e) { /* rien */ }
      try { if (this.ctx) this.ctx.close(); } catch (e) { /* rien */ }
      try { if (this.flux) this.flux.getTracks().forEach((t) => t.stop()); } catch (e) { /* rien */ }
    }
  }

  // ---------- Pré-écoute : le son déjà chargé par le lecteur, transcrit avant qu'on l'entende ----------
  // Les octets du son envoyés par le script de la page. Firefox : ce sont des objets de la page, cloisonnés ; les lecteurs
  // MP4/WebM qui les parcourent directement échouent (« Permission denied »). C'est la COPIE à nous qui règle ça
  // (mesuré le 25 nov. : sans elle, la pré-écoute de Firefox ne reçoit plus rien). wrappedJSObject n'y change rien
  // dans Firefox 151 (mutation équivalente) ; gardé par prudence pour les versions plus anciennes. Chrome : simple copie.
  function octetsDe(b) {
    if (!b) return new Uint8Array(0);
    const vue = new Uint8Array(b.wrappedJSObject || b), copie = new Uint8Array(vue.length);
    copie.set(vue);
    return copie;
  }

  // Deux en-têtes qui décrivent le même son (même codec, même réglage) : le décodeur prêt sert encore
  const memeEntete = (a, b) => a.codec === b.codec && a.frequence === b.frequence && a.canaux === b.canaux && a.piste === b.piste && a.echelle === b.echelle
    && String(a.description ? Array.from(a.description) : '') === String(b.description ? Array.from(b.description) : '');
  // Traductions de la pré-écoute, par lots : elle a souvent une minute d'avance, inutile d'envoyer chaque extrait seul.
  // Mesure du 9 déc. (film de 2 h) : une demande par extrait, soit ~950 traductions par film, pour 1 000 permises par
  // jour chez Groq. Un lot part quand son premier extrait arrive à moins de 15 s de l'image, qu'il compte 40 lignes,
  // ou qu'il attend depuis 45 s (vidéo en pause). Un lecteur qui garde peu d'avance retombe sur un extrait par demande.
  const LOTS = { marge: 15, lignes: 40, attente: 45_000 };
  class PreEcoute {
    // options.surSon : le son seulement, sans transcription (recalage d'un fichier) ; options.surEchec : son illisible
    constructor(video, options = {}) {
      this.video = video;
      this.surSon = options.surSon || null; this.surEchec = options.surEchec || null;
      this.fiches = new Map(); this.urls = new Map();
      this.ligne = new STP.LigneSon(); this.pris = new STP.Intervalles(); this.couverts = new STP.Intervalles();
      this.enVol = 0; this.bonjour = false; this.pcmRecu = false; this.arrete = false; this.pauseJusqua = 0; this.echecs = 0;
      this.aTraduire = [];   // extraits transcrits qui attendent leur lot de traduction
      this.langues = reglages.langueFilm + '>' + reglages.langueSous;
      this.debut = Date.now();
      this.journal = { morceaux: 0, silences: 0, erreurs: 0 };
    }
    armer() {
      return new Promise((ok) => {
        let fait = false;
        const fin = (v) => { if (!fait) { fait = true; ok(v); } };
        const canal = new MessageChannel();
        this.port = canal.port1;
        this.port.onmessage = (e) => this.recevoir(e.data);
        this.surBonjour = () => setTimeout(() => fin(this.utiliseMse()), 350);
        try { window.postMessage({ __soustitres: 'port' }, '*', [canal.port2]); } catch (e) { fin(false); return; }
        setTimeout(() => fin(false), 1500);
        this.minuterie = setInterval(() => this.cycle(), 500);
      });
    }
    utiliseMse() {
      const src = this.video.currentSrc || this.video.src || '';
      return src.startsWith('blob:') || [...this.fiches.values()].some((f) => this.appartient(f));
    }
    appartient(f) {
      const src = this.video.currentSrc || this.video.src || '', url = this.urls.get(f.ms);
      return url && src ? url === src : true;
    }
    recevoir(m) {
      if (!m || this.arrete) return;
      if (m.kind === 'hello') { this.bonjour = true; if (this.surBonjour) this.surBonjour(); return; }
      if (m.kind === 'ms') { this.urls.set(m.ms, m.url); return; }
      if (m.kind === 'sb') {
        const f = this.fiches.get(m.id) || { attente: [], etat: 'nouveau' };
        Object.assign(f, { id: m.id, ms: m.ms, mime: m.mime });
        if (m.url) this.urls.set(m.ms, m.url);
        this.fiches.set(m.id, f);
        return;
      }
      if (m.kind === 'data' || m.kind === 'abort') {
        if (m.kind === 'data') this.journal.donnees = (this.journal.donnees || 0) + 1;   // pour le diagnostic : le lecteur envoie-t-il du son ?
        try { this.donnees(m); } catch (e) { this.journal.erreurs++; this.journal.derniere = String((e && e.message) || e).slice(0, 160); }
      }
    }
    donnees(m) {
      const f = this.fiches.get(m.id);
      if (!f || !this.appartient(f)) return;
      if (/webm/i.test(f.mime)) { this.donneesWebm(f, m); return; }
      if (m.kind === 'abort') return;
      this.donneesMp4(f, m);
    }
    // WebM (YouTube) : flux continu, coupé n'importe où ; lu dans l'ordre d'arrivée, décodé dès que le décodeur est prêt
    donneesWebm(f, m) {
      if (!f.webm) f.webm = new STP.WebmSon();
      if (m.kind === 'abort') { f.webm.reinitialiser(); return; }
      if (m.rupture) f.webm.resynchroniser();
      const ech = f.webm.pousser(octetsDe(m.bytes), m.offset || 0);
      const info = f.webm.info;
      if (info && info.chiffre) { f.etat = 'protege'; this.echec('protege'); return; }
      if (info && !f.decodeur && f.etat !== 'codec') this.preparerDecodeur(f, info);
      if (!ech.length) return;
      if (f.etat === 'ok') f.decodeur.decoder(ech);
      else { f.attenteEch = (f.attenteEch || []).concat(ech); if (f.attenteEch.length > 30000) f.attenteEch.splice(0, f.attenteEch.length - 30000); }
    }
    async preparerDecodeur(f, info) {
      f.info = info;
      if (!info.codec) { f.etat = 'codec'; return; }
      f.etat = 'preparation';
      const d = f.decodeur = new STP.Decodeur(info, (t, sr, mono) => this.pcm(t, sr, mono), () => { this.journal.erreurs++; });
      const ok = await d.preparer();
      if (this.arrete || f.decodeur !== d) return;
      if (!ok) { f.etat = 'codec'; return; }
      f.etat = 'ok';
      if (f.attenteEch && f.attenteEch.length) { d.decoder(f.attenteEch); f.attenteEch = []; }
    }
    async donneesMp4(f, m) {
      const u8 = octetsDe(m.bytes);
      if (m.init) {
        const info = STP.fmp4.lireInit(u8);
        if (!info) { f.etat = 'inconnu'; return; }
        if (info.chiffre) { f.etat = 'protege'; this.echec('protege'); return; }
        if (!info.codec) { f.etat = 'codec'; return; }
        // En-tête collé devant un morceau de son (vu le 30 nov.) : le même que d'habitude, on garde le décodeur et on
        // lit le morceau. Avant, chaque envoi refaisait le décodeur et le son était jeté : rien ne sortait, sans erreur.
        const avecSon = STP.fmp4.contientFragment(u8);
        if (f.decodeur && f.info && memeEntete(f.info, info)) {
          if (!avecSon) return;
          if (f.etat === 'ok') this.fragment(f, m);
          else { f.attente.push(m); if (f.attente.length > 40) f.attente.shift(); }
          return;
        }
        if (f.decodeur) f.decodeur.fermer();
        if (avecSon) f.attente.unshift(m);
        f.info = info; f.etat = 'preparation';
        const d = f.decodeur = new STP.Decodeur(info, (t, sr, mono) => this.pcm(t, sr, mono), () => { this.journal.erreurs++; });
        const ok = await d.preparer();
        if (this.arrete || f.decodeur !== d) return;
        if (!ok) { f.etat = 'codec'; return; }
        f.etat = 'ok';
        const file = f.attente; f.attente = [];
        for (const q of file) this.fragment(f, q);
        return;
      }
      if (f.etat !== 'ok') { f.attente.push(m); if (f.attente.length > 40) f.attente.shift(); return; }
      this.fragment(f, m);
    }
    fragment(f, m) {
      const ech = STP.fmp4.lireFragment(octetsDe(m.bytes), f.info, m.offset || 0);
      // La vraie place du morceau, vue par le navigateur, prime sur l'heure écrite dedans (règle : STP.fmp4.placer)
      const p = m.place, lue = ech.length ? ech[0].temps : null;
      STP.fmp4.placer(ech, p);
      // Pour le diagnostic (vu le 30 nov. : son décodé, mais aucun extrait envoyé) : heure lue, heure retenue, place, vidéo
      if (ech.length) this.journal.dernierMorceau = { lue: +lue.toFixed(2), heure: +ech[0].temps.toFixed(2), place: p ? +p.debut.toFixed(2) : null, video: +this.video.currentTime.toFixed(1) };
      if (ech.length) f.decodeur.decoder(ech); else this.journal.fragmentsVides = (this.journal.fragmentsVides || 0) + 1;
    }
    pcm(t, sr, mono) {
      const g = STP.versGrille(t, sr, mono);
      if (!g) return;
      if (this.surSon) { this.pcmRecu = true; this.surSon(g); return; }
      this.ligne.inserer(g);
      if (!this.pcmRecu) { this.pcmRecu = true; etat('info', 'Pré-écoute active : les sous-titres se préparent en avance.'); }
      if (!this.prevu) this.prevu = setTimeout(() => { this.prevu = 0; this.lancerMorceaux(); }, 120);
    }
    cycle() {
      if (this.arrete) return;
      if (this.surSon) {   // son seulement : vérifier qu'il arrive bien
        if (!this.pcmRecu && !this.video.paused && Date.now() - this.debut > 8000 && !this.signale) { this.signale = true; this.echec('aucun son lisible'); }
        return;
      }
      this.lancerMorceaux();
      if (this.aTraduire.length) this.traduireLots();
      const kp = Math.floor(this.video.currentTime * F);
      this.ligne.oublierAvant(kp - 60 * F);
      if (!this.pcmRecu && !this.video.paused && Date.now() - this.debut > 8000 && !this.signale) {
        // Son lisible (début du flux compris), mais rien de nouveau depuis l'activation : le lecteur avait déjà chargé
        // la suite (image et son mélangés : rien n'est gardé avant l'activation). Ce n'est pas un échec : le son
        // revient avec son prochain morceau ; d'ici là, l'écoute en direct (ci-dessous). Défaut vu le 30 nov. :
        // « format du lecteur non pris en charge » au bout de 8 s, et la pré-écoute abandonnée pour tout l'épisode.
        if ([...this.fiches.values()].some((f) => f.etat === 'ok' && this.appartient(f))) {
          if (!this.journal.attenteSuite) {
            this.journal.attenteSuite = true;
            if (C.ton !== 'erreur' && C.ton !== 'alerte') etat('info', directePossible() || ecouteGratuitePossible ? 'En attendant la suite du lecteur, l’IA écoute en direct.' : 'Les sous-titres arrivent avec la suite que le lecteur va charger.');
          }
        } else {
          this.signale = true;
          const formats = [...this.fiches.values()].map((f) => f.etat);
          this.echec(formats.includes('codec') ? 'format de son non pris en charge' : 'format du lecteur non pris en charge');
          return;
        }
      }
      // Secours : l'écoute en direct quand rien n'est prêt (démarrage, saut dans la vidéo), coupée dès que la pré-écoute a de l'avance
      const a0 = this.avance(), t0 = Date.now();
      if (a0 >= 8) { this.depuisCouvert = this.depuisCouvert || t0; this.depuisTrou = 0; if (C.secours && t0 - this.depuisCouvert > 6000) arreterSecours(); }
      else if (a0 < 1 && !this.video.paused) { this.depuisTrou = this.depuisTrou || t0; this.depuisCouvert = 0; if (!C.secours && t0 - this.depuisTrou > 2500) demarrerSecours(); }
      else { this.depuisTrou = 0; this.depuisCouvert = 0; }
      if (this.pcmRecu) {
        const a = this.avance();
        const msg = a >= 1 ? 'Pré-écoute : ' + Math.round(a) + ' s de sous-titres prêtes d’avance.' : 'Pré-écoute : préparation…';
        if (C.ton !== 'erreur' && C.ton !== 'alerte' && msg !== C.message) etat('ok', msg, false);
      }
    }
    couvre(t) { return !!this.couverts.contenant(Math.floor(t * F)); }   // le son au temps t a-t-il déjà été transcrit ?
    avance() {
      const kp = Math.floor(this.video.currentTime * F);
      let c = this.couverts.contenant(kp);
      if (!c) return 0;
      // Un trou de moins de 50 ms (entre deux paquets décodés, vu dans Firefox) ne coupe pas l'avance
      for (let s; (s = this.couverts.contenant(c[1] + Math.round(0.05 * F))) && s[1] > c[1];) c = [c[0], s[1]];
      return (c[1] - kp) / F;
    }
    choisirMorceau() {
      const kp = Math.floor(this.video.currentTime * F);
      let choix = null;
      for (const s of this.ligne.suites) {
        if (s.k1 <= kp - F) continue;
        const x = this.pris.trou(Math.max(s.k0, kp - (F >> 1)));
        if (x >= s.k1) continue;
        const y = Math.min(s.k1, this.pris.suivant(x)), L = y - x;
        const urgent = x - kp < 5 * F;
        const pause = Date.now() - s.maj;   // depuis quand ce son n'a pas grandi (ms)
        const borne = y < s.k1 || pause > 2500;   // le trou ne grandira plus
        // Un morceau court seulement s'il ne grandira plus, ou s'il presse et compte déjà 4 s (ou que le lecteur
        // a fini sa rafale). YouTube ajoute le son par petits bouts : sans cette règle, le début de chaque vidéo
        // partait en extraits d'une seconde (transcription pauvre, quota de Groq gaspillé).
        let coupe = null;
        if (L >= 14 * F) coupe = 'calme14';
        else if (L >= 8 * F && (borne || urgent)) coupe = 'calme';
        else if (L >= 0.3 * F && (borne || (urgent && (L >= 4 * F || pause > 700)))) coupe = 'tout';
        else if (L > 0 && borne) { this.pris.ajouter(x, y); this.couverts.ajouter(x, y); continue; }
        if (!coupe) continue;
        const priorite = Math.abs(x - kp) + (x < kp ? 3 * F : 0);
        if (!choix || priorite < choix.priorite) choix = { s, x, y, coupe, priorite };
      }
      if (!choix) return null;
      const { s, x, y, coupe } = choix;
      let b = y;
      if (coupe !== 'tout') {
        const haut = coupe === 'calme14' ? x + 14 * F : y;
        const zone = this.ligne.extraire(s, x + 8 * F, haut);
        b = Math.min(y, x + 8 * F + STP.pointCalme(zone, 0, zone.length));
      }
      this.pris.ajouter(x, b);
      return { a: x, b, pcm: this.ligne.extraire(s, x, b) };
    }
    lancerMorceaux() {
      if (this.arrete || Date.now() < this.pauseJusqua) return;
      while (this.enVol < 2) {
        const m = this.choisirMorceau();
        if (!m) break;
        this.envoyer(m);
      }
    }
    envoyer(m) {
      if (!STP.voixPresente(m.pcm)) { this.couverts.ajouter(m.a, m.b); this.journal.silences++; return; }
      this.enVol++;
      this.journal.morceaux++;
      const debut = m.a / F;
      // Langue choisie dans le panneau ; sinon celle que Whisper a reconnue pour ce film (et confirmée), sauf un extrait
      // sur trois écouté librement (une langue mal retenue se corrige) ; sinon aucune : Whisper la reconnaît lui-même
      const choisie = reglages.langueFilm === 'fr' || reglages.langueFilm === 'en';
      const controle = !choisie && !!C.langueEntendue && (this.controles = (this.controles || 0) + 1) % 3 === 0;
      const langue = choisie ? reglages.langueFilm : controle || C.autreLangue ? null : C.langueEntendue;
      if (!choisie && langue) C.langueImposee = langue;
      const generation = this.generation;
      versFond({ type: 'transcrire', wav: STP.enBase64(STP.wav16(m.pcm)), langue }).then(async (rep) => {
        this.enVol--;
        if (this.arrete) return;
        if (generation !== this.generation) { this.lancerMorceaux(); return; }   // parti avant un « tout refaire »
        if (!rep || !rep.ok) { this.echecMorceau(m, rep); return; }
        this.echecs = 0;
        let reps = STP.repliquesDepuisWhisper(rep.segments, rep.mots, debut);
        // Phrases inventées sur la musique écartées, plages de musique sans parole repérées (affichées « Musique »)
        const tri = STP.trierVoixMusique(reps, m.pcm, debut);
        reps = tri.repliques;
        this.journal.ecartees = (this.journal.ecartees || 0) + tri.ecartees;
        this.journal.chantees = (this.journal.chantees || 0) + tri.chantees;   // paroles chantées (♪), pour le diagnostic
        this.journal.musiques = (this.journal.musiques || 0) + tri.musiques.length;
        const entendue = STP.langueCourte(rep.langue);
        // Un extrait sans voix (musique, générique) ne vote pas : la langue que Whisper y « entend » ne veut rien dire
        voterLangue(entendue, !langue && reps.length > 0);
        // L'écoute libre a corrigé la langue retenue : ce qui a été préparé en imposant l'autre est faux (traduit deux
        // fois) ; on refait tout ce qui n'est pas encore joué
        if (!choisie && C.langueImposee && C.langueEntendue && C.langueEntendue !== C.langueImposee) {
          this.journal.langueCorrigee = C.langueImposee + '>' + C.langueEntendue;
          C.langueImposee = null;
          this.recommencer();
          return;
        }
        // Une voix entendue dans une autre langue : « [en yoruba] », jamais traduite (vu le 24 nov. : une musique « entendue »
        // dans une autre langue faisait traduire ; le tri voix/musique l'écarte avant). Sans voix : la langue du film.
        const marques = autreLangueEntendue(rep, !langue, reps);
        if (marques) { reps = marques; this.journal.autreLangue = (this.journal.autreLangue || 0) + 1; }
        const de = entendue === 'fr' || entendue === 'en' ? entendue : langueDuFilm(), vers = reglages.langueSous;
        if (!marques && reps.length && de && vers && de !== vers) {
          this.aTraduire.push({ m, reps, musiques: tri.musiques, de, vers, generation, depuis: Date.now() });
          this.traduireLots();
        } else this.ranger(m, reps.concat(tri.musiques));
        this.lancerMorceaux();
      });
    }
    // Un extrait prêt : ses répliques affichables, et son son compté comme couvert
    ranger(m, reps) {
      const t = +this.video.currentTime.toFixed(2);
      for (const c of reps) c.pretA = t;
      C.ia.ajouter(reps);
      this.couverts.ajouter(m.a, m.b);
    }
    traduireLots() {
      if (this.arrete) return;
      let file = this.aTraduire.filter((x) => x.generation === this.generation).sort((a, b) => a.m.a - b.m.a);
      while (file.length) {
        const premier = file[0], lignes = file.reduce((n, x) => n + x.reps.length, 0);
        const proche = premier.m.a / F - this.video.currentTime < LOTS.marge;
        const vieux = Date.now() - Math.min(...file.map((x) => x.depuis)) > LOTS.attente;
        if (!proche && !vieux && lignes < LOTS.lignes) break;
        // Dans l'ordre du film, jusqu'à 40 lignes de la même paire de langues
        const lot = [];
        let n = 0;
        for (const x of file) {
          if (x.de !== premier.de || x.vers !== premier.vers) continue;
          if (lot.length && n + x.reps.length > LOTS.lignes) break;
          lot.push(x); n += x.reps.length;
        }
        file = file.filter((x) => !lot.includes(x));
        this.envoyerLot(lot);
      }
      this.aTraduire = file;
    }
    async envoyerLot(lot) {
      this.journal.lots = (this.journal.lots || 0) + 1;   // pour le diagnostic : demandes de traduction
      const traduites = await traduireRepliques(lot.flatMap((x) => x.reps), lot[0].de, lot[0].vers);
      let k = 0;
      for (const x of lot) {
        const reps = traduites.slice(k, k += x.reps.length);
        if (!this.arrete && x.generation === this.generation) this.ranger(x.m, reps.concat(x.musiques));
      }
      if (!this.arrete) this.lancerMorceaux();
    }
    echecMorceau(m, rep) {
      this.pris.retirer(m.a, m.b);
      const code = rep && rep.code;
      this.journal.echec = (code || 'sans réponse') + (rep && rep.attente ? ' (attente ' + rep.attente + ' s)' : '');   // pour le diagnostic
      if (code === 'cle') { etat('erreur', rep.erreur || 'La clé Groq est refusée.'); this.pauseJusqua = Date.now() + 15000; return; }
      if (code === 'limite') {
        // On attend ce que Groq demande, sans plafond : une limite du jour peut durer des heures, et « reprise dans
        // 60 s » répété en boucle serait faux (revue du 27 nov.). En attendant, l'écoute gratuite prend le relais.
        const s = Math.max(5, rep.attente || 20);
        this.pauseJusqua = Date.now() + s * 1000;
        if (s <= 120) { etat('alerte', 'Limite gratuite de Groq atteinte : reprise dans ' + Math.round(s) + ' s.'); return; }
        const fin = new Date(this.pauseJusqua), heure = fin.getHours() + ' h ' + String(fin.getMinutes()).padStart(2, '0');
        // Le relais par Whisper tomberait sur la même limite : c'est l'écoute du navigateur qui le prend
        groqPauseJusqua = Math.max(groqPauseJusqua, this.pauseJusqua);
        if (C.secours instanceof EcouteDirecte) arreterSecours();
        demarrerSecours();
        etat('alerte', 'Limite du jour de Groq atteinte : reprise vers ' + heure + '.'
          + (ecouteGratuitePossible ? ' En attendant, l’écoute gratuite prend le relais.' : ' En attendant, un fichier .srt marche toujours.'));
        return;
      }
      this.echecs++;
      this.pauseJusqua = Date.now() + Math.min(20000, 1000 * 2 ** this.echecs);
      if (this.echecs >= 2) etat('alerte', (rep && rep.erreur) || 'Groq ne répond pas : nouvel essai dans un instant.');
    }
    recommencer() {
      this.langues = reglages.langueFilm + '>' + reglages.langueSous;
      this.generation = (this.generation || 0) + 1;   // les extraits encore chez Groq ne comptent plus
      C.ia.vider();
      this.pris = new STP.Intervalles(); this.couverts = new STP.Intervalles(); this.aTraduire = [];
      this.lancerMorceaux();
    }
    echec(raison) {
      if (this.arrete) return;
      // Pour le diagnostic : ce que le lecteur donnait quand on a abandonné (la pré-écoute s'arrête, son état part avec)
      C.finPreEcoute = { raison, quand: Math.round(this.video.currentTime), bonjour: this.bonjour, journal: { ...this.journal },
        fiches: [...this.fiches.values()].map((f) => ({ mime: f.mime, etat: f.etat, codec: f.info && f.info.codec, attente: (f.attente || []).length })) };
      if (this.surSon) { this.arreter(); if (this.surEchec) this.surEchec(raison); return; }
      if (raison === 'protege') { arreterPre(); C.mode = 'arret'; etat('alerte', 'Vidéo protégée : l’IA ne peut pas l’écouter. Utilise les sous-titres du site, ou un fichier.'); return; }
      passerEnDirect('Pré-écoute impossible avec ce lecteur (' + raison + ') : l’IA écoute en direct.');
    }
    arreter() {
      this.arrete = true; this.aTraduire = [];
      clearInterval(this.minuterie); clearTimeout(this.prevu);
      try { this.port.postMessage({ kind: 'stop' }); this.port.close(); } catch (e) { /* rien */ }
      for (const f of this.fiches.values()) if (f.decodeur) f.decodeur.fermer();
    }
    debogage() {
      return {
        bonjour: this.bonjour, pcmRecu: this.pcmRecu, enVol: this.enVol, journal: this.journal, aTraduire: this.aTraduire.length,
        fiches: [...this.fiches.values()].map((f) => ({ id: f.id, mime: f.mime, etat: f.etat, codec: f.info && f.info.codec })),
        suites: this.ligne.suites.map((s) => [+(s.k0 / F).toFixed(2), +(s.k1 / F).toFixed(2)]),
        couverts: this.couverts.liste.map(([a, b]) => [+(a / F).toFixed(2), +(b / F).toFixed(2)]),
        avance: +this.avance().toFixed(2),
      };
    }
  }

  // ---------- Recalage automatique d'un fichier sur la voix ----------
  // Demande d'origine : « souvent, les sous-titres ne suivent pas la vidéo ». Le son vient de la pré-écoute (décodé
  // avant d'être joué : recalé dès les premières répliques) ou, pour un lecteur simple, de la vidéo pendant qu'elle
  // joue. Le calcul est dans lib/recalage.js. La personne qui recale à la main garde la main.
  class Recalage {
    constructor(video, fichier) {
      // La voix appartient à la vidéo, pas au fichier : un fichier trouvé qui remplace un candidat écarté reprend la
      // voix déjà entendue (le lecteur a souvent tout chargé : il n'en viendrait plus de nouvelle)
      const r = fichier.trouve;
      this.video = video; this.fichier = fichier; this.voix = r && r.voix && r.videoVoix === video ? r.voix : new STP.Voix();
      this.etat = 'ecoute';   // ecoute → cale ; impossible ; manuel (la personne a recalé elle-même)
      this.source = null; this.dernierAjout = 0; this.essais = 0; this.dernier = null; this.arrete = false;
      this.vus = 0; this.dernierSon = Date.now();   // quand le dernier son nouveau est arrivé (fichier trouvé : voir verifierTrouve)
    }
    async demarrer() {
      const pre = this.pre = new PreEcoute(this.video, {
        surSon: (g) => this.voix.ajouterBloc(g.k0, g.data),
        surEchec: () => { this.pre = null; this.direct(); },
      });
      const ok = await pre.armer();
      if (this.arrete) { pre.arreter(); return; }
      if (ok) this.source = 'pre-ecoute';
      else if (this.pre === pre) { pre.arreter(); this.pre = null; this.direct(); }
      this.minuterie = setInterval(() => this.essayer(), 1500);
    }
    // Lecteur sans pré-écoute (vidéo simple) : l'énergie de la bande de la voix, mesurée pendant la lecture
    direct() {
      if (this.arrete || this.ctx || capturesBloquees) return;
      let flux, ctx;
      try { flux = this.flux = fluxDe(this.video); ctx = this.ctx = new AudioContext(); } catch (e) { this.impossible(); return; }
      this.source = 'lecture';
      const brancher = () => {
        const piste = flux.getAudioTracks()[0];
        if (!piste || this.analyse || this.arrete) return;
        const analyse = this.analyse = new AnalyserNode(ctx, { fftSize: 512 });
        ctx.createMediaStreamSource(new MediaStream([piste]))
          .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 250 }))
          .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3500 }))
          .connect(analyse)
          .connect(new GainNode(ctx, { gain: 0 }))   // muet : rien ne s'entend en double
          .connect(ctx.destination);
        const buf = new Float32Array(analyse.fftSize);
        this.mesure = setInterval(() => {
          if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); return; }
          if (this.video.paused || this.video.seeking) return;
          analyse.getFloatTimeDomainData(buf);
          let e = 0;
          for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
          this.voix.ajouterMesure(this.video.currentTime, e / buf.length);
        }, 20);
      };
      brancher();
      flux.addEventListener('addtrack', brancher);
    }
    impossible() { if (this.etat === 'ecoute') { this.etat = 'impossible'; rapporter(); } }
    // Fichier trouvé sur OpenSubtitles qui ne se cale pas : ce n'est pas le bon, on passe au suivant. Jugé après 90 s
    // de voix (ou presque tout le son d'une vidéo plus courte), ou dès 40 s quand plus aucun son n'arrive depuis 8 s :
    // la pré-écoute livre souvent d'un coup tout ce que le lecteur a chargé (défaut vu le 25 nov. : avec 50 s de son
    // et rien de plus, le mauvais fichier restait affiché).
    verifierTrouve() {
      const d = this.video.duration, plein = 100 * Math.min(90, isFinite(d) && d > 0 ? 0.8 * d : 90);
      const tari = this.voix.ajouts >= 4000 && Date.now() - this.dernierSon > 8000;
      if (this.fichier.trouve && this.etat === 'ecoute' && this.dernier && !this.dernier.ok && (this.voix.ajouts >= plein || tari)) ecarterFichierTrouve(this.fichier);
    }
    essayer() {
      if (this.arrete || this.etat === 'impossible') return;
      if (this.voix.ajouts !== this.vus) { this.vus = this.voix.ajouts; this.dernierSon = Date.now(); }
      if (this.voix.ajouts - this.dernierAjout < 150) { this.verifierTrouve(); return; }   // au moins 1,5 s de son nouveau
      this.dernierAjout = this.voix.ajouts;
      const t = this.video.currentTime;
      this.voix.oublierAvant(t - 300);
      this.essais++;
      const r = this.dernier = STP.aligner(this.voix, this.fichier.repliques.liste, { de: t - 240, detail: true });
      if (!r.ok) { this.verifierTrouve(); return; }
      const b = +reglages.decalage || 0, a = this.fichier.echelle || 1;
      // Une fois calé, on ne bouge plus que pour un vrai saut (passage coupé, publicité insérée)
      const seuil = this.etat === 'cale' ? 0.4 : 0.1;
      if (Math.abs(r.decalage - b) < seuil && r.echelle === a) { if (this.etat === 'ecoute') { this.etat = 'cale'; rapporter(); if (this.fichier === C.fichier) memoriser(); } return; }
      reglages.decalage = r.decalage; this.fichier.echelle = r.echelle; this.etat = 'cale';
      C.dernierTexte = null;
      etat('ok', 'Calé sur la voix : ' + signe(r.decalage) + (r.echelle !== 1 ? ' (fichier fait pour une autre cadence d’images)' : ''));
      if (this.fichier === C.fichier) memoriser();   // retenu pour ce film, calé
    }
    manuel() { this.etat = 'manuel'; this.arreter(); }
    arreter() {
      this.arrete = true;
      clearInterval(this.minuterie); clearInterval(this.mesure);
      if (this.pre) { this.pre.arreter(); this.pre = null; }
      try { if (this.ctx) this.ctx.close(); } catch (e) { /* rien */ }
      try { if (this.flux) this.flux.getTracks().forEach((p) => p.stop()); } catch (e) { /* rien */ }
    }
    debogage() {
      const d = this.dernier;
      return {
        etat: this.etat, source: this.source, essais: this.essais, mesures: this.voix.ajouts,
        dernier: d ? { ok: !!d.ok, raison: d.raison || null, decalage: d.ok ? d.decalage : null, calees: d.calees ?? null, candidates: d.candidates ?? null } : null,
      };
    }
  }
  // +2,4 s / −0,8 s / 0,0 s
  const signe = (s) => (s > 0.04 ? '+' : s < -0.04 ? '−' : '') + Math.abs(s).toFixed(1).replace('.', ',') + ' s';

  function lancerRecalage(v) {
    if (C.recalage && C.recalage.fichier === C.fichier && C.recalage.video === v && !C.recalage.arrete) return;
    arreterRecalage();
    if (!C.fichier) return;
    C.recalage = new Recalage(v, C.fichier);
    // Film retrouvé que la personne avait recalé à la main : on garde son réglage, sans recaler
    if (C.fichier.manuel) { C.recalage.manuel(); return; }
    C.recalage.demarrer();
  }

  // ---------- Se souvenir de chaque film (demande du 25 nov.) ----------
  // Le fichier de sous-titres et son décalage restent dans le navigateur (sur l'ordinateur seulement), film par film :
  // en revenant sur un film, tout repart tel quel, sans recherche ni recalage à refaire. Un film se reconnaît à son
  // titre (le même film sur un autre site aussi), sinon à l'adresse de la page. 40 films au plus, les plus anciens
  // s'oublient d'abord ; « Oublier ce film » dans le panneau. Un fichier trouvé sur OpenSubtitles n'est retenu qu'une
  // fois calé sur la voix (un candidat écarté ne doit jamais revenir).
  const FILMS_MAX = 40;
  const norme = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  async function cleDuFilm() {
    let page = document.title;
    if (enCadre) { const r = await versFond({ type: 'titre?' }); if (r && r.titre) page = r.titre; }
    const t = STP.titreVideo(page), langue = reglages.langueSous;
    if (t) return 'film:' + norme(t.titre) + '|' + (t.annee || '') + '|' + (t.saison ? 's' + t.saison + 'e' + t.episode : '') + '|' + langue;
    const v = new URLSearchParams(location.search).get('v');   // YouTube : une vidéo = un paramètre « v »
    return 'page:' + location.host + location.pathname + (v ? '?v=' + v : '') + '|' + langue;
  }
  let minuterieSouvenir = 0;
  function memoriser() {
    const f = C.fichier;
    if (!f || !f.texte || !f.cleFilm) return;
    clearTimeout(minuterieSouvenir);
    minuterieSouvenir = setTimeout(async () => {
      try {
        const cle = await f.cleFilm;
        const d = (await chrome.storage.local.get('films')).films || {};
        d[cle] = { nom: f.nom, texte: f.texte, decalage: +reglages.decalage || 0, echelle: f.echelle || 1, manuel: !!(C.recalage && C.recalage.fichier === f && C.recalage.etat === 'manuel'),
          origine: f.trouve ? 'opensubtitles' : f.souvenir ? f.souvenir.origine : 'depose', vu: Date.now() };
        for (const k of Object.keys(d).sort((a, b) => d[b].vu - d[a].vu).slice(FILMS_MAX)) delete d[k];
        await chrome.storage.local.set({ films: d });
        if (C.fichier === f) { f.memorise = true; rapporter(true); }
      } catch (e) { /* extension rechargée */ }
    }, 800);
  }
  async function retrouverFichier(v, jeton) {
    const cle = await cleDuFilm();
    let s = null;
    try { s = ((await chrome.storage.local.get('films')).films || {})[cle]; } catch (e) { /* extension rechargée */ }
    if (!s || jeton !== C.jeton || C.fichier) return false;
    const liste = STP.lireSousTitres(s.texte);
    if (!liste.length) return false;
    C.fichier = { nom: s.nom, texte: s.texte, repliques: new STP.Repliques(liste), echelle: s.echelle || 1, manuel: !!s.manuel,
      souvenir: { origine: s.origine, src: v.currentSrc, langue: reglages.langueSous }, cleFilm: Promise.resolve(cle), memorise: true };
    reglages = { ...reglages, decalage: +s.decalage || 0 };
    demarrer();
    return true;
  }
  // Un film déjà vu : son fichier gardé suffit pour repartir tout seul, même sans clé ni écoute gratuite (Firefox sans
  // ses langues). Vu le 3 déc. : sans cela, rien ne démarrait au retour sur le film, et « se souvenir » ne servait
  // qu'avec une clé. Revu au chargement, quand le titre change et quand la liste des films change.
  async function verifierFilmGarde() {
    let garde = false;
    try { const cle = await cleDuFilm(); garde = !!((await chrome.storage.local.get('films')).films || {})[cle]; } catch (e) { /* extension rechargée */ }
    C.filmGarde = garde;
    if (garde && peutDemarrerSeul(C.video)) demarrer();
  }
  async function oublierFilm() {
    const f = C.fichier;
    if (!f || !f.cleFilm) return;
    clearTimeout(minuterieSouvenir);
    const cle = await f.cleFilm;
    try { const d = (await chrome.storage.local.get('films')).films || {}; delete d[cle]; await chrome.storage.local.set({ films: d }); } catch (e) { /* rien */ }
    if (C.fichier !== f) return;
    arreterRecalage();
    C.fichier = null;
    reglages.decalage = 0;
    etat('info', 'Film oublié : ses sous-titres ne sont plus gardés.');
    demarrer();
  }
  function arreterRecalage() { if (C.recalage) { C.recalage.arreter(); C.recalage = null; } }

  // La personne recale elle-même (panneau, raccourci clavier) : le recalage automatique s'arrête, elle garde la main
  function reglerDecalage(valeur) {
    reglages.decalage = Math.round(valeur * 100) / 100;
    if (C.recalage && !C.recalage.arrete) C.recalage.manuel();
    C.dernierTexte = null;
    if (C.affichage) C.affichage.signaler('Décalage : ' + signe(reglages.decalage), 1800);
    // Le réglage à la main est retenu pour ce film (recaler un fichier à la main, c'est l'adopter)
    if (C.fichier) memoriser();
    rapporter(true);
  }

  // ---------- Démarrer, changer, arrêter ----------
  function arreterLive() { if (C.live) { C.live.arreter(); C.live = null; } }
  function arreterSecours() { if (C.secours) { C.secours.arreter(); C.secours = null; } }
  // Le relais par Whisper (écoute directe) : il faut la clé Groq, le son de la vidéo, et Groq pas en pause pour la journée
  const directePossible = () => cleGroq && typeof HTMLMediaElement.prototype.captureStream === 'function' && Date.now() >= groqPauseJusqua;
  // Relais quand rien n'est prêt d'avance : Whisper s'il le peut, sinon la reconnaissance du navigateur.
  // « principal » : il n'y a pas de pré-écoute du tout (lecteur illisible) ; le relais tient sa place, et parle.
  function demarrerSecours(principal) {
    if (C.secours || !C.video) return;
    if (!directePossible()) { secoursNavigateur(); return; }
    const s = C.secours = new EcouteDirecte(C.video, {
      discret: !principal,
      // Limite du jour de Groq : l'écoute du navigateur en attendant ; Whisper revient à l'heure dite
      surLimite: (jusqua) => {
        if (C.secours !== s) return;
        C.secours = null;
        if (principal) {
          const fin = new Date(jusqua), heure = fin.getHours() + ' h ' + String(fin.getMinutes()).padStart(2, '0');
          etat('alerte', 'Limite du jour de Groq atteinte : reprise vers ' + heure + '.'
            + (ecouteGratuitePossible ? ' En attendant, l’écoute gratuite prend le relais.' : ' En attendant, un fichier .srt marche toujours.'));
          const jeton = C.jeton;
          setTimeout(() => {
            if (jeton !== C.jeton || C.mode !== 'precis' || C.pre) return;
            arreterSecours();
            etat('info', MESSAGE_DIRECT);
            demarrerSecours(true);
          }, Math.min(jusqua - Date.now() + 1000, 2 ** 31 - 1));
        }
        secoursNavigateur();
      },
    });
    s.demarrer().catch((e) => {
      if (C.secours !== s) return;
      C.secours = null;
      if (principal) etat('erreur', (e && e.message) || String(e));
      else secoursNavigateur();
    });
  }
  function secoursNavigateur() {
    if (C.secours || !C.video || !ecouteGratuitePossible) return;
    const s = C.secours = new EcouteGratuite(C.video, { discret: true });
    s.demarrer().catch(() => { if (C.secours === s) C.secours = null; });
  }
  function arreterPre() { arreterSecours(); if (C.pre) { C.pre.arreter(); C.pre = null; } }
  // Mode précis sans pré-écoute (lecteur qu'on ne peut pas lire d'avance) : l'écoute directe par Whisper la remplace
  const MESSAGE_DIRECT = 'L’IA écoute en direct : les sous-titres suivent la voix de quelques secondes.';
  function lancerEcouteDirecte() {
    arreterPre(); arreterLive();
    C.mode = 'precis';
    lancerBoucle();
    etat('info', MESSAGE_DIRECT);
    demarrerSecours(true);
  }

  async function lancerEcouteGratuite(messageAvant) {
    arreterLive();
    C.mode = 'gratuit';
    lancerBoucle();
    const live = C.live = new EcouteGratuite(C.video);
    try {
      await live.demarrer();
      // Pas si l'écoute s'est arrêtée d'elle-même (Firefox : langue du film pas téléchargée) : son alerte reste affichée
      if (C.live === live && live.actif && !messageAvant) etat('info', 'L’IA écoute…');
    } catch (e) {
      // L'écoute ne démarre pas (« aucun son », site fermé) : son branchement sur la vidéo est refermé. Laissé ouvert, il
      // figeait une vidéo tirée d'un flux, sans son (appel vidéo, caméra), vers 20 s (vu le 3 déc.)
      try { live.arreter(); } catch (x) { /* rien */ }
      if (C.live === live) C.live = null;
      etat('erreur', (e && e.message) || String(e));
    }
  }
  function passerEnDirect(message) {
    arreterPre();
    if (directePossible()) { lancerEcouteDirecte(); return; }   // la raison reste dans le diagnostic (finPreEcoute)
    if (!ecouteGratuitePossible) { C.mode = 'arret'; etat('alerte', message.replace(/ : l’IA écoute en direct\.$/, '') + ' : dépose un fichier .srt sur la vidéo.'); return; }
    etat('alerte', message);
    lancerEcouteGratuite(message);
  }

  // ---------- Trouver le fichier tout seul (OpenSubtitles) ----------
  // ---------- Les sous-titres du lecteur YouTube (demande du 2 déc.) ----------
  // Une vidéo qui a ses sous-titres faits par le créateur : Réplique les prend (exacts, instantanés, gratuits), dans la
  // langue choisie ou traduits par YouTube. Le script de la page (crochet-page.js) les obtient du lecteur lui-même.
  const YT = { port: null, attentes: [], recus: new Map(), dernier: null };
  function canalYouTube() {
    if (YT.port) return YT.port;
    const canal = new MessageChannel();
    YT.port = canal.port1;
    canal.port1.onmessage = (e) => {
      const d = e.data;
      if (!d || typeof d.kind !== 'string') return;
      if (d.kind === 'piste' && typeof d.texte === 'string' && d.lang) YT.recus.set([d.v, d.lang, d.tlang || ''].join('|'), d.texte);
      YT.attentes = YT.attentes.filter((a) => { if (a.veut(d)) { a.ok(d); return false; } return true; });
    };
    try { window.postMessage({ __soustitres: 'youtube' }, '*', [canal.port2]); } catch (e) { /* rien */ }
    return YT.port;
  }
  const attendreYouTube = (veut, ms) => new Promise((ok) => {
    const a = { veut, ok: (d) => { clearTimeout(a.t); ok(d); } };
    a.t = setTimeout(() => { YT.attentes = YT.attentes.filter((x) => x !== a); ok(null); }, ms);
    YT.attentes.push(a);
  });
  async function chercherYouTube(v, jeton) {
    if (!document.getElementById('movie_player')) return false;   // pas un lecteur YouTube
    const port = canalYouTube();
    const reponse = attendreYouTube((d) => d.kind === 'pistes', 2500);
    port.postMessage({ kind: 'pistes' });
    const info = await reponse;
    if (jeton !== C.jeton || !info || !info.v || !info.pistes.length) { YT.dernier = info ? { v: info.v, pistes: info.pistes.length, choix: null } : { aucunLecteur: true }; return false; }
    const choix = STP.choisirPisteYouTube(info.pistes, reglages.langueSous);
    YT.dernier = { v: info.v, pistes: info.pistes.length, choix };
    if (!choix) return false;
    const cle = [info.v, choix.lang, choix.tlang || ''].join('|');
    let texte = YT.recus.get(cle);
    if (!texte) {
      etat('info', 'Sous-titres de YouTube…', false);
      const recue = attendreYouTube((d) => (d.kind === 'piste' && [d.v, d.lang, d.tlang || ''].join('|') === cle) || d.kind === 'echec', 9000);
      port.postMessage({ kind: 'charger', lang: choix.lang, tlang: choix.tlang });
      const d = await recue;
      texte = d && d.kind === 'piste' ? d.texte : null;
      if (d && d.kind === 'echec') YT.dernier.echec = d.raison;
    }
    if (jeton !== C.jeton) return false;
    const liste = texte ? STP.lireSousTitresYouTube(texte) : [];
    YT.dernier.repliques = liste.length;
    if (liste.length < 2) return false;   // vide (refusé par YouTube) : l'IA écoute, comme avant
    C.fichier = { nom: choix.nom, repliques: new STP.Repliques(liste), youtube: { v: info.v, src: v.currentSrc, langue: reglages.langueSous } };
    reglages = { ...reglages, decalage: 0 };
    demarrer();
    return true;
  }

  // Demande du 25 nov. : « trouver le .srt tout seul ». D'après le titre de la page, pour une vidéo longue (film,
  // épisode). Le recalage sur la voix dit si c'est le bon : sinon le suivant (trois au plus), puis l'IA prend le relais.
  // État de la recherche : cherche → trouve | ecarte (on passe au suivant) | rien | aucun-bon | quota | cle | reseau
  const OS_ESSAIS = 3;
  async function chercherFichier(v, jeton) {
    if (!(isFinite(v.duration) && v.duration >= osDureeMin)) return false;   // direct (durée infinie) ou vidéo courte
    let page = document.title;
    if (enCadre) { const r = await versFond({ type: 'titre?' }); if (r && r.titre) page = r.titre; }
    const t = STP.titreVideo(page);
    if (!t || jeton !== C.jeton) return false;
    const cle = [t.titre, t.annee, t.saison, t.episode, reglages.langueSous, v.currentSrc].join('|');
    let r = C.recherche;
    if (!r || r.cle !== cle) {
      r = C.recherche = { cle, titre: t, langue: reglages.langueSous, src: v.currentSrc, candidats: [], essais: 0, etat: 'cherche' };
      etat('info', 'Recherche des sous-titres de « ' + t.titre + ' »…');
      r.reponse = versFond({ type: 'chercher-st', titre: t.titre, annee: t.annee, saison: t.saison, episode: t.episode, langue: reglages.langueSous })
        .then((rep) => {
          if (!rep || !rep.ok) r.etat = (rep && rep.code) || 'reseau';
          else if (!rep.candidats.length) r.etat = 'rien';
          else r.candidats = rep.candidats;
        });
    }
    // Un second démarrage pendant la recherche (deux « playing » rapprochés) attend la même réponse : sans cela, il
    // concluait « rien trouvé » faute de candidats encore arrivés (défaut vu le 25 nov., 2 fois sur 14)
    await r.reponse;
    if (C.recherche !== r || jeton !== C.jeton) return false;
    return essayerCandidat(r, jeton);
  }
  async function essayerCandidat(r, jeton) {
    while (r.candidats.length && r.essais < OS_ESSAIS && (r.etat === 'cherche' || r.etat === 'ecarte')) {
      const c = r.candidats.shift();
      r.essais++;
      const d = await versFond({ type: 'telecharger-st', id: c.id });
      if (jeton !== C.jeton || C.recherche !== r) return false;
      if (!d || !d.ok) { if (d && (d.code === 'quota' || d.code === 'cle')) { r.etat = d.code; break; } continue; }
      const liste = STP.lireSousTitres(d.texte);
      if (!liste.length) continue;
      r.etat = 'trouve';
      C.fichier = { nom: c.nom, texte: d.texte, repliques: new STP.Repliques(liste), trouve: r, cleFilm: cleDuFilm() };   // retenu une fois calé
      reglages = { ...reglages, decalage: 0 };   // la source reste « auto » : le site ne retient pas ce fichier
      demarrer();
      return true;
    }
    if (r.etat === 'cherche' || r.etat === 'ecarte') r.etat = r.essais ? 'aucun-bon' : 'rien';
    return false;
  }
  // Appelé par le recalage : ce fichier ne se cale pas sur la voix
  function ecarterFichierTrouve(f) {
    if (C.fichier !== f) return;
    if (C.recalage && C.recalage.fichier === f) { f.trouve.voix = C.recalage.voix; f.trouve.videoVoix = C.recalage.video; }
    arreterRecalage();
    C.fichier = null;
    reglages.decalage = 0;
    f.trouve.etat = 'ecarte';
    etat('info', 'Ce fichier ne correspond pas à la vidéo : essai du suivant…');
    demarrer();
  }

  async function demarrer() {
    if (!C.pret) await chargement;   // réglages et vérification de l'écoute d'abord
    const v = C.video || surVideo(true);
    if (!v) return;
    const jeton = ++C.jeton;
    assurerAffichage();
    C.dernierTexte = null;
    arreterLive();
    // Un fichier trouvé tout seul (ou retrouvé) vaut pour sa vidéo et sa langue ; une autre vidéo (épisode suivant) a le sien
    const lie = C.fichier && (C.fichier.trouve || C.fichier.souvenir || C.fichier.youtube);
    if (lie && (lie.src !== v.currentSrc || lie.langue !== reglages.langueSous)) { arreterRecalage(); C.fichier = null; }
    // Pas de fichier : celui qu'on avait pour ce film (déjà vu), sinon le chercher sur OpenSubtitles
    if (reglages.source !== 'ia' && !C.fichier && await retrouverFichier(v, jeton)) return;
    if (jeton !== C.jeton) return;
    // Les sous-titres du créateur sur YouTube, puis un fichier d'OpenSubtitles
    if (reglages.source === 'auto' && !C.fichier && await chercherYouTube(v, jeton)) return;
    if (jeton !== C.jeton) return;
    if (reglages.source === 'auto' && !C.fichier && cleOS && await chercherFichier(v, jeton)) return;
    if (jeton !== C.jeton) return;
    const veutFichier = reglages.source === 'fichier' || (reglages.source === 'auto' && C.fichier);
    if (veutFichier) {
      arreterPre();
      C.mode = 'fichier';
      lancerBoucle();
      if (C.fichier) {
        etat('ok', C.fichier.souvenir ? 'Retrouvé : ' + C.fichier.nom + ' (décalage ' + signe(+reglages.decalage || 0) + ')'
          : C.fichier.youtube ? 'Sous-titres de ' + C.fichier.nom + ' (' + C.fichier.repliques.taille + ' répliques)'
          : (C.fichier.trouve ? 'Trouvé sur OpenSubtitles : ' : 'Fichier : ') + C.fichier.nom + ' (' + C.fichier.repliques.taille + ' répliques)');
        if (!C.fichier.youtube) lancerRecalage(v);   // ceux de YouTube sont déjà calés sur la vidéo
      }
      else etat('info', 'Dépose un fichier .srt ou .vtt sur la vidéo, ou choisis-le dans le panneau.');
      return;
    }
    arreterRecalage();
    if (v.mediaKeys) {
      arreterPre();
      C.mode = 'arret';
      etat('alerte', 'Vidéo protégée : l’IA ne peut pas l’écouter. Utilise les sous-titres du site, ou un fichier.');
      return;
    }
    let messageAvant = null;
    // Mode précis : choisi, ou le seul possible (navigateur sans reconnaissance vocale, comme Firefox)
    if (cleGroq && (reglages.moteur === 'precis' || !ecouteGratuitePossible)) {
      if (C.pre && C.pre.video === v && !C.pre.arrete) {
        if (C.pre.langues !== reglages.langueFilm + '>' + reglages.langueSous) C.pre.recommencer();
        C.mode = 'precis';
        lancerBoucle();
        rapporter(true);
        return;
      }
      arreterPre();
      const pre = new PreEcoute(v);
      const messageAvant = C.message;
      const ok = await pre.armer();
      if (jeton !== C.jeton) { pre.arreter(); return; }
      if (ok) {
        C.pre = pre; C.mode = 'precis';
        lancerBoucle();
        demarrerSecours();
        // Le son déjà chargé part tout de suite chez Groq : une alerte (limite, clé refusée) a pu arriver pendant la mise
        // en route ; « préparation » ne doit pas l'effacer (défaut trouvé le 27 nov. avec la limite du jour)
        if (C.message === messageAvant) etat('info', 'Pré-écoute : préparation des sous-titres…');
        return;
      }
      pre.arreter();
      if (directePossible()) { lancerEcouteDirecte(); return; }
      if (!ecouteGratuitePossible) { C.mode = 'arret'; etat('alerte', 'Pré-écoute impossible avec ce lecteur, et ce navigateur n’a pas d’écoute directe : dépose un fichier .srt sur la vidéo.'); return; }
      messageAvant = 'Pré-écoute impossible avec ce lecteur : l’IA écoute en direct.';
    } else {
      arreterPre();
      if (!ecouteGratuitePossible) { C.mode = 'arret'; etat('info', 'Dans ce navigateur, l’IA écoute avec une clé Groq gratuite : ajoute-la dans le panneau. Un fichier .srt marche aussi.'); return; }
      if (reglages.moteur === 'precis') messageAvant = 'Ajoute ta clé Groq dans le panneau pour le mode précis. En attendant, l’écoute gratuite prend le relais.';
    }
    if (messageAvant) etat('alerte', messageAvant);
    await lancerEcouteGratuite(messageAvant);
  }

  function arreter(silencieux) {
    C.jeton++;
    arreterLive(); arreterPre(); arreterRecalage();
    C.mode = 'arret';
    if (C.boucle) { cancelAnimationFrame(C.boucle); C.boucle = 0; }
    C.dernierTexte = null;
    if (C.affichage) { C.affichage.detruire(); C.affichage = null; }
    try { texteFirefox.quitter(); } catch (e) { /* arrêt pendant le chargement du script */ }
    if (C.pip) C.pip.rendre();
    C.message = ''; C.ton = 'info';
    if (!silencieux) rapporter(true);
  }

  async function appliquer(nouveaux, relancer) {
    const avant = reglages;
    reglages = { ...reglages, ...nouveaux };
    if (reglages.actif === false) { C.eteint = true; arreter(); return; }
    C.eteint = false;
    if (reglages.moteur === 'precis' || !ecouteGratuitePossible) garder();
    if (C.affichage) { C.affichage.taille = +reglages.taille || 1; C.affichage.style = reglages.style; C.affichage.position = reglages.position; C.affichage.place = ''; C.affichage.aRedessiner = true; }
    if (avant.langueFilm !== reglages.langueFilm) oublierLangueEntendue();
    const change = ['source', 'moteur', 'langueFilm', 'langueSous'].some((k) => avant[k] !== reglages[k]);
    if (C.mode === 'arret' || change || relancer) await demarrer();
    else rapporter(true);
  }

  function chargerFichier(nom, texte) {
    const liste = STP.lireSousTitres(texte);
    assurerAffichage();
    if (!liste.length) { etat('erreur', 'Ce fichier ne contient aucun sous-titre lisible (.srt ou .vtt attendu).'); return false; }
    C.fichier = { nom: String(nom || 'sous-titres'), texte: String(texte), repliques: new STP.Repliques(liste), cleFilm: cleDuFilm() };
    // Un fichier choisi ou déposé l'emporte ; « L'IA écoute » (source « ia ») repasse à l'IA même s'il reste chargé
    reglages = { ...reglages, actif: true, decalage: 0, source: 'fichier' };
    memoriser();   // le choix de la personne : retenu pour ce film tout de suite
    demarrer();
    return true;
  }

  // ---------- Raccourcis clavier : Alt+Maj+S, Alt+Maj+R, Alt+Maj+← et → (modifiables dans Chrome) ----------
  async function sauverSite() {
    try {
      const d = await chrome.storage.local.get('sites');
      const sites = d.sites || {};
      sites[site] = { ...reglages, v: 2 };
      await chrome.storage.local.set({ sites });
    } catch (e) { /* extension rechargée */ }
  }
  // Revoir la dernière réplique : retour au début de la réplique en cours (ou de la précédente si elle vient de
  // commencer) ; sans répliques connues à l'avance (écoute en direct), cinq secondes en arrière
  function rejouer() {
    const v = C.video;
    if (!v) return;
    const t = v.currentTime;
    let cible = Math.max(0, t - 5);
    const liste = C.mode === 'fichier' && C.fichier ? C.fichier.repliques.liste : C.mode === 'precis' ? C.ia.liste : null;
    if (liste) {
      const a = C.mode === 'fichier' ? C.fichier.echelle || 1 : 1, b = +reglages.decalage || 0;
      let debut = null;
      for (const c of liste) { const d = a * c.debut + b; if (d <= t - 1) debut = d; else break; }
      if (debut !== null) cible = Math.max(0, debut - 0.3);
    }
    v.currentTime = cible;
    if (v.paused) v.play().catch(() => {});
    if (C.affichage) C.affichage.signaler('↺ Réplique rejouée', 1500);
  }
  async function commande(nom) {
    if (nom === 'basculer') {   // comme l'interrupteur du panneau : retenu pour ce site
      if (C.mode !== 'arret') { reglages.actif = false; C.eteint = true; arreter(); } else await appliquer({ actif: true });
      await sauverSite();
      return;
    }
    if (C.mode === 'arret') return;
    if (nom === 'rejouer') rejouer();
    else if (nom === 'plus-tot') reglerDecalage((+reglages.decalage || 0) - 0.1);
    else if (nom === 'plus-tard') reglerDecalage((+reglages.decalage || 0) + 0.1);
  }

  // ---------- Glisser-déposer un fichier sur la vidéo ----------
  const aDesFichiers = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  function surLaVideo(e) {
    if (!C.video) return false;
    const r = C.video.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  let minuterieDepot = 0;
  document.addEventListener('dragover', (e) => {
    if (!aDesFichiers(e) || !surVideo() || !surLaVideo(e)) { if (C.affichage) C.affichage.zoneDepot(false); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const a = assurerAffichage();
    if (a) { a.zoneDepot(true); if (C.mode === 'arret') { a.positionner(); } }
    clearTimeout(minuterieDepot);
    minuterieDepot = setTimeout(() => { if (C.affichage) C.affichage.zoneDepot(false); }, 400);
  }, true);
  document.addEventListener('drop', async (e) => {
    if (!aDesFichiers(e) || !C.video || !surLaVideo(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (C.affichage) C.affichage.zoneDepot(false);
    const fichier = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!fichier) return;
    if (!/\.(srt|vtt)$/i.test(fichier.name)) { assurerAffichage(); etat('erreur', 'Format non pris en charge : choisis un fichier .srt ou .vtt.'); return; }
    chargerFichier(fichier.name, await fichier.text());
  }, true);

  // ---------- Vidéos qui apparaissent, démarrent, changent ----------
  // S'allumer tout seul : jamais après que la personne l'a éteint dans cette page ; un arrêt interne
  // (vidéo retirée puis remise par le lecteur, comme YouTube entre deux vidéos) ne compte pas.
  // (Sans écoute gratuite, comme dans Firefox, il faut une clé Groq ou un fichier pour avoir quelque chose à montrer.)
  function peutDemarrerSeul(v) {
    return C.pret && C.mode === 'arret' && !C.eteint && v && v === C.video && !v.paused && demarrageAuto(v) && (ecouteGratuitePossible || cleGroq || cleOS || !!C.fichier || !!C.filmGarde);
  }
  function surLecture(e) {
    if (!(e.target instanceof HTMLVideoElement)) return;
    const v = surVideo();
    if (v === e.target && peutDemarrerSeul(v)) demarrer();
    if (C.live && C.live.video === e.target) C.live.reprendre();
    if (C.secours && C.secours.video === e.target) C.secours.reprendre();
    rapporter();
  }
  // Un aperçu muet dont on remet le son : c'est le moment de s'allumer
  function surVolume(e) { if (e.target === C.video && peutDemarrerSeul(C.video)) demarrer(); }
  function surPause(e) { if (e.target === C.video) rapporter(); }
  function surChiffrement(e) {
    if (e.target === C.video && (C.mode === 'gratuit' || C.mode === 'precis')) {
      arreterLive(); arreterPre(); C.mode = 'arret';
      etat('alerte', 'Vidéo protégée : l’IA ne peut pas l’écouter. Utilise les sous-titres du site, ou un fichier.');
    }
  }
  const ECOUTEURS_VIDEO = { playing: surLecture, volumechange: surVolume, pause: surPause, encrypted: surChiffrement };
  for (const [type, f] of Object.entries(ECOUTEURS_VIDEO)) document.addEventListener(type, f, true);
  // Une page sans vidéo visible peut en cacher une dans une ombre : on y regarde de temps en temps
  setInterval(() => { if (!C.video && !document.getElementsByTagName('video').length) surVideo(true); }, 2000);
  // La souris bouge sur la vidéo : ses commandes apparaissent, le texte monte au-dessus
  document.addEventListener('mousemove', (e) => {
    if (!C.video || C.mode === 'arret') return;
    const r = C.video.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) C.souris = Date.now();
  }, { capture: true, passive: true });
  // Autre vidéo sur le même lecteur (YouTube change de vidéo sans recharger la page) : on réécoute la langue. Un titre
  // qui change sur la MÊME vidéo (titre posé par le lecteur, compteur de notifications) n'en est pas une : vu le 30 nov.,
  // la langue retenue était effacée en pleine lecture, puis devinée d'après la langue du navigateur.
  setInterval(() => {
    if (document.title === C.titre) return;
    const premier = !C.titre;   // première lecture du titre (vide au tout début) : pas une autre vidéo
    C.titre = document.title;
    if (C.pret) verifierFilmGarde();   // un film se reconnaît d'abord à son titre
    if (premier) return;
    if (C.srcVotes && C.video && (C.video.currentSrc || C.video.src || '') === C.srcVotes) return;
    oublierLangueEntendue();
    if (C.live && C.mode === 'gratuit' && reglages.langueFilm === 'auto' && langueDuFilm() !== C.live.de) lancerEcouteGratuite();
  }, 2000);
  let observationPrevue = false;
  new MutationObserver(() => {
    if (observationPrevue) return;
    observationPrevue = true;
    setTimeout(() => { observationPrevue = false; if (C.video || document.getElementsByTagName('video').length) surVideo(); }, 900);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ---------- Diagnostic (revue du 27 nov.) ----------
  // Ce qu'il faut pour comprendre un échec sur un vrai site, et rien de ce que la personne regarde : ni texte des
  // sous-titres, ni nom de fichier, ni adresse ou titre de la page, ni messages (ils peuvent citer un titre), ni clés.
  // Seul le nom du site est gardé (il faut savoir lequel essayer).
  function diagnostic() {
    const v = C.video, f = C.fichier, r = C.recherche;
    const nav = /Firefox\/(\d+)/.exec(navigator.userAgent) || /Edg\/(\d+)/.exec(navigator.userAgent) || /Chrome\/(\d+)/.exec(navigator.userAgent);
    return {
      replique: STP.version, navigateur: nav ? nav[0].split('/')[0] + ' ' + nav[1] : 'inconnu', site, cadre: enCadre,
      video: v ? { duree: isFinite(v.duration) ? Math.round(v.duration) : String(v.duration), temps: Math.round(v.currentTime), lecture: !v.paused, muette: v.muted, protegee: !!v.mediaKeys, mse: /^blob:/.test(v.currentSrc || '') } : null,
      mode: C.mode, ton: C.ton, pret: C.pret,
      reglages: { langueSous: reglages.langueSous, langueFilm: reglages.langueFilm, source: reglages.source, moteur: reglages.moteur, deuxLangues: !!reglages.deuxLangues, actif: reglages.actif, auto: autoGlobal },
      cles: { groq: cleGroq, opensubtitles: cleOS },
      ecoute: { gratuitePossible: ecouteGratuitePossible, locale: reconnaissanceLocale, languesFirefox, live: !!C.live, secours: !!C.secours,
        // le relais par Whisper : morceaux envoyés, retard d'affichage, erreurs (sans le texte)
        direct: C.secours instanceof EcouteDirecte ? { ...C.secours.journal, enVol: C.secours.enVol } : null,
        groqEnPause: groqPauseJusqua > Date.now() },
      langueFilm: langueDuFilm(), langueEntendue: C.langueEntendue, votes: { ...C.votesLangue },
      fichier: f ? { repliques: f.repliques.taille, echelle: f.echelle || 1, decalage: +reglages.decalage || 0, trouve: !!f.trouve, souvenir: !!f.souvenir, memorise: !!f.memorise } : null,
      recalage: C.recalage ? C.recalage.debogage() : null,
      incrustes: C.incrustes ? C.incrustes.debogage() : null,
      youtube: YT.dernier ? { pistes: YT.dernier.pistes, choix: YT.dernier.choix, repliques: YT.dernier.repliques, echec: YT.dernier.echec, aucunLecteur: YT.dernier.aucunLecteur } : null,
      recherche: r ? { etat: r.etat, essais: r.essais, annee: !!r.titre.annee, episode: !!r.titre.saison } : null,
      preEcoute: C.pre ? (({ bonjour, pcmRecu, enVol, journal, fiches, avance, couverts, suites }) => ({ bonjour, pcmRecu, enVol, journal, fiches: fiches.map((x) => ({ mime: x.mime, etat: x.etat, codec: x.codec })), avance, couverts: couverts.length,
        // où est le son décodé, comparé à la vidéo (temps) : du son « dans le passé » n'est jamais envoyé
        son: suites.length ? { debut: suites[0][0], fin: suites[suites.length - 1][1], suites: suites.length } : null }))(C.pre.debogage()) : null,
      preEcouteFin: C.finPreEcoute || null,
      ia: { repliques: C.ia.taille },
      traductions: { ...T },
      ponctuation: C.live ? { ...C.live.ponctuation } : null,
    };
  }

  // ---------- Le texte complet (demande du 2 déc.) ----------
  // Tout ce que Réplique a pour cette vidéo, aux heures de la vidéo où c'est dit : le fichier (ou les sous-titres de
  // YouTube), la pré-écoute, l'écoute en direct, l'écoute gratuite. Le panneau « Texte complet » le lit, et y ramène la
  // vidéo d'un clic. Une empreinte résume la liste : la liste n'est renvoyée que quand elle a changé.
  function lignesGratuites(live) {
    const h = live.historique || [];
    return h.map((x, i) => ({ debut: x.debut, fin: i + 1 < h.length ? Math.max(x.debut + 0.5, h[i + 1].debut) : x.debut + 4, texte: x.texte }));
  }
  function texteComplet() {
    const dec = +reglages.decalage || 0;
    let lignes = [];
    if (C.mode === 'fichier' && C.fichier) {
      const a = C.fichier.echelle || 1;
      lignes = C.fichier.repliques.liste.map((c) => ({ debut: a * c.debut + dec, fin: a * c.fin + dec, texte: c.texte }));
    } else if (C.mode === 'precis') {
      lignes = C.ia.liste.map((c) => ({ debut: c.debut + dec, fin: c.fin + dec, texte: c.texte, orig: c.orig || null, musique: !!c.musique, chant: !!c.chant }));
      const s = C.secours;
      // L'écoute en direct affiche ses répliques quelques secondes après la voix : c'est l'heure où elles sont dites qui compte
      const relais = s instanceof EcouteDirecte ? s.repliques.liste.map((c) => ({ debut: c.dit ? c.dit[0] : c.debut, fin: c.dit ? c.dit[1] : c.fin, texte: c.texte, orig: c.orig || null, musique: !!c.musique, chant: !!c.chant }))
        : s && s.historique ? lignesGratuites(s) : [];
      for (const r of relais) if (!lignes.some((c) => c.debut < r.fin && c.fin > r.debut)) lignes.push(r);   // le relais, là où la pré-écoute n'a rien
    } else if (C.mode === 'gratuit' && C.live) lignes = lignesGratuites(C.live);
    lignes = lignes.filter((c) => (c.texte || c.musique) && isFinite(c.debut)).sort((x, y) => x.debut - y.debut);
    // Une plage de musique d'un seul tenant, même découpée en morceaux
    lignes = lignes.filter((c, i) => !(c.musique && i > 0 && lignes[i - 1].musique));
    let h = 2166136261;
    for (const c of lignes) { const s = c.debut.toFixed(2) + '|' + c.texte + '|' + (c.orig || '') + (c.chant ? '|♪' : ''); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); }
    return { empreinte: C.mode + ':' + lignes.length + ':' + (h >>> 0).toString(36), lignes };
  }

  // ---------- Messages du panneau (et des tests) ----------
  try {
    chrome.runtime.onMessage.addListener((msg, expediteur, repondre) => {
      if (!msg || typeof msg.type !== 'string' || msg.cible) return;
      switch (msg.type) {
        case 'etat?':
          if (!surVideo(true)) return;
          // Réglages et vérification de l'écoute (Firefox) pas encore finis : on répond une fois qu'ils le sont
          if (!C.pret) { chargement.then(() => { rapporter(true); repondre(etatPublic()); }); return true; }
          rapporter(true);
          repondre(etatPublic());
          return;
        case 'appliquer':
          if (!surVideo(true)) return;
          appliquer(msg.reglages || {}, !!msg.relancer).then(() => repondre(etatPublic()));
          return true;
        case 'fichier':
          if (!surVideo(true)) return;
          chargerFichier(msg.nom, msg.texte);
          repondre(etatPublic());
          return;
        case 'oublier-film':   // « Oublier ce film » dans le panneau
          if (!C.video) return;
          oublierFilm().then(() => repondre(etatPublic()));
          return true;
        case 'reverifier-ecoute':   // le panneau vient de télécharger des langues dans Firefox
          verifierEcoute().then(() => { rapporter(true); repondre(etatPublic()); });
          return true;
        case 'decalage':   // { pas } : plus tôt / plus tard depuis le décalage actuel ; { valeur } : décalage exact
          if (!C.video) return;
          reglerDecalage(typeof msg.pas === 'number' ? (+reglages.decalage || 0) + msg.pas : +msg.valeur || 0);
          repondre(etatPublic());
          return;
        case 'commande':   // raccourci clavier (transmis par le service de fond)
          if (!C.video) return;
          commande(msg.nom).then(() => repondre(etatPublic()));
          return true;
        case 'arreter':
          if (!C.video) return;
          reglages.actif = false;
          C.eteint = true;
          arreter();
          repondre(etatPublic());
          return;
        case 'texte?': {   // le texte complet (panneau latéral) ; connu : l'empreinte de la liste qu'il a déjà
          if (!C.video) return;
          const tc = texteComplet();
          repondre({ mode: C.mode, empreinte: tc.empreinte, lignes: msg.connu === tc.empreinte ? null : tc.lignes, temps: C.video.currentTime, lecture: !C.video.paused, deuxLangues: !!reglages.deuxLangues, langue: reglages.langueSous });
          return;
        }
        case 'aller':   // un clic sur une phrase du texte complet : la vidéo y va
          if (!C.video || !isFinite(+msg.t)) return;
          C.video.currentTime = Math.max(0, +msg.t);
          repondre({ ok: true, temps: C.video.currentTime });
          return;
        case 'diagnostic':   // « Copier le diagnostic » (panneau) : sans texte, sans nom de fichier, sans adresse ni titre
          if (!C.video) return;
          repondre(diagnostic());
          return;
        case 'debogage':
          if (!C.video) return;
          repondre({
            mode: C.mode, temps: C.video.currentTime, texte: C.dernierTexte, natif: !!(C.affichage && C.affichage.natif),
            repliques: C.ia.liste.map((c) => ({ debut: +c.debut.toFixed(3), fin: +c.fin.toFixed(3), texte: c.texte, orig: c.orig || null, pretA: c.pretA, mots: c.mots ? c.mots.map((m) => +m.t0.toFixed(3)) : null, ...(c.musique ? { musique: true } : {}), ...(c.autreLangue ? { autreLangue: c.autreLangue } : {}), ...(c.chant ? { chant: true } : {}) })),
            pre: C.pre ? C.pre.debogage() : null, secours: !!C.secours, message: C.message, ton: C.ton,
            direct: C.secours instanceof EcouteDirecte ? C.secours.debogage() : null,
            pip: C.pip ? C.pip.debogage() : null, visible: document.visibilityState, youtube: YT.dernier, incrustes: C.incrustes ? C.incrustes.debogage() : null,
            langueFilm: langueDuFilm(), langueEntendue: C.langueEntendue, titreVu: C.titre, reconnaissance: C.live ? STP.codeReconnaissance(C.live.de) : null,
            zoneBas: C.affichage ? C.affichage.zone.style.paddingBottom : null, styleBoite: C.affichage ? C.affichage.boite.className : null,
            ponctuation: C.live ? { ...C.live.ponctuation } : null,
            ecoute: { firefox, possible: ecouteGratuitePossible, locale: reconnaissanceLocale, langues: languesFirefox },
            recalage: C.recalage ? C.recalage.debogage() : null, decalage: +reglages.decalage || 0, echelle: C.fichier ? (C.fichier.echelle || 1) : 1,
          });
          return;
        default:
      }
    });
  } catch (e) { /* extension rechargée */ }

  const chargement = chargerReglages().then(() => {
    C.pret = true;   // avant : ni départ tout seul, ni état annoncé (voir peutDemarrerSeul et « etat? »)
    // Mode précis prévu sur ce site : demander tout de suite au script de la page de garder le son en mémoire
    if ((reglages.moteur === 'precis' || !ecouteGratuitePossible) && cleGroq && reglages.actif !== false && (reglages.actif === true || autoGlobal)) garder();
    C.titre = document.title;
    surVideo();
    if (peutDemarrerSeul(C.video)) demarrer();
    verifierFilmGarde();
  });
})();
