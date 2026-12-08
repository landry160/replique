// Tests unitaires des outils (lecture .srt/.vtt, lignes, Whisper, MP4 fragmenté, son) dans une page simple.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/pages/unites.html'); });

test('Lecture .srt : BOM, fins de ligne Windows, balises, heures, millièmes', async ({ page }) => {
  const r = await page.evaluate(() => STP.lireSousTitres(
    '﻿1\r\n00:00:01,600 --> 00:00:04,290\r\n<i>Do you think</i> we can &amp; read?\r\n\r\n' +
    '2\r\n01:02:03,5 --> 01:02:04,250\r\n{\\an8}En haut de l’écran\r\nDeuxième ligne\r\n\r\n' +
    '3\r\n00:00:09,000 --> 00:00:08,000\r\nÀ l’envers : ignorée\r\n'));
  expect(r).toEqual([
    { debut: 1.6, fin: 4.29, texte: 'Do you think we can & read?' },
    { debut: 3723.5, fin: 3724.25, texte: 'En haut de l’écran\nDeuxième ligne' },
  ]);
});

test('Lecture .vtt : en-tête, NOTE, minutes:secondes, réglages de réplique, identifiants', async ({ page }) => {
  const r = await page.evaluate(() => STP.lireSousTitres(
    'WEBVTT - films\n\nNOTE une remarque\nsur deux lignes\n\nintro\n00:05.290 --> 00:07.740 align:start position:10%\n<v Marie>Anywhere.</v> Even <c.jaune>without</c> a file.\n\n' +
    '00:00:09.940 --> 00:00:11.180\nThen let&#39;s go&nbsp;!\n'));
  expect(r).toEqual([
    { debut: 5.29, fin: 7.74, texte: 'Anywhere. Even without a file.' },
    { debut: 9.94, fin: 11.18, texte: 'Then let\'s go !' },
  ]);
});

test('Deux lignes de 42 caractères au plus, équilibrées, coupées après la ponctuation', async ({ page }) => {
  const r = await page.evaluate(() => ({
    court: STP.couperLignes('Partout. Même sans fichier.'),
    long: STP.couperLignes('Le film commence dans cinq minutes, alors prends ta place et tes pop-corn.'),
    garde: STP.couperLignes('Ligne une\nLigne deux'),
    vide: STP.couperLignes('   '),
    fin: STP.finDeTexte('mot '.repeat(40).trim(), 84),
  }));
  expect(r.court).toEqual(['Partout. Même sans fichier.']);
  expect(r.long).toEqual(['Le film commence dans cinq minutes,', 'alors prends ta place et tes pop-corn.']);
  for (const l of r.long) expect(l.length).toBeLessThanOrEqual(42);
  expect(r.garde).toEqual(['Ligne une', 'Ligne deux']);
  expect(r.vide).toEqual([]);
  expect(r.fin.length).toBeLessThanOrEqual(84);
  expect(r.fin.startsWith('mot')).toBe(true);
});

test('Réponse de Whisper → répliques : phrases inventées écartées, débuts calés sur les mots, découpe des longues', async ({ page }) => {
  const r = await page.evaluate(() => STP.repliquesDepuisWhisper([
    { start: 0.0, end: 3.2, text: ' Do you think we can read subtitles anywhere?', no_speech_prob: 0.01, avg_logprob: -0.2 },
    { start: 3.2, end: 6.0, text: " Sous-titres réalisés para la communauté d'Amara.org", no_speech_prob: 0.2, avg_logprob: -0.4 },
    { start: 6.0, end: 7.0, text: ' Hmm.', no_speech_prob: 0.9, avg_logprob: -1.2 },
    { start: 7.0, end: 15.0, text: ' The movie begins in five minutes, so grab your seat, bring the popcorn and please stop talking now.', no_speech_prob: 0.01, avg_logprob: -0.3 },
  ], [
    { word: 'Do', start: 0.42, end: 0.6 }, { word: 'anywhere', start: 2.4, end: 2.9 },
    { word: 'The', start: 7.3, end: 7.4 }, { word: 'now', start: 14.1, end: 14.5 },
  ], 100));
  expect(r.map((c) => c.texte)).toEqual([
    'Do you think we can read subtitles anywhere?',
    'The movie begins in five minutes, so grab your seat,',
    'bring the popcorn and please stop talking now.',
  ]);
  expect(r[0].debut).toBeCloseTo(100.42, 2);      // calé sur le premier mot, décalé de l'heure de l'extrait
  expect(r[1].debut).toBeCloseTo(107.3, 2);
  for (let i = 0; i < r.length; i++) {
    expect(r[i].fin - r[i].debut).toBeGreaterThanOrEqual(0.9);
    if (r[i + 1]) expect(r[i].fin).toBeLessThanOrEqual(r[i + 1].debut);
  }
});

test('MP4 fragmenté : codec, en-tête Opus, heure des échantillons avec le décalage du lecteur', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const lire = async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer());
    const init = STP.fmp4.lireInit(await lire('/medias/hls-separe/audio/init.mp4'));
    const seg1 = await lire('/medias/hls-separe/audio/seg001.m4s');
    const sans = STP.fmp4.lireFragment(seg1, { ...init }, 0);
    const avec = STP.fmp4.lireFragment(seg1, { ...init }, 10);
    const aac = STP.fmp4.lireInit(await lire('/medias/hls-aac/init.mp4'));
    const segAac = STP.fmp4.lireFragment(await lire('/medias/hls-aac/seg002.m4s'), { ...aac }, 0);
    return {
      init: { codec: init.codec, canaux: init.canaux, frequence: init.frequence, tete: String.fromCharCode(...init.description.slice(0, 8)), chiffre: init.chiffre },
      sans: { n: sans.length, premier: sans[0].temps, duree: sans.reduce((s, e) => s + e.duree, 0) },
      avec: { premier: avec[0].temps },
      aac: { codec: aac.codec, canaux: aac.canaux, frequence: aac.frequence, premier: segAac[0] && segAac[0].temps, n: segAac.length },
      estInit: [STP.fmp4.estInit(await lire('/medias/hls-aac/init.mp4')), STP.fmp4.estInit(seg1)],
    };
  });
  expect(r.init).toEqual({ codec: 'opus', canaux: 1, frequence: 48000, tete: 'OpusHead', chiffre: false });
  expect(r.sans.n).toBeGreaterThan(100);
  expect(r.sans.premier).toBeGreaterThan(3.9);           // le 2e segment commence vers 4 s
  expect(r.sans.premier).toBeLessThan(4.1);
  expect(r.sans.duree).toBeGreaterThan(3.9);
  expect(r.avec.premier - r.sans.premier).toBeCloseTo(10, 6);   // décalage du lecteur (timestampOffset) appliqué
  expect(r.aac).toMatchObject({ codec: 'mp4a.40.2', canaux: 1, frequence: 48000 });
  expect(r.aac.premier).toBeGreaterThan(7.9);            // 3e segment, vers 8 s
  expect(r.aac.premier).toBeLessThan(8.1);
  expect(r.estInit).toEqual([true, false]);
});

