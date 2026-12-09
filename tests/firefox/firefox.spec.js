// Demande du 24 nov. : « j'utilise principalement Firefox ». Le paquet .xpi, installé dans le vrai Firefox Developer
// Edition (piloté par WebDriver BiDi, voir bidi.mjs), avec les mêmes pages et la même fausse API de Groq que pour Chrome.
// Lancer : npm run test:firefox (Firefox Developer Edition doit être installé ; variable FIREFOX pour un autre chemin).
import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { lancerFirefox, UUID } from './bidi.mjs';
import { fabriquerPaquet, zip } from '../../outils/paquet.mjs';
import { lireZip } from '../../outils/signer.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRT = readFileSync(join(RACINE, 'tests', 'medias', 'film.srt'), 'utf8');
const BASE = 'http://127.0.0.1:4791';
const FAUSSE_API = BASE + '/groq/openai/v1';
let XPI;
// Fabriqué hors de dist/ : là vit le .xpi signé par Mozilla, qu'un test ne doit jamais écraser (vu le 27 nov.)
test.beforeAll(() => { XPI = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-ff-'))).firefox.chemin; });

// Fichier en retard de 2,4 s (même transformation que dans les tests de Chrome)
const enRetard = SRT.trim().split(/\r?\n\r?\n/).map((bloc, i) => {
  const [, temps, ...texte] = bloc.split(/\r?\n/);
  const sec = (x) => { const [h, m, s] = x.trim().replace(',', '.').split(':'); return +h * 3600 + +m * 60 + +s; };
  const hms = (s) => { const ms = Math.round(s * 1000), p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  const [d, f] = temps.split('-->').map(sec);
  return `${i + 1}\n${hms(d + 2.4)} --> ${hms(f + 2.4)}\n${texte.join('\n')}`;
}).join('\n\n') + '\n';

async function avecFirefox(fn, prefs) {
  const ff = await lancerFirefox(prefs);
  try {
    expect(await ff.installer(XPI)).toBe('replique@landrytchouela.com');
    // Une page de l'extension sert d'outil : elle a accès aux API de l'extension (onglets, stockage, messages)
    ff.outil = await ff.onglet(`moz-extension://${UUID}/traduction.html`);
    // Le panneau regarde s'il existe une nouvelle version : sur le faux GitHub du serveur de test, jamais le vrai
    await reglerStockage(ff, { adresseVersions: BASE + '/depot/releases/latest' });
    return await fn(ff);
  } finally { await ff.fermer(); }
}
// Message au script de l'extension dans l'onglet dont l'adresse contient « morceau » (ou dans un de ses cadres)
const envoyer = (ff, morceau, msg, cadre) => ff.executer(ff.outil, async ({ morceau, msg, cadre }) => {
  const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes(morceau));
  if (!t) return null;
  let options = {};
  if (cadre) {
    const k = 'onglet-' + t.id, d = (await browser.storage.session.get(k))[k] || {};
    const c = Object.values(d).find((x) => (x.url || '').includes(cadre));
    if (!c) return null;
    options = { frameId: c.cadreId };
  }
  try { return await browser.tabs.sendMessage(t.id, msg, options); } catch (e) { return null; }
}, { morceau, msg, cadre });
const reglerStockage = (ff, valeurs) => ff.executer(ff.outil, (v) => browser.storage.local.set(v).then(() => true), valeurs);
const allerA = (ff, ctx, t) => ff.executer(ctx, (t) => new Promise((ok) => {
  const v = document.querySelector('video');
  v.addEventListener('seeked', () => setTimeout(ok, 200), { once: true });
  v.currentTime = t;
}), t);
const texteAffiche = (ff, ctx) => ff.executer(ctx, () => {
  const h = document.querySelector('stp-sous-titres');
  return h && h.shadowRoot ? [...h.shadowRoot.querySelectorAll('.boite > span, .boite > .carte > .ligne')].map((l) => l.textContent).join(' ') : null;
});

test('Firefox : le paquet .xpi s’installe ; un fichier .srt s’affiche au bon moment, style Signature et police Inter', async () => {
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm');
    const etat = await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect(etat.ecouteGratuite).toBe(false);   // Firefox 162 : reconnaissance sur l'ordinateur, mais aucune langue téléchargée
    const r = await envoyer(ff, '/pages/video.html', { type: 'fichier', nom: 'film.srt', texte: SRT });
    expect(r.mode).toBe('fichier');
    await allerA(ff, video, 5.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === 'Anywhere. Even without a file.', { message: 'réplique 2' });
    await allerA(ff, video, 8.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === '', { message: 'entre deux répliques' });
    await allerA(ff, video, 3.0);
    const vue = await ff.attendre(() => ff.executer(video, () => {
      const h = document.querySelector('stp-sous-titres'), b = h.shadowRoot.querySelector('.boite');
      const lignes = [...b.querySelectorAll(':scope > .carte > .ligne')].map((l) => l.textContent);
      return lignes.length === 2 ? { classes: b.className, cartes: b.querySelectorAll(':scope > .carte').length, lignes,
        police: [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'STP Inter').map((f) => f.status).join(',') } : null;
    }), { message: 'deux lignes' });
    expect(vue).toEqual({ classes: 'boite signature', cartes: 1, lignes: ['Do you think we can', 'read subtitles anywhere?'], police: 'loaded' });
  });
});

test('Firefox : un fichier en retard de 2,4 s se recale tout seul sur la voix, avant la première réplique', async () => {
  await avecFirefox(async (ff) => {
    await ff.onglet(BASE + '/pages/webm.html');
    await ff.attendre(() => envoyer(ff, '/pages/webm.html', { type: 'etat?' }), { message: 'script de l’extension' });
    await envoyer(ff, '/pages/webm.html', { type: 'fichier', nom: 'en-retard.srt', texte: enRetard });
    const d = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/webm.html', { type: 'debogage' }); return x && x.recalage.etat === 'cale' ? x : null; }, { delai: 30_000, message: 'recalage' });
    expect(d.recalage.source).toBe('pre-ecoute');
    expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.05);
    expect(d.temps).toBeLessThan(1);
  });
});

test('Firefox : vidéo simple (sans pré-écoute) : le fichier se recale pendant la lecture', async () => {
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    await envoyer(ff, '/pages/video.html', { type: 'fichier', nom: 'en-retard.srt', texte: enRetard });
    await ff.executer(video, () => { const v = document.querySelector('video'); v.playbackRate = 2; return v.play().then(() => true); });
    const d = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/video.html', { type: 'debogage' }); return x && x.recalage.etat === 'cale' ? x : null; }, { delai: 50_000, pas: 1000, message: 'recalage pendant la lecture' });
    expect(d.recalage.source).toBe('lecture');
    expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.25);
    expect(await ff.executer(video, () => document.querySelector('video').muted)).toBe(false);
  });
});

