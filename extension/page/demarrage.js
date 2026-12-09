// Démarrer, changer, arrêter : choisir d'où viennent les sous-titres, et le relais quand ça manque.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { C, garder, oublierLangueEntendue, surVideo, assurerAffichage, texteFirefox, lancerBoucle, etat, rapporter,
    EcouteGratuite, EcouteDirecte, PreEcoute, signe, lancerRecalage, cleDuFilm, memoriser, retrouverFichier,
    arreterRecalage, chercherYouTube, chercherFichier } = P;

  // ---------- Démarrer, changer, arrêter ----------
  function arreterLive() { if (C.live) { C.live.arreter(); C.live = null; } }
  function arreterSecours() { if (C.secours) { C.secours.arreter(); C.secours = null; } }
  // Le relais par Whisper (écoute directe) : il faut la clé Groq, le son de la vidéo, et Groq pas en pause pour la journée
  const directePossible = () => P.cleGroq && typeof HTMLMediaElement.prototype.captureStream === 'function' && Date.now() >= P.groqPauseJusqua;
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
            + (P.ecouteGratuitePossible ? ' En attendant, l’écoute gratuite prend le relais.' : ' En attendant, un fichier .srt marche toujours.'));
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
    if (C.secours || !C.video || !P.ecouteGratuitePossible) return;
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
    if (!P.ecouteGratuitePossible) { C.mode = 'arret'; etat('alerte', message.replace(/ : l’IA écoute en direct\.$/, '') + ' : dépose un fichier .srt sur la vidéo.'); return; }
    etat('alerte', message);
    lancerEcouteGratuite(message);
  }

  async function demarrer() {
    if (!C.pret) await P.chargement;   // réglages et vérification de l'écoute d'abord
    const v = C.video || surVideo(true);
    if (!v) return;
    const jeton = ++C.jeton;
    assurerAffichage();
    C.dernierTexte = null;
    arreterLive();
    // Un fichier trouvé tout seul (ou retrouvé) vaut pour sa vidéo et sa langue ; une autre vidéo (épisode suivant) a le sien
    const lie = C.fichier && (C.fichier.trouve || C.fichier.souvenir || C.fichier.youtube);
    if (lie && (lie.src !== v.currentSrc || lie.langue !== P.reglages.langueSous)) { arreterRecalage(); C.fichier = null; }
    // Pas de fichier : celui qu'on avait pour ce film (déjà vu), sinon le chercher sur OpenSubtitles
    if (P.reglages.source !== 'ia' && !C.fichier && await retrouverFichier(v, jeton)) return;
    if (jeton !== C.jeton) return;
    // Les sous-titres du créateur sur YouTube, puis un fichier d'OpenSubtitles
    if (P.reglages.source === 'auto' && !C.fichier && await chercherYouTube(v, jeton)) return;
    if (jeton !== C.jeton) return;
    if (P.reglages.source === 'auto' && !C.fichier && P.cleOS && await chercherFichier(v, jeton)) return;
    if (jeton !== C.jeton) return;
    const veutFichier = P.reglages.source === 'fichier' || (P.reglages.source === 'auto' && C.fichier);
    if (veutFichier) {
      arreterPre();
      C.mode = 'fichier';
      lancerBoucle();
      if (C.fichier) {
        etat('ok', C.fichier.souvenir ? 'Retrouvé : ' + C.fichier.nom + ' (décalage ' + signe(+P.reglages.decalage || 0) + ')'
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
    if (P.cleGroq && (P.reglages.moteur === 'precis' || !P.ecouteGratuitePossible)) {
      if (C.pre && C.pre.video === v && !C.pre.arrete) {
        if (C.pre.langues !== P.reglages.langueFilm + '>' + P.reglages.langueSous) C.pre.recommencer();
        C.mode = 'precis';
        lancerBoucle();
        rapporter(true);
        return;
      }
      arreterPre();
      const pre = new PreEcoute(v);
      const messageDepart = C.message;
      const ok = await pre.armer();
      if (jeton !== C.jeton) { pre.arreter(); return; }
      if (ok) {
        C.pre = pre; C.mode = 'precis';
        C.lotsGardes = null;   // repris par celle-ci
        lancerBoucle();
        demarrerSecours();
        // Le son déjà chargé part tout de suite chez Groq : une alerte (limite, clé refusée) a pu arriver pendant la mise
        // en route ; « préparation » ne doit pas l'effacer (défaut trouvé le 27 nov. avec la limite du jour)
        if (C.message === messageDepart) etat('info', 'Pré-écoute : préparation des sous-titres…');
        return;
      }
      pre.arreter();
      if (directePossible()) { lancerEcouteDirecte(); return; }
      if (!P.ecouteGratuitePossible) { C.mode = 'arret'; etat('alerte', 'Pré-écoute impossible avec ce lecteur, et ce navigateur n’a pas d’écoute directe : dépose un fichier .srt sur la vidéo.'); return; }
      messageAvant = 'Pré-écoute impossible avec ce lecteur : l’IA écoute en direct.';
    } else {
      arreterPre();
      if (!P.ecouteGratuitePossible) { C.mode = 'arret'; etat('info', 'Dans ce navigateur, l’IA écoute avec une clé Groq gratuite : ajoute-la dans le panneau. Un fichier .srt marche aussi.'); return; }
      if (P.reglages.moteur === 'precis') messageAvant = 'Ajoute ta clé Groq dans le panneau pour le mode précis. En attendant, l’écoute gratuite prend le relais.';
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
    const avant = P.reglages;
    P.reglages = { ...P.reglages, ...nouveaux };
    if (P.reglages.actif === false) { C.eteint = true; arreter(); return; }
    C.eteint = false;
    if (P.reglages.moteur === 'precis' || !P.ecouteGratuitePossible) garder();
    if (C.affichage) { C.affichage.taille = +P.reglages.taille || 1; C.affichage.style = P.reglages.style; C.affichage.position = P.reglages.position; C.affichage.place = ''; C.affichage.aRedessiner = true; }
    if (avant.langueFilm !== P.reglages.langueFilm) oublierLangueEntendue();
    const change = ['source', 'moteur', 'langueFilm', 'langueSous'].some((k) => avant[k] !== P.reglages[k]);
    if (C.mode === 'arret' || change || relancer) await demarrer();
    else rapporter(true);
  }

  function chargerFichier(nom, texte) {
    const liste = STP.lireSousTitres(texte);
    assurerAffichage();
    if (!liste.length) { etat('erreur', 'Ce fichier ne contient aucun sous-titre lisible (.srt ou .vtt attendu).'); return false; }
    C.fichier = { nom: String(nom || 'sous-titres'), texte: String(texte), repliques: new STP.Repliques(liste), cleFilm: cleDuFilm() };
    // Un fichier choisi ou déposé l'emporte ; « L'IA écoute » (source « ia ») repasse à l'IA même s'il reste chargé
    P.reglages = { ...P.reglages, actif: true, decalage: 0, source: 'fichier' };
    memoriser();   // le choix de la personne : retenu pour ce film tout de suite
    demarrer();
    return true;
  }

  Object.assign(P, { arreterLive, arreterSecours, directePossible, demarrerSecours, arreterPre, lancerEcouteGratuite,
    passerEnDirect, demarrer, arreter, appliquer, chargerFichier });
})();
