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