test('WebM façon YouTube : lu par morceaux coupés n’importe où, à l’heure exacte, et repris après un trou', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const tout = new Uint8Array(await (await fetch('/medias/son.webm')).arrayBuffer());
    const lire = (taille, depart = 0) => {
      const w = new STP.WebmSon(), ech = [];
      for (let i = depart; i < tout.length; i += taille) ech.push(...w.pousser(tout.subarray(i, Math.min(tout.length, i + taille)), 0));
      return { w, ech };
    };
    const entier = lire(tout.length), petits = lire(997), minuscules = lire(13);
    // Un trou : l'en-tête, puis on saute 40 000 octets au milieu du flux (comme une mémoire tronquée)
    const t = new STP.WebmSon(), fin = [];
    t.pousser(tout.subarray(0, 600), 0); fin.push(...t.pousser(tout.subarray(600, 5000), 0));
    t.resynchroniser();
    const apres = t.pousser(tout.subarray(45000), 0);
    const avec = new STP.WebmSon().pousser(tout, 7);
    const resume = (e) => ({ n: e.length, premier: e[0] && e[0].temps, dernier: e.length && e[e.length - 1].temps, octets: e.reduce((s, x) => s + x.donnees.length, 0), croissant: e.every((x, i) => !i || x.temps >= e[i - 1].temps) });
    return {
      info: { codec: entier.w.info.codec, canaux: entier.w.info.canaux, frequence: entier.w.info.frequence, tete: String.fromCharCode(...entier.w.info.description.slice(0, 8)) },
      entier: resume(entier.ech), petits: resume(petits.ech), minuscules: resume(minuscules.ech),
      apres: resume(apres), decale: avec[0].temps - entier.ech[0].temps, duree20: entier.ech[5].duree,
      enTete: [STP.estEnteteWebm(tout), STP.estEnteteWebm(tout.subarray(100))],
    };
  });
  expect(r.info).toEqual({ codec: 'opus', canaux: 1, frequence: 48000, tete: 'OpusHead' });
  expect(r.entier.n).toBeGreaterThan(4000);                 // ~101 s en paquets de 20 ms
  expect(r.entier.dernier).toBeGreaterThan(100);
  expect(r.entier.croissant).toBe(true);
  expect(r.duree20).toBeCloseTo(0.02, 6);
  // Coupé n'importe où (997 ou 13 octets à la fois) : exactement les mêmes paquets
  expect(r.petits).toEqual(r.entier);
  expect(r.minuscules).toEqual(r.entier);
  // Après un trou : on retrouve la grappe suivante, et l'heure reste juste (pas de remise à zéro)
  expect(r.apres.n).toBeGreaterThan(1000);
  expect(r.apres.premier).toBeGreaterThan(2);
  expect(r.apres.croissant).toBe(true);
  expect(r.decale).toBeCloseTo(7, 6);                        // décalage du lecteur (timestampOffset)
  expect(r.enTete).toEqual([true, false]);
});

test('Langue devinée d’après un titre, ponctuation de la reconnaissance gratuite', async ({ page }) => {
  const r = await page.evaluate(() => ({
    fr: STP.devinerLangue('Talk-show: Homme, ajuste ton portrait à la vérité afin d’enfanter ta destinée - YouTube'),
    fr2: STP.devinerLangue('Le royaume de Dieu expliqué simplement'),
    en: STP.devinerLangue('How to read subtitles anywhere - YouTube'),
    en2: STP.devinerLangue('The kingdom of God explained'),
    rien: STP.devinerLangue('2026 - 12345'),
    p1: STP.ponctuer('je peux être un père je peux être un berger', 'fr'),
    p2: STP.ponctuer('  Already done!  ', 'en'),
    p3: STP.ponctuer('', 'fr'),
    q1: STP.ponctuer('est-ce que tu viens', 'fr'),
    q2: STP.ponctuer('pourquoi pas', 'fr'),
    q3: STP.ponctuer('quelle heure est-il', 'fr'),
    q4: STP.ponctuer('what time is it', 'en'),
    q5: STP.ponctuer('whatever you say', 'en'),   // « what » au début d'un autre mot : pas une question
    q6: STP.ponctuer('do you think so', 'en'),
    q7: STP.ponctuer('pourquoi pas', 'en'),       // les mots de question dépendent de la langue
    q8: STP.ponctuer('quiconque le sait', 'fr'),  // « qui » au début d'un autre mot : pas une question
  }));
  expect(r).toEqual({
    fr: 'fr', fr2: 'fr', en: 'en', en2: 'en', rien: null,
    p1: 'Je peux être un père je peux être un berger.', p2: 'Already done!', p3: '',
    q1: 'Est-ce que tu viens?', q2: 'Pourquoi pas?', q3: 'Quelle heure est-il?', q4: 'What time is it?',
    q5: 'Whatever you say.', q6: 'Do you think so?', q7: 'Pourquoi pas.', q8: 'Quiconque le sait.',
  });
});

test('Typographie : « ? » collé à son mot par une espace fine insécable ; mêmes mots malgré la ponctuation', async ({ page }) => {
  const r = await page.evaluate(() => ({
    t1: STP.typo('  Tu viens  ce soir ?  Oui !  '),
    t2: STP.typo('Il a dit : « non »'),
    t3: STP.typo('What?  Really.'),
    m1: STP.mots('Tu viens ce soir ?'),
    m2: STP.mots('Tu viens ce soir?'),
    s1: STP.memesMots('Bonjour, le monde.', 'bonjour le monde'),
    s2: STP.memesMots('Est-ce que tu viens ?', 'est ce que tu viens'),
    s3: STP.memesMots('Bonjour le monde', 'Bonjour la monde'),
    s4: STP.memesMots('Je pense que oui.', 'je pense oui'),
    lignes: STP.couperLignes(STP.typo('Est-ce que tu viendras avec nous au cinéma ce soir ? Oui.')),
    entier: STP.typo('Est-ce que tu viendras avec nous au cinéma ce soir ? Oui.'),
  }));
  expect(r.t1).toBe('Tu viens ce soir\u202F? Oui\u202F!');
  expect(r.t2).toBe('Il a dit\u202F: «\u202Fnon\u202F»');
  expect(r.t3).toBe('What? Really.');
  expect(r.m1).toEqual(['Tu', 'viens', 'ce', 'soir\u202F?']);   // 4 mots, comme sans l'espace
  expect(r.m2).toHaveLength(4);
  expect([r.s1, r.s2, r.s3, r.s4]).toEqual([true, true, false, false]);
  expect(r.lignes).toHaveLength(2);
  expect(r.lignes.join(' ')).toBe(r.entier);   // coupé aux espaces ordinaires seulement : « soir ? » reste entier
});

