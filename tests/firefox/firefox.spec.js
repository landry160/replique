// Demande du 24 nov. : « j'utilise principalement Firefox ». Le paquet .xpi, installé dans le vrai Firefox Developer
// Edition (piloté par WebDriver BiDi, voir bidi.mjs), avec les mêmes pages et la même fausse API de Groq que pour Chrome.
// Lancer : npm run test:firefox (Firefox Developer Edition doit être installé ; variable FIREFOX pour un autre chemin).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lancerFirefox, UUID } from './bidi.mjs';
import { fabriquerPaquet } from '../../outils/paquet.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRT = readFileSync(join(RACINE, 'tests', 'medias', 'film.srt'), 'utf8');
const BASE = 'http://127.0.0.1:4791';
const FAUSSE_API = BASE + '/groq/openai/v1';
let XPI;
test.beforeAll(() => { XPI = fabriquerPaquet().firefox.chemin; });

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
      return { moteur: document.querySelector('#choix-moteur').hidden, note: document.querySelector('#note-moteur').textContent, cle: !document.querySelector('#bloc-cle').hidden, titre: document.querySelector('h1').textContent };
    }), { message: 'panneau' });
    expect(vue).toEqual({ moteur: true, note: 'Ce navigateur n’a pas encore de reconnaissance vocale : l’IA écoute avec ta clé Groq gratuite. Un fichier .srt marche aussi.', cle: true, titre: 'Réplique' });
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
