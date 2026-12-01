// Monde de la page (« MAIN ») : le lecteur d'un site de streaming donne le film au navigateur par morceaux,
// souvent 30 secondes à l'avance (Media Source Extensions). Ce script garde une copie des morceaux de SON,
// pour que l'extension prépare les sous-titres avant que la réplique arrive. Rien ne sort de la page :
// la copie ne part que vers le script de l'extension du même onglet, et seulement quand on l'active.
(() => {
  'use strict';
  const MS = window.MediaSource, SB = window.SourceBuffer;
  if (typeof MS !== 'function' || typeof SB !== 'function' || MS.prototype.__stpCrochet) return;
  Object.defineProperty(MS.prototype, '__stpCrochet', { value: true });

  const SON = /^audio\/|mp4a|opus|flac|ac-3|ec-3|mp3|vorbis/i;
  const MAX_RECENTS = 400;             // morceaux gardés avant l'activation (le plafond en octets décide le plus souvent)
  const MAX_OCTETS_SON = 8e6;          // plafond de mémoire, piste de son seule
  const MAX_OCTETS_MELANGES = 24e6;    // image + son mélangés : plafond, et seulement si le site est déjà activé
  const MAX_FICHES = 8;                // tampons suivis (les sites à fil de vidéos en créent beaucoup)
  let suivant = 1, port = null, garderTout = false;
  const fichesParTampon = new WeakMap();
  const fiches = new Map();
  const idsSources = new WeakMap();
  const urls = new Map();

  const idSource = (ms) => { let id = idsSources.get(ms); if (!id) { id = suivant++; idsSources.set(ms, id); } return id; };
  const envoyer = (m) => { if (!port) return; try { port.postMessage(m); } catch (e) { port = null; } };
  const vue = (d) => (d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null);
  const typeBoite = (u8) => (u8.length >= 8 ? String.fromCharCode(u8[4], u8[5], u8[6], u8[7]) : '');
  const enteteWebm = (u8) => u8.length >= 4 && u8[0] === 0x1A && u8[1] === 0x45 && u8[2] === 0xDF && u8[3] === 0xA3;
  const decrire = (f) => ({ kind: 'sb', id: f.id, ms: f.ms, mime: f.mime, url: urls.get(f.ms) || null });
  // Une boîte « moof » (morceau de média) au premier niveau du tampon ?
  const contientMoof = (u8) => {
    for (let p = 0; p + 8 <= u8.length;) {
      if (u8[p + 4] === 0x6d && u8[p + 5] === 0x6f && u8[p + 6] === 0x6f && u8[p + 7] === 0x66) return true;
      const n = ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
      if (n < 8) return false;
      p += n;
    }
    return false;
  };

  const creerUrl = URL.createObjectURL;
  URL.createObjectURL = function (objet) {
    const url = creerUrl.apply(this, arguments);
    try { if (objet instanceof MS) { const id = idSource(objet); urls.set(id, url); envoyer({ kind: 'ms', ms: id, url }); } } catch (e) { /* jamais gêner la page */ }
    return url;
  };

  const ajouterTampon = MS.prototype.addSourceBuffer;
  MS.prototype.addSourceBuffer = function (mime) {
    const sb = ajouterTampon.apply(this, arguments);
    try {
      const f = { id: suivant++, ms: idSource(this), mime: String(mime), init: null, recents: [] };
      fichesParTampon.set(sb, f);
      fiches.set(f.id, f);
      while (fiches.size > MAX_FICHES) fiches.delete(fiches.keys().next().value);
      envoyer(decrire(f));
    } catch (e) { /* jamais gêner la page */ }
    return sb;
  };

  if (SB.prototype.changeType) {
    const changer = SB.prototype.changeType;
    SB.prototype.changeType = function (mime) {
      try { const f = fichesParTampon.get(this); if (f) { f.mime = String(mime); f.init = null; f.recents = []; envoyer(decrire(f)); } } catch (e) { /* rien */ }
      return changer.apply(this, arguments);
    };
  }

  // Où le navigateur a vraiment rangé un morceau (ce que le tampon a gagné) : un lecteur en mode « sequence », ou dont
  // les morceaux repartent de zéro, ne le dit pas dans ses heures (vu le 30 nov. : son décodé, mais daté dans le passé)
  const plages = (sb) => { try { const b = sb.buffered, r = []; for (let i = 0; i < b.length; i++) r.push([b.start(i), b.end(i)]); return r; } catch (e) { return null; } };
  const gagne = (avant, apres) => {
    if (!avant || !apres) return null;
    let debut = Infinity, fin = -Infinity;
    for (const [a, b] of apres) {
      // la partie de [a, b] qui n'était pas déjà là
      let x = a;
      for (const [c, d] of avant) if (c <= x + 0.01 && d > x) x = d;
      if (x < b - 0.01) { debut = Math.min(debut, x); fin = Math.max(fin, b); }
    }
    return debut < fin ? { debut, fin } : null;
  };
  const ajouterDonnees = SB.prototype.appendBuffer;
  SB.prototype.appendBuffer = function (donnees) {
    let m = null;
    try { m = copier(this, donnees); } catch (e) { /* jamais bloquer le lecteur */ }
    if (m) {
      const sb = this, avant = plages(sb);
      try { sb.addEventListener('updateend', () => { try { m.place = gagne(avant, plages(sb)); } catch (e) { /* rien */ } if (m.attendPlace) { m.attendPlace = false; envoyer(m); } }, { once: true }); } catch (e) { /* rien */ }
    }
    return ajouterDonnees.apply(this, arguments);
  };

  function copier(sb, donnees) {
    const f = fichesParTampon.get(sb);
    if (!f || !SON.test(f.mime)) return;
    const u8 = vue(donnees);
    if (!u8 || !u8.byteLength) return;
    const t = typeBoite(u8), webm = enteteWebm(u8), avecInit = t === 'ftyp' || t === 'moov' || webm;
    // Certains lecteurs collent l'en-tête devant chaque morceau (vu le 30 nov. : ftyp + moov + moof + mdat d'un
    // coup). C'est un morceau de son qui porte son en-tête, pas un en-tête seul : il ne fait rien oublier.
    const colle = avecInit && !webm && contientMoof(u8);
    const estInit = avecInit && !colle;
    const sonSeul = /^audio\//i.test(f.mime);
    // Image et son mélangés : rien gardé avant l'activation, sauf si le site est déjà activé (« garder »)
    // (un morceau collé à son en-tête garde au moins sa place d'en-tête)
    if (!port && !avecInit && !sonSeul && !garderTout) return;
    let decalage = 0;
    try { decalage = sb.timestampOffset || 0; } catch (e) { /* tampon retiré */ }
    const m = { kind: 'data', id: f.id, init: avecInit, offset: decalage, bytes: u8.slice().buffer };
    if (colle && !port && !sonSeul && !garderTout) { f.init = m; f.recents = []; f.tronque = false; return m; }
    if (estInit) { f.init = m; f.recents = []; f.tronque = false; }
    // Un morceau de son part une fois rangé par le navigateur (sa vraie place) ; un en-tête seul, tout de suite
    // (WebM, comme YouTube : tout de suite, son flux se recolle dans l'ordre des envois)
    if (port) { if (estInit || /webm/i.test(f.mime)) envoyer(m); else m.attendPlace = true; }
    else if (!estInit) {
      f.recents.push(m);
      // Trop de mémoire : on oublie les plus anciens, et on le note (le flux WebM devra être resynchronisé)
      if (f.recents.length > MAX_RECENTS) { f.recents.shift(); f.tronque = true; }
      const plafond = sonSeul ? MAX_OCTETS_SON : MAX_OCTETS_MELANGES;
      let total = 0;
      for (let i = f.recents.length - 1; i >= 0; i--) { total += f.recents[i].bytes ? f.recents[i].bytes.byteLength : 0; if (total > plafond) { f.recents.splice(0, i + 1); f.tronque = true; break; } }
    }
    return m;
  }

  // Le lecteur coupe le flux (saut dans la vidéo, changement de qualité) : le prochain morceau repart d'une frontière
  if (SB.prototype.abort) {
    const couper = SB.prototype.abort;
    SB.prototype.abort = function () {
      try {
        const f = fichesParTampon.get(this);
        if (f) { const m = { kind: 'abort', id: f.id }; if (port) envoyer(m); else f.recents.push(m); }
      } catch (e) { /* rien */ }
      return couper.apply(this, arguments);
    };
  }

  // Poignée de main avec le script de l'extension : un seul message, caché aux scripts de la page.
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || !e.data.__soustitres) return;
    if (e.data.__soustitres === 'garder') { e.stopImmediatePropagation(); garderTout = true; return; }
    if (e.data.__soustitres !== 'port' || !e.ports || !e.ports[0]) return;
    e.stopImmediatePropagation();
    if (port) try { port.close(); } catch (err) { /* rien */ }
    port = e.ports[0];
    port.onmessage = (ev) => { if (ev.data && ev.data.kind === 'stop') { try { port.close(); } catch (err) { /* rien */ } port = null; } };
    envoyer({ kind: 'hello', version: 1 });
    for (const [id, url] of urls) envoyer({ kind: 'ms', ms: id, url });
    for (const f of fiches.values()) {
      envoyer(decrire(f));
      if (f.init) envoyer(f.init);
      f.recents.forEach((m, i) => envoyer(i === 0 && f.tronque ? { ...m, rupture: true } : m));
      f.recents = []; f.tronque = false;
    }
  }, true);
})();

