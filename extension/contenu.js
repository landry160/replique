// Script de l'extension dans chaque page (et chaque cadre) : trouve la vidéo, affiche les sous-titres
// sur l'image, en plein écran aussi, et les obtient d'un fichier, de l'écoute gratuite de Chrome
// ou de la pré-écoute (le son déjà chargé par le lecteur, transcrit par Whisper avant qu'on l'entende).
// Ici : les vidéos qui arrivent, les messages du panneau et le départ. Le reste, par métier, est dans page/.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { firefox, verifierEcoute, C, garder, vivante, chargerReglages, demarrageAuto, oublierLangueEntendue,
    langueDuFilm, surVideo, etat, etatPublic, rapporter, EcouteDirecte, verifierFilmGarde, oublierFilm,
    reglerDecalage, arreterLive, arreterPre, lancerEcouteGratuite, YT, demarrer, arreter, appliquer, chargerFichier,
    commande, diagnostic, texteComplet } = P;

  // ---------- Vidéos qui apparaissent, démarrent, changent ----------
  // S'allumer tout seul : jamais après que la personne l'a éteint dans cette page ; un arrêt interne
  // (vidéo retirée puis remise par le lecteur, comme YouTube entre deux vidéos) ne compte pas.
  // (Sans écoute gratuite, comme dans Firefox, il faut une clé Groq ou un fichier pour avoir quelque chose à montrer.)
  function peutDemarrerSeul(v) {
    return C.pret && C.mode === 'arret' && !C.eteint && v && v === C.video && !v.paused && demarrageAuto(v) && (P.ecouteGratuitePossible || P.cleGroq || P.cleOS || !!C.fichier || !!C.filmGarde);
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
    if (C.live && C.mode === 'gratuit' && P.reglages.langueFilm === 'auto' && langueDuFilm() !== C.live.de) lancerEcouteGratuite();
  }, 2000);
  let observationPrevue = false;
  new MutationObserver(() => {
    if (observationPrevue) return;
    observationPrevue = true;
    setTimeout(() => { observationPrevue = false; if (C.video || document.getElementsByTagName('video').length) surVideo(); }, 900);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Extension désactivée ou retirée (chrome://extensions) : Chrome laisse tourner ce script, coupé de l'extension. Tout
  // ce qu'il a posé s'en va : sous-titres, piste, copie de la petite fenêtre (la vraie vidéo y revient, sans bande).
  const surveillance = setInterval(() => {
    if (vivante()) return;
    clearInterval(surveillance);
    try { arreter(true); } catch (e) { /* rien */ }
  }, 1000);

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
          reglerDecalage(typeof msg.pas === 'number' ? (+P.reglages.decalage || 0) + msg.pas : +msg.valeur || 0);
          repondre(etatPublic());
          return;
        case 'commande':   // raccourci clavier (transmis par le service de fond)
          if (!C.video) return;
          commande(msg.nom).then(() => repondre(etatPublic()));
          return true;
        case 'arreter':
          if (!C.video) return;
          P.reglages.actif = false;
          C.eteint = true;
          arreter();
          repondre(etatPublic());
          return;
        case 'texte?': {   // le texte complet (panneau latéral) ; connu : l'empreinte de la liste qu'il a déjà
          if (!C.video) return;
          const tc = texteComplet();
          repondre({ mode: C.mode, empreinte: tc.empreinte, lignes: msg.connu === tc.empreinte ? null : tc.lignes, temps: C.video.currentTime, lecture: !C.video.paused, deuxLangues: !!P.reglages.deuxLangues, langue: P.reglages.langueSous });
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
            ecoute: { firefox, possible: P.ecouteGratuitePossible, locale: P.reconnaissanceLocale, langues: P.languesFirefox },
            recalage: C.recalage ? C.recalage.debogage() : null, decalage: +P.reglages.decalage || 0, echelle: C.fichier ? (C.fichier.echelle || 1) : 1,
          });
          return;
        default:
      }
    });
  } catch (e) { /* extension rechargée */ }

  const chargement = chargerReglages().then(() => {
    C.pret = true;   // avant : ni départ tout seul, ni état annoncé (voir peutDemarrerSeul et « etat? »)
    // Mode précis prévu sur ce site : demander tout de suite au script de la page de garder le son en mémoire
    if ((P.reglages.moteur === 'precis' || !P.ecouteGratuitePossible) && P.cleGroq && P.reglages.actif !== false && (P.reglages.actif === true || P.autoGlobal)) garder();
    C.titre = document.title;
    surVideo();
    if (peutDemarrerSeul(C.video)) demarrer();
    verifierFilmGarde();
  });

  Object.assign(P, { peutDemarrerSeul, ECOUTEURS_VIDEO, chargement });
})();
