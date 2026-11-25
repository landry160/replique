// Lecture en continu du son WebM (celui de YouTube) : le lecteur donne le flux par morceaux coupés n'importe où ;
// on y retrouve la piste son (Opus, Vorbis, AAC), et chaque paquet avec son heure exacte dans la vidéo.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};

  const ID = {
    EBML: 0x1A45DFA3, SEGMENT: 0x18538067, CLUSTER: 0x1F43B675, TIMECODE: 0xE7, SIMPLEBLOCK: 0xA3, BLOCKGROUP: 0xA0,
    BLOCK: 0xA1, TRACKS: 0x1654AE6B, INFO: 0x1549A966, TIMECODESCALE: 0x2AD7B1, TRACKENTRY: 0xAE, TRACKNUMBER: 0xD7,
    TRACKTYPE: 0x83, CODECID: 0x86, CODECPRIVATE: 0x63A2, AUDIO: 0xE1, SAMPLINGFREQ: 0xB5, CHANNELS: 0x9F, CONTENTENCODINGS: 0x6D80,
  };
  const TRANSPARENTS = new Set([ID.SEGMENT, ID.CLUSTER, ID.BLOCKGROUP]);   // on entre dedans sans attendre leur fin
  const ENTIERS = new Set([ID.TRACKS, ID.INFO, ID.TIMECODE, ID.SIMPLEBLOCK, ID.BLOCK]);   // il faut tout l'élément
  const SIGNATURE_CLUSTER = [0x1F, 0x43, 0xB6, 0x75];

  // Identifiant EBML (marqueur gardé) : 1 à 4 octets
  function lireId(u8, p) {
    if (p >= u8.length) return null;
    const b = u8[p];
    const l = b & 0x80 ? 1 : b & 0x40 ? 2 : b & 0x20 ? 3 : b & 0x10 ? 4 : 0;
    if (!l) return { erreur: true };
    if (p + l > u8.length) return null;
    let v = 0;
    for (let i = 0; i < l; i++) v = v * 256 + u8[p + i];
    return { v, l };
  }
  // Taille EBML (marqueur retiré) : 1 à 8 octets ; -1 = taille inconnue
  function lireTaille(u8, p) {
    if (p >= u8.length) return null;
    const b = u8[p];
    let l = 1, m = 0x80;
    while (l <= 8 && !(b & m)) { l++; m >>= 1; }
    if (l > 8) return { erreur: true };
    if (p + l > u8.length) return null;
    let v = b & (m - 1), plein = v === m - 1;
    for (let i = 1; i < l; i++) { v = v * 256 + u8[p + i]; if (u8[p + i] !== 0xff) plein = false; }
    return { v: plein ? -1 : v, l };
  }
  const entier = (u8) => { let v = 0; for (let i = 0; i < u8.length; i++) v = v * 256 + u8[i]; return v; };
  function flottant(u8) {
    const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    return u8.length === 4 ? d.getFloat32(0) : u8.length === 8 ? d.getFloat64(0) : 0;
  }
  function* enfants(u8) {
    let p = 0;
    while (p < u8.length) {
      const id = lireId(u8, p); if (!id || id.erreur) return;
      const t = lireTaille(u8, p + id.l); if (!t || t.erreur) return;
      const debut = p + id.l + t.l, fin = t.v < 0 ? u8.length : Math.min(u8.length, debut + t.v);
      yield { id: id.v, corps: u8.subarray(debut, fin) };
      p = fin;
    }
  }

  // Durée d'un paquet Opus (octet TOC), en secondes
  function dureeOpus(paquet) {
    if (!paquet || !paquet.length) return 0;
    const toc = paquet[0], config = toc >> 3, c = toc & 3;
    let trame;
    if (config < 12) trame = [0.01, 0.02, 0.04, 0.06][config & 3];
    else if (config < 16) trame = [0.01, 0.02][config & 1];
    else trame = [0.0025, 0.005, 0.01, 0.02][config & 3];
    const n = c === 0 ? 1 : c === 3 ? (paquet[1] || 0) & 0x3f : 2;
    return trame * n;
  }

  STP.WebmSon = class {
    constructor() {
      this.info = null; this.echelle = 1e6; this.reinitialiser();
    }
    // Le lecteur a coupé le flux (saut, changement de qualité) : on repart à la frontière suivante
    reinitialiser() { this.reste = new Uint8Array(0); this.aSauter = 0; this.tempsCluster = null; this.synchro = true; }
    // Des morceaux ont manqué : retrouver le prochain « Cluster » avant de lire
    resynchroniser() { this.reste = new Uint8Array(0); this.aSauter = 0; this.tempsCluster = null; this.synchro = false; }

    pousser(morceau, decalage = 0) {
      const res = [];
      let buf;
      if (this.reste.length) { buf = new Uint8Array(this.reste.length + morceau.length); buf.set(this.reste); buf.set(morceau, this.reste.length); }
      else buf = morceau;
      let p = 0;
      if (this.aSauter) { const n = Math.min(this.aSauter, buf.length); p = n; this.aSauter -= n; }
      while (p < buf.length) {
        if (!this.synchro) {
          const i = this.chercherCluster(buf, p);
          if (i < 0) { p = Math.max(p, buf.length - 3); break; }
          p = i; this.synchro = true; this.tempsCluster = null;
        }
        const id = lireId(buf, p);
        if (!id) break;
        const t = id.erreur ? null : lireTaille(buf, p + id.l);
        if (id.erreur || (t && t.erreur)) { this.synchro = false; p++; continue; }
        if (!t) break;
        const debut = p + id.l + t.l;
        if (id.v === ID.EBML) {                               // nouvel en-tête : le flux recommence
          this.tempsCluster = null;
          if (t.v < 0) { p = debut; continue; }
          if (debut + t.v > buf.length) break;
          p = debut + t.v; continue;
        }
        if (TRANSPARENTS.has(id.v)) { if (id.v === ID.CLUSTER) this.tempsCluster = null; p = debut; continue; }
        if (ENTIERS.has(id.v)) {
          if (t.v < 0 || t.v > 16e6) { this.synchro = false; p++; continue; }
          if (debut + t.v > buf.length) break;                  // la suite arrivera avec le prochain morceau
          const corps = buf.subarray(debut, debut + t.v);
          if (id.v === ID.TRACKS) this.lireTracks(corps);
          else if (id.v === ID.INFO) this.lireInfo(corps);
          else if (id.v === ID.TIMECODE) this.tempsCluster = entier(corps);
          else if (this.info && this.tempsCluster !== null) this.lireBloc(corps, decalage, res);
          p = debut + t.v; continue;
        }
        if (t.v < 0) { p = debut; continue; }                  // autre élément de taille inconnue : on entre dedans
        if (t.v > 64e6) { this.synchro = false; p++; continue; }
        const fin = debut + t.v;                                // élément sans intérêt (index, étiquettes, vide…) : sauté
        if (fin > buf.length) { this.aSauter = fin - buf.length; p = buf.length; break; }
        p = fin;
      }
      this.reste = p < buf.length ? buf.slice(p) : new Uint8Array(0);
      if (this.reste.length > 16e6) this.resynchroniser();
      return res;
    }

    chercherCluster(buf, depuis) {
      for (let i = depuis; i + 4 <= buf.length; i++) {
        if (buf[i] === SIGNATURE_CLUSTER[0] && buf[i + 1] === SIGNATURE_CLUSTER[1] && buf[i + 2] === SIGNATURE_CLUSTER[2] && buf[i + 3] === SIGNATURE_CLUSTER[3]) return i;
      }
      return -1;
    }

    lireInfo(corps) {
      for (const e of enfants(corps)) if (e.id === ID.TIMECODESCALE) this.echelle = entier(e.corps) || 1e6;
    }

    lireTracks(corps) {
      for (const piste of enfants(corps)) {
        if (piste.id !== ID.TRACKENTRY) continue;
        const d = { numero: 0, type: 0, codecId: '', prive: null, frequence: 48000, canaux: 2, chiffre: false };
        for (const e of enfants(piste.corps)) {
          if (e.id === ID.TRACKNUMBER) d.numero = entier(e.corps);
          else if (e.id === ID.TRACKTYPE) d.type = entier(e.corps);
          else if (e.id === ID.CODECID) d.codecId = String.fromCharCode(...e.corps);
          else if (e.id === ID.CODECPRIVATE) d.prive = e.corps.slice();
          else if (e.id === ID.CONTENTENCODINGS) {
            // ContentEncryption (0x5035) = protection anti-copie ; sinon une compression qu'on ne sait pas lire
            const c = e.corps; let chiffre = false;
            for (let i = 0; i + 1 < c.length; i++) if (c[i] === 0x50 && c[i + 1] === 0x35) { chiffre = true; break; }
            if (chiffre) d.chiffre = true; else d.compresse = true;
          }
          else if (e.id === ID.AUDIO) {
            for (const a of enfants(e.corps)) {
              if (a.id === ID.SAMPLINGFREQ) d.frequence = Math.round(flottant(a.corps)) || 48000;
              else if (a.id === ID.CHANNELS) d.canaux = entier(a.corps) || 2;
            }
          }
        }
        if (d.type !== 2) continue;
        const codec = d.compresse ? null : ({ A_OPUS: 'opus', A_VORBIS: 'vorbis', 'A_MPEG/L3': 'mp3' }[d.codecId] || (d.codecId.startsWith('A_AAC') ? 'mp4a.40.2' : null));
        this.info = { piste: d.numero, codec, frequence: codec === 'opus' ? 48000 : d.frequence, canaux: d.canaux, description: d.prive, chiffre: d.chiffre };
        return;
      }
    }

    lireBloc(corps, decalage, res) {
      const n = lireTaille(corps, 0);
      if (!n || n.erreur || n.v !== this.info.piste) return;
      let q = n.l;
      const relatif = ((corps[q] << 8) | corps[q + 1]) << 16 >> 16;
      q += 2;
      const lacage = (corps[q++] >> 1) & 3;
      const t0 = (this.tempsCluster + relatif) * this.echelle / 1e9 + decalage;
      let trames = [];
      if (lacage === 0) trames = [corps.subarray(q)];
      else {
        const nb = corps[q++] + 1, tailles = [];
        if (lacage === 2) {                                       // tailles égales
          const tl = Math.floor((corps.length - q) / nb);
          for (let i = 0; i < nb; i++) tailles.push(tl);
        } else if (lacage === 1) {                                // à la Xiph
          for (let i = 0; i < nb - 1; i++) { let s = 0, b; do { b = corps[q++]; s += b; } while (b === 255 && q < corps.length); tailles.push(s); }
        } else {                                                  // EBML
          const premier = lireTaille(corps, q); if (!premier || premier.erreur) return;
          tailles.push(premier.v); q += premier.l;
          for (let i = 1; i < nb - 1; i++) {
            const dt = lireTaille(corps, q); if (!dt || dt.erreur) return;
            const biais = Math.pow(2, 7 * dt.l - 1) - 1;
            tailles.push(tailles[i - 1] + (dt.v - biais)); q += dt.l;
          }
        }
        if (lacage !== 2) tailles.push(corps.length - q - tailles.reduce((a, b) => a + b, 0));
        for (const tl of tailles) { if (tl < 0 || q + tl > corps.length) return; trames.push(corps.subarray(q, q + tl)); q += tl; }
      }
      let t = t0;
      for (const d of trames) {
        const duree = this.info.codec === 'opus' ? dureeOpus(d) : 0;
        res.push({ donnees: d, temps: t, duree });
        t += duree;
      }
    }
  };

  // Le premier octet d'un tampon est-il un en-tête WebM ?
  STP.estEnteteWebm = (u8) => u8.length >= 4 && u8[0] === 0x1A && u8[1] === 0x45 && u8[2] === 0xDF && u8[3] === 0xA3;
})(globalThis);
