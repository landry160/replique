// Recalage automatique d'un fichier de sous-titres sur la voix du film, sans IA ni Internet, dans toutes les langues
// (même un fichier traduit) : on repère les moments où quelqu'un parle (énergie de la bande de la voix, par trames
// de 10 ms), puis on cherche le décalage — et la vitesse, pour un fichier fait pour 25 ou 23,976 images/s — qui
// superpose le mieux les répliques du fichier à ces moments. C'est la méthode d'outils comme ffsubsync.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};
  const F = 16000, TRAME = 160;   // une trame = 10 ms à 16 kHz
  const PAGE = 6000;              // trames par page de mémoire (1 min)

  // Énergie (dB) de la bande de la voix, trame par trame, rangée selon l'heure de la vidéo
  STP.Voix = class {
    constructor() { this.pages = new Map(); this.ajouts = 0; }
    // Son décodé à l'avance (pré-écoute) : bloc sur la grille à 16 kHz, k0 = numéro du premier échantillon.
    // Passe-haut (~250 Hz) puis passe-bas (~3,5 kHz) du premier ordre : la musique grave et les aigus comptent moins.
    ajouterBloc(k0, data) {
      const rcH = 1 / (2 * Math.PI * 250), rcB = 1 / (2 * Math.PI * 3500), dt = 1 / F;
      const aH = rcH / (rcH + dt), aB = dt / (rcB + dt);
      let xPrec = data.length ? data[0] : 0, yH = 0, yB = 0;
      let trame = Math.floor(k0 / TRAME), somme = 0, nb = 0;
      for (let i = 0; i < data.length; i++) {
        const f = Math.floor((k0 + i) / TRAME);
        if (f !== trame) { if (nb >= TRAME * 0.8) this.poser(trame, somme / nb); trame = f; somme = 0; nb = 0; }
        const x = data[i];
        yH = aH * (yH + x - xPrec); xPrec = x;
        yB += aB * (yH - yB);
        somme += yB * yB; nb++;
      }
      if (nb >= TRAME * 0.8) this.poser(trame, somme / nb);
    }
    // Énergie mesurée pendant la lecture (lecteur sans pré-écoute) : t en secondes de vidéo
    ajouterMesure(t, puissance) { this.poser(Math.round(t * 100), puissance); }
    poser(trame, puissance) {
      if (!(trame >= 0) || !(puissance >= 0)) return;
      const p = Math.floor(trame / PAGE);
      let page = this.pages.get(p);
      if (!page) { page = new Float32Array(PAGE).fill(NaN); this.pages.set(p, page); }
      page[trame - p * PAGE] = 10 * Math.log10(puissance + 1e-10);
      this.ajouts++;
    }
    oublierAvant(t) {
      const limite = Math.floor((t * 100) / PAGE);
      for (const p of [...this.pages.keys()]) if (p < limite) this.pages.delete(p);
    }
    // Trames connues entre deux heures (secondes), dans l'ordre : { idx, db }
    trames(de = 0, a = Infinity) {
      const t0 = Math.max(0, Math.floor(de * 100)), t1 = a === Infinity ? Infinity : Math.ceil(a * 100);
      const idx = [], db = [];
      for (const p of [...this.pages.keys()].sort((x, y) => x - y)) {
        const page = this.pages.get(p), base = p * PAGE;
        if (base + PAGE <= t0 || base > t1) continue;
        for (let i = 0; i < PAGE; i++) {
          const k = base + i, v = page[i];
          if (k < t0 || k > t1 || Number.isNaN(v)) continue;
          idx.push(k); db.push(v);
        }
      }
      return { idx: Int32Array.from(idx), db: Float32Array.from(db) };
    }
  };

  // Vitesses essayées : le fichier a pu être fait pour une autre cadence d'images (25 ↔ 23,976 ↔ 24 images/s)
  // Dans l'ordre de préférence : une vitesse moins courante doit faire nettement mieux pour être choisie.
  const ECHELLES = [1, 23.976 / 25, 25 / 23.976, 24 / 25, 25 / 24];

  // Meilleur recalage : { ok, echelle, decalage, confiance, correlation, duree, repliques, calees, candidates } —
  // début affiché = echelle × début + décalage. null (ou { ok: false, raison } avec detail) si on ne peut pas trancher :
  // trop peu de son, pas de voix nette, corrélation faible, ou débuts de répliques qui ne tombent pas sur la voix.
  // Seuils mesurés le 24 nov. : 30 vrais décalages retrouvés au centième, 0 faux sur 80 fichiers placés au hasard.
  STP.aligner = function (voix, repliques, options = {}) {
    const { de = 0, a: jusqua = Infinity, ecart = 90, echelles = ECHELLES, zMin = 4, rMin = 0.35, partCalee = 0.7, detail = false } = options;
    // detail : on dit aussi pourquoi on n'a pas tranché (débogage)
    const refus = (raison, plus) => (detail ? { ok: false, raison, ...plus } : null);
    const { idx, db } = voix.trames(de, jusqua);
    const n = idx.length;
    // Au moins 20 s de son : 200 tranches de 100 ms qui ont une mesure (pendant la lecture, une trame sur deux à quatre)
    let tranches = 0;
    for (let i = 0; i < n; i++) if (i === 0 || Math.floor(idx[i] / 10) !== Math.floor(idx[i - 1] / 10)) tranches++;
    if (tranches < 200) return refus('peu de son', { secondes: tranches / 10 });
    if (!repliques || repliques.length < 4) return refus('peu de répliques');

    // Parole ou non : seuil entre le fond (15e centile) et la voix (85e centile)
    const tri = Float32Array.from(db).sort();
    const fond = tri[Math.floor(n * 0.15)], fort = tri[Math.floor(n * 0.85)];
    if (!(fort - fond >= 8)) return refus('pas de voix nette', { fond, fort });
    const seuil = fond + 0.45 * (fort - fond);
    const s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = db[i] > seuil ? 1 : -1;

    // Les répliques du fichier par tranches de 100 ms : part de la tranche couverte par une réplique (+1), ou non (-1)
    let finMax = 0;
    for (const r of repliques) finMax = Math.max(finMax, r.fin);
    const L = Math.ceil(finMax * 100) + 1, c = new Int8Array(L).fill(-1);
    for (const r of repliques) for (let k = Math.max(0, Math.floor(r.debut * 100)); k < Math.min(L, Math.ceil(r.fin * 100)); k++) c[k] = 1;
    const L10 = Math.ceil(L / 10), c10 = new Float32Array(L10);
    for (let m = 0; m < L10; m++) { let x = 0, k = 0; for (; k < 10 && m * 10 + k < L; k++) x += c[m * 10 + k]; c10[m] = x / k; }
    const c10A = (u) => { const m = Math.floor(u * 10); return m >= 0 && m < L10 ? c10[m] : -1; };

    // Le son, regroupé par 100 ms (moyenne des trames connues), pour une première recherche rapide
    const tB = [], sB = [], wB = [];
    for (let i = 0; i < n;) {
      const g = Math.floor(idx[i] / 10);
      let x = 0, w = 0;
      for (; i < n && Math.floor(idx[i] / 10) === g; i++) { x += s[i]; w++; }
      tB.push(g / 10 + 0.05); sB.push(x / w); wB.push(w);
    }
    const nB = tB.length;
    let Sw = 0, Ss = 0, Sss = 0;
    for (let j = 0; j < nB; j++) { Sw += wB[j]; Ss += wB[j] * sB[j]; Sss += wB[j] * sB[j] * sB[j]; }
    const vs = Sss / Sw - (Ss / Sw) ** 2;
    if (!(vs > 1e-6)) return refus('pas de voix nette', { fond, fort });

    // 1. Par pas de 0,1 s, pour chaque vitesse : la corrélation entre « on parle » et « une réplique est affichée ».
    //    (Une corrélation, pas un simple accord : sans réplique en face du son, le silence ne marque aucun point.)
    let meilleur = null;
    for (const [rang, a] of echelles.entries()) {
      const notes = [], decalages = [];
      for (let b = -ecart; b <= ecart + 1e-9; b += 0.1) {
        let Sc = 0, Scc = 0, Ssc = 0;
        for (let j = 0; j < nB; j++) { const x = c10A((tB[j] - b) / a), w = wB[j]; Sc += w * x; Scc += w * x * x; Ssc += w * sB[j] * x; }
        const vc = Scc / Sw - (Sc / Sw) ** 2;
        notes.push(vc > 1e-6 ? (Ssc / Sw - (Ss / Sw) * (Sc / Sw)) / Math.sqrt(vs * vc) : 0);
        decalages.push(b);
      }
      let k = 0;
      for (let i = 1; i < notes.length; i++) if (notes[i] > notes[k]) k = i;
      let moy = 0; for (const v of notes) moy += v; moy /= notes.length;
      let va = 0; for (const v of notes) va += (v - moy) ** 2;
      const et = Math.sqrt(va / notes.length) || 1e-9;
      // Le meilleur pic ailleurs (à plus de 1,5 s) : s'il est presque aussi bon, on ne sait pas trancher
      let second = -Infinity;
      for (let i = 0; i < notes.length; i++) if (Math.abs(decalages[i] - decalages[k]) > 1.5) second = Math.max(second, notes[i]);
      const z = (notes[k] - moy) / et, z2 = (second - moy) / et;
      const avance = rang === 0 ? 0 : rang <= 2 ? 0.005 : 0.02;
      if (!meilleur || notes[k] > meilleur.r + avance) meilleur = { a, b: decalages[k], z, z2, r: notes[k], r2: second };
    }
    if (meilleur.z < zMin || meilleur.r < rMin) return refus('pas assez sûr', { ...meilleur, fond, fort });

    // 2. Affinage au centième de seconde sur les DÉBUTS : une réplique commence quand quelqu'un se met à parler
    //    (sa fin, elle, déborde souvent de la voix pour laisser le temps de lire, ce qui rendrait le calage flou)
    const { a } = meilleur;
    const k0 = idx[0], dense = new Int8Array(idx[n - 1] - k0 + 1);   // 0 = trame inconnue
    for (let i = 0; i < n; i++) dense[idx[i] - k0] = s[i];
    const prises = [];   // moments où l'on se met à parler (secondes) : 300 ms de silence, puis 150 ms de voix
    for (let k = 30; k + 15 < dense.length; k++) {
      if (dense[k] !== 1 || dense[k - 1] === 1) continue;
      let sil = 0, avant = 0, voixApres = 0, apres = 0;
      for (let j = k - 30; j < k; j++) if (dense[j]) { avant++; if (dense[j] < 0) sil++; }
      for (let j = k; j < k + 15; j++) if (dense[j]) { apres++; if (dense[j] > 0) voixApres++; }
      if (avant >= 5 && sil >= 0.8 * avant && apres >= 3 && voixApres >= 0.7 * apres) prises.push((k0 + k) / 100);
    }
    const plusProche = (t) => {
      let bas = 0, haut = prises.length - 1;
      while (bas < haut) { const m = (bas + haut) >> 1; if (prises[m] < t) bas = m + 1; else haut = m; }
      let d = Infinity;
      for (const i of [bas - 1, bas]) if (i >= 0 && i < prises.length) d = Math.min(d, Math.abs(prises[i] - t));
      return d;
    };
    const t0 = k0 / 100, t1 = idx[n - 1] / 100;
    let bFin = meilleur.b, noteFin = -1, calees = 0, candidates = 0;
    for (let i = 0; i <= 200; i++) {
      // du centre vers l'extérieur : à note égale, le plus proche du premier calage l'emporte
      const b = meilleur.b + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.01;
      let x = 0, m = 0, tot = 0;
      for (const r of repliques) {
        const t = a * r.debut + b;
        if (t < t0 + 0.3 || t > t1) continue;
        tot++;
        const d = plusProche(t);
        x += Math.exp(-(d * d) / (2 * 0.12 * 0.12));
        if (d < 0.25) m++;
      }
      if (x > noteFin + 1e-9) { noteFin = x; bFin = b; calees = m; candidates = tot; }
    }
    // Combien de répliques tombent dans le son analysé, une fois recalées
    const dedans = repliques.filter((r) => a * r.debut + bFin >= t0 && a * r.fin + bFin <= t1).length;
    if (dedans < 4) return refus('peu de répliques dans le son', { dedans });
    // Le vrai calage fait tomber presque tous les débuts de réplique sur une prise de parole ; un faux, la moitié au plus
    if (candidates < 4 || calees < Math.max(4, Math.ceil(candidates * partCalee))) return refus('débuts mal calés', { calees, candidates, b: bFin, ...meilleur });
    return { ok: true, echelle: a, decalage: Math.round(bFin * 100) / 100, confiance: +meilleur.z.toFixed(1), correlation: +meilleur.r.toFixed(2), duree: +((n / 100).toFixed(1)), repliques: dedans, calees, candidates };
  };
})(globalThis);
