// Le diagnostic à copier, et le texte complet du film.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { enCadre, C, langueDuFilm, T, EcouteDirecte, YT } = P;

  // ---------- Diagnostic (revue du 27 nov.) ----------
  // Ce qu'il faut pour comprendre un échec sur un vrai site, et rien de ce que la personne regarde : ni texte des
  // sous-titres, ni nom de fichier, ni adresse ou titre de la page, ni messages (ils peuvent citer un titre), ni clés.
  // Seul le nom du site est gardé (il faut savoir lequel essayer).
  function diagnostic() {
    const v = C.video, f = C.fichier, r = C.recherche;
    const nav = /Firefox\/(\d+)/.exec(navigator.userAgent) || /Edg\/(\d+)/.exec(navigator.userAgent) || /Chrome\/(\d+)/.exec(navigator.userAgent);
    return {
      replique: STP.version, navigateur: nav ? nav[0].split('/')[0] + ' ' + nav[1] : 'inconnu', site: P.site, cadre: enCadre,
      video: v ? { duree: isFinite(v.duration) ? Math.round(v.duration) : String(v.duration), temps: Math.round(v.currentTime), lecture: !v.paused, muette: v.muted, protegee: !!v.mediaKeys, mse: /^blob:/.test(v.currentSrc || '') } : null,
      mode: C.mode, ton: C.ton, pret: C.pret,
      reglages: { langueSous: P.reglages.langueSous, langueFilm: P.reglages.langueFilm, source: P.reglages.source, moteur: P.reglages.moteur, deuxLangues: !!P.reglages.deuxLangues, actif: P.reglages.actif, auto: P.autoGlobal },
      cles: { groq: P.cleGroq, opensubtitles: P.cleOS },
      ecoute: { gratuitePossible: P.ecouteGratuitePossible, locale: P.reconnaissanceLocale, languesFirefox: P.languesFirefox, live: !!C.live, secours: !!C.secours,
        // le relais par Whisper : morceaux envoyés, retard d'affichage, erreurs (sans le texte)
        direct: C.secours instanceof EcouteDirecte ? { ...C.secours.journal, enVol: C.secours.enVol } : null,
        groqEnPause: P.groqPauseJusqua > Date.now() },
      langueFilm: langueDuFilm(), langueEntendue: C.langueEntendue, votes: { ...C.votesLangue },
      fichier: f ? { repliques: f.repliques.taille, echelle: f.echelle || 1, decalage: +P.reglages.decalage || 0, trouve: !!f.trouve, souvenir: !!f.souvenir, memorise: !!f.memorise } : null,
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
    const dec = +P.reglages.decalage || 0;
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

  Object.assign(P, { diagnostic, texteComplet });
})();
