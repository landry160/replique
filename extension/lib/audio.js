// Son de la pré-écoute : décodage (WebCodecs), passage à 16 kHz mono, ligne de temps, détection de voix et WAV.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};
  const F = STP.FREQ = 16000;

  // Décodeur WebCodecs : échantillons encodés → blocs mono (Float32) avec leur heure
  STP.Decodeur = class {
    constructor(info, surPcm, surErreur) {
      this.info = info; this.surPcm = surPcm; this.surErreur = surErreur; this.ok = false; this.raison = null;
      this.config = { codec: info.codec, sampleRate: info.frequence, numberOfChannels: info.canaux };
      if (info.description) this.config.description = info.description;
    }
    async preparer() {
      if (typeof AudioDecoder === 'undefined') { this.raison = 'webcodecs'; return false; }
      try {
        const s = await AudioDecoder.isConfigSupported(this.config);
        if (!s.supported) { this.raison = 'codec'; return false; }
        this.d = new AudioDecoder({ output: (ad) => this.sortie(ad), error: (e) => { this.ok = false; if (this.surErreur) this.surErreur(e); } });
        this.d.configure(this.config);
        this.ok = true;
        return true;
      } catch (e) { this.raison = 'codec'; return false; }
    }
    decoder(echantillons) {
      if (!this.ok) return;
      for (const e of echantillons) {
        // Saut dans le temps (on a avancé dans la vidéo, Réplique allumée en cours de route, rupture du flux) : le
        // décodeur de Chrome date sa sortie à la suite de la précédente, sans voir le saut (mesuré le 30 nov. : son de
        // 44 s rangé à 8 s, donc « dans le passé », jamais transcrit). Un décodeur neuf repart de la bonne heure ;
        // l'ancien finit sa propre suite.
        if (this.suivant !== undefined && Math.abs(e.temps - this.suivant) > 0.05) this.nouvelleSuite();
        try {
          this.d.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(e.temps * 1e6), duration: Math.max(1, Math.round(e.duree * 1e6)), data: e.donnees }));
        } catch (err) { this.ok = false; if (this.surErreur) this.surErreur(err); return; }
        this.suivant = e.temps + e.duree;
      }
    }
    nouvelleSuite() {
      const ancien = this.d;
      try { ancien.flush().then(() => ancien.close(), () => {}); } catch (e) { /* déjà fermé */ }
      this.d = new AudioDecoder({ output: (ad) => this.sortie(ad), error: (e) => { this.ok = false; if (this.surErreur) this.surErreur(e); } });
      this.d.configure(this.config);
      this.suites = (this.suites || 1) + 1;
    }
    sortie(ad) {
      try {
        const n = ad.numberOfFrames, canaux = ad.numberOfChannels, mono = new Float32Array(n), tmp = new Float32Array(n);
        for (let c = 0; c < canaux; c++) {
          ad.copyTo(tmp, { planeIndex: c, format: 'f32-planar' });
          for (let i = 0; i < n; i++) mono[i] += tmp[i];
        }
        if (canaux > 1) for (let i = 0; i < n; i++) mono[i] /= canaux;
        this.surPcm(ad.timestamp / 1e6, ad.sampleRate, mono);
      } finally { ad.close(); }
    }
    fermer() { try { if (this.d && this.d.state !== 'closed') this.d.close(); } catch (e) { /* déjà fermé */ } this.ok = false; }
  };

  // Un bloc à n'importe quelle fréquence → échantillons à 16 kHz posés sur la grille globale k / 16000.
  // Chaque bloc est traité seul : pas de dérive, même quand les blocs arrivent dans le désordre.
  STP.versGrille = function (t0, sr, mono) {
    const n = mono.length, t1 = t0 + n / sr;
    const k0 = Math.ceil(t0 * F - 1e-6), k1 = Math.ceil(t1 * F - 1e-6);
    if (k1 <= k0) return null;
    const out = new Float32Array(k1 - k0), demi = sr / F / 2;
    for (let k = k0; k < k1; k++) {
      const centre = (k / F - t0) * sr;
      const a = Math.max(0, Math.floor(centre - demi)), b = Math.min(n - 1, Math.ceil(centre + demi));
      let s = 0;
      for (let i = a; i <= b; i++) s += mono[i];
      out[k - k0] = b >= a ? s / (b - a + 1) : 0;
    }
    return { k0, data: out };
  };

  // Ligne de temps du son déjà chargé : des « suites » d'échantillons contigus à 16 kHz.
  STP.LigneSon = class {
    constructor() { this.suites = []; }
    inserer(bloc) {
      let { k0, data } = bloc, k1 = k0 + data.length;
      for (const s of this.suites) {
        if (k0 >= s.k0 && k1 <= s.k1) return;                                         // déjà là
        if (k0 >= s.k0 && k0 < s.k1 && k1 > s.k1) { data = data.subarray(s.k1 - k0); k0 = s.k1; }
        else if (k0 < s.k0 && k1 > s.k0 && k1 <= s.k1) { data = data.subarray(0, s.k0 - k0); k1 = s.k0; }
      }
      if (k1 <= k0) return;
      let s = this.suites.find((x) => Math.abs(x.k1 - k0) <= 2);
      if (s) {
        if (k0 > s.k1) s.parts.push({ k0: s.k1, data: new Float32Array(k0 - s.k1) });
        else if (k0 < s.k1) { data = data.subarray(s.k1 - k0); k0 = s.k1; }
        if (data.length) { s.parts.push({ k0, data }); s.k1 = k0 + data.length; }
        s.maj = Date.now();
      } else {
        this.suites.push({ k0, k1, parts: [{ k0, data }], maj: Date.now() });
        this.suites.sort((a, b) => a.k0 - b.k0);
      }
      this.fusionner();
    }
    fusionner() {
      for (let i = 0; i + 1 < this.suites.length; i++) {
        const a = this.suites[i], b = this.suites[i + 1];
        if (b.k0 - a.k1 > 2) continue;
        if (b.k0 > a.k1) a.parts.push({ k0: a.k1, data: new Float32Array(b.k0 - a.k1) });
        for (const p of b.parts) {
          if (p.k0 + p.data.length <= a.k1) continue;
          if (p.k0 < a.k1) a.parts.push({ k0: a.k1, data: p.data.subarray(a.k1 - p.k0) });
          else a.parts.push(p);
        }
        a.k1 = Math.max(a.k1, b.k1);
        a.maj = Math.max(a.maj, b.maj);
        this.suites.splice(i + 1, 1);
        i--;
      }
    }
    extraire(s, a, b) {
      const out = new Float32Array(Math.max(0, b - a));
      for (const p of s.parts) {
        const pa = p.k0, pb = p.k0 + p.data.length, x = Math.max(a, pa), y = Math.min(b, pb);
        if (y > x) out.set(p.data.subarray(x - pa, y - pa), x - a);
      }
      return out;
    }
    // Oublie le son déjà traité (garde la mémoire basse)
    oublierAvant(k) {
      for (const s of this.suites) s.parts = s.parts.filter((p) => p.k0 + p.data.length > k);
      this.suites = this.suites.filter((s) => s.parts.length);
      for (const s of this.suites) s.k0 = Math.max(s.k0, s.parts[0].k0);
    }
  };

  // Intervalles [a, b) déjà pris en charge (en échantillons à 16 kHz)
  STP.Intervalles = class {
    constructor() { this.liste = []; }
    ajouter(a, b) {
      if (b <= a) return;
      const l = this.liste;
      l.push([a, b]);
      l.sort((x, y) => x[0] - y[0]);
      const r = [];
      for (const [x, y] of l) { if (r.length && x <= r[r.length - 1][1]) r[r.length - 1][1] = Math.max(r[r.length - 1][1], y); else r.push([x, y]); }
      this.liste = r;
    }
    retirer(a, b) {
      const r = [];
      for (const [x, y] of this.liste) {
        if (y <= a || x >= b) { r.push([x, y]); continue; }
        if (x < a) r.push([x, a]);
        if (y > b) r.push([b, y]);
      }
      this.liste = r;
    }
    // premier point non couvert à partir de x
    trou(x) { for (const [a, b] of this.liste) { if (b <= x) continue; if (a <= x) x = b; else break; } return x; }
    // prochain début d'intervalle après x (ou Infinity)
    suivant(x) { for (const [a] of this.liste) if (a > x) return a; return Infinity; }
    contenant(x) { for (const [a, b] of this.liste) if (a <= x && x < b) return [a, b]; return null; }
  };

  // Énergie en dB de trames de 20 ms
  STP.energies = function (pcm) {
    const t = Math.round(F * 0.02), n = Math.floor(pcm.length / t), e = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = i * t; j < (i + 1) * t; j++) s += pcm[j] * pcm[j];
      e[i] = 10 * Math.log10(s / t + 1e-12);
    }
    return e;
  };

  // Y a-t-il de la voix ? (même règle que Verbe : au moins 8 trames de 20 ms au-dessus de -46 dB)
  STP.voixPresente = function (pcm) {
    let n = 0;
    for (const db of STP.energies(pcm)) if (db > -46 && ++n >= 8) return true;
    return false;
  };

  // Une voix, ou une musique ? (Scheirer et Slaney, 1997) Sur des trames de 20 ms, une voix laisse des creux entre ses
  // syllabes et ses mots (trames sous la moitié de l'énergie moyenne) ; une musique tenue, presque aucun. Mesuré le
  // 30 nov. : de 27 à 65 % de creux sur nos répliques, 0 % sur une mélodie. Indices dans pcm ; null si trop court.
  STP.partCreux = function (pcm, a, b) {
    const t = Math.round(F * 0.02), e = [];
    for (let i = Math.max(0, a); i + t <= Math.min(pcm.length, b); i += t) {
      let s = 0;
      for (let j = i; j < i + t; j++) s += pcm[j] * pcm[j];
      e.push(s / t);
    }
    if (e.length < 10) return null;
    const m = e.reduce((x, y) => x + y, 0) / e.length;
    return e.filter((x) => x < 0.5 * m).length / e.length;
  };

  // Les syllabes dans la bande de la voix (300 à 3 000 Hz, deux fois filtrée : la basse, la batterie et les aigus d'une
  // musique comptent peu) : part des trames de 20 ms à plus de 8 dB sous le maximum de leur voisinage (± 200 ms), dans
  // un passage sonore. Une voix, même sur une musique de fond, plonge entre ses syllabes ; une musique tenue, non.
  // Mesuré le 1er déc. : 0 sur les musiques tenues et la batterie seule, 0,07 à 0,30 sur des répliques sous une musique
  // jusqu'à 5 dB sous la voix. Indices dans pcm ; null si trop court.
  STP.creuxVoix = function (pcm, a, b) {
    a = Math.max(0, a); b = Math.min(pcm.length, b);
    const t = Math.round(F * 0.02);
    if (b - a < 10 * t) return null;
    const dt = 1 / F, rcH = 1 / (2 * Math.PI * 300), rcB = 1 / (2 * Math.PI * 3000), aH = rcH / (rcH + dt), aB = dt / (rcB + dt);
    const d0 = Math.max(0, a - Math.round(0.05 * F));   // 50 ms d'élan pour les filtres
    let y = pcm.subarray(d0, b);
    for (let k = 0; k < 2; k++) {
      const z = new Float32Array(y.length);
      let xp = y.length ? y[0] : 0, yH = 0, yB = 0;
      for (let i = 0; i < y.length; i++) { yH = aH * (yH + y[i] - xp); xp = y[i]; yB += aB * (yH - yB); z[i] = yB; }
      y = z;
    }
    const e = [];
    for (let i = a - d0; i + t <= y.length; i += t) {
      let s = 0;
      for (let j = i; j < i + t; j++) s += y[j] * y[j];
      e.push(10 * Math.log10(s / t + 1e-12));
    }
    let creux = 0;
    for (let i = 0; i < e.length; i++) {
      let m = -Infinity;
      for (let j = Math.max(0, i - 10); j <= Math.min(e.length - 1, i + 10); j++) if (e[j] > m) m = e[j];
      if (m > -52 && e[i] < m - 8) creux++;
    }
    return creux / e.length;
  };

  // Clairement pas une voix : presque aucun creux, ni sur tout le son, ni dans la bande de la voix. Les deux mesures
  // doivent le dire : chacune seule se trompe (mesuré le 1er déc.) — l'écho d'une pièce et une musique de fond
  // remplissent les creux d'une voix sur tout le son ; une voix très réverbérée sous une musique forte n'en laisse plus
  // dans sa bande. Trop court pour juger : on ne dit pas « pas une voix ».
  // Jugé par tranches de 1,5 s (pas de 0,5 s) : il suffit d'une tranche avec une voix. Sur tout le passage d'un coup,
  // une phrase de 2 s suivie de 4 s de musique était diluée et passait pour de la musique (vu le 1er déc.).
  // Une tranche n'est jugée que sur son SON : les silences du début et de la fin sont retirés (une musique qui s'arrête
  // laisse un grand creux, qui n'est pas celui d'une syllabe), et il en faut au moins 1 s. Réponse : true (pas une voix),
  // false (une voix), null (pas assez de son pour juger).
  const tranche = (pcm, a, b, minimum) => {
    const t = Math.round(F * 0.02);
    let premier = -1, dernier = -1;
    for (let i = a, k = 0; i + t <= b; i += t, k++) {
      let s = 0;
      for (let j = i; j < i + t; j++) s += pcm[j] * pcm[j];
      if (10 * Math.log10(s / t + 1e-12) > -46) { if (premier < 0) premier = k; dernier = k; }
    }
    if (premier < 0) return null;
    const a2 = a + premier * t, b2 = a + (dernier + 1) * t;
    if (b2 - a2 < minimum) return null;
    const p = STP.partCreux(pcm, a2, b2);
    if (p === null) return null;
    if (p >= 0.12) return false;
    const v = STP.creuxVoix(pcm, a2, b2);
    return v === null ? null : v < 0.04;
  };
  STP.pasUneVoix = function (pcm, a, b) {
    a = Math.max(0, Math.round(a)); b = Math.min(pcm.length, Math.round(b));
    const L = Math.round(1.5 * F), pas = Math.round(0.5 * F);
    if (b - a > L) {
      let musique = false;
      for (let x = a; ; x += pas) {
        const y = Math.min(b, x + L), r = tranche(pcm, y - L, y, F);
        if (r === false) return false;
        if (r === true) musique = true;
        if (y >= b) break;
      }
      if (musique) return true;
    }
    // Court, ou aucune tranche avec assez de son : le passage entier ; trop peu de son pour juger, ce n'est pas « pas
    // une voix » (les heures de Whisper peuvent tomber un peu à côté d'un mot bref)
    return tranche(pcm, a, b, 0) === true;
  };

  // Les répliques de Whisper confrontées au son de l'extrait (vu le 30 nov. : « une phrase jamais dite, c'était juste
  // de la musique » ; Whisper invente des phrases sur la musique, parfois très sûr de lui). Demande du 1er déc. : « les
  // paroles doivent toujours primer sur la musique » (des répliques dites sur une musique de fond étaient écartées, et
  // « Musique » s'affichait à leur place). Une réplique n'est donc écartée que si le son n'est clairement pas une voix
  // (STP.pasUneVoix) ; au moindre doute, elle est gardée. Les réponses très peu sûres de Whisper sont déjà écartées
  // (STP.repliquesDepuisWhisper).
  // Les plages sonores de 2,5 s et plus, sans réplique gardée et sans syllabe, deviennent « musique ».
  STP.trierVoixMusique = function (reps, pcm, debutExtrait) {
    const idx = (t) => Math.round((t - debutExtrait) * F);
    const repliques = [];
    let ecartees = 0;
    for (const c of reps) {
      if (STP.pasUneVoix(pcm, idx(c.debut), idx(c.fin))) ecartees++;
      else repliques.push(c);
    }
    // Trames sonores (au-dessus de -46 dB) que ne couvre aucune réplique gardée (à 0,2 s près)
    const e = STP.energies(pcm), pas = 0.02, musiques = [];
    const couvert = (t) => repliques.some((c) => t >= c.debut - 0.2 && t <= c.fin + 0.2);
    let debut = -1, dernier = -1;
    const clore = () => {
      if (debut >= 0 && (dernier - debut + 1) * pas >= 2.5) {
        const a = debutExtrait + debut * pas, b = debutExtrait + (dernier + 1) * pas;
        // Presque sans creux, et aucune syllabe dans la bande de la voix : une voix que Whisper n'a pas transcrite
        // n'est pas annoncée « Musique » (rien ne s'affiche plutôt qu'une étiquette fausse)
        if (STP.pasUneVoix(pcm, idx(a), idx(b))) musiques.push({ debut: +a.toFixed(3), fin: +b.toFixed(3), texte: '', musique: true });
      }
      debut = -1;
    };
    for (let i = 0; i < e.length; i++) {
      const sonore = e[i] > -46 && !couvert(debutExtrait + i * pas);
      if (sonore) { if (debut < 0) debut = i; dernier = i; }
      else if (debut >= 0 && i - dernier > 10) clore();   // un trou de plus de 0,2 s ferme la plage
    }
    clore();
    return { repliques, musiques, ecartees };
  };

  // Moment le plus calme entre a et b (indices dans pcm) pour couper sans trancher un mot
  STP.pointCalme = function (pcm, a, b) {
    const t = Math.round(F * 0.02);
    let meilleur = b, min = Infinity;
    for (let i = Math.max(0, a); i + t <= Math.min(pcm.length, b); i += t) {
      let s = 0;
      for (let j = i; j < i + t; j++) s += pcm[j] * pcm[j];
      if (s <= min) { min = s; meilleur = i + (t >> 1); }
    }
    return meilleur;
  };

  // WAV 16 bits mono 16 kHz
  STP.wav16 = function (pcm) {
    const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
    const ecr = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
    ecr(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); ecr(8, 'WAVE');
    ecr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, F, true); v.setUint32(28, F * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ecr(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), true);
    return new Uint8Array(b);
  };
})(globalThis);