test('Firefox : avec une clé Groq, l’IA écoute par la pré-écoute (le seul mode possible ici) et prépare le texte d’avance', async () => {
  await fetch(BASE + '/__journal?vider=1');
  await avecFirefox(async (ff) => {
    await reglerStockage(ff, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    const video = await ff.onglet(BASE + '/pages/webm.html');
    await ff.attendre(() => envoyer(ff, '/pages/webm.html', { type: 'etat?' }), { message: 'script de l’extension' });
    // « Gratuit » est le réglage d'origine : dans Firefox, c'est quand même la pré-écoute qui tourne
    const e = await envoyer(ff, '/pages/webm.html', { type: 'appliquer', reglages: { actif: true, moteur: 'gratuit', langueFilm: 'en', langueSous: 'en' } });
    expect(e.mode).toBe('precis');
    // Avant même la lecture, la pré-écoute annonce son avance (le petit trou de 10 ms au début du son décodé
    // par Firefox ne la coupe pas)
    await ff.attendre(async () => { const x = await envoyer(ff, '/pages/webm.html', { type: 'debogage' }); return x && x.temps < 0.5 && x.pre && x.pre.avance > 30; }, { delai: 40_000, message: 'avance annoncée avant la lecture' });
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    const d = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/webm.html', { type: 'debogage' }); return x && x.repliques.length >= 4 ? x : null; }, { delai: 40_000, message: 'répliques préparées' });
    for (const c of d.repliques.slice(0, 4)) expect(c.texte).toMatch(/^Réplique entendue/);
    expect(d.repliques.filter((c) => c.debut > 5).every((c) => c.pretA < c.debut)).toBe(true);   // prêtes avant la voix
    const journal = await (await fetch(BASE + '/__journal')).json();
    expect(journal.filter((j) => j.type === 'transcription').length).toBeGreaterThan(0);
  });
});

// Mesure du 9 déc. (film de 2 h) : la mémoire de Firefox montait de 5 Mo par minute. Chaque extrait de son partait au
// service de fond en texte, et Firefox gardait ces messages dans deux processus jusqu'à son prochain grand ménage.
// Le relevé est celui de Firefox lui-même (about:memory).
test('Firefox : le son envoyé à transcrire ne reste pas dans la mémoire de la messagerie', async () => {
  await fetch(BASE + '/__journal?vider=1');
  await avecFirefox(async (ff) => {
    await reglerStockage(ff, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    await ff.onglet(BASE + '/pages/webm.html');
    await ff.attendre(() => envoyer(ff, '/pages/webm.html', { type: 'etat?' }), { message: 'script de l’extension' });
    await envoyer(ff, '/pages/webm.html', { type: 'appliquer', reglages: { actif: true, moteur: 'precis', langueFilm: 'en', langueSous: 'en' } });
    const secondes = await ff.attendre(async () => { const j = await (await fetch(BASE + '/__journal')).json(), n = j.filter((x) => x.type === 'transcription').reduce((t, x) => t + (x.duree || 0), 0); return n > 50 ? n : null; }, { delai: 60_000, message: 'plus de 50 s de son transcrites' });
    const chrome = (await ff.envoyer('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts[0].context;
    const garde = await ff.executer(chrome, () => new Promise((ok) => {
      let n = 0;
      Components.classes['@mozilla.org/memory-reporter-manager;1'].getService(Components.interfaces.nsIMemoryReporterManager)
        .getReports((proc, chemin, sorte, unite, octets) => { if (chemin.includes('structured-clone-holder/Messenger')) n += octets; }, null, () => ok(n), null, false);
    }));
    console.log('Son transcrit :', Math.round(secondes), 's ; gardé par la messagerie :', (garde / 1048576).toFixed(2), 'Mo');
    expect(garde).toBeLessThan(secondes * 32_000 * 0.3);   // 32 000 octets par seconde de son : en texte, il en restait 3 à 4 fois plus
  });
});

// Demande du 30 nov. : un relais aussi bon que le mode précis. Dans Firefox, un lecteur qu'on ne peut pas lire d'avance
// n'avait AUCUN relais (pas de reconnaissance du navigateur) : maintenant, Whisper écoute le son joué.
test('Firefox : vidéo qu’on ne peut pas lire d’avance, avec une clé Groq : Whisper écoute en direct, le son de la vidéo reste audible', async () => {
  await fetch(BASE + '/__journal?vider=1');
  await avecFirefox(async (ff) => {
    await reglerStockage(ff, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    const e = await envoyer(ff, '/pages/video.html', { type: 'appliquer', reglages: { actif: true, moteur: 'precis', langueFilm: 'en', langueSous: 'en' } });
    expect(e.mode).toBe('precis');
    expect(e.message).toBe('L’IA écoute en direct : les sous-titres suivent la voix de quelques secondes.');
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    const d = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/video.html', { type: 'debogage' }); return x && x.direct && x.direct.journal.affichees >= 3 ? x : null; }, { delai: 45_000, pas: 1000, message: 'répliques du relais' });
    expect(d.direct.journal.erreurs).toBe(0);
    expect(d.pre).toBeNull();
    expect(d.direct.repliques.filter((c) => !c.musique).every((c) => /^Réplique entendue \d+\.$/.test(c.texte))).toBe(true);
    await ff.attendre(async () => /^Réplique entendue \d+\.$/.test((await texteAffiche(ff, video)) || ''), { delai: 20_000, message: 'réplique à l’écran' });
    expect(await ff.executer(video, () => document.querySelector('video').muted)).toBe(false);
    const journal = await (await fetch(BASE + '/__journal')).json();
    // Aucun morceau ne finit au milieu d'un mot (le suivant peut commencer pile sur un mot : rien n'en est coupé)
    for (const x of journal.filter((j) => j.type === 'transcription')) { expect(x.finParle).toBe(false); expect(x.langue).toBe('en'); }
  });
});

// Demande du 1er déc. : les sous-titres aussi dans la petite fenêtre de Firefox. Elle affiche le texte d'une piste
// « subtitles » en mode « showing » et, sur YouTube, celui du conteneur de sous-titres du lecteur : Réplique tient les
// deux à jour (l'intérieur de la petite fenêtre ne se voit pas d'ici : c'est ce qu'elle reçoit qui est vérifié).
test('Firefox : la petite fenêtre reçoit les sous-titres de Réplique (piste « Réplique » et, sur YouTube, son conteneur) ; rien après l’arrêt', async () => {
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    // Un lecteur à la YouTube : le conteneur que lit la petite fenêtre de Firefox sur YouTube
    await ff.executer(video, () => { const v = document.querySelector('video'); v.parentElement.id = 'movie_player'; const c = document.createElement('div'); c.id = 'ytp-caption-window-container'; v.parentElement.appendChild(c); return true; });
    expect((await envoyer(ff, '/pages/video.html', { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
    const vue = () => ff.executer(video, () => {
      const v = document.querySelector('video'), p = [...v.textTracks].filter((x) => x.label === 'Réplique');
      const boite = document.querySelector('#ytp-caption-window-container .captions-text');
      return {
        pistes: p.length, mode: p[0] ? p[0].mode : null, sorte: p[0] ? p[0].kind : null,
        actifs: p[0] && p[0].activeCues ? [...p[0].activeCues].map((c) => c.text) : null,
        yt: [...document.querySelectorAll('#ytp-caption-window-container .captions-text .caption-visual-line')].map((l) => l.textContent),
        cache: boite ? boite.style.display : null, marque: v.hasAttribute('data-stp-piste'),
      };
    });
    await allerA(ff, video, 5.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === 'Anywhere. Even without a file.', { message: 'réplique 2 sur la page' });
    await ff.attendre(async () => { const x = await vue(); return x.actifs && x.actifs[0] === 'Anywhere. Even without a file.'; }, { message: 'réplique 2 pour la petite fenêtre' });
    expect(await vue()).toEqual({ pistes: 1, mode: 'showing', sorte: 'subtitles', actifs: ['Anywhere. Even without a file.'], yt: ['Anywhere. Even without a file.'], cache: 'none', marque: true });
    // Entre deux répliques : plus rien, nulle part
    await allerA(ff, video, 8.6);
    await ff.attendre(async () => { const x = await vue(); return x.actifs && x.actifs.length === 0 && x.yt.length === 0; }, { message: 'rien entre deux répliques' });
    // Réplique éteinte : sa piste est coupée, rien n'est laissé dans le lecteur
    await envoyer(ff, '/pages/video.html', { type: 'appliquer', reglages: { actif: false } });
    await ff.attendre(async () => { const x = await vue(); return x.mode === 'disabled' && !x.marque && x.yt.length === 0 && x.pistes === 1; }, { message: 'piste coupée à l’arrêt' });
  });
});

// Vu le 1er déc. dans son Firefox : sur une page interne, le panneau disait « Chrome ne laisse pas les extensions… »
test('Firefox : page fermée aux extensions : le panneau nomme Firefox, pas Chrome', async () => {
  // Domaine interdit aux extensions, comme la boutique de Firefox (dans le Firefox de test, l'accès système du pilote
  // ouvre même about:robots aux extensions) : ici, la page de test
  await avecFirefox(async (ff) => {
    await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm');
    const tab = await ff.attendre(() => ff.executer(ff.outil, async () => ((await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html')) || {}).id), { message: 'onglet de la page' });
    const panneau = await ff.onglet(`moz-extension://${UUID}/panneau.html?onglet=${tab}`);
    const vue = await ff.attendre(() => ff.executer(panneau, () => (document.querySelector('#vide').hidden ? null : [document.querySelector('#texte-video').textContent, document.querySelector('#vide-titre').textContent, document.querySelector('#vide-texte').textContent])), { message: 'panneau' });
    expect(vue).toEqual(['Page fermée aux extensions', 'Firefox ne laisse pas les extensions agir sur cette page.', 'C’est le cas des pages de Firefox et de la boutique d’extensions.']);
  }, { 'extensions.webextensions.restrictedDomains': '127.0.0.1' });
});

test('Firefox : sans clé ni fichier, rien ne s’allume pour rien ; le panneau propose la clé au lieu de l’écoute gratuite', async () => {
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    // Témoin : la vidéo joue vraiment, avec le son (ce qui, dans Chrome, allume l'écoute gratuite)
    await ff.attendre(() => ff.executer(video, () => { const v = document.querySelector('video'); return v.currentTime > 1.5 && !v.muted; }), { message: 'lecture avec le son' });
    const etat = await envoyer(ff, '/pages/video.html', { type: 'etat?' });
    expect(etat.mode).toBe('arret');
    expect(etat.message).toBe('');
    const tab = await ff.executer(ff.outil, async () => (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html')).id);
    const panneau = await ff.onglet(`moz-extension://${UUID}/panneau.html?onglet=${tab}`);
    const vue = await ff.attendre(() => ff.executer(panneau, () => {
      if (document.querySelector('#reglages').hidden) return null;
      return { moteur: document.querySelector('#choix-moteur').hidden, note: document.querySelector('#note-moteur').textContent, cle: !document.querySelector('#bloc-cle').hidden, langues: !document.querySelector('#bloc-langues-ff').hidden, titre: document.querySelector('h1').textContent };
    }), { message: 'panneau' });
    // Un choix à la fois : les langues d'abord ; la clé Groq derrière « Plutôt ma clé Groq »
    expect(vue).toEqual({ moteur: true, note: 'Firefox écoute gratuitement une fois ses langues téléchargées. Un fichier .srt marche aussi.', cle: false, langues: true, titre: 'Réplique' });
    await ff.executer(panneau, () => { document.querySelector('#plutot-cle').click(); return true; });
    expect(await ff.executer(panneau, () => !document.querySelector('#bloc-cle').hidden && document.activeElement.id)).toBe('cle');

    // Vu le 27 nov. dans le vrai Firefox : panneau plus haut que permis, barre de défilement, contenu coupé à droite
    // (« English », « Un fichier », « Enregistrer ») ; puis, corrigé trop vite, panneau ouvert trop large avec une bande
    // vide à droite (Firefox l'ouvre à la largeur « naturelle » du contenu). Le corps a donc une largeur fixe, au plus
    // 600 px de haut (le maximum d'un panneau), et c'est lui qui défile. Réglages fins ouverts, il défile vraiment :
    // rien ne dépasse à droite de sa zone utile.
    const debord = await ff.executer(panneau, () => {
      const b = document.body, cs = getComputedStyle(b);
      document.querySelector('#fins').open = true;
      const droite = b.getBoundingClientRect().left + b.clientWidth;   // sans la barre de défilement
      const coupes = [...document.querySelectorAll('button, input, label, .carte, .seg')].filter((el) => el.offsetParent && el.getBoundingClientRect().right > droite + 0.5)
        .map((el) => (el.id || el.textContent.trim().slice(0, 20)) + ' ' + Math.round(el.getBoundingClientRect().right) + '>' + Math.round(droite));
      return { largeur: cs.width, hauteurMax: cs.maxHeight, defilement: cs.overflowY, gouttiere: cs.scrollbarGutter, defile: b.scrollHeight > b.clientHeight, horizontal: b.scrollWidth > b.clientWidth, coupes, hauteurCorps: b.getBoundingClientRect().height <= 600 };
    });
    expect(debord).toEqual({ largeur: '344px', hauteurMax: '600px', defilement: 'auto', gouttiere: 'stable', defile: true, horizontal: false, coupes: [], hauteurCorps: true });
  });
});

test('Firefox : lecteur intégré d’un autre site : réglages rangés sous le site visité, raccourci transmis jusqu’au cadre', async () => {
  await avecFirefox(async (ff) => {
    await ff.onglet(BASE + '/pages/cadre.html');
    const etat = await ff.attendre(() => envoyer(ff, '/pages/cadre.html', { type: 'etat?' }, 'localhost:4791/pages/video.html'), { message: 'script dans le cadre' });
    expect(etat.cadre).toBe(true);
    // Témoin : comme dans les Firefox 140 à 14x, le cadre ignore le site qui l'affiche (Firefox 151, lui, a ancestorOrigins)
    const vu = await ff.executer(ff.outil, async () => {
      const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/cadre.html'));
      const r = await browser.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, func: () => (location.href.includes('/pages/video.html') ? typeof location.ancestorOrigins : 'page') });
      return r.map((x) => x.result);
    });
    expect(vu).toContain('undefined');
    expect(etat.site).toBe('127.0.0.1');   // donc demandé au service de fond
    await envoyer(ff, '/pages/cadre.html', { type: 'fichier', nom: 'film.srt', texte: SRT }, 'localhost:4791/pages/video.html');
    // Le raccourci « plus tard », comme Chrome le remet au service de fond
    await ff.executer(ff.outil, async () => {
      const fond = await browser.runtime.getBackgroundPage();
      const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/cadre.html'));
      await fond.executerCommande('plus-tard', t);
      return true;
    });
    const d = await ff.attendre(() => envoyer(ff, '/pages/cadre.html', { type: 'debogage' }, 'localhost:4791/pages/video.html'), { message: 'débogage du cadre' });
    expect(d.decalage).toBeCloseTo(0.1, 5);
  }, { 'dom.location.ancestorOrigins.enabled': false });
});

// Demande du 25 nov. : « trouver le .srt tout seul », dans Firefox aussi (son navigateur) : sans clé Groq ni fichier
// déposé, la clé OpenSubtitles suffit pour avoir des sous-titres, recalés sur la voix.
test('Firefox : avec une clé OpenSubtitles, le fichier du film est trouvé tout seul et recalé sur la voix', async () => {
  await fetch(BASE + '/__opensubtitles', { method: 'POST', body: JSON.stringify({ candidats: [{ id: 12, nom: 'Mon.Film.2019.FR', texte: enRetard, telechargements: 500 }] }) });
  await avecFirefox(async (ff) => {
    await reglerStockage(ff, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: BASE + '/opensubtitles/api/v1', osDureeMin: 0, defauts: { langueSous: 'fr' } });
    const video = await ff.onglet(BASE + '/pages/webm.html');
    await ff.attendre(() => ff.executer(video, () => !!(window.__lecteur && window.__lecteur.fini)), { message: 'lecteur prêt' });
    await ff.attendre(() => envoyer(ff, '/pages/webm.html', { type: 'etat?' }), { message: 'script de l’extension' });
    // Un film, avec le son : Réplique s'allume seul, cherche, et recale
    await ff.executer(video, () => { document.title = 'Mon Film (2019) - Regarder en VF | Lecteur'; const v = document.querySelector('video'); v.muted = false; return v.play().then(() => true); });
    const e = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/webm.html', { type: 'etat?' }); return x && x.fichier && x.fichier.recalage === 'cale' ? x : null; }, { delai: 40_000, message: 'fichier trouvé et calé' });
    expect(e.fichier).toMatchObject({ nom: 'Mon.Film.2019.FR', trouve: true });
    expect(e.recherche).toEqual({ etat: 'trouve', titre: 'Mon Film', essais: 1 });
    const d = await envoyer(ff, '/pages/webm.html', { type: 'debogage' });
    expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.05);
  });
});

// Un vrai clic, comme la personne (Firefox n'accepte de télécharger une langue qu'après un geste de sa part)
async function cliquer(ff, ctx, sel) {
  const p = await ff.executer(ctx, (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
  await ff.envoyer('input.performActions', { context: ctx, actions: [{ type: 'pointer', id: 'souris', parameters: { pointerType: 'mouse' }, actions: [
    { type: 'pointerMove', x: p.x, y: p.y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
}

// Firefox 162 (vu le 25 nov.) : sa reconnaissance vocale marche sur l'ordinateur, une fois ses langues téléchargées.
// Le panneau le propose, d'un clic. Le vrai téléchargement passe par Mozilla (plusieurs minutes) : il est remplacé ici,
// et on vérifie ce qui est demandé à Firefox, et que la demande part bien d'un geste de la personne.
test('Firefox 162 : le panneau propose de télécharger le français et l’anglais pour l’écoute gratuite, d’un vrai clic', async () => {
  await avecFirefox(async (ff) => {
    await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    const etat = await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect(etat.ecouteGratuite).toBe(false);
    expect(etat.languesFirefox).toEqual({ 'fr-FR': 'downloadable', 'en-US': 'downloadable' });   // Firefox neuf : aucune langue
    const tab = await ff.executer(ff.outil, async () => (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html')).id);
    const panneau = await ff.onglet(`moz-extension://${UUID}/panneau.html?onglet=${tab}`);
    await ff.attendre(() => ff.executer(panneau, () => !document.querySelector('#bloc-langues-ff').hidden), { message: 'carte des langues' });
    await ff.executer(panneau, () => {
      window.__demandes = [];
      window.SpeechRecognition.install = async (o) => { window.__demandes.push({ ...o, geste: navigator.userActivation.isActive }); return true; };
      return true;
    });
    await cliquer(ff, panneau, '#telecharger-langues');
    const fini = await ff.attendre(() => ff.executer(panneau, () => { const t = document.querySelector('#etat-langues').textContent; return /^Téléchargé|^Langues prêtes|^Échec|^Firefox n/.test(t) ? t : null; }), { message: 'fin du téléchargement' });
    expect(await ff.executer(panneau, () => window.__demandes)).toEqual([{ langs: ['fr-FR', 'en-US'], processLocally: true, geste: true }]);
    // Langues remplacées, donc toujours absentes pour la page : elle a revérifié, et le panneau le dit honnêtement
    expect(fini).toBe('Téléchargé, mais Firefox ne l’annonce pas encore : rouvre ce panneau dans un moment.');
    // Second clic, Firefox ayant fini (sa réponse est remplacée dans la page) : la page revérifie, l'écoute gratuite est là
    await ff.executer(ff.outil, async () => {
      const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html'));
      await browser.scripting.executeScript({ target: { tabId: t.id }, func: () => { window.SpeechRecognition.available = async () => 'available'; } });
      return true;
    });
    await ff.executer(panneau, () => { document.querySelector('#etat-langues').textContent = ''; return true; });
    await cliquer(ff, panneau, '#telecharger-langues');
    const pret = await ff.attendre(() => ff.executer(panneau, () => { const t = document.querySelector('#etat-langues').textContent; return /^Téléchargé|^Langues prêtes|^Échec|^Firefox n/.test(t) ? t : null; }), { message: 'langues prêtes' });
    expect(pret).toBe('Langues prêtes : Firefox écoute maintenant gratuitement, sur ton ordinateur.');
    const apres = await envoyer(ff, '/pages/video.html', { type: 'etat?' });
    expect({ gratuite: apres.ecouteGratuite, langues: apres.languesFirefox }).toEqual({ gratuite: true, langues: { 'fr-FR': 'available', 'en-US': 'available' } });
  });
});

// Firefox 162 : le français est téléchargé, pas l'anglais, et le film parle anglais. Sans garde, la reconnaissance
// « écouterait » sans rien écrire ; Réplique dit plutôt quelle langue manque, et où la télécharger.
test('Firefox 162 : film dans une langue pas encore téléchargée : Réplique dit laquelle, au lieu d’écouter pour rien', async () => {
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    // Firefox ayant le français seulement (sa réponse est remplacée dans la page), puis la page revérifie
    await ff.executer(ff.outil, async () => {
      const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html'));
      await browser.scripting.executeScript({ target: { tabId: t.id }, func: () => { window.SpeechRecognition.available = async (o) => (o.langs[0] === 'fr-FR' ? 'available' : 'downloadable'); } });
      return true;
    });
    const e = await envoyer(ff, '/pages/video.html', { type: 'reverifier-ecoute' });
    expect({ gratuite: e.ecouteGratuite, langues: e.languesFirefox }).toEqual({ gratuite: true, langues: { 'fr-FR': 'available', 'en-US': 'downloadable' } });
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    await envoyer(ff, '/pages/video.html', { type: 'appliquer', reglages: { actif: true, source: 'ia', langueFilm: 'en', langueSous: 'en' } });
    const msg = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/video.html', { type: 'etat?' }); return x && x.ton === 'alerte' ? x.message : null; }, { delai: 15_000, message: 'alerte de langue' });
    expect(msg).toBe('Firefox n’a pas encore téléchargé la langue de ce film (anglais) : télécharge-la depuis le panneau.');
  });
});

// Firefox 162 bêta (Developer Edition) PLANTE parfois en ouvrant la petite fenêtre : processus principal, signature
// nsGlobalWindowOuter::QueryInterface (rapports envoyés à Mozilla le 1er déc.). Mesuré sans affichage, sans Réplique :
// 7 plantages sur 18 sans aucune écoute, 11 sur 18 avec une écoute ouverte. Ce n'est pas Réplique : seul un plantage de
// Firefox (processus mort) fait recommencer avec un Firefox neuf, 3 essais au plus ; toute autre erreur échoue aussitôt.
async function avecFirefoxMalgrePlantage(fn) {
  for (let essai = 1; ; essai++) {
    try { return await avecFirefox(fn); } catch (e) {
      if (!e.plantageFirefox || essai >= 3) throw e;
      console.log('Firefox a planté (bogue de Firefox 162 bêta, pas de Réplique) : essai ' + (essai + 1) + ' sur 3');
    }
  }
}

// Demande du 30 nov. : sous-titres dans la petite fenêtre. Une écoute ouverte semble rendre ce plantage plus fréquent
// (ci-dessus) : Réplique coupe ses écoutes juste avant que la petite fenêtre s'ouvre. Vu le 2 déc. dans son Firefox, sur
// YouTube (écoute en direct) : l'écoute restait coupée jusqu'à la sortie, et la petite fenêtre restait sans sous-titres.
// Elle reprend maintenant dès que la petite fenêtre est en place, et la petite fenêtre de Firefox reçoit les répliques.
test('Firefox : écoute en direct et petite fenêtre demandée par le lecteur : coupée à l’ouverture, reprise dedans, la petite fenêtre reçoit les répliques', async () => {
  test.setTimeout(300_000);   // jusqu'à 3 essais si Firefox plante
  await avecFirefoxMalgrePlantage(async (ff) => {
    await reglerStockage(ff, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect((await envoyer(ff, '/pages/video.html', { type: 'appliquer', reglages: { actif: true, moteur: 'precis', langueFilm: 'en', langueSous: 'en' } })).mode).toBe('precis');
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    // Témoin : l'écoute en direct tourne et affiche des répliques avant la petite fenêtre
    await ff.attendre(async () => { const d = await envoyer(ff, '/pages/video.html', { type: 'debogage' }); return d && d.direct && d.direct.journal.affichees >= 2; }, { delai: 45_000, pas: 1000, message: 'écoute en direct' });
    const r = await ff.envoyer('script.evaluate', { expression: '(async () => { const v = document.querySelector("video"); window.__demande = "en cours"; v.requestPictureInPicture().then(() => { window.__demande = "ok"; }, (e) => { window.__demande = e.name; }); return true; })()', target: { context: video }, awaitPromise: true, userActivation: true });
    expect(r.type).toBe('success');
    expect(await ff.attendre(() => ff.executer(video, () => (window.__demande !== 'en cours' ? window.__demande : null)), { delai: 8_000, message: 'page vivante' })).toBe('ok');
    // À l'ouverture : plus rien n'écoute la vidéo
    expect((await envoyer(ff, '/pages/video.html', { type: 'debogage' })).direct).toBeNull();
    // Puis l'écoute reprend dans la petite fenêtre : une nouvelle réplique arrive sur la piste que lit Firefox…
    const piste = () => ff.executer(video, () => { const v = document.querySelector('video'), p = [...v.textTracks].find((x) => x.label === 'Réplique'); return { pip: !!document.pictureInPictureElement, lecture: !v.paused, mode: p ? p.mode : null, actifs: p && p.activeCues ? [...p.activeCues].map((c) => c.text) : [] }; });
    const vu = await ff.attendre(async () => { const x = await piste(); return x.actifs.some((t) => /^Réplique entendue \d+\.$/.test(t)) ? x : null; }, { delai: 25_000, pas: 250, message: 'réplique pendant la petite fenêtre' });
    expect(vu).toMatchObject({ pip: true, lecture: true, mode: 'showing' });
    // … et la petite fenêtre elle-même l'a reçue : Firefox y active son bouton de sous-titres
    const arbre = await ff.envoyer('browsingContext.getTree', { 'moz:scope': 'chrome' });
    const fenetre = arbre.contexts.find((c) => /pictureinpicture/.test(c.url));
    expect(fenetre).toBeTruthy();
    const bouton = await ff.envoyer('script.evaluate', { expression: 'document.getElementById("closed-caption").disabled', target: { context: fenetre.context }, awaitPromise: false });
    expect(bouton.result.value).toBe(false);
    await ff.executer(video, () => document.exitPictureInPicture().then(() => true));
    await ff.attendre(async () => { const d = await envoyer(ff, '/pages/video.html', { type: 'debogage' }); return d && d.direct; }, { delai: 15_000, message: 'écoute toujours là à la sortie' });
  });
});

// Vu le 2 déc. : la petite fenêtre se regarde souvent depuis un autre onglet. La page cachée n'a plus d'images (plus de
// requestAnimationFrame) : la piste que lit la petite fenêtre restait figée sur la même réplique. Un minuteur prend le
// relais tant que la page est cachée.
test('Firefox : page cachée derrière un autre onglet : la piste que lit la petite fenêtre suit toujours les répliques', async () => {
  await avecFirefox(async (ff) => {
    await reglerStockage(ff, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect((await envoyer(ff, '/pages/video.html', { type: 'appliquer', reglages: { actif: true, moteur: 'precis', langueFilm: 'en', langueSous: 'en' } })).mode).toBe('precis');
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    await ff.attendre(async () => { const d = await envoyer(ff, '/pages/video.html', { type: 'debogage' }); return d && d.direct && d.direct.journal.affichees >= 2; }, { delai: 45_000, pas: 1000, message: 'écoute en direct' });
    const { context: autre } = await ff.envoyer('browsingContext.create', { type: 'tab' });
    await ff.envoyer('browsingContext.activate', { context: autre });
    const lire = () => ff.executer(video, () => { const v = document.querySelector('video'), p = [...v.textTracks].find((x) => x.label === 'Réplique'); return { cachee: document.hidden, lecture: !v.paused, texte: p && p.activeCues ? [...p.activeCues].map((c) => c.text).join('|') : null }; });
    await new Promise((ok) => setTimeout(ok, 2000));
    const vus = [];
    for (let i = 0; i < 15; i++) { vus.push(await lire()); await new Promise((ok) => setTimeout(ok, 1000)); }
    expect(vus.every((x) => x.cachee && x.lecture)).toBe(true);   // témoin : la page est bien cachée, la vidéo joue
    const changements = vus.filter((x, i) => i > 0 && x.texte !== vus[i - 1].texte).length;
    expect(changements, JSON.stringify(vus.map((x) => x.texte))).toBeGreaterThanOrEqual(4);
    expect(vus.some((x) => /^Réplique entendue \d+\.$/.test(x.texte))).toBe(true);
  });
});

// Demande du 2 déc. : les sous-titres que YouTube a déjà (ceux du créateur). Reproduction du lecteur (pages/youtube.html)
// et faux /api/timedtext : le vrai YouTube ne les donne jamais à un navigateur piloté par des tests.
test('Firefox : YouTube, sous-titres du créateur traduits par YouTube : pris tels quels, sans IA ; le lecteur est remis comme avant', async () => {
  await fetch(BASE + '/__journal?vider=1');
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/youtube.html?pistes=en');
    await ff.attendre(() => envoyer(ff, '/pages/youtube.html', { type: 'etat?' }), { message: 'script de l’extension' });
    await envoyer(ff, '/pages/youtube.html', { type: 'appliquer', reglages: { actif: true, source: 'auto', langueSous: 'fr' } });
    const e = await ff.attendre(async () => { const x = await envoyer(ff, '/pages/youtube.html', { type: 'etat?' }); return x && x.mode === 'fichier' ? x : null; }, { message: 'sous-titres de YouTube' });
    expect(e.message).toBe('Sous-titres de YouTube : anglais traduit par YouTube (16 répliques)');
    await allerA(ff, video, 5.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === '(fr) Anywhere. Even without a file.', { message: 'réplique traduite à l’écran' });
    const lecteur = await ff.executer(video, () => { const mp = document.getElementById('movie_player'), t = mp.getOption('captions', 'track'); return { allume: !!(t && t.languageCode), collant: localStorage.getItem('yt-player-sticky-caption') }; });
    expect(lecteur).toEqual({ allume: false, collant: null });
    const journal = await (await fetch(BASE + '/__journal')).json();
    expect(journal.filter((j) => j.type === 'timedtext').map((j) => [j.lang, j.tlang, j.pot])).toEqual([['en', 'fr', true]]);
  });
});

// Demande du 2 déc. : le texte complet (barre latérale de Firefox ; ici ouvert dans un onglet, avec ?onglet=)
test('Firefox : texte complet d’un fichier : toutes les phrases à leur heure, un clic y ramène la vidéo', async () => {
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect((await envoyer(ff, '/pages/video.html', { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
    const id = await ff.executer(ff.outil, async () => (await browser.tabs.query({})).find((t) => (t.url || '').includes('/pages/video.html')).id);
    const texte = await ff.onglet(`moz-extension://${UUID}/texte.html?onglet=${id}`);
    const lignes = () => ff.executer(texte, () => [...document.querySelectorAll('.ligne')].map((b) => b.querySelector('.heure').textContent + ' ' + b.querySelector('.phrase').textContent));
    const l = await ff.attendre(async () => { const x = await lignes(); return x.length === 16 ? x : null; }, { message: 'les 16 phrases' });
    expect(l[1]).toBe('0:05 Anywhere. Even without a file.');
    await ff.executer(texte, () => { document.querySelectorAll('.ligne')[6].click(); return true; });
    await ff.attendre(async () => Math.abs((await ff.executer(video, () => document.querySelector('video').currentTime)) - 28.8) < 0.05, { message: 'vidéo à la 7e phrase' });
    await ff.attendre(() => ff.executer(texte, () => (document.querySelector('.ligne[aria-current="true"] .phrase') || {}).textContent === 'Not anymore. Now they follow the voice.'), { message: 'phrase en cours' });
  });
});

// Demande du 2 déc. : la détection des sous-titres dessinés dans l'image (Place « Auto »), dans Firefox aussi
test('Firefox : sous-titres dessinés dans l’image : Réplique les remarque et met les siens en haut', async () => {
  test.setTimeout(120_000);
  await avecFirefox(async (ff) => {
    const video = await ff.onglet(BASE + '/pages/incruste.html?texte=1');
    await ff.attendre(() => envoyer(ff, '/pages/incruste.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect((await envoyer(ff, '/pages/incruste.html', { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
    await ff.attendre(async () => { const d = await envoyer(ff, '/pages/incruste.html', { type: 'debogage' }); return d && d.incrustes && d.incrustes.detecte; }, { delai: 60_000, pas: 1000, message: 'sous-titres dans l’image détectés' });
    // Le texte de Réplique, dès sa prochaine réplique, est dans le haut de la vidéo
    const place = () => ff.executer(video, () => { const h = document.querySelector('stp-sous-titres'), b = h && h.shadowRoot && h.shadowRoot.querySelector('.boite'); if (!b || !b.textContent.trim()) return null; const v = document.querySelector('video').getBoundingClientRect(), r = b.getBoundingClientRect(); return (r.top + r.height / 2 - v.top) / v.height; });
    const p = await ff.attendre(place, { delai: 20_000, message: 'une réplique à l’écran' });
    expect(p).toBeLessThan(0.3);
  });
});

// Le 3 déc. : dix versions en trois jours, chacune installée à la main dans Firefox. Le paquet Firefox dit maintenant où
// trouver les nouvelles versions (update_url → updates.json joint à chaque version GitHub) : Firefox les installe tout
// seul. Mais jamais en plein film : une nouvelle version posée pendant la lecture faisait repartir les sous-titres de
// zéro. Ici, la version suivante est servie par un petit serveur, comme le ferait GitHub ; Firefox la cherche comme
// il le fait chaque jour (même fonction que sa minuterie).
test('Firefox se met à jour tout seul, mais attend la pause d’une vidéo qui a ses sous-titres', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'replique-maj-'));
  let suivante = null, liste = null, telechargements = 0;
  const serveur = createServer((req, res) => {
    if (req.url.startsWith('/updates.json')) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(liste)); return; }
    if (req.url.startsWith('/suivante.xpi')) { telechargements++; res.setHeader('Content-Type', 'application/x-xpinstall'); res.end(suivante); return; }
    res.statusCode = 404; res.end();
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  const adresse = 'http://127.0.0.1:' + serveur.address().port;
  // La version installée : le vrai paquet (avec l'adresse des mises à jour du petit serveur). La suivante : la même,
  // un numéro plus haut.
  const p = fabriquerPaquet(dossier, { majUrl: adresse + '/updates.json' });
  const actuelle = p.version, prochaine = actuelle.replace(/\d+$/, (n) => String(+n + 1));
  const fichiersXpi = lireZip(readFileSync(p.firefox.chemin));
  const manifeste = JSON.parse(fichiersXpi['manifest.json']);
  expect(manifeste.browser_specific_settings.gecko.update_url).toBe(adresse + '/updates.json');
  suivante = zip(Object.entries({ ...fichiersXpi, 'manifest.json': Buffer.from(JSON.stringify({ ...manifeste, version: prochaine }, null, 2)) }).map(([nom, donnees]) => ({ nom, donnees })));
  liste = { addons: { 'replique@landrytchouela.com': { updates: [{ version: prochaine, update_link: adresse + '/suivante.xpi', update_hash: 'sha256:' + createHash('sha256').update(suivante).digest('hex') }] } } };

  // Firefox de test : mises à jour permises (adresse http locale), extension installée pour de bon (pas « temporaire » :
  // Firefox ne met jamais à jour une extension temporaire)
  const ff = await lancerFirefox({ 'extensions.update.enabled': true, 'extensions.checkUpdateSecurity': false, 'xpinstall.signatures.required': false });
  try {
    await ff.envoyer('webExtension.install', { extensionData: { type: 'archivePath', path: p.firefox.chemin }, 'moz:permanent': true });
    // Après une mise à jour, l'ancienne page d'outil meurt avec l'ancienne version : on en rouvre une
    const outil = async () => { ff.outil = await ff.onglet(`moz-extension://${UUID}/traduction.html`); return ff.outil; };
    // La version qui tourne, lue dans Firefox lui-même : sans ouvrir d'onglet (une page qui se charge, c'est un moment
    // libre où Réplique pose la mise à jour : la sonde masquait l'oubli de la pause, mutation survivante du 3 déc.)
    const arbre = await ff.envoyer('browsingContext.getTree', { 'moz:scope': 'chrome' });
    const fenetre = arbre.contexts.find((c) => /browser\.xhtml/.test(c.url));
    const dansFirefox = async (expression) => (await ff.envoyer('script.evaluate', { expression, target: { context: fenetre.context }, awaitPromise: true })).result;
    const versionQuiTourne = async () => (await dansFirefox('(() => { const p = WebExtensionPolicy.getByID("replique@landrytchouela.com"); return p ? p.extension.version : null; })()')).value;
    const session = () => ff.executer(ff.outil, async () => {
      const s = await browser.storage.session.get(null);
      return { majPrete: s.majPrete || null, cadres: Object.keys(s).filter((k) => k.startsWith('onglet-')).flatMap((k) => Object.values(s[k])) };
    });
    await outil();
    // Une clé (fausse API) : au retour sur le film, Réplique repart d'elle-même et retrouve son fichier
    await reglerStockage(ff, { adresseVersions: BASE + '/depot/releases/latest', cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    expect(await versionQuiTourne()).toBe(actuelle);

    // Une vidéo joue avec ses sous-titres (fichier .srt), en boucle, avec le son
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect((await envoyer(ff, '/pages/video.html', { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
    await ff.executer(video, () => { const v = document.querySelector('video'); v.loop = true; return v.play().then(() => true); });
    await ff.attendre(async () => (await session()).cadres.some((c) => c.video && c.video.lecture && c.mode === 'fichier'), { message: 'la lecture est connue de la partie de fond' });

    // Firefox cherche les mises à jour (comme sa minuterie quotidienne) : il trouve la suivante et la télécharge…
    const r = await dansFirefox('(async () => { const { AddonManagerPrivate } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs"); await AddonManagerPrivate.backgroundUpdateCheck(); return true; })()');
    expect(r.value).toBe(true);
    await ff.attendre(async () => (await session()).majPrete === prochaine, { message: 'nouvelle version téléchargée et retenue' });
    expect(telechargements).toBe(1);
    // … mais la vidéo joue : l'ancienne version reste, et ses sous-titres aussi
    await new Promise((ok) => setTimeout(ok, 2000));
    expect(await versionQuiTourne()).toBe(actuelle);
    await allerA(ff, video, 5.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === 'Anywhere. Even without a file.', { message: 'sous-titres pendant l’attente' });
    expect(await versionQuiTourne()).toBe(actuelle);

    // Pause : la nouvelle version s'installe aussitôt…
    await ff.executer(video, () => { document.querySelector('video').pause(); return true; });
    await ff.attendre(async () => (await versionQuiTourne()) === prochaine, { delai: 15_000, message: 'nouvelle version posée à la pause' });
    // … et le film reprend avec ses sous-titres (Firefox remet le script dans l'onglet ouvert ; le film retrouve son fichier)
    await outil();
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de la nouvelle version dans l’onglet' });
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    await allerA(ff, video, 5.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === 'Anywhere. Even without a file.', { delai: 20_000, message: 'sous-titres après la mise à jour' });
    expect((await session()).majPrete).toBeNull();   // la session de la nouvelle version est neuve
  } finally { await ff.fermer(); serveur.close(); }
});

// Le 3 déc. : sans clé Groq ni langues de Firefox, rien ne repartait tout seul au retour sur un film déjà vu, même avec
// son fichier gardé (« se souvenir » ne servait qu'avec une clé). Son fichier gardé suffit maintenant.
test('Firefox sans clé : au retour sur un film déjà vu, son fichier revient tout seul ; un film jamais vu ne démarre rien', async () => {
  await avecFirefox(async (ff) => {
    const adresse = BASE + '/pages/video.html?src=/medias/film.webm&son=1';
    const video = await ff.onglet(adresse);
    const etat = () => envoyer(ff, '/pages/video.html', { type: 'etat?' });
    await ff.attendre(etat, { message: 'script de l’extension' });
    // Témoin : sans clé, un film jamais vu ne démarre rien (pas d'alerte « ajoute ta clé » sur chaque vidéo)
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    await new Promise((ok) => setTimeout(ok, 1500));
    expect((await etat()).mode).toBe('arret');
    // Un fichier déposé : il est gardé pour ce film
    expect((await envoyer(ff, '/pages/video.html', { type: 'fichier', nom: 'film.srt', texte: SRT })).mode).toBe('fichier');
    await ff.attendre(async () => { const e = await etat(); return e.fichier && e.fichier.memorise; }, { message: 'fichier gardé' });
    // On revient sur le film (la page se recharge) : il repart tout seul, avec son fichier
    await ff.aller(video, adresse);
    await ff.attendre(etat, { message: 'script au retour' });
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    await ff.attendre(async () => { const e = await etat(); return e.fichier && e.fichier.souvenir ? e.message : null; }, { message: 'film retrouvé' });
    await allerA(ff, video, 5.6);
    await ff.attendre(async () => (await texteAffiche(ff, video)) === 'Anywhere. Even without a file.', { message: 'sous-titres du film retrouvé' });
  });
});

// Demande du 4 déc. : « ♪ les paroles ♪ » quand on chante, comme YouTube. Dans Firefox, la piste de sous-titres que
// lit sa petite fenêtre porte aussi les notes (même texte que l'écran).
test('Firefox : une voix qui chante : la réplique entre deux notes ♪, à l’écran et sur la piste de la petite fenêtre', async () => {
  await avecFirefox(async (ff) => {
    await reglerStockage(ff, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
    const video = await ff.onglet(BASE + '/pages/video.html?src=/medias/film-chant.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    expect((await envoyer(ff, '/pages/video.html', { type: 'appliquer', reglages: { actif: true, moteur: 'precis', langueFilm: 'en', langueSous: 'en' } })).mode).toBe('precis');
    await ff.executer(video, () => document.querySelector('video').play().then(() => true));
    const lire = () => ff.executer(video, () => {
      const v = document.querySelector('video'), p = [...v.textTracks].find((x) => x.label === 'Réplique');
      const h = document.querySelector('stp-sous-titres'), carte = h && h.shadowRoot && h.shadowRoot.querySelector('.boite > .carte');
      return { piste: p && p.activeCues ? [...p.activeCues].map((c) => c.text).join('|') : '', ecran: carte ? carte.textContent.replace(/\s+/g, ' ').trim() : '', chant: !!(carte && carte.classList.contains('chant')) };
    });
    const vu = await ff.attendre(async () => { const x = await lire(); return /^♪ Réplique entendue \d+\. ♪$/.test(x.piste) ? x : null; }, { delai: 45_000, pas: 250, message: 'réplique chantée sur la piste' });
    expect(vu.chant).toBe(true);
    expect(vu.ecran).toMatch(/^♪ Réplique entendue \d+\. ♪$/);
  });
});

// Vu le 7 déc. : la 0.8.13 était sur GitHub, mais Mozilla relisait encore son .xpi à la main ; le panneau de Firefox
// annonçait quand même « Réplique 0.8.13 est disponible ». Firefox ne croit maintenant que la liste des mises à jour,
// jointe à une version seulement avec le .xpi signé.
test('Firefox : nouvelle version annoncée seulement quand Firefox peut l’installer (liste des mises à jour), pas d’après la page de GitHub', async () => {
  await avecFirefox(async (ff) => {
    const panneau = async () => {
      const p = await ff.onglet(`moz-extension://${UUID}/panneau.html`);
      await new Promise((ok) => setTimeout(ok, 1500));
      return ff.executer(p, () => { const b = document.getElementById('nouvelle-version'); return b.hidden ? null : document.getElementById('texte-version').textContent; });
    };
    // Témoin : GitHub a bien une version plus récente (9.9.9) ; mais sa liste des mises à jour n'existe pas encore
    await reglerStockage(ff, { adresseVersions: BASE + '/depot/releases/latest', adresseMaj: BASE + '/depot/updates.json?absent=1', versionVue: null });
    expect(await panneau()).toBeNull();
    // Le .xpi signé et sa liste arrivent : là, la ligne paraît
    await reglerStockage(ff, { adresseMaj: BASE + '/depot/updates.json', versionVue: null });
    expect(await panneau()).toBe('Réplique 9.9.9 est disponible');
  });
});

// Vu le 7 déc. (bouclier : ce test-ci resté 7 min) : Firefox ne répond parfois jamais quand on lui demande si ses
// langues sont là. Réplique l'attendait sans fin : le panneau restait sur « Téléchargement… » (et la page attendait
// avant de démarrer). Maintenant 5 s au plus côté page (10 s côté panneau, en secours).
test('Firefox 162 : Firefox ne répond pas sur ses langues : le panneau ne reste pas bloqué sur « Téléchargement… »', async () => {
  await avecFirefox(async (ff) => {
    await ff.onglet(BASE + '/pages/video.html?src=/medias/film.webm&son=1');
    await ff.attendre(() => envoyer(ff, '/pages/video.html', { type: 'etat?' }), { message: 'script de l’extension' });
    // La reconnaissance de Firefox ne répondra plus jamais (pour le script de Réplique dans la page)
    await ff.executer(ff.outil, async () => {
      const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html'));
      await browser.scripting.executeScript({ target: { tabId: t.id }, func: () => { window.SpeechRecognition.available = () => new Promise(() => {}); } });
      return true;
    });
    const tab = await ff.executer(ff.outil, async () => (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html')).id);
    const panneau = await ff.onglet(`moz-extension://${UUID}/panneau.html?onglet=${tab}`);
    await ff.attendre(() => ff.executer(panneau, () => !document.querySelector('#bloc-langues-ff').hidden), { message: 'carte des langues' });
    await ff.executer(panneau, () => { window.SpeechRecognition.install = async () => true; return true; });
    const t0 = Date.now();
    await cliquer(ff, panneau, '#telecharger-langues');
    const fini = await ff.attendre(() => ff.executer(panneau, () => { const t = document.querySelector('#etat-langues').textContent; return /^Téléchargé|^Langues prêtes|^Échec|^Firefox n/.test(t) ? t : null; }), { delai: 20_000, message: 'fin malgré Firefox muet' });
    expect(fini).toBe('Téléchargé, mais Firefox ne l’annonce pas encore : rouvre ce panneau dans un moment.');
    expect(Date.now() - t0).toBeLessThan(9_000);   // la page a renoncé après 5 s (le secours du panneau, lui, attend 10 s)
    expect((await envoyer(ff, '/pages/video.html', { type: 'etat?' })).ecouteGratuite).toBe(false);
  });
});
