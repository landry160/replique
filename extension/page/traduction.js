// Traduire des répliques, et montrer deux langues à la fois.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { C, versFond, langueDuFilm, etat } = P;

  // ---------- Deux langues à la fois (demande du 25 nov., pour qui apprend une langue) ----------
  // Au-dessus de la réplique, en plus petit : la même phrase dans l'autre langue. Pré-écoute déjà traduite : la phrase
  // d'origine suffit. Sinon (fichier, pré-écoute dans la langue choisie), les répliques sont traduites par lots, un peu
  // en avance de la lecture. Pas en écoute directe (le texte y défile mot à mot). Traduction : Groq avec la clé,
  // sinon celle de Chrome ; ni l'une ni l'autre : on le dit, une fois par minute au plus.
  const autres = new WeakMap();   // réplique → la même phrase dans l'autre langue
  const B = { enCours: false, pause: 0, langueFichier: new WeakMap() };
  const autreLangue = (l) => (l === 'fr' ? 'en' : 'fr');
  function autreTexte(c, fichier) {
    if (!P.reglages.deuxLangues || !c || c.musique) return null;
    if (c.orig) return c.orig;
    if (autres.has(c)) return autres.get(c);
    const liste = fichier ? fichier.repliques.liste : C.ia.liste;
    let de = P.reglages.langueSous;
    // Pré-écoute qui traduit (film dans l'autre langue) : la réplique pas encore traduite attend sa traduction, dont
    // l'original servira ; ne pas la prendre pour une phrase dans la langue choisie (défaut vu le 25 nov.)
    if (!fichier && langueDuFilm() !== P.reglages.langueSous) return null;
    if (fichier) {
      // La langue d'un fichier se devine à ses premières répliques (un fichier anglais peut servir à des sous-titres en français)
      if (!B.langueFichier.has(fichier)) B.langueFichier.set(fichier, STP.devinerLangue(liste.slice(0, 40).map((x) => x.texte).join(' ')) || P.reglages.langueSous);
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
    let r = P.cleGroq ? await versFond({ type: 'traduire-groq', de, vers, lignes }) : null;
    if (r && r.ok) T.groq++; else if (P.cleGroq) T.dernierGroq = (r && r.code) || 'sans réponse';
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

  Object.assign(P, { autreTexte, T, traduireRepliques, TRADUCTION_INDISPONIBLE });
})();