test('Réponse de Whisper → heure de chaque mot, ponctuation comprise, et trous partagés entre voisins', async ({ page }) => {
  const r = await page.evaluate(() => STP.repliquesDepuisWhisper([
    { start: 0.0, end: 4.0, text: ' Bonjour, tu viens ce soir ?', no_speech_prob: 0.01, avg_logprob: -0.2 },
  ], [
    { word: 'Bonjour', start: 0.5, end: 0.9 }, { word: 'tu', start: 1.0, end: 1.1 },
    { word: 'ce', start: 2.0, end: 2.2 }, { word: 'soir', start: 2.3, end: 2.8 },   // « viens » manque
  ], 10));
  expect(r).toHaveLength(1);
  const c = r[0];
  expect(c.texte).toBe('Bonjour, tu viens ce soir\u202F?');
  expect(c.mots).toHaveLength(5);                     // un temps par mot affiché
  expect(c.mots[0].t0).toBeCloseTo(10.5, 3);          // « Bonjour, » ← « Bonjour » (sans la virgule)
  expect(c.mots[1].t0).toBeCloseTo(11.0, 3);
  expect(c.mots[2].t0).toBeCloseTo(11.1, 3);          // « viens » : entre « tu » (fin 1,1) et « ce » (début 2,0)
  expect(c.mots[2].t1).toBeCloseTo(12.0, 3);
  expect(c.mots[3].t0).toBeCloseTo(12.0, 3);
  expect(c.mots[4].t0).toBeCloseTo(12.3, 3);          // « soir ? » ← « soir »
  for (let i = 1; i < c.mots.length; i++) expect(c.mots[i].t0).toBeGreaterThanOrEqual(c.mots[i - 1].t0);
  expect(c.debut).toBeCloseTo(10.5, 3);
});

test('Écoute en direct : le texte défile ligne par ligne, les mots affichés ne bougent pas', async ({ page }) => {
  const r = await page.evaluate(() => {
    const mots = 'aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj'.split(' ');
    const d = new STP.Defilement(14);   // 3 mots de 4 lettres par ligne
    const vues = [];
    for (let n = 1; n <= mots.length; n++) vues.push(d.lignes(mots.slice(0, n)).join(' / '));
    const revise = new STP.Defilement(14);
    revise.lignes(mots);                       // fenêtre avancée
    const apresRetour = revise.lignes(['zzzz']);   // phrase recommencée (moins de mots) : on repart du début
    return { vues, apresRetour };
  });
  expect(r.vues).toEqual([
    'aaaa', 'aaaa bbbb', 'aaaa bbbb cccc', 'aaaa bbbb cccc / dddd', 'aaaa bbbb cccc / dddd eeee', 'aaaa bbbb cccc / dddd eeee ffff',
    'dddd eeee ffff / gggg', 'dddd eeee ffff / gggg hhhh', 'dddd eeee ffff / gggg hhhh iiii', 'gggg hhhh iiii / jjjj',
  ]);
  expect(r.apresRetour).toEqual(['zzzz']);
});

test('Son : grille à 16 kHz, intervalles, détection de voix, WAV', async ({ page }) => {
  const r = await page.evaluate(() => {
    const bloc = new Float32Array(960).fill(0.5);
    const g = STP.versGrille(1.0, 48000, bloc);
    const iv = new STP.Intervalles();
    iv.ajouter(0, 10); iv.ajouter(20, 30); iv.ajouter(10, 15); iv.retirer(25, 27);
    const silence = new Float32Array(16000);
    const voix = new Float32Array(16000).map((_, i) => 0.2 * Math.sin(i / 3));
    const wav = STP.wav16(new Float32Array([0, 0.5, -1]));
    return {
      grille: { k0: g.k0, n: g.data.length, min: Math.min(...g.data), max: Math.max(...g.data) },
      intervalles: iv.liste, trou: iv.trou(5), suivant: iv.suivant(16), contient: iv.contenant(26),
      voix: [STP.voixPresente(silence), STP.voixPresente(voix)],
      wav: { taille: wav.length, riff: String.fromCharCode(...wav.slice(0, 4)), echantillons: [...new Int16Array(wav.buffer.slice(44))] },
    };
  });
  expect(r.grille).toEqual({ k0: 16000, n: 320, min: 0.5, max: 0.5 });
  expect(r.intervalles).toEqual([[0, 15], [20, 25], [27, 30]]);
  expect(r.trou).toBe(15);
  expect(r.suivant).toBe(20);
  expect(r.contient).toBeNull();
  expect(r.voix).toEqual([false, true]);
  expect(r.wav).toEqual({ taille: 50, riff: 'RIFF', echantillons: [0, 16384, -32767] });
});

test('Recalage (calcul seul, sur la vraie voix du film) : décalages et vitesses retrouvés au centième ; un fichier sans rapport est refusé', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const wav = new DataView(await (await fetch('/medias/parole.wav')).arrayBuffer());
    let p = 12, sr = 16000, debut = 0, taille = 0;
    while (p + 8 <= wav.byteLength) {
      const id = String.fromCharCode(wav.getUint8(p), wav.getUint8(p + 1), wav.getUint8(p + 2), wav.getUint8(p + 3)), t = wav.getUint32(p + 4, true);
      if (id === 'fmt ') sr = wav.getUint32(p + 12, true);
      if (id === 'data') { debut = p + 8; taille = t; break; }
      p += 8 + t + (t % 2);
    }
    const n = Math.floor(taille / 2), mono = new Float32Array(n);
    for (let i = 0; i < n; i++) mono[i] = wav.getInt16(debut + i * 2, true) / 32768;
    const voix = (de, a) => {   // le son de de à a secondes, par morceaux de 0,7 s comme le décodeur
      const v = new STP.Voix();
      for (let t = de; t < a; t += 0.7) {
        const i0 = Math.floor(t * sr), i1 = Math.min(n, Math.floor(Math.min(a, t + 0.7) * sr));
        const g = STP.versGrille(i0 / sr, sr, mono.subarray(i0, i1));
        if (g) v.ajouterBloc(g.k0, g.data);
      }
      return v;
    };
    const vraies = STP.lireSousTitres(await (await fetch('/medias/film.srt')).text());
    const fichier = (a, b) => vraies.map((c) => ({ ...c, debut: (c.debut - b) / a, fin: (c.fin - b) / a }));
    const tout = voix(0, 101.3), debut30 = voix(0, 30);
    const cas = [[tout, 1, 0], [tout, 1, -2.4], [tout, 1, 7.1], [tout, 23.976 / 25, 0.9], [tout, 25 / 23.976, -1.3], [debut30, 1, -2.4]]
      .map(([v, a, b]) => { const x = STP.aligner(v, fichier(a, b)); return x && { a, b, echelle: x.echelle, decalage: x.decalage }; });
    let graine = 11, t = 2;
    const hasard = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
    const auHasard = vraies.map((c) => { const d = c.fin - c.debut, x = { debut: t, fin: t + d }; t += d + 0.5 + hasard() * 6; return x; });
    return { cas, hasard: STP.aligner(tout, auHasard, { detail: true }), silence: STP.aligner(voix(0, 1), vraies, { detail: true }) };
  });
  for (const c of r.cas) {
    expect(c).not.toBeNull();
    expect(c.echelle).toBeCloseTo(c.a, 6);
    expect(Math.abs(c.decalage - c.b)).toBeLessThanOrEqual(0.05);
  }
  expect(r.hasard.ok).toBe(false);   // des répliques sans rapport avec le son : on ne déplace rien
  expect(r.silence).toMatchObject({ ok: false, raison: 'peu de son' });
});

