// Lecture des fichiers de sous-titres .srt et .vtt → [{ debut, fin, texte }] (secondes).
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};

  const TEMPS = /(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;
  const ENTITES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&quot;': '"', '&#39;': "'", '&lrm;': '', '&rlm;': '' };

  const secondes = (h, m, s, ms) => (h ? +h : 0) * 3600 + +m * 60 + +s + +String(ms).padEnd(3, '0') / 1000;

  function nettoyer(t) {
    return t
      .replace(/<[^>]+>/g, '')            // <i>, <b>, <font …>, <c.jaune>, <v Nom>
      .replace(/\{\\[^}]*\}/g, '')        // {\an8} des fichiers convertis depuis l'ASS
      .replace(/&[a-z#0-9]+;/gi, (e) => (e.toLowerCase() in ENTITES ? ENTITES[e.toLowerCase()] : e))
      .split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  }

  STP.lireSousTitres = function (texte) {
    const propre = String(texte || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const res = [];
    for (const bloc of propre.split(/\n[ \t]*\n/)) {
      const lignes = bloc.split('\n');
      const i = lignes.findIndex((l) => TEMPS.test(l));
      if (i < 0) continue;
      const m = TEMPS.exec(lignes[i]);
      const debut = secondes(m[1], m[2], m[3], m[4]);
      const fin = secondes(m[5], m[6], m[7], m[8]);
      const txt = nettoyer(lignes.slice(i + 1).join('\n'));
      if (txt && fin > debut) res.push({ debut, fin, texte: txt });
    }
    res.sort((a, b) => a.debut - b.debut);
    return res;
  };

  // Sous-titres du lecteur YouTube (demande du 2 déc.) : format « json3 » ({ events: [{ tStartMs, dDurationMs, segs }] }),
  // ou « srv3 » / l'ancien format XML (<p t= d=>, <text start= dur=>). Une ligne qui en continue une autre (aAppend, des
  // sous-titres automatiques) est ignorée ; une réplique qui déborde sur la suivante s'arrête où celle-ci commence.
  STP.lireSousTitresYouTube = function (texte) {
    const res = [];
    const ajouter = (debut, duree, t) => {
      t = String(t || '').replace(/\u200b/g, '').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ').trim();
      if (t && isFinite(debut) && isFinite(duree) && duree > 0) res.push({ debut, fin: debut + duree, texte: t });
    };
    const brut = String(texte || '').trim();
    if (brut.startsWith('{')) {
      let j = null;
      try { j = JSON.parse(brut); } catch (e) { return []; }
      for (const e of (j && j.events) || []) {
        if (!e || !Array.isArray(e.segs) || e.aAppend) continue;
        ajouter((e.tStartMs || 0) / 1000, (e.dDurationMs || 0) / 1000, e.segs.map((x) => (x && x.utf8) || '').join(''));
      }
    } else if (brut.startsWith('<') && typeof DOMParser === 'function') {
      const doc = new DOMParser().parseFromString(brut, 'text/xml');
      for (const p of doc.querySelectorAll('p')) ajouter(+p.getAttribute('t') / 1000, +p.getAttribute('d') / 1000, p.textContent);
      for (const p of doc.querySelectorAll('text')) ajouter(+p.getAttribute('start'), +p.getAttribute('dur'), p.textContent);
    }
    res.sort((a, b) => a.debut - b.debut);
    for (let i = 0; i + 1 < res.length; i++) if (res[i].fin > res[i + 1].debut) res[i].fin = Math.max(res[i].debut + 0.2, res[i + 1].debut);
    return res;
  };
})(globalThis);
