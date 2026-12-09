// Se souvenir du fichier de chaque film déjà vu.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { enCadre, C, versFond, etat, rapporter, arreterRecalage } = P;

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
    const t = STP.titreVideo(page), langue = P.reglages.langueSous;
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
        d[cle] = { nom: f.nom, texte: f.texte, decalage: +P.reglages.decalage || 0, echelle: f.echelle || 1, manuel: !!(C.recalage && C.recalage.fichier === f && C.recalage.etat === 'manuel'),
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
      souvenir: { origine: s.origine, src: v.currentSrc, langue: P.reglages.langueSous }, cleFilm: Promise.resolve(cle), memorise: true };
    P.reglages = { ...P.reglages, decalage: +s.decalage || 0 };
    P.demarrer();
    return true;
  }
  // Un film déjà vu : son fichier gardé suffit pour repartir tout seul, même sans clé ni écoute gratuite (Firefox sans
  // ses langues). Vu le 3 déc. : sans cela, rien ne démarrait au retour sur le film, et « se souvenir » ne servait
  // qu'avec une clé. Revu au chargement, quand le titre change et quand la liste des films change.
  async function verifierFilmGarde() {
    let garde = false;
    try { const cle = await cleDuFilm(); garde = !!((await chrome.storage.local.get('films')).films || {})[cle]; } catch (e) { /* extension rechargée */ }
    C.filmGarde = garde;
    if (garde && P.peutDemarrerSeul(C.video)) P.demarrer();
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
    P.reglages.decalage = 0;
    etat('info', 'Film oublié : ses sous-titres ne sont plus gardés.');
    P.demarrer();
  }

  Object.assign(P, { cleDuFilm, memoriser, retrouverFichier, verifierFilmGarde, oublierFilm });
})();