// Demande du 30 nov. : « ça a écrit une phrase, mais la phrase n'a jamais été dite ; c'était juste de la musique ».
test('Whisper : phrases inventées connues, répétitions en boucle et réponses très peu sûres écartées ; la confiance est gardée', async ({ page }) => {
  const r = await page.evaluate(() => STP.repliquesDepuisWhisper([
    { start: 0, end: 2, text: ' Sous-titrage Société Radio-Canada', no_speech_prob: 0.1, avg_logprob: -0.3 },
    { start: 2, end: 4, text: " Abonnez-vous et n'oubliez pas de liker !", no_speech_prob: 0.1, avg_logprob: -0.3 },
    { start: 4, end: 6, text: ' la la la la la la la la la la la la', no_speech_prob: 0.1, avg_logprob: -0.3, compression_ratio: 3.1 },
    { start: 6, end: 8, text: ' Quelque chose de très incertain.', no_speech_prob: 0.1, avg_logprob: -1.3 },
    { start: 8, end: 10, text: ' Merci.', no_speech_prob: 0.05, avg_logprob: -0.25, compression_ratio: 0.8 },
    { start: 10, end: 12, text: ' Je ne détecte aucun biorythme.', no_speech_prob: 0.4, avg_logprob: -0.6 },
  ], [], 0));
  expect(r.map((c) => c.texte)).toEqual(['Merci.', 'Je ne détecte aucun biorythme.']);   // « Merci. » se dit aussi pour vrai
  expect(r.map((c) => c.confiance)).toEqual([{ lp: -0.25, nsp: 0.05 }, { lp: -0.6, nsp: 0.4 }]);
});

// Demande du 1er déc. : « les paroles doivent toujours primer sur la musique ». La règle du 30 nov. qui écartait une
// réplique incertaine sur un son « rythmé » est retirée : au moindre doute, la réplique est gardée.
test('Voix ou musique : une « réplique » sur une musique tenue est écartée, sur une voix ou un son rythmé gardée ; la musique sans parole est repérée', async ({ page }) => {
  const r = await page.evaluate(() => {
    const F = STP.FREQ, pcm = new Float32Array(15 * F);
    // 0-5 s : musique tenue (mélodie continue) ; 5-10 s : « voix » (syllabes de 150 ms, creux de 100 ms) ;
    // 10-15 s : musique rythmée (notes de 400 ms, creux de 100 ms)
    for (let i = 0; i < 5 * F; i++) pcm[i] = 0.2 * Math.sin(2 * Math.PI * (392 + 98 * Math.floor((i / F) * 2 % 4)) * i / F);
    for (let i = 5 * F; i < 10 * F; i++) { const p = ((i - 5 * F) / F) % 0.25; pcm[i] = p < 0.15 ? 0.3 * Math.sin(2 * Math.PI * 220 * i / F) : 0; }
    for (let i = 10 * F; i < 15 * F; i++) { const p = ((i - 10 * F) / F) % 0.5; pcm[i] = p < 0.4 ? 0.2 * Math.sin(2 * Math.PI * 330 * i / F) : 0; }
    const sur = { lp: -0.2, nsp: 0.02 }, incertain = { lp: -0.7, nsp: 0.4 };
    const c = (debut, fin, texte, confiance) => ({ debut, fin, texte, confiance });
    const creux = [[0, 5], [5, 10], [10, 15]].map(([a, b]) => +STP.partCreux(pcm, a * F, b * F).toFixed(2));
    const syllabes = [[0, 5], [5, 10], [10, 15]].map(([a, b]) => +STP.creuxVoix(pcm, a * F, b * F).toFixed(2));
    const tri = (reps) => STP.trierVoixMusique(reps, pcm, 100);   // l'extrait commence à 100 s dans la vidéo
    return {
      creux, syllabes,
      surMusiqueTenue: tri([c(100.5, 104.5, 'Phrase inventée.', sur)]),
      surVoix: tri([c(105.2, 109.8, 'Une vraie réplique.', incertain)]),
      surRythmeIncertain: tri([c(110.2, 114.8, 'Phrase inventée.', incertain)]).repliques.length,
      surRythmeSur: tri([c(110.2, 114.8, 'Paroles de la chanson.', sur)]).repliques.length,
    };
  });
  expect(r.creux[0]).toBeLessThan(0.12);                                  // témoin : la mesure voit la musique tenue…
  expect(r.creux[1]).toBeGreaterThan(0.3);                                // …la voix…
  expect(r.creux[2]).toBeGreaterThanOrEqual(0.12); expect(r.creux[2]).toBeLessThan(0.22);   // …et la musique rythmée entre les deux
  expect(r.syllabes[0]).toBeLessThan(0.04);                               // dans la bande de la voix : aucune syllabe dans la musique tenue…
  expect(r.syllabes[1]).toBeGreaterThan(0.1);                             // …des syllabes dans la voix
  expect(r.surMusiqueTenue.repliques).toEqual([]);                        // inventée sur la musique : écartée même « sûre »
  expect(r.surMusiqueTenue.ecartees).toBe(1);
  expect(r.surVoix.repliques.map((x) => x.texte)).toEqual(['Une vraie réplique.']);   // une voix : gardée même incertaine
  expect(r.surRythmeIncertain).toBe(1);                                   // son rythmé : gardé même si Whisper doute (les paroles priment)…
  expect(r.surRythmeSur).toBe(1);                                         // …et s'il est sûr (une chanson)
  // La musique tenue, sans réplique gardée, devient « musique » ; la voix n'en est pas
  const m = r.surVoix.musiques;
  expect(m.length).toBeGreaterThanOrEqual(1);
  expect(m[0]).toMatchObject({ musique: true, texte: '' });
  expect(m[0].debut).toBeLessThan(100.1); expect(m[0].fin).toBeGreaterThan(104.9); expect(m[0].fin).toBeLessThan(105.3);
  expect(m.some((x) => x.debut < 109.5 && x.fin > 105.5)).toBe(false);
});