// Petite fenêtre : l'extension est prévenue juste AVANT qu'une vidéo y entre, et juste après (voir contenu.js,
// « stp-avant-pip »). Firefox 162 fige la page quand une vidéo déjà écoutée par captureStream entre dans la petite
// fenêtre (mesuré le 1er déc.) : l'extension coupe ses écoutes avant, et les relance après. Couper juste avant ne suffit
// pas (gelé 3 fois sur 4) ; coupées une seconde avant, jamais (4 sur 4) : quand l'extension a coupé une écoute, elle le
// dit (événement annulé) et la demande part 0,6 s plus tard (Firefox laisse 5 s après le clic de la personne).
(() => {
  'use strict';
  const V = window.HTMLVideoElement;
  if (!V || typeof V.prototype.requestPictureInPicture !== 'function' || V.prototype.__stpPip) return;
  Object.defineProperty(V.prototype, '__stpPip', { value: true });
  const demander = V.prototype.requestPictureInPicture;
  V.prototype.requestPictureInPicture = function () {
    let attendre = false;
    try { const ev = new CustomEvent('stp-avant-pip', { cancelable: true }); this.dispatchEvent(ev); attendre = ev.defaultPrevented; } catch (e) { /* rien */ }
    const el = this, args = arguments, lancer = () => demander.apply(el, args);
    const p = attendre ? new Promise((ok) => setTimeout(ok, 600)).then(lancer) : lancer();
    const apres = () => { try { this.dispatchEvent(new CustomEvent('stp-apres-pip')); } catch (e) { /* rien */ } };
    p.then(apres, apres);
    return p;
  };
})();
