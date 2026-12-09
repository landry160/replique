// Trouver les sous-titres tout seul : ceux de YouTube, ou un fichier OpenSubtitles.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { enCadre, C, versFond, etat, cleDuFilm, arreterRecalage } = P;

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
    const choix = STP.choisirPisteYouTube(info.pistes, P.reglages.langueSous);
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
    C.fichier = { nom: choix.nom, repliques: new STP.Repliques(liste), youtube: { v: info.v, src: v.currentSrc, langue: P.reglages.langueSous } };
    P.reglages = { ...P.reglages, decalage: 0 };
    P.demarrer();
    return true;
  }

  // Demande du 25 nov. : « trouver le .srt tout seul ». D'après le titre de la page, pour une vidéo longue (film,
  // épisode). Le recalage sur la voix dit si c'est le bon : sinon le suivant (trois au plus), puis l'IA prend le relais.
  // État de la recherche : cherche → trouve | ecarte (on passe au suivant) | rien | aucun-bon | quota | cle | reseau
  const OS_ESSAIS = 3;
  async function chercherFichier(v, jeton) {
    if (!(isFinite(v.duration) && v.duration >= P.osDureeMin)) return false;   // direct (durée infinie) ou vidéo courte
    let page = document.title;
    if (enCadre) { const r = await versFond({ type: 'titre?' }); if (r && r.titre) page = r.titre; }
    const t = STP.titreVideo(page);
    if (!t || jeton !== C.jeton) return false;
    const cle = [t.titre, t.annee, t.saison, t.episode, P.reglages.langueSous, v.currentSrc].join('|');
    let r = C.recherche;
    if (!r || r.cle !== cle) {
      r = C.recherche = { cle, titre: t, langue: P.reglages.langueSous, src: v.currentSrc, candidats: [], essais: 0, etat: 'cherche' };
      etat('info', 'Recherche des sous-titres de « ' + t.titre + ' »…');
      r.reponse = versFond({ type: 'chercher-st', titre: t.titre, annee: t.annee, saison: t.saison, episode: t.episode, langue: P.reglages.langueSous })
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
      P.reglages = { ...P.reglages, decalage: 0 };   // la source reste « auto » : le site ne retient pas ce fichier
      P.demarrer();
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
    P.reglages.decalage = 0;
    f.trouve.etat = 'ecarte';
    etat('info', 'Ce fichier ne correspond pas à la vidéo : essai du suivant…');
    P.demarrer();
  }

  Object.assign(P, { YT, chercherYouTube, chercherFichier, ecarterFichierTrouve });
})();