// Demande du 1er déc. : « il y a une musique en fond, il y a des paroles, mais ça met quand même “Musique” au lieu des
// paroles ». Reproduit avec les vraies voix du film de test : l'écho d'une pièce (comme le son d'un vrai film) et une
// musique de fond. Avant, les creux de la voix étaient comblés et des répliques étaient écartées.
test('Voix ou musique : des répliques dites sur une musique de fond, dans une pièce qui résonne, sont gardées et jamais annoncées « Musique »', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const F = STP.FREQ;
    const reps = (await (await fetch('/medias/repliques.json')).json()).repliques;
    const brut = await (await fetch('/medias/parole.wav')).arrayBuffer();
    const tmp = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(brut);
    const ctx = new OfflineAudioContext(1, Math.ceil(tmp.duration * F), F);
    const src = ctx.createBufferSource(); src.buffer = tmp; src.connect(ctx.destination); src.start();
    const voix = (await ctx.startRendering()).getChannelData(0);
    // L'écho d'une pièce : sept reflets de 30 à 320 ms
    const reflets = [[30, 0.5], [55, 0.45], [85, 0.4], [120, 0.32], [170, 0.25], [240, 0.18], [320, 0.12]];
    const salle = new Float32Array(voix.length);
    for (let i = 0; i < voix.length; i++) {
      let s = 0.8 * voix[i];
      for (const [ms, g] of reflets) { const j = i - Math.round(ms * F / 1000); if (j >= 0) s += g * voix[j]; }
      salle[i] = 0.7 * s;
    }
    let s2 = 0, n = 0;
    for (const x of reps) for (let i = Math.round(x.debut * F); i < Math.round(x.fin * F); i++) { s2 += salle[i] ** 2; n++; }
    const fort = Math.sqrt(s2 / n);
    // Deux musiques de fond : une nappe d'accords 6 dB sous la voix, une mélodie 15 dB sous la voix
    const nappe = (t) => { const k = Math.floor((t / 2) % 4), w = (f) => Math.sin(2 * Math.PI * f * t);
      return (0.05 * w(220 + 27 * k) + 0.04 * w(277 + 30 * k) + 0.04 * w(330 + 33 * k) + 0.03 * w(440 + 54 * k)) * (0.8 + 0.2 * w(0.3)) + 0.08 * w(55 + 7 * k); };
    const melodie = (t) => 0.12 * Math.sin(2 * Math.PI * (392 + 98 * Math.floor((t * 2) % 4)) * t) + 0.08 * Math.sin(2 * Math.PI * (587 + 73 * Math.floor((t * 3) % 3)) * t) + 0.05 * Math.sin(2 * Math.PI * 196 * t);
    const resultat = {};
    for (const [nom, mus, db] of [['nappe', nappe, -6], ['melodie', melodie, -15]]) {
      let m2 = 0; for (let i = 0; i < 20 * F; i++) m2 += mus(i / F) ** 2;
      const g = fort * 10 ** (db / 20) / Math.sqrt(m2 / (20 * F));
      const pcm = new Float32Array(salle.length);
      for (let i = 0; i < pcm.length; i++) pcm[i] = salle[i] + g * mus(i / F);
      const incertain = { lp: -0.7, nsp: 0.4 };
      const tri = STP.trierVoixMusique(reps.map((x) => ({ debut: x.debut, fin: x.fin, texte: x.texte, confiance: incertain })), pcm, 0);
      resultat[nom] = {
        // témoin : l'ancienne règle (creux sur tout le son sous 12 %, ou sous 22 % si Whisper doute) en écartait
        ancienne: reps.filter((x) => STP.partCreux(pcm, Math.round(x.debut * F), Math.round(x.fin * F)) < 0.22).length,
        gardees: tri.repliques.length, total: reps.length,
        musiqueSurParole: tri.musiques.filter((m) => reps.some((x) => m.debut < x.fin && m.fin > x.debut)).length,
        // écoute directe : aucun morceau de 3 ou 8 s qui commence sur une réplique n'est privé de Whisper
        morceauxSautes: reps.flatMap((x) => [3, 8].map((L) => STP.pasUneVoix(pcm, Math.round((x.debut - 0.5) * F), Math.round((x.debut - 0.5 + L) * F)))).filter(Boolean).length,
        // la musique seule reste reconnue : 8 s de musique sans voix
        musiqueSeule: (() => { const p = new Float32Array(8 * F); for (let i = 0; i < p.length; i++) p[i] = g * mus(i / F); return STP.pasUneVoix(p, 0, p.length); })(),
      };
    }
    return resultat;
  });
  for (const nom of ['nappe', 'melodie']) {
    const x = r[nom];
    expect(x.ancienne, nom).toBeGreaterThanOrEqual(1);        // témoin : le cas est bien celui qui faisait défaut
    expect(x.gardees, nom).toBe(x.total);                      // toutes les paroles sont gardées
    expect(x.musiqueSurParole, nom).toBe(0);                   // « Musique » jamais posé sur une parole
    expect(x.morceauxSautes, nom).toBe(0);
    expect(x.musiqueSeule, nom).toBe(true);                    // la musique seule n'est pas prise pour une voix
  }
});

test('À l’écran, une parole passe avant une plage « Musique » qui la chevauche', async ({ page }) => {
  const r = await page.evaluate(() => {
    const l = new STP.Repliques([{ debut: 10, fin: 14, texte: 'Une vraie réplique.' }, { debut: 12, fin: 20, texte: '', musique: true }]);
    const seule = new STP.Repliques([{ debut: 12, fin: 20, texte: '', musique: true }]);
    return { a11: l.active(11).texte, a13: l.active(13).texte, a16: !!l.active(16).musique, seule: !!seule.active(13).musique, apres: l.active(21) };
  });
  expect(r).toEqual({ a11: 'Une vraie réplique.', a13: 'Une vraie réplique.', a16: true, seule: true, apres: null });
});

// Question du 2 déc. : un passage dans une autre langue que le français et l'anglais faisait écrire des mots inventés.
// Comme Netflix : une mention « [en yoruba] » sur le passage, ou rien si Whisper doute.
test('Autre langue : nom de Whisper → code ; mention « [en …] » / « [in …] » sur tout le passage ; rien si Whisper doute', async ({ page }) => {
  const r = await page.evaluate(() => {
    const rep = (debut, fin, lp) => ({ debut, fin, texte: 'mots inventés', confiance: { lp, nsp: 0.02 }, mots: [{ t0: debut, t1: fin }] });
    return {
      codes: ['spanish', 'Yoruba', 'lingala', 'nynorsk', 'es', 'pt-BR', 'jw', 'klingon', '', null].map((x) => STP.codeLangue(x)),
      fr: STP.marquerAutreLangue([rep(10, 12, -0.3), rep(12.5, 15, -0.4)], 'yo', 'fr'),
      en: STP.marquerAutreLangue([rep(3, 4, -0.2)], 'es', 'en'),
      inconnue: STP.marquerAutreLangue([rep(3, 4, -0.2)], null, 'fr'),
      doute: STP.marquerAutreLangue([rep(3, 4, -0.5), rep(5, 6, -0.9)], 'yo', 'fr'),   // moyenne -0,7 : rien
      vide: STP.marquerAutreLangue([], 'yo', 'fr'),
    };
  });
  expect(r.codes).toEqual(['es', 'yo', 'ln', 'nn', 'es', 'pt', 'jv', null, null, null]);
  expect(r.fr).toEqual([{ debut: 10, fin: 15, texte: '[en yoruba]', autreLangue: 'yo', mots: [] }]);
  expect(r.en).toEqual([{ debut: 3, fin: 4, texte: '[in Spanish]', autreLangue: 'es', mots: [] }]);
  expect(r.inconnue[0].texte).toBe('[autre langue]');
  expect(r.doute).toEqual([]);
  expect(r.vide).toEqual([]);
});

