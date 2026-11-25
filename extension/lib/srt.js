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
})(globalThis);
