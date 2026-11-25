// Outils partagés par les scripts de l'extension (et les pages de preuve). Espace de noms : STP.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};
  STP.version = '0.5.1';

  STP.enBase64 = function (u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  STP.depuisBase64 = function (b64) {
    const s = atob(b64), u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return u8;
  };

  // 754.32 → « 00:12:34 »
  STP.tc = function (sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const p = (n) => String(n).padStart(2, '0');
    return p(Math.floor(sec / 3600)) + ':' + p(Math.floor(sec / 60) % 60) + ':' + p(sec % 60);
  };

  // « english », « en-US », « Français » → « en » / « fr »
  STP.langueCourte = function (x) {
    const v = String(x || '').trim().toLowerCase();
    if (!v) return null;
    if (v.startsWith('fr') || v === 'french') return 'fr';
    if (v.startsWith('en') || v === 'english' || v === 'anglais') return 'en';
    return v.slice(0, 2);
  };

  // Code de langue pour la reconnaissance vocale gratuite de Chrome
  STP.codeReconnaissance = (l) => (l === 'fr' ? 'fr-FR' : 'en-US');

  // Français ou anglais ? D'après un titre de vidéo ou quelques phrases ; null si on ne peut pas trancher.
  const MOTS_FR = new Set(('le la les des du de et est une un pour que qui dans ton ta tes son sa ses avec sur pas plus nous vous ' +
    'ils elle ce cette au aux mais ou où comme être fait faire bien très homme femme vie dieu monde temps jour pourquoi comment quand').split(' '));
  const MOTS_EN = new Set(('the and is of to in for with your you on this that are be it at by from not what how why when we they ' +
    'he she his her was will can all my our man life god world time day').split(' '));
  STP.devinerLangue = function (texte) {
    const t = String(texte || '').toLowerCase();
    let fr = 0, en = 0;
    for (const brut of t.split(/[^a-z0-9àâäçéèêëîïôöùûüÿœæ'’-]+/)) {
      const m = brut.replace(/^['’]+|['’]+$/g, '');
      if (!m) continue;
      if (/^(l|d|j|qu|n|s|c|m|t)['’]/.test(m)) { fr++; continue; }   // l’homme, d’enfanter, qu’il…
      if (MOTS_FR.has(m)) fr++;
      if (MOTS_EN.has(m)) en++;
    }
    fr += (t.match(/[àâçéèêëîïôûùüÿœ]/g) || []).length * 0.5;
    if (fr === en) return null;
    return fr > en ? 'fr' : 'en';
  };

  // Une phrase de la reconnaissance gratuite (sans majuscule ni point) → « Phrase. » ou « Question? »
  const QUESTIONS = {
    fr: /^(est-ce|est ce|pourquoi|comment|quand|où|qui|quoi|quel|quelle|quels|quelles|combien|as-tu|es-tu|peux-tu|veux-tu|sais-tu|vas-tu|avez-vous|êtes-vous|pouvez-vous|voulez-vous|savez-vous|y a-t-il|n'est-ce|n’est-ce)(?=\s|$)/i,
    en: /^(what|why|how|when|where|who|whom|whose|which|do|does|did|are|is|am|was|were|can|could|would|will|should|shall|have|has|may|might|isn't|aren't|don't|doesn't|didn't|won't|can't)(?=\s|$)/i,
  };
  STP.ponctuer = function (phrase, langue) {
    let p = STP.typo(phrase);
    if (!p) return '';
    p = p.charAt(0).toUpperCase() + p.slice(1);
    if (!/[.!?…]$/.test(p)) p += QUESTIONS[langue] && QUESTIONS[langue].test(p) ? '?' : '.';
    return p;
  };

  // Les espaces d'un texte de sous-titre : une seule entre deux mots ; avant « ? ! : ; » et après « (typographie
  // française), une espace fine insécable, pour que le signe reste collé à son mot, à l'écran comme au décompte des mots.
  STP.typo = function (texte) {
    return String(texte || '')
      .replace(/\s+([?!:;»])/g, '\u202F$1')
      .replace(/«\s+/g, '«\u202F')
      .replace(/[ \t\r\n]+/g, ' ')
      .trim();
  };
  STP.mots = (texte) => STP.typo(texte).split(' ').filter(Boolean);

  // Mêmes mots ? (on ignore casse, accents, ponctuation, traits d'union et espaces)
  STP.memesMots = (a, b) => {
    const n = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
    return n(a) === n(b);
  };

  // Secondes → « 0,4 s », « 2 min 27 s »
  STP.duree = function (s) {
    s = Math.abs(s);
    if (s < 59.95) return s.toFixed(1).replace('.', ',') + ' s';
    const t = Math.round(s), m = Math.floor(t / 60), r = t % 60;
    return r ? m + ' min ' + r + ' s' : m + ' min';
  };
})(globalThis);