// Demande du 2 déc. : la détection des sous-titres déjà dessinés dans l'image. Des images fabriquées ici (1280 × 720),
// dont on analyse le bas comme le fait Réplique (38 % de la hauteur, réduit à 480 px de large).
test('Sous-titres dans l’image : une ligne de texte en bas est reconnue sur des fonds variés ; pas une scène, un grillage, un horizon ni un logo dans un coin', async ({ page }) => {
  const r = await page.evaluate(() => {
    const L = 1280, H = 720, part = 0.38;
    const toile = document.createElement('canvas'); toile.width = L; toile.height = H;
    const g = toile.getContext('2d');
    const bas = document.createElement('canvas'), gb = bas.getContext('2d', { willReadFrequently: true });
    const analyser = () => {
      bas.width = 480; bas.height = Math.round(480 * H * part / L);
      gb.drawImage(toile, 0, H * (1 - part), L, H * part, 0, 0, bas.width, bas.height);
      return STP.texteIncruste(gb.getImageData(0, 0, bas.width, bas.height), part).texte;
    };
    let graine = 7;
    const hasard = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
    const fonds = {
      degrade: () => { const d = g.createLinearGradient(0, 0, L, H); d.addColorStop(0, '#24496b'); d.addColorStop(1, '#c58a4a'); g.fillStyle = d; g.fillRect(0, 0, L, H); },
      scene: () => { g.fillStyle = '#5b6e4f'; g.fillRect(0, 0, L, H); for (let i = 0; i < 160; i++) { g.fillStyle = `hsl(${hasard() * 360}, ${30 + hasard() * 50}%, ${15 + hasard() * 70}%)`; g.fillRect(hasard() * L, hasard() * H, 20 + hasard() * 180, 20 + hasard() * 180); } },
      clair: () => { g.fillStyle = '#d9d4cc'; g.fillRect(0, 0, L, H); },
      sombre: () => { g.fillStyle = '#141414'; g.fillRect(0, 0, L, H); },
    };
    const ecrire = (texte, { y = 668, taille = 44, couleur = '#fff', contour = true } = {}) => {
      g.font = `bold ${taille}px Arial, sans-serif`; g.textAlign = 'center';
      if (contour) { g.lineJoin = 'round'; g.lineWidth = Math.round(taille / 5.5); g.strokeStyle = '#000'; g.strokeText(texte, L / 2, y); }
      else { g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 6; g.shadowOffsetX = 2; g.shadowOffsetY = 2; }
      g.fillStyle = couleur; g.fillText(texte, L / 2, y);
      g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0;
    };
    const cas = {};
    fonds.degrade(); ecrire('There shall be showers of blessings'); cas.blancCerneSurDegrade = analyser();
    fonds.scene(); ecrire('Where are you going with that bag?'); cas.blancCerneSurScene = analyser();
    fonds.sombre(); ecrire('Nobody moves until I say so!', { couleur: '#ffe14d', contour: false }); cas.jauneOmbreSurSombre = analyser();
    fonds.scene(); ecrire('Mama, please forgive me.', { taille: 30 }); cas.petitTexte = analyser();
    fonds.scene(); ecrire('Is this the road to the village?', { y: 612 }); ecrire('No, it is the other way.', { y: 668 }); cas.deuxLignes = analyser();
    fonds.clair(); ecrire('Bring the car, quickly.', { contour: false }); cas.blancSansContourSurClair = analyser();   // limite connue : rien ne le distingue
    fonds.scene(); cas.sceneSansTexte = analyser();
    fonds.sombre(); g.fillStyle = '#f4f4f4'; for (let x = 0; x < L; x += 26) g.fillRect(x, 470, 11, 250); cas.grillage = analyser();   // très contrasté, mais bien trop haut pour une ligne
    fonds.sombre(); g.fillStyle = '#f4f4f4'; for (let x = 0; x < L; x += 26) g.fillRect(x, 640, 11, 34); cas.rangeeDeTraits = analyser();   // une rangée de traits réguliers, de la hauteur d'une ligne
    fonds.sombre(); g.fillStyle = '#e8eef5'; g.fillRect(0, 0, L, 560); cas.horizon = analyser();
    fonds.scene(); g.font = 'bold 30px Arial'; g.textAlign = 'right'; g.lineWidth = 6; g.strokeStyle = '#000'; g.strokeText('CHAINE', L - 30, 690); g.fillStyle = '#fff'; g.fillText('CHAINE', L - 30, 690); cas.logoDansUnCoin = analyser();
    fonds.degrade(); ecrire('Nobody moves until I say so!', { y: 300 }); cas.texteAuMilieu = analyser();   // pas dans le bas
    g.fillStyle = '#fff'; g.fillRect(0, 0, L, H); ecrire('New ideas every weekday', { couleur: '#222', contour: false }); cas.cartonSombreSurBlanc = analyser();   // vu le 2 déc. : le carton d'une conférence TED
    // Une courte rangée de traits clairs irréguliers, entourée de rangées un peu moins denses (une texture qui s'estompe :
    // une rambarde, une foule au loin) : pas une ligne qui se détache (mesuré le 3 déc. : 24 bords par rangée dedans,
    // 8 à 12 autour ; sans la règle « autour », elle passait pour du texte)
    fonds.sombre(); { let gr = 11; const h2 = () => { gr = (gr * 16807) % 2147483647; return gr / 2147483647; }; const traits = (n, y, h) => { for (let k = 0; k < n; k++) { const x = 540 + (k + h2() * 0.6) * (200 / n); g.fillStyle = '#f2f2f2'; g.fillRect(Math.round(x), y, 3 + Math.floor(h2() * 3), h); } }; traits(9, 640, 34); traits(4, 612, 28); traits(4, 674, 28); } cas.textureQuiSEstompe = analyser();
    // Des colonnes claires irrégulières, très hautes (des arbres, une bibliothèque) : bien trop haut pour une ligne
    fonds.sombre(); { let x = 300; g.fillStyle = '#f2f2f2'; while (x < 980) { const w = 3 + Math.floor(hasard() * 6); g.fillRect(x, 470, w, 250); x += w + 4 + Math.floor(hasard() * 14); } } cas.colonnesHautes = analyser();
    // Un titre calé à gauche (un documentaire) : pas centré
    fonds.scene(); g.font = 'bold 44px Arial'; g.textAlign = 'left'; g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.strokeText('A journey through the ocean', 70, 668); g.fillStyle = '#fff'; g.fillText('A journey through the ocean', 70, 668); cas.texteAGauche = analyser();
    // Deux groupes de mots aux deux bouts, rien au milieu (le lieu et la date d'une conférence TED, vu le 2 déc.)
    fonds.scene(); g.font = 'bold 40px Arial'; g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.fillStyle = '#fff'; g.textAlign = 'left'; g.strokeText('JUNE 2013', 150, 668); g.fillText('JUNE 2013', 150, 668); g.textAlign = 'right'; g.strokeText('EDINBURGH', 1130, 668); g.fillText('EDINBURGH', 1130, 668); cas.motsAuxDeuxBouts = analyser();
    return cas;
  });
  expect(r).toEqual({
    blancCerneSurDegrade: true, blancCerneSurScene: true, jauneOmbreSurSombre: true, petitTexte: true, deuxLignes: true,
    blancSansContourSurClair: false, sceneSansTexte: false, grillage: false, rangeeDeTraits: false, horizon: false, logoDansUnCoin: false, texteAuMilieu: false, cartonSombreSurBlanc: false, textureQuiSEstompe: false, colonnesHautes: false, texteAGauche: false, motsAuxDeuxBouts: false,
  });
});

