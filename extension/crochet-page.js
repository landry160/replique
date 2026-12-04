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
  const enRoute = new WeakSet();   // morceaux que le navigateur range encore (leur place n'est pas connue)
  SB.prototype.appendBuffer = function (donnees) {
    let m = null;
    try { m = copier(this, donnees); } catch (e) { /* jamais bloquer le lecteur */ }
    if (m) {
      const sb = this, avant = plages(sb);
      enRoute.add(m);
      try { sb.addEventListener('updateend', () => { try { m.place = gagne(avant, plages(sb)); } catch (e) { /* rien */ } enRoute.delete(m); if (m.attendPlace) { m.attendPlace = false; envoyer(m); } }, { once: true }); } catch (e) { enRoute.delete(m); }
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
      f.recents.forEach((m, i) => {
        const r = i === 0 && f.tronque ? { ...m, rupture: true } : m;
        // Un morceau MP4 que le navigateur range encore part une fois rangé, avec sa place, comme ceux qui arrivent
        // ensuite (vu le 4 déc. : Réplique allumée pendant le rangement, il partait sans elle, et un lecteur dont les
        // heures écrites ne disent pas la place le faisait tomber ailleurs). WebM : dans l'ordre, tout de suite.
        if (enRoute.has(m) && m.kind === 'data' && !/webm/i.test(f.mime)) { if (r !== m) m.rupture = true; m.attendPlace = true; }
        else envoyer(r);
      });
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

// Sous-titres du lecteur YouTube (demande du 2 déc.) : quand la vidéo a les siens (faits par le créateur), ils sont exacts,
// instantanés et gratuits. Mais YouTube ne les donne plus qu'à son propre lecteur (un jeton « pot » contre les robots :
// demandés sans lui, ils arrivent vides, vu le 2 déc.). Ce script garde donc une copie de ce que le lecteur reçoit, et,
// à la demande de l'extension, fait charger au lecteur la piste voulue (traduite par YouTube au besoin), cachée, puis
// remet le lecteur comme avant : sous-titres de YouTube éteints s'ils l'étaient, et son choix retenu inchangé.
// Rien ne sort de la page : la copie ne va qu'au script de l'extension du même onglet.
(() => {
  'use strict';
  if (window.__stpYouTube) return;
  // Seulement sur YouTube (et les pages de test de l'ordinateur) : rien à faire ailleurs
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname) && !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return;
  Object.defineProperty(window, '__stpYouTube', { value: true });
  let port = null, attente = null;
  const gardees = [];   // reçues avant que l'extension soit là (sous-titres de YouTube déjà allumés au chargement)
  const COLLANT = 'yt-player-sticky-caption';   // le choix de sous-titres que YouTube retient d'une vidéo à l'autre
  const lecteur = () => { const mp = document.getElementById('movie_player'); return mp && typeof mp.getPlayerResponse === 'function' ? mp : null; };
  const param = (url, k) => { try { return new URL(url, location.href).searchParams.get(k); } catch (e) { return null; } };
  const envoyer = (m) => { if (!port) return; try { port.postMessage(m); } catch (e) { port = null; } };

  const remettre = () => {
    const a = attente;
    if (!a) return;
    attente = null;
    clearTimeout(a.minuterie);
    try {
      const mp = lecteur();
      if (mp && !a.etaitAllume) { if (typeof mp.unloadModule === 'function') mp.unloadModule('captions'); else mp.setOption('captions', 'track', {}); }
      else if (mp && a.avant) mp.setOption('captions', 'track', a.avant);   // la piste qu'avait le lecteur (vu le 2 déc. : YouTube en allume parfois une seul)
      if (a.collant === null) localStorage.removeItem(COLLANT); else localStorage.setItem(COLLANT, a.collant);
    } catch (e) { /* rien */ }
    if (a.style) a.style.remove();
  };

  const recu = (url, texte) => {
    if (!/\/api\/timedtext/.test(url) || !texte) return;
    const m = { kind: 'piste', v: param(url, 'v'), lang: param(url, 'lang'), tlang: param(url, 'tlang'), asr: param(url, 'kind') === 'asr', texte: String(texte).slice(0, 4e6) };
    if (port) envoyer(m); else { gardees.push(m); if (gardees.length > 4) gardees.shift(); }
    if (attente && m.lang === attente.lang && (m.tlang || null) === (attente.tlang || null)) remettre();
  };

  // Ce que reçoit le lecteur, par fetch ou par XMLHttpRequest
  const f0 = window.fetch;
  if (typeof f0 === 'function') {
    window.fetch = function (entree) {
      const p = f0.apply(this, arguments);
      try {
        const url = typeof entree === 'string' ? entree : (entree && entree.url) || String(entree);
        if (/\/api\/timedtext/.test(url)) p.then((r) => { if (r && r.ok) r.clone().text().then((t) => recu(url, t), () => {}); }, () => {});
      } catch (e) { /* jamais gêner la page */ }
      return p;
    };
  }
  const X = window.XMLHttpRequest;
  if (X && X.prototype.open) {
    const ouvrir = X.prototype.open;
    X.prototype.open = function (methode, url) {
      try {
        const u = String(url);
        if (/\/api\/timedtext/.test(u)) {
          this.addEventListener('load', () => {
            try {
              if (this.status !== 200) return;
              const t = this.responseType === '' || this.responseType === 'text' ? this.responseText
                : this.responseType === 'arraybuffer' ? new TextDecoder().decode(this.response)
                  : this.responseType === 'json' ? JSON.stringify(this.response) : null;
              recu(u, t);
            } catch (e) { /* rien */ }
          });
        }
      } catch (e) { /* jamais gêner la page */ }
      return ouvrir.apply(this, arguments);
    };
  }

  // Demandes de l'extension
  const surDemande = (d) => {
    if (!d) return;
    const mp = lecteur();
    if (d.kind === 'pistes') {
      let r = null;
      try { r = mp && mp.getPlayerResponse(); } catch (e) { /* rien */ }
      const pistes = (r && r.captions && r.captions.playerCaptionsTracklistRenderer && r.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
      envoyer({ kind: 'pistes', v: (r && r.videoDetails && r.videoDetails.videoId) || null, lecteur: !!mp,
        pistes: pistes.map((t) => ({ lang: t.languageCode, asr: t.kind === 'asr', traduisible: t.isTranslatable !== false })) });
      return;
    }
    if (d.kind === 'charger' && mp && !attente) {
      let etaitAllume = false, collant = null, avant = null;
      try { const t = mp.getOption('captions', 'track'); etaitAllume = !!(t && t.languageCode); if (etaitAllume) avant = { ...t }; } catch (e) { /* module pas chargé : éteints */ }
      try { collant = localStorage.getItem(COLLANT); } catch (e) { /* rien */ }
      let style = null;
      if (!etaitAllume) {   // les sous-titres de YouTube ne se montrent pas pendant ce temps
        style = document.createElement('style');
        style.textContent = '#movie_player .ytp-caption-window-container{visibility:hidden !important}';
        (document.head || document.documentElement).appendChild(style);
      }
      attente = { lang: d.lang, tlang: d.tlang || null, etaitAllume, avant, collant, style, minuterie: setTimeout(remettre, 10000) };
      try {
        if (typeof mp.loadModule === 'function') mp.loadModule('captions');
        const liste = mp.getOption('captions', 'tracklist') || [];
        const t = liste.find((x) => x && x.languageCode === d.lang && x.kind !== 'asr') || { languageCode: d.lang };
        // Traduite par YouTube : la forme que le lecteur se donne lui-même (vu le 2 déc. : { languageCode, languageName })
        let nom = d.tlang;
        try { nom = new Intl.DisplayNames([d.tlang], { type: 'language' }).of(d.tlang) || d.tlang; nom = nom.charAt(0).toUpperCase() + nom.slice(1); } catch (e) { /* rien */ }
        mp.setOption('captions', 'track', d.tlang ? { ...t, translationLanguage: { languageCode: d.tlang, languageName: nom } } : t);
      } catch (e) { remettre(); envoyer({ kind: 'echec', raison: String(e && e.message || e).slice(0, 200) }); }
    }
  };

  // Poignée de main : un canal à part, caché aux scripts de la page
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__soustitres !== 'youtube' || !e.ports || !e.ports[0]) return;
    e.stopImmediatePropagation();
    if (port) try { port.close(); } catch (err) { /* rien */ }
    port = e.ports[0];
    port.onmessage = (ev) => surDemande(ev.data);
    envoyer({ kind: 'bonjour' });
    while (gardees.length) envoyer(gardees.shift());
  }, true);
})();
