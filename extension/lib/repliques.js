// Les répliques : stockage, recherche de celle à afficher, construction à partir de Whisper, coupe en deux lignes.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};

  STP.Repliques = class {
    constructor(liste) { this.liste = (liste || []).slice().sort((a, b) => a.debut - b.debut); }
    get taille() { return this.liste.length; }
    vider() { this.liste = []; }
    ajouter(nouvelles) {
      if (!nouvelles || !nouvelles.length) return;
      this.liste.push(...nouvelles);
      this.liste.sort((a, b) => a.debut - b.debut);
    }
    // Réplique visible au temps t de la vidéo. Le fichier peut être recalé : début affiché = a × début + b.
    // Une parole passe toujours avant une plage « musique » qui la chevauche (demande du 1er déc.).
    active(t, a = 1, b = 0) {
      const l = this.liste;
      let bas = 0, haut = l.length - 1, k = -1;
      while (bas <= haut) {
        const mil = (bas + haut) >> 1;
        if (a * l[mil].debut + b <= t) { k = mil; bas = mil + 1; } else haut = mil - 1;
      }
      let musique = null;
      for (let i = k; i >= 0 && i >= k - 4; i--) {
        if (t >= a * l[i].fin + b) continue;
        if (!l[i].musique) return l[i];
        if (!musique) musique = l[i];
      }
      return musique;
    }
  };

  // Deux lignes équilibrées de 42 caractères au plus (règle de Netflix), coupées de préférence après une ponctuation.
  STP.couperLignes = function (texte, max = 42) {
    const t = String(texte || '').trim();
    if (!t) return [];
    if (t.includes('\n')) return t.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
    if (t.length <= max) return [t];
    const mots = t.split(/[ \t]+/);   // pas aux espaces insécables : « soir ? » reste entier
    let meilleur = null;
    for (let i = 1; i < mots.length; i++) {
      const a = mots.slice(0, i).join(' '), b = mots.slice(i).join(' ');
      let score = Math.abs(a.length - b.length);
      if (/[,.;:!?…]$/.test(a)) score -= 8;
      if (a.length > max || b.length > max) score += 100 + Math.max(a.length, b.length);
      if (!meilleur || score < meilleur.score) meilleur = { score, a, b };
    }
    return meilleur ? [meilleur.a, meilleur.b] : [t];
  };

  // Écoute en direct : le texte défile LIGNE PAR LIGNE, comme les sous-titres en direct de la télé.
  // Les mots déjà affichés ne bougent pas ; quand une troisième ligne arrive, la première s'en va d'un coup.
  function enLignes(mots, max) {
    const res = [];
    let cour = [], n = 0;
    for (const m of mots) {
      const ajout = cour.length ? m.length + 1 : m.length;
      if (cour.length && n + ajout > max) { res.push(cour); cour = [m]; n = m.length; }
      else { cour.push(m); n += ajout; }
    }
    if (cour.length) res.push(cour);
    return res;
  }
  STP.Defilement = class {
    constructor(max = 42) { this.max = max; this.debut = 0; }
    reinitialiser() { this.debut = 0; }
    oublier(n) { this.debut = Math.max(0, this.debut - n); }   // quand on retire n mots au début de la liste
    lignes(mots) {
      if (this.debut > mots.length) this.debut = 0;
      for (;;) {
        const lignes = enLignes(mots.slice(this.debut), this.max);
        if (lignes.length <= 2) return lignes.map((l) => l.join(' '));
        this.debut += lignes[0].length;
      }
    }
  };

  // La fin d'un texte qui grandit (écoute en direct) : les derniers mots, sur deux lignes au plus.
  STP.finDeTexte = function (texte, max = 84) {
    const t = String(texte || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const bout = t.slice(t.length - max);
    const espace = bout.indexOf(' ');   // commencer à un mot entier (et jamais par une espace)
    return (espace >= 0 && espace < 20 ? bout.slice(espace + 1) : bout).trim();
  };

  // Phrases que Whisper invente dans les silences et la musique (les plus connues, en français et en anglais). Pas
  // « Merci. » ni « Thank you. » seuls : ils se disent aussi pour vrai (le tri voix/musique s'en charge, audio.js).
  const HALLUCINATIONS = new RegExp([
    'amara\\.org', 'sous-titr(?:es|age)\\s+(?:réalisés|realises|par|fait|st\\W*\\d|soci[ée]t[ée]|fr\\b)', 'radio-canada',
    "merci d'avoir (?:regardé|écouté|suivi)", "n'oubliez pas de (?:vous abonner|liker|mettre un pouce)", 'abonnez-vous',
    'thanks? (?:you )?for watching', 'please subscribe', 'like and subscribe', 'subtitles by', 'transcribed by', 'translated by',
    '^\\W*♪+\\W*$', '^\\W*$', '^\\W*(?:music(?:al)?(?: playing)?|musique|musik)\\W*$',
  ].join('|'), 'i');

  function decouper(texte, max) {
    const t = texte.replace(/[ \t\r\n]+/g, ' ').trim();
    if (t.length <= max) return [t];
    // d'abord aux fins de phrase, puis aux virgules, puis aux espaces
    const morceaux = [];
    let reste = t;
    while (reste.length > max) {
      const zone = reste.slice(0, max + 1);
      let coupe = Math.max(zone.lastIndexOf('. '), zone.lastIndexOf('? '), zone.lastIndexOf('! '), zone.lastIndexOf('… '));
      if (coupe < max * 0.4) coupe = zone.lastIndexOf(', ');
      if (coupe < max * 0.4) coupe = zone.lastIndexOf(' ');
      if (coupe <= 0) coupe = max;
      morceaux.push(reste.slice(0, coupe + 1).trim());
      reste = reste.slice(coupe + 1).trim();
    }
    if (reste) morceaux.push(reste);
    return morceaux;
  }

  const normaliser = (w) => String(w || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

  // Heure de chaque mot du texte (avec sa ponctuation), d'après les mots horodatés de Whisper (sans ponctuation).
  // Les mots sans correspondance se partagent le temps entre leurs voisins.
  function heuresDesMots(jetons, mots, debut, fin) {
    const res = new Array(jetons.length).fill(null);
    let j = 0;
    for (let i = 0; i < jetons.length; i++) {
      const n = normaliser(jetons[i]);
      if (!n) continue;
      for (let k = j; k < Math.min(mots.length, j + 3); k++) {
        if (normaliser(mots[k].word) === n) { res[i] = { t0: mots[k].start, t1: mots[k].end }; j = k + 1; break; }
      }
    }
    const remplir = (de, a, t0, t1) => { const n = a - de; for (let i = de; i < a; i++) { const k = i - de; res[i] = { t0: t0 + (t1 - t0) * k / n, t1: t0 + (t1 - t0) * (k + 1) / n }; } };
    let prec = -1, tPrec = debut;
    res.forEach((r, i) => { if (!r) return; if (i > prec + 1) remplir(prec + 1, i, tPrec, Math.max(tPrec, r.t0)); prec = i; tPrec = r.t1; });
    if (prec < res.length - 1) remplir(prec + 1, res.length, tPrec, Math.max(tPrec, fin));
    return res;
  }

  // Réponse « verbose_json » de Whisper (segments + mots) → répliques en temps de la vidéo,
  // avec l'heure de chaque mot (le style « Signature » allume le mot prononcé).
  STP.repliquesDepuisWhisper = function (segments, mots, debutExtrait) {
    const res = [];
    const listeMots = (mots || []).filter((m) => m && isFinite(m.start) && isFinite(m.end));
    for (const s of segments || []) {
      // Paroles chantées (demande du 4 déc. : « ♪ les paroles ♪ », comme YouTube) : Whisper les entoure souvent lui-même
      // de notes de musique. Le texte est gardé sans elles (traduction, mot allumé), marqué « chant » ; l'affichage les
      // remet. Des notes seules, ou « [Music] » : de la musique sans parole (la plage « Musique » vient du tri voix/musique).
      const brut = String(s.text || ''), chant = /[♪♫♬]/.test(brut);
      const texte = STP.typo(brut.replace(/[♪♫♬]+/g, ' '));
      if (!texte || HALLUCINATIONS.test(texte)) continue;
      // Pas une voix selon Whisper lui-même ; très peu sûr ; ou des mots qui se répètent en boucle (compression)
      if ((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.8) continue;
      if ((s.avg_logprob ?? 0) < -1.1 || (s.compression_ratio ?? 0) > 2.4) continue;
      const confiance = { lp: s.avg_logprob ?? 0, nsp: s.no_speech_prob ?? 0 };   // pour le tri voix/musique
      // Les mots affinent le début et la fin (les segments de Whisper débordent souvent)
      const siens = listeMots.filter((m) => m.end > s.start - 0.05 && m.start < s.end + 0.05);
      const debut = siens.length ? Math.max(s.start - 0.05, siens[0].start) : s.start;
      const fin = siens.length ? Math.min(s.end + 0.3, siens[siens.length - 1].end) : s.end;
      if (!(fin > debut)) continue;
      const jetons = texte.split(' ');
      const heures = heuresDesMots(jetons, siens, debut, fin);
      let k = 0;
      for (const p of decouper(texte, 84)) {
        const n = p.split(' ').length, h = heures.slice(k, k + n);
        k += n;
        const d = h.length ? h[0].t0 : debut, f = h.length ? Math.max(h[h.length - 1].t1, d + 0.3) : fin;
        res.push({ debut: debutExtrait + d, fin: debutExtrait + f, texte: p, confiance, mots: h.map((x) => ({ t0: debutExtrait + x.t0, t1: debutExtrait + x.t1 })), ...(chant ? { chant: true } : {}) });
      }
    }
    // Lisibilité : au moins 0,9 s à l'écran, un peu de marge après la voix, jamais de chevauchement
    res.sort((a, b) => a.debut - b.debut);
    for (let i = 0; i < res.length; i++) {
      const c = res[i], suiv = res[i + 1];
      let fin = Math.max(c.fin + 0.35, c.debut + 0.9);
      if (suiv) fin = Math.min(fin, suiv.debut - 0.08);
      c.fin = Math.max(fin, c.fin);
    }
    return res;
  };
})(globalThis);