test('Sous-titres dans l’image, sur la durée : des répliques qui changent → décidé ; un logo, ou le nom de l’orateur quelques secondes → non', async ({ page }) => {
  const r = await page.evaluate(() => {
    const L = 1280, H = 720, part = 0.38;
    const toile = document.createElement('canvas'); toile.width = L; toile.height = H;
    const g = toile.getContext('2d');
    const bas = document.createElement('canvas'), gb = bas.getContext('2d', { willReadFrequently: true });
    const image = (texte, teinte) => {
      g.fillStyle = `hsl(${teinte}, 45%, 40%)`; g.fillRect(0, 0, L, H);
      if (texte) { g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.strokeText(texte, L / 2, 668); g.fillStyle = '#fff'; g.fillText(texte, L / 2, 668); }
      bas.width = 480; bas.height = Math.round(480 * H * part / L);
      gb.drawImage(toile, 0, H * (1 - part), L, H * part, 0, 0, bas.width, bas.height);
      return STP.texteIncruste(gb.getImageData(0, 0, bas.width, bas.height), part);
    };
    const REPLIQUES = ['There shall be showers of blessings', 'Where are you going?', 'I told you, we leave tonight.', 'Nobody moves until I say so!'];
    const repliques = new STP.SuiviIncruste(), logo = new STP.SuiviIncruste(), orateur = new STP.SuiviIncruste();
    let quand = null;
    for (let i = 0; i < 40; i++) {
      const t = 10 + i * 0.7, k = Math.floor(i / 3);
      // Une réplique toutes les 2,1 s, avec un vide entre deux
      if (repliques.ajouter(image(i % 3 === 2 ? '' : REPLIQUES[k % REPLIQUES.length], i * 17), t) && quand === null) quand = i;
      // Un logo, même s'il disparaît par moments (l'image derrière change)
      logo.ajouter(image(i % 5 === 4 ? '' : 'CHAINE EXEMPLE - EMISSION DU SOIR', i * 17), t);
      // Le nom de l'orateur, puis le lieu, pendant 10 s, puis plus rien (vu chez TED le 2 déc.)
      orateur.ajouter(image(i < 7 ? 'KELLY MCGONIGAL' : i < 14 ? 'JUNE 2013    EDINBURGH SCOTLAND' : '', i * 17), t);
    }
    return { repliques: repliques.detecte, quand, logo: logo.detecte, positifsLogo: logo.positifs(), renouvLogo: logo.renouvellements(), orateur: orateur.detecte, lignesOrateur: orateur.renouvellements() };
  });
  expect(r.repliques).toBe(true);
  expect(r.quand).toBeGreaterThanOrEqual(20);   // pas avant 15 s de répliques…
  expect(r.quand).toBeLessThan(28);              // …mais peu après
  expect(r.logo).toBe(false);
  expect(r.positifsLogo).toBe(16);   // témoin : le logo est bien vu comme du texte (16 des 20 derniers échantillons)…
  expect(r.renouvLogo).toBe(1);      // …mais il ne change jamais, même quand il revient
  expect(r.orateur).toBe(false);
  expect(r.lignesOrateur).toBe(2);   // témoin : deux lignes différentes vues, en 10 s seulement
});

// Demande du 4 déc. : « ♪ les paroles ♪ » quand on chante, comme YouTube et Netflix ; « Musique » quand il n'y a que de
// la musique ; un dialogue sur une musique reste un dialogue. Voix fabriquées ici (16 kHz) : chantée = syllabes tenues
// sur des notes (vibrato) ; parlée = syllabes courtes dont la hauteur glisse, avec des silences entre elles.
const VOIX = `
  window.__voix = (duree, hauteurDe, sonne) => {
    const F = STP.FREQ, x = new Float32Array(Math.round(duree * F));
    let phase = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / F, f0 = hauteurDe(t);
      phase += 2 * Math.PI * f0 / F;
      if (!sonne(t)) continue;
      let s = 0;
      for (let k = 1; k <= 12; k++) { const fk = k * f0, g = Math.exp(-((fk - 700) ** 2) / (2 * 250 ** 2)) + 0.7 * Math.exp(-((fk - 1200) ** 2) / (2 * 300 ** 2)) + 0.15; s += g * Math.sin(k * phase) / k; }
      x[i] = 0.2 * s;
    }
    return x;
  };
  // Chantée : notes de 0,45 à 0,7 s, vibrato 6 Hz ± 0,4 demi-ton, 60 ms entre les syllabes
  window.__chantee = (duree) => {
    const notes = [220, 247, 262, 294, 262, 247, 220, 196, 220, 262, 294, 330, 294, 262];
    const b = []; let t = 0, k = 0;
    while (t < duree) { const d = 0.45 + ((k * 7) % 5) * 0.06; b.push([t, t + d, notes[k++ % notes.length]]); t += d + 0.06; }
    return __voix(duree, (t) => { const n = b.find((x) => t >= x[0] && t < x[1] + 0.06) || b[b.length - 1]; return n[2] * Math.pow(2, 0.4 * Math.sin(2 * Math.PI * 6 * t) / 12); }, (t) => b.some((x) => t >= x[0] && t < x[1]));
  };
  // Parlée : syllabes de 0,15 à 0,25 s dont la hauteur glisse de ± 3 demi-tons, silences de 50 à 120 ms
  window.__parlee = (duree) => {
    const s = []; let t = 0, k = 0;
    while (t < duree) { const d = 0.15 + ((k * 3) % 5) * 0.025, f = 140 * Math.pow(2, (((k * 5) % 7) - 3) / 12), g = ((k * 3) % 7) - 3; s.push([t, t + d, f, g]); t += d + 0.05 + ((k * 2) % 4) * 0.023; k++; }
    return __voix(duree, (t) => { const y = s.find((b) => t >= b[0] && t < b[1] + 0.12) || s[s.length - 1]; return y[2] * Math.pow(2, (y[3] * (t - y[0]) / (y[1] - y[0])) / 12); }, (t) => s.some((b) => t >= b[0] && t < b[1]));
  };`;

test('Chant : les notes de Whisper (♪) marquent des paroles chantées, retirées du texte ; des notes seules ou « [Music] », de la musique sans parole', async ({ page }) => {
  const r = await page.evaluate(() => STP.repliquesDepuisWhisper([
    { start: 0, end: 2, text: ' ♪ I walk along the river ♪', no_speech_prob: 0.05, avg_logprob: -0.3 },
    { start: 2, end: 4, text: ' Bonjour à tous.', no_speech_prob: 0.05, avg_logprob: -0.3 },
    { start: 4, end: 6, text: ' ♪♪', no_speech_prob: 0.05, avg_logprob: -0.3 },
    { start: 6, end: 8, text: ' [Music]', no_speech_prob: 0.05, avg_logprob: -0.3 },
    { start: 8, end: 10, text: ' (musique)', no_speech_prob: 0.05, avg_logprob: -0.3 },
    { start: 10, end: 12, text: ' ♫ Et la nuit tombe', no_speech_prob: 0.05, avg_logprob: -0.3 },
  ], [], 0).map((c) => ({ texte: c.texte, chant: !!c.chant })));
  expect(r).toEqual([
    { texte: 'I walk along the river', chant: true },
    { texte: 'Bonjour à tous.', chant: false },
    { texte: 'Et la nuit tombe', chant: true },
  ]);
});

