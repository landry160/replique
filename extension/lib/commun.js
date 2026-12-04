// Outils partagés par les scripts de l'extension (et les pages de preuve). Espace de noms : STP.
(function (racine) {
  'use strict';
  const STP = racine.STP = racine.STP || {};
  // Celle du manifeste (le diagnostic disait encore 0.7.3 en 0.7.5) ; sans extension (tests unitaires) : inconnue
  STP.version = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return 'inconnue'; } })();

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

  // Langue rendue par Whisper (son nom anglais : « spanish », « yoruba », ou parfois un code) → code ISO (« es », « yo »)
  const NOMS_WHISPER = ('en english,zh chinese,de german,es spanish,ru russian,ko korean,fr french,ja japanese,pt portuguese,' +
    'tr turkish,pl polish,ca catalan,nl dutch,ar arabic,sv swedish,it italian,id indonesian,hi hindi,fi finnish,vi vietnamese,' +
    'he hebrew,uk ukrainian,el greek,ms malay,cs czech,ro romanian,da danish,hu hungarian,ta tamil,no norwegian,th thai,ur urdu,' +
    'hr croatian,bg bulgarian,lt lithuanian,la latin,mi maori,ml malayalam,cy welsh,sk slovak,te telugu,fa persian,lv latvian,' +
    'bn bengali,sr serbian,az azerbaijani,sl slovenian,kn kannada,et estonian,mk macedonian,br breton,eu basque,is icelandic,' +
    'hy armenian,ne nepali,mn mongolian,bs bosnian,kk kazakh,sq albanian,sw swahili,gl galician,mr marathi,pa punjabi,si sinhala,' +
    'km khmer,sn shona,yo yoruba,so somali,af afrikaans,oc occitan,ka georgian,be belarusian,tg tajik,sd sindhi,gu gujarati,' +
    'am amharic,yi yiddish,lo lao,uz uzbek,fo faroese,ht haitian creole,ps pashto,tk turkmen,nn nynorsk,mt maltese,sa sanskrit,' +
    'lb luxembourgish,my myanmar,bo tibetan,tl tagalog,mg malagasy,as assamese,tt tatar,haw hawaiian,ln lingala,ha hausa,' +
    'ba bashkir,jv javanese,su sundanese,yue cantonese,ig igbo,zu zulu,xh xhosa,rw kinyarwanda,wo wolof,ff fulah')
    .split(',').map((x) => { const i = x.indexOf(' '); return [x.slice(i + 1), x.slice(0, i)]; });
  const CODES_WHISPER = new Map(NOMS_WHISPER);
  STP.codeLangue = function (x) {
    const v = String(x || '').trim().toLowerCase();
    if (!v) return null;
    if (CODES_WHISPER.has(v)) return CODES_WHISPER.get(v);
    if (v === 'jw') return 'jv';
    if (/^[a-z]{2,3}(-[a-z0-9]+)?$/.test(v)) return v.split('-')[0];   // déjà un code (« es », « pt-BR »)
    return null;
  };
  // Nom d'une langue dans la langue des sous-titres (« espagnol », « Spanish ») ; null si inconnu
  STP.nomLangue = function (code, langueSous) {
    if (!code) return null;
    try {
      const nom = new Intl.DisplayNames([langueSous === 'en' ? 'en' : 'fr'], { type: 'language', fallback: 'none' }).of(code);
      return nom ? (langueSous === 'en' ? nom.charAt(0).toUpperCase() + nom.slice(1) : nom.toLowerCase()) : null;
    } catch (e) { return null; }
  };
  // Passage dans une autre langue que le français et l'anglais (question du 2 déc. : « il écrit des mots qu'il pense
  // qu'on dit, mais c'était même pas ça ») : comme Netflix, une seule mention « [en yoruba] » sur tout le passage, au
  // lieu de mots inventés ou d'une traduction fausse ; rien du tout si Whisper doute (bruit, musique mal reconnue).
  STP.SEUIL_AUTRE_LANGUE = -0.6;   // confiance moyenne de Whisper (avg_logprob) sous laquelle on n'écrit rien
  STP.marquerAutreLangue = function (reps, code, langueSous) {
    if (!reps.length) return [];
    const lps = reps.map((c) => (c.confiance ? c.confiance.lp : 0));
    if (lps.reduce((a, b) => a + b, 0) / lps.length < STP.SEUIL_AUTRE_LANGUE) return [];
    const nom = STP.nomLangue(code, langueSous);
    const texte = langueSous === 'en' ? (nom ? '[in ' + nom + ']' : '[another language]') : (nom ? '[en ' + nom + ']' : '[autre langue]');
    // Chanté dans cette langue : « ♪ [en yoruba] ♪ » (comme Netflix)
    return [{ debut: reps[0].debut, fin: reps[reps.length - 1].fin, texte, autreLangue: code || '?', mots: [], ...(reps.every((c) => c.chant) ? { chant: true } : {}) }];
  };

  // Sous-titres du lecteur YouTube (demande du 2 déc.) : quelle piste prendre ? Seulement celles du créateur (les
  // sous-titres automatiques de YouTube font moins bien que Whisper : sans elles, l'IA de Réplique écoute comme avant).
  // D'abord une piste dans la langue des sous-titres ; sinon une piste du créateur (l'anglais ou le français d'abord)
  // que YouTube traduit lui-même dans cette langue. pistes : [{ lang, asr, traduisible }] ; rend { lang, tlang, nom } ou null.
  STP.choisirPisteYouTube = function (pistes, langueSous) {
    const vers = langueSous === 'en' ? 'en' : 'fr';
    const createur = (pistes || []).filter((p) => p && p.lang && !p.asr);
    const court = (l) => String(l).toLowerCase().split('-')[0];
    const exacte = createur.find((p) => court(p.lang) === vers);
    const nom = (l) => STP.nomLangue(court(l), vers) || l;
    if (exacte) return { lang: exacte.lang, tlang: null, nom: vers === 'en' ? 'YouTube: ' + nom(exacte.lang) + ' (creator)' : 'YouTube : ' + nom(exacte.lang) + ' (créateur)' };
    const source = createur.find((p) => ['en', 'fr'].includes(court(p.lang)) && p.traduisible !== false) || createur.find((p) => p.traduisible !== false);
    if (!source) return null;
    return { lang: source.lang, tlang: vers, nom: vers === 'en' ? 'YouTube: ' + nom(source.lang) + ' translated by YouTube' : 'YouTube : ' + nom(source.lang) + ' traduit par YouTube' };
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

  // Titre de la page → ce qu'on cherche sur OpenSubtitles : { titre, annee, saison, episode } ou null.
  // « (3) Inception (2010) - Regarder en VF | MonSite » → { titre: 'Inception', annee: 2010 } ;
  // « The Office S02E05 - Netflix » → { titre: 'The Office', saison: 2, episode: 5 }.
  const SITES = /^(youtube|netflix|prime video|amazon prime video|disney\+?|crave|tou\.tv|ici tou\.tv|apple tv\+?|max|hbo max|paramount\+?|plex|jellyfin|emby|vimeo|dailymotion|twitch|crunchyroll|mubi|tubi|pluto tv)$/i;
  const BRUIT = /\b(regarder|watch(ing)?|streaming|en ligne|online|gratuit(ement)?|free|full movie|film complet|bande[- ]annonce|trailer|vf|vostfr|vost|vo|french|truefrench|multi|subfrench|hd|fhd|uhd|4k|2160p|1080p|720p|480p|web[- ]?(dl|rip)?|bluray|blu[- ]ray|brrip|bdrip|dvdrip|hdrip|hdtv|x264|x265|h264|h265|hevc|aac|ac3|dts)\b/gi;
  STP.titreVideo = function (titrePage) {
    const t = String(titrePage || '').replace(/^\(\d+\)\s*/, '').replace(/[\[{][^\]}]*[\]}]/g, ' ');
    // Morceaux séparés par « - », « | », « – », « — », « · » : on retire ceux qui ne sont qu'un nom de site
    const morceaux = t.split(/\s+[-|–—·:]{1,2}\s+|\s*\|\s*/).map((m) => m.trim()).filter((m) => m && !SITES.test(m) && !/\.(com|net|org|fr|ca|tv|to|io)$/i.test(m));
    // Le premier morceau qui garde un vrai titre une fois le bruit enlevé (« Regarder en VF » n'en est pas un)
    const net = (m) => m.replace(BRUIT, ' ').replace(/\s+/g, ' ').trim();
    let saison = null, episode = null, annee = null, titre = '';
    for (const m of morceaux) {
      let x = m;
      const ep = /\bS(\d{1,2})\s*E(\d{1,3})\b/i.exec(x) || /\b(\d{1,2})x(\d{2,3})\b/.exec(x)
        || /\b(?:saison|season)\s*(\d{1,2})\D{0,12}?(?:épisode|episode|ep\.?)\s*(\d{1,3})\b/i.exec(x);
      if (ep && saison === null) { saison = +ep[1]; episode = +ep[2]; x = x.slice(0, ep.index) + ' ' + x.slice(ep.index + ep[0].length); }
      const an = /\(?\b(19[3-9]\d|20[0-4]\d)\b\)?/.exec(x);
      if (an && annee === null && x.replace(an[0], '').trim()) { annee = +an[1]; x = x.replace(an[0], ' '); }
      x = net(x).replace(/[\s,.;:–—-]+$/, '').replace(/^[\s,.;:–—-]+/, '');
      const vide = x.split(' ').every((w) => /^(en|le|la|les|l'|du|de|des|un|une|film|the|a|movie|in|français|francais|english|anglais)$/i.test(w));
      if (!titre && !vide && /[\p{L}\d]{2,}/u.test(x)) titre = x;
    }
    return titre ? { titre, annee, saison, episode } : null;
  };
})(globalThis);
