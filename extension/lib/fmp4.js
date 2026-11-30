// Lecture des segments MP4 fragmentés (ceux que les lecteurs de streaming donnent au navigateur) :
// on y retrouve la piste son, son codec et chaque échantillon avec son heure exacte dans la vidéo.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};

  const u32 = (u8, p) => ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
  const i32 = (u8, p) => (u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3];
  const u16 = (u8, p) => (u8[p] << 8) | u8[p + 1];
  const u64 = (u8, p) => u32(u8, p) * 4294967296 + u32(u8, p + 4);
  const u24 = (u8, p) => (u8[p] << 16) | (u8[p + 1] << 8) | u8[p + 2];
  const fourcc = (u8, p) => String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);

  function* boites(u8, debut, fin) {
    let p = debut;
    while (p + 8 <= fin) {
      let taille = u32(u8, p), entete = 8;
      const type = fourcc(u8, p + 4);
      if (taille === 1) { if (p + 16 > fin) return; taille = u64(u8, p + 8); entete = 16; }
      else if (taille === 0) taille = fin - p;
      if (taille < entete) return;
      const bout = p + taille;
      yield { type, debut: p, contenu: p + entete, fin: Math.min(bout, fin), complete: bout <= fin };
      if (bout > fin) return;
      p = bout;
    }
  }
  const enfant = (u8, b, type) => { for (const c of boites(u8, b.contenu, b.fin)) if (c.type === type) return c; return null; };
  const enfants = (u8, b, type) => { const r = []; for (const c of boites(u8, b.contenu, b.fin)) if (c.type === type) r.push(c); return r; };

  function tailleDescripteur(u8, p) {
    let n = 0, k = 0, b;
    do { b = u8[p + k]; n = (n << 7) | (b & 0x7f); k++; } while ((b & 0x80) && k < 4);
    return [n, k];
  }

  // esds → objectTypeIndication et AudioSpecificConfig (AAC)
  function lireEsds(u8, p, fin) {
    if (u8[p] !== 0x03) return null;
    let [t, k] = tailleDescripteur(u8, p + 1);
    p += 1 + k + 2;
    const drapeaux = u8[p++];
    if (drapeaux & 0x80) p += 2;
    if (drapeaux & 0x40) p += 1 + u8[p];
    if (drapeaux & 0x20) p += 2;
    if (u8[p] !== 0x04) return null;
    [t, k] = tailleDescripteur(u8, p + 1);
    p += 1 + k;
    const oti = u8[p];
    p += 13;
    let config = null;
    if (p < fin && u8[p] === 0x05) { [t, k] = tailleDescripteur(u8, p + 1); p += 1 + k; config = u8.slice(p, p + t); }
    return { oti, config };
  }

  const FREQUENCES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  function lireAsc(cfg) {
    let pos = 0;
    const bits = (n) => { let v = 0; for (let i = 0; i < n; i++) { v = (v << 1) | (((cfg[pos >> 3] || 0) >> (7 - (pos & 7))) & 1); pos++; } return v; };
    let aot = bits(5);
    if (aot === 31) aot = 32 + bits(6);
    const fi = bits(4);
    const frequence = fi === 15 ? bits(24) : FREQUENCES[fi];
    const canaux = bits(4);
    return { aot, frequence, canaux };
  }

  // Segment d'initialisation (ftyp + moov) → description de la piste son, ou null.
  function lireInit(u8) {
    let moov = null;
    for (const b of boites(u8, 0, u8.length)) if (b.type === 'moov') { moov = b; break; }
    if (!moov || !moov.complete) return null;
    const defauts = new Map();
    const mvex = enfant(u8, moov, 'mvex');
    if (mvex) for (const t of enfants(u8, mvex, 'trex')) { const p = t.contenu + 4; defauts.set(u32(u8, p), { duree: u32(u8, p + 8), taille: u32(u8, p + 12) }); }
    for (const trak of enfants(u8, moov, 'trak')) {
      const tkhd = enfant(u8, trak, 'tkhd'), mdia = enfant(u8, trak, 'mdia');
      if (!tkhd || !mdia) continue;
      const hdlr = enfant(u8, mdia, 'hdlr'), mdhd = enfant(u8, mdia, 'mdhd');
      if (!hdlr || !mdhd || fourcc(u8, hdlr.contenu + 8) !== 'soun') continue;
      const piste = u32(u8, tkhd.contenu + (u8[tkhd.contenu] === 1 ? 20 : 12));
      const echelle = u32(u8, mdhd.contenu + (u8[mdhd.contenu] === 1 ? 20 : 12));
      const minf = enfant(u8, mdia, 'minf'), stbl = minf && enfant(u8, minf, 'stbl'), stsd = stbl && enfant(u8, stbl, 'stsd');
      if (!stsd) continue;
      let entree = null;
      for (const e of boites(u8, stsd.contenu + 8, stsd.fin)) { entree = e; break; }
      if (!entree) continue;
      const info = { piste, echelle, type: entree.type, chiffre: false, codec: null, canaux: 2, frequence: 48000, description: null, defauts: defauts.get(piste) || { duree: 0, taille: 0 }, prochainTemps: 0 };
      if (entree.type === 'enca') { info.chiffre = true; return info; }
      const p = entree.contenu;
      const versionSon = u16(u8, p + 8);
      info.canaux = u16(u8, p + 16) || 2;
      info.frequence = (u32(u8, p + 24) >>> 16) || 48000;
      let debutEnfants = p + 28;
      if (versionSon === 1) debutEnfants += 16; else if (versionSon === 2) debutEnfants += 36;
      const sous = (type) => { for (const c of boites(u8, debutEnfants, entree.fin)) if (c.type === type) return c; return null; };
      if (entree.type === 'mp4a') {
        const esds = sous('esds');
        const d = esds && lireEsds(u8, esds.contenu + 4, esds.fin);
        if (d && d.config && (d.oti === 0x40 || d.oti === 0x66 || d.oti === 0x67 || d.oti === 0x68)) {
          const asc = lireAsc(d.config);
          info.codec = 'mp4a.40.' + (d.oti === 0x40 ? asc.aot : 2);
          info.description = d.config;
          if (asc.frequence) info.frequence = asc.frequence;
          if (asc.canaux) info.canaux = asc.canaux;
        } else if (d && (d.oti === 0x6b || d.oti === 0x69)) info.codec = 'mp3';
      } else if (entree.type === 'Opus') {
        info.codec = 'opus';
        info.frequence = 48000;
        const dops = sous('dOps');
        if (dops) {
          const q = dops.contenu, canaux = u8[q + 1], preSkip = u16(u8, q + 2), freqEntree = u32(u8, q + 4), gain = (u16(u8, q + 8) << 16) >> 16, famille = u8[q + 10];
          info.canaux = canaux || 2;
          if (famille === 0) {
            // En-tête « OpusHead » (format Ogg, petit-boutiste) attendu par WebCodecs
            const h = new Uint8Array(19);
            h.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64, 1, canaux, preSkip & 255, preSkip >> 8,
              freqEntree & 255, (freqEntree >> 8) & 255, (freqEntree >> 16) & 255, (freqEntree >>> 24) & 255, gain & 255, (gain >> 8) & 255, 0]);
            info.description = h;
          }
        }
      }
      return info;
    }
    return null;
  }

  // Segment média (moof + mdat) → échantillons de la piste son, avec leur heure dans la vidéo.
  function lireFragment(u8, info, decalage) {
    const res = [];
    const liste = [...boites(u8, 0, u8.length)];
    for (let i = 0; i < liste.length; i++) {
      const moof = liste[i];
      if (moof.type !== 'moof' || !moof.complete) continue;
      const mdat = liste.slice(i + 1).find((b) => b.type === 'mdat' || b.type === 'moof');
      const debutMdat = mdat && mdat.type === 'mdat' ? mdat.contenu : null;
      for (const traf of enfants(u8, moof, 'traf')) {
        const tfhd = enfant(u8, traf, 'tfhd');
        if (!tfhd) continue;
        const fl = u24(u8, tfhd.contenu + 1);
        let q = tfhd.contenu + 4;
        if (u32(u8, q) !== info.piste) continue;
        q += 4;
        let base = moof.debut, baseAbsolue = false;
        if (fl & 0x1) { base = u64(u8, q); q += 8; baseAbsolue = true; }
        if (fl & 0x2) q += 4;
        let dureeDefaut = info.defauts.duree, tailleDefaut = info.defauts.taille;
        if (fl & 0x8) { dureeDefaut = u32(u8, q); q += 4; }
        if (fl & 0x10) { tailleDefaut = u32(u8, q); q += 4; }
        const tfdt = enfant(u8, traf, 'tfdt');
        let temps = tfdt ? (u8[tfdt.contenu] === 1 ? u64(u8, tfdt.contenu + 4) : u32(u8, tfdt.contenu + 4)) : info.prochainTemps;
        let position = null;
        for (const trun of enfants(u8, traf, 'trun')) {
          const tf = u24(u8, trun.contenu + 1);
          let r = trun.contenu + 4;
          const n = u32(u8, r); r += 4;
          if (tf & 0x1) { position = base + i32(u8, r); r += 4; }
          if (tf & 0x4) r += 4;
          // Décalage absolu (fichier découpé par plages) ou absent : les données suivent le moof dans le mdat
          if (position === null || ((baseAbsolue || position >= u8.length) && debutMdat !== null && (position < debutMdat || position >= u8.length))) {
            position = position !== null && debutMdat !== null && position >= debutMdat && position < u8.length ? position : debutMdat;
          }
          if (position === null) break;
          for (let k = 0; k < n; k++) {
            let duree = dureeDefaut, taille = tailleDefaut, cto = 0;
            if (tf & 0x100) { duree = u32(u8, r); r += 4; }
            if (tf & 0x200) { taille = u32(u8, r); r += 4; }
            if (tf & 0x400) r += 4;
            if (tf & 0x800) { cto = i32(u8, r); r += 4; }
            if (!taille || position + taille > u8.length) { info.prochainTemps = temps; return res; }
            res.push({ donnees: u8.subarray(position, position + taille), temps: (temps + cto) / info.echelle + decalage, duree: duree / info.echelle });
            position += taille;
            temps += duree;
          }
        }
        info.prochainTemps = temps;
      }
    }
    return res;
  }

  // Le premier octet d'un tampon est-il un segment d'initialisation ?
  function estInit(u8) {
    if (u8.length < 8) return false;
    const t = fourcc(u8, 4);
    return t === 'ftyp' || t === 'moov';
  }

  // Un tampon qui porte aussi un morceau de média (moof) : certains lecteurs collent l'en-tête devant chaque morceau
  function contientFragment(u8) { for (const b of boites(u8, 0, u8.length)) if (b.type === 'moof') return true; return false; }

  // La place d'un morceau, vue par le navigateur (le script de la page la mesure : ce que le tampon a gagné), prime
  // sur l'heure écrite dedans. Mesuré le 30 nov. : en mode « sequence » (morceaux datés de zéro, rangés à la suite),
  // l'heure lue avait un morceau de retard. Seulement quand le morceau a pris une place neuve de sa propre longueur
  // (pas un morceau rechargé par-dessus un autre). Rend l'écart appliqué (0 sinon).
  function placer(ech, place) {
    if (!ech.length || !place) return 0;
    const duree = ech.reduce((s, e) => s + e.duree, 0), ecart = place.debut - ech[0].temps;
    if (Math.abs(ecart) <= 0.3 || Math.abs((place.fin - place.debut) - duree) >= 0.3) return 0;
    for (const e of ech) e.temps += ecart;
    return ecart;
  }

  STP.fmp4 = { lireInit, lireFragment, estInit, contientFragment, placer };
})(globalThis);