test('Chant : une voix qui chante tient ses notes, une voix qui parle glisse (mesure des notes tenues)', async ({ page }) => {
  await page.evaluate(VOIX);
  const r = await page.evaluate(() => {
    const ch = __chantee(8), pa = __parlee(8), F = STP.FREQ;
    const mesure = (x) => { const m = STP.notesTenues(x, 0, x.length); return { part: +m.part.toFixed(2), voise: +m.voise.toFixed(1) }; };
    return { chantee: mesure(ch), parlee: mesure(pa), court: STP.notesTenues(ch, 0, 0.3 * F), silence: STP.notesTenues(new Float32Array(3 * F), 0, 3 * F) };
  });
  expect(r.chantee.voise).toBeGreaterThan(5);     // témoin : la hauteur est trouvée
  expect(r.parlee.voise).toBeGreaterThan(3);
  expect(r.chantee.part).toBeGreaterThan(0.8);
  expect(r.parlee.part).toBeLessThan(0.2);
  expect(r.court).toBeNull();                       // trop court pour juger
  expect(r.silence).toEqual({ part: 0, voise: 0 });
});

test('Chant : dans le tri voix/musique, les paroles chantées sont marquées ; un dialogue, même sur une mélodie, ne l’est pas ; sur une musique, seulement si Whisper l’a dit', async ({ page }) => {
  await page.evaluate(VOIX);
  const r = await page.evaluate(() => {
    const F = STP.FREQ, sur = { lp: -0.2, nsp: 0.02 };
    const c = (debut, fin, texte, chant) => ({ debut, fin, texte, confiance: sur, ...(chant ? { chant: true } : {}) });
    const lignes = (d) => [c(d + 0.2, d + 3.2, 'Première ligne.'), c(d + 3.6, d + 6.6, 'Deuxième ligne.'), c(d + 7, d + 9.8, 'Troisième ligne.')];
    const tri = (pcm, reps) => { const t = STP.trierVoixMusique(reps, pcm, 50); return { chant: t.repliques.map((x) => !!x.chant), textes: t.repliques.map((x) => x.texte), ecartees: t.ecartees, chantees: t.chantees, notes: t.notes }; };
    // Un dialogue sur une mélodie d'instrument qui tient ses notes, 6 dB sous la voix (comme une musique de film)
    const parole = __parlee(10), melodie = new Float32Array(10 * F);
    for (let i = 0; i < melodie.length; i++) { const t = i / F, f = [262, 330, 392, 330][Math.floor(t / 1.2) % 4]; melodie[i] = 0.1 * Math.sin(2 * Math.PI * f * t) + 0.05 * Math.sin(4 * Math.PI * f * t); }
    const dialogueSurMelodie = parole.map((x, i) => x + melodie[i]);
    // Deux phrases, et la mélodie SEULE entre elles (3,2 à 6,6 s) : c'est là qu'une mesure sur tout l'extrait se trompait
    const entrePhrases = parole.map((x, i) => (i > 3.2 * F && i < 6.6 * F ? 0 : x) + melodie[i]);
    // Une musique tenue, sans voix (accord continu) : là où Whisper « entend » parfois des paroles
    const accord = new Float32Array(10 * F);
    for (let i = 0; i < accord.length; i++) { const t = i / F; accord[i] = 0.12 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t)); }
    return {
      chantee: tri(__chantee(10), lignes(50)),
      parlee: tri(__parlee(10), lignes(50)),
      dialogueSurMelodie: tri(dialogueSurMelodie, lignes(50)),
      entrePhrases: tri(entrePhrases, [c(50.2, 53.2, 'Première phrase.'), c(56.6, 59.8, 'Deuxième phrase.')]),
      // Une phrase dite, puis la mélodie seule où Whisper « entend » des phrases (vu au test « Musique sans parole » :
      // la réplique de 64 s s'affichait « ♪ … ♪ » quand l'extrait mordait sur la musique qui suit)
      phrasePuisMelodie: tri(parole.map((x, i) => (i < 3.6 * F ? x : melodie[i])), [c(50.2, 53.2, 'Phrase dite.'), c(54.2, 56.8, 'Inventée.'), c(57.2, 59.8, 'Inventée encore.')]),
      extraitEntier: STP.notesTenues(entrePhrases, 0, entrePhrases.length).part,
      melodieSeule: STP.notesTenues(melodie, 0, melodie.length).part,
      accordSansNotes: tri(accord, lignes(50)),
      melodieSansNotes: tri(melodie, lignes(50)),
      accordAvecNotes: tri(accord, [c(50.2, 53.2, 'Paroles marquées', true), c(53.6, 56.6, 'Paroles voisines.'), c(57, 59.8, 'Paroles voisines encore.')]),
    };
  });
  expect(r.chantee.chant).toEqual([true, true, true]);                 // chantées : toutes marquées
  expect(r.chantee.notes).toBeGreaterThan(0.8);
  expect(r.parlee.chant).toEqual([false, false, false]);               // parlées : aucune
  expect(r.melodieSeule).toBeGreaterThan(0.5);                         // témoin : la mélodie seule tient bien ses notes…
  expect(r.dialogueSurMelodie.chant).toEqual([false, false, false]);   // …mais le dialogue par-dessus reste un dialogue
  expect(r.dialogueSurMelodie.textes).toHaveLength(3);
  expect(r.extraitEntier).toBeGreaterThanOrEqual(0.3);                 // témoin : mesurée sur tout l'extrait, la mélodie entre les phrases ferait « chanter »…
  expect(r.entrePhrases.chant).toEqual([false, false]);               // …mesurée là où l'on parle, non
  expect(r.phrasePuisMelodie.ecartees).toBe(2);                        // les phrases inventées sur la mélodie : écartées…
  expect(r.phrasePuisMelodie.textes).toEqual(['Phrase dite.']);
  expect(r.phrasePuisMelodie.chant).toEqual([false]);                  // …et leur mélodie ne fait pas « chanter » la phrase dite
  expect(r.accordSansNotes.textes).toEqual([]);                        // phrases « entendues » sur une musique : écartées (30 nov.)
  expect(r.accordSansNotes.ecartees).toBe(3);
  expect(r.melodieSansNotes.ecartees).toBe(3);                         // une mélodie d'instrument tient ses notes (melodieSeule)…
  expect(r.melodieSansNotes.textes).toEqual([]);                       // …mais sans les notes de Whisper, rien n'y devient « chanté »
  expect(r.accordAvecNotes.textes).toEqual(['Paroles marquées', 'Paroles voisines.', 'Paroles voisines encore.']);   // Whisper a dit « chanté » : gardées
  expect(r.accordAvecNotes.chant).toEqual([true, true, true]);
});

test('Chant : un passage chanté dans une autre langue reste chanté (« ♪ [en yoruba] ♪ »)', async ({ page }) => {
  const r = await page.evaluate(() => {
    const rep = (debut, fin, chant) => ({ debut, fin, texte: 'mots', confiance: { lp: -0.3, nsp: 0.02 }, mots: [], ...(chant ? { chant: true } : {}) });
    return { chante: STP.marquerAutreLangue([rep(10, 12, true), rep(12.5, 15, true)], 'yo', 'fr')[0], parle: STP.marquerAutreLangue([rep(10, 12, true), rep(12.5, 15, false)], 'yo', 'fr')[0] };
  });
  expect(r.chante).toEqual({ debut: 10, fin: 15, texte: '[en yoruba]', autreLangue: 'yo', mots: [], chant: true });
  expect(r.parle.chant).toBeUndefined();
});
