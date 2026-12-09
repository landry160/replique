// Banc de mesure : un film de 2 h en streaming, joué en temps réel, pour savoir ce que Réplique coûte vraiment
// (demande du 9 déc. : « la vitesse n'a jamais été mesurée sur un film complet de 2 h »).
//
// Trois navigateurs en même temps, chacun sur sa propre fausse API de Groq (son propre compte d'appels) :
//   firefox  : Firefox Developer Edition + Réplique (son navigateur de tous les jours)
//   chromium : Chromium + Réplique
//   temoin-firefox : Firefox SANS Réplique, même film
//   temoin   : Chromium SANS Réplique, même film : ce que coûte le film seul (la différence = le coût de Réplique)
// Réplique est en mode précis, film anglais, sous-titres français : transcription ET traduction, le cas le plus lourd.
// Le film : 2 h de son (paroles, paroles sur bruit de fond, chant, musique) en boucle, image et son en pistes HLS
// séparées (VP9 + Opus), le lecteur ne garde que 60 s d'avance, comme un long épisode sur un site de séries.
//
// Chaque minute : processeur et mémoire de tout le navigateur (processus du profil et leurs enfants), retard de la
// page (minuterie de 100 ms qui mesure son propre retard), arrêts de la lecture, répliques prêtes et en retard,
// appels à la fausse API. Résultat : mesures/<date>/echantillons.jsonl + resume.json, puis outils/rapport-2h.mjs.
//
//   node outils/banc-2h.mjs                 2 h (le film entier)
//   node outils/banc-2h.mjs --minutes 3     essai court
//   node outils/banc-2h.mjs --seulement firefox,temoin
import { chromium } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lancerFirefox, UUID } from '../tests/firefox/bidi.mjs';
import { fabriquerPaquet } from './paquet.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const MEDIAS = join(RACINE, 'tests', 'medias');
const EXTENSION = join(RACINE, 'extension');
const FILM = join(MEDIAS, 'hls-2h');
const DUREE_FILM = 7200;
const args = process.argv.slice(2);
const opt = (nom, defaut) => { const i = args.indexOf('--' + nom); return i >= 0 ? args[i + 1] : defaut; };
const MINUTES = +opt('minutes', 122);
const PISTES = opt('seulement', 'firefox,temoin-firefox,chromium,temoin').split(',');
const PAS = 60_000;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const horodatage = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
const SORTIE = join(RACINE, 'mesures', horodatage + (MINUTES < 100 ? '-court' : ''));

// ---------- 1. Le film de 2 h (fabriqué une fois, dans tests/medias, ignoré par git) ----------
function ffmpeg(a, cwd) { execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...a], { cwd, stdio: 'inherit' }); }
function fabriquerFilm() {
  if (existsSync(join(FILM, 'master.m3u8'))) return;
  console.log('Fabrication du film de 2 h (quelques minutes, une seule fois)…');
  mkdirSync(join(FILM, 'audio'), { recursive: true }); mkdirSync(join(FILM, 'video'), { recursive: true });
  // Un bloc de ~7 min : paroles, paroles sur bruit de fond, chant, musique entre deux répliques, paroles sur musique
  const sources = ['film.webm', 'film-bruit.webm', 'film-chant.webm', 'film-musique.webm', 'film-fond.webm'];
  const entrees = sources.flatMap((s) => ['-i', join(MEDIAS, s)]);
  const filtre = sources.map((_, i) => `[${i}:a]aformat=sample_rates=48000:channel_layouts=mono[a${i}]`).join(';')
    + ';' + sources.map((_, i) => `[a${i}]`).join('') + `concat=n=${sources.length}:v=0:a=1[a]`;
  ffmpeg([...entrees, '-filter_complex', filtre, '-map', '[a]', join(FILM, 'bloc.wav')]);
  const hls = ['-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod', '-hls_segment_type', 'fmp4',
    '-hls_fmp4_init_filename', 'init.mp4', '-hls_segment_filename', 'seg%04d.m4s', 'index.m3u8'];
  ffmpeg(['-stream_loop', '-1', '-i', join(FILM, 'bloc.wav'), '-t', String(DUREE_FILM), '-c:a', 'libopus', '-b:a', '64k', ...hls], join(FILM, 'audio'));
  ffmpeg(['-f', 'lavfi', '-t', String(DUREE_FILM), '-i', 'color=c=0x1e1746:s=426x240:r=24', '-c:v', 'libvpx-vp9', '-b:v', '80k',
    '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-g', '48', ...hls], join(FILM, 'video'));
  writeFileSync(join(FILM, 'master.m3u8'), '#EXTM3U\n#EXT-X-VERSION:7\n' +
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="audio/index.m3u8"\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=426x240,CODECS="vp09.00.10.08,opus",AUDIO="aud"\nvideo/index.m3u8\n', 'utf8');
}

// ---------- 2. Processeur et mémoire : tous les processus d'un navigateur (racine = celui qui a le profil) ----------
const SONDE = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='firefox.exe' OR Name='chrome-headless-shell.exe'\" | "
  + 'Select-Object ProcessId,ParentProcessId,CommandLine,KernelModeTime,UserModeTime,PrivatePageCount,WorkingSetSize | ConvertTo-Json -Compress';
function processus() {
  try {
    const p = JSON.parse(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', SONDE], { encoding: 'utf8', timeout: 30_000, maxBuffer: 64 << 20 }) || '[]');
    return Array.isArray(p) ? p : [p];
  } catch (e) { return null; }
}
function arbre(liste, profil) {
  const racines = liste.filter((p) => (p.CommandLine || '').toLowerCase().includes(profil.toLowerCase()));
  const ids = new Set(racines.map((p) => p.ProcessId));
  for (let ajout = true; ajout;) { ajout = false; for (const p of liste) if (!ids.has(p.ProcessId) && ids.has(p.ParentProcessId)) { ids.add(p.ProcessId); ajout = true; } }
  const a = liste.filter((p) => ids.has(p.ProcessId));
  return {
    n: a.length,
    cpu: a.reduce((s, p) => s + (+p.KernelModeTime || 0) + (+p.UserModeTime || 0), 0) / 1e7,   // secondes
    prive: a.reduce((s, p) => s + (+p.PrivatePageCount || 0), 0) / 1048576,                   // Mo
    travail: a.reduce((s, p) => s + (+p.WorkingSetSize || 0), 0) / 1048576,
  };
}

// ---------- 3. Ce qu'on installe dans la page : retard de la boucle (minuterie de 100 ms), arrêts de la lecture ----------
function sondePage() {
  if (window.__banc) return true;
  const b = window.__banc = { retards: [], attentes: 0, longues: 0, dureeLongues: 0 };
  let attendu = performance.now() + 100;
  setInterval(() => { const n = performance.now(); b.retards.push(Math.max(0, n - attendu)); attendu = n + 100; }, 100);
  document.addEventListener('waiting', () => { b.attentes++; }, true);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { b.longues++; b.dureeLongues += e.duration; } }).observe({ type: 'longtask' }); } catch (e) { b.longues = null; }
  return true;
}
function lirePage() {
  const b = window.__banc, v = document.querySelector('video'), r = b.retards.splice(0).sort((x, y) => x - y);
  const avance = v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0;
  const lu = { t: v.currentTime, pause: v.paused, fini: v.ended, avance, attentes: b.attentes, longues: b.longues, dureeLongues: b.dureeLongues,
    retardMax: r.length ? r[r.length - 1] : 0, retard95: r.length ? r[Math.floor(r.length * 0.95)] : 0, retardMoy: r.length ? r.reduce((s, x) => s + x, 0) / r.length : 0,
    erreurs: (window.__lecteur && window.__lecteur.erreurs || []).length };
  return lu;
}
// Résumé de l'état de Réplique (sans tout le texte : la liste de 2 h pèse lourd)
function resumerDebogage(d) {
  if (!d) return null;
  const l = d.repliques || [];
  const passees = l.filter((c) => c.debut > 5 && c.debut <= d.temps);
  return {
    mode: d.mode, message: d.message || null, repliques: l.length, taille: JSON.stringify(d).length,
    passees: passees.length, enRetard: passees.filter((c) => c.pretA != null && c.pretA > c.debut).length,
    avanceMoy: passees.length ? passees.reduce((s, c) => s + (c.debut - (c.pretA ?? c.debut)), 0) / passees.length : null,
    traduites: l.filter((c) => /^\[fr\]/.test(c.texte || '')).length, musique: l.filter((c) => c.musique).length,
    couvert: d.pre && d.pre.couverts && d.pre.couverts.length ? Math.max(...d.pre.couverts.map((c) => c[1])) : null,
    preAvance: d.pre ? d.pre.avance ?? null : null, preJournal: d.pre ? d.pre.journal || null : null,
  };
}

// ---------- 4. Les serveurs de test (un par navigateur avec Réplique : chacun compte ses propres appels) ----------
function serveur(port) {
  const p = spawn(process.execPath, [join(RACINE, 'tests', 'serveur.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((ok, ko) => { p.stdout.on('data', (d) => { if (/Serveur de test/.test(d)) ok(p); }); p.on('exit', (c) => ko(new Error('serveur ' + port + ' arrêté : ' + c))); });
}
const PAGE = (base) => `${base}/pages/hls.html?flux=/medias/hls-2h/master.m3u8&tampon=60&titre=${encodeURIComponent('Un film de deux heures (2024)')}`;
const REGLAGES = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'fr' };
async function compterAppels(base, deja) {
  const j = await (await fetch(base + '/__journal')).json();
  const parType = {};
  for (const e of j.slice(deja)) parType[e.type] = (parType[e.type] || 0) + 1;
  const secondes = j.slice(deja).filter((e) => e.type === 'transcription').reduce((s, e) => s + (e.duree || 0), 0);
  return { total: j.length, parType, secondesEnvoyees: +secondes.toFixed(1) };
}

// ---------- 5. Chaque navigateur ----------
async function pisteChromium(nom, base, avecReplique) {
  const profil = mkdtempSync(join(tmpdir(), 'banc-' + nom + '-'));
  const context = await chromium.launchPersistentContext(profil, {
    channel: 'chromium', headless: true, viewport: { width: 1000, height: 700 },
    args: [...(avecReplique ? [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`] : []), '--autoplay-policy=no-user-gesture-required'],
  });
  const page = context.pages()[0] || await context.newPage();
  let fond = null, onglet = null;
  if (avecReplique) {
    const fin = Date.now() + 15_000;
    while (!fond && Date.now() < fin) {
      const w = context.serviceWorkers().filter((x) => /\/fond\.js$/.test(x.url())).pop();
      if (w && await w.evaluate(() => !!(globalThis.chrome && chrome.storage && chrome.tabs)).catch(() => false)) fond = w; else await pause(200);
    }
    if (!fond) throw new Error(nom + ' : le service de fond ne répond pas');
    await fond.evaluate((v) => chrome.storage.local.set(v), { cleGroq: 'gsk_test', apiBase: base + '/groq/openai/v1', apiOpenSubtitles: base + '/opensubtitles/api/v1', adresseVersions: base + '/depot/releases/latest' });
  }
  await page.goto(PAGE(base));
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 30_000 });
  await page.evaluate(sondePage);
  if (avecReplique) {
    onglet = await fond.evaluate(async () => (await chrome.tabs.query({})).find((t) => (t.url || '').includes('/pages/hls.html')).id);
    await fond.evaluate(({ id, r }) => chrome.tabs.sendMessage(id, { type: 'appliquer', reglages: r }), { id: onglet, r: REGLAGES });
  }
  await page.evaluate(() => { const v = document.querySelector('video'); v.muted = false; return v.play(); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  return {
    nom, profil, base, avecReplique,
    async lire() {
      const p = await page.evaluate(lirePage);
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      p.tas = m.JSHeapUsedSize / 1048576; p.noeuds = m.Nodes; p.tachesSec = m.TaskDuration; p.scriptSec = m.ScriptDuration;
      if (avecReplique) {
        p.replique = resumerDebogage(await fond.evaluate(({ id }) => chrome.tabs.sendMessage(id, { type: 'debogage' }), { id: onglet }).catch(() => null));
      }
      return p;
    },
    async stockage() { return avecReplique ? fond.evaluate(() => chrome.storage.local.getBytesInUse(null)) : null; },
    async fermer() { await context.close().catch(() => {}); rmSync(profil, { recursive: true, force: true }); },
  };
}

async function pisteFirefoxTemoin(base) {
  const ff = await lancerFirefox();
  const video = await ff.onglet(PAGE(base));
  await ff.attendre(() => ff.executer(video, () => document.querySelector('video').readyState >= 1), { delai: 30_000, message: 'film chargé' });
  await ff.executer(video, sondePage);
  await ff.executer(video, () => { const v = document.querySelector('video'); v.muted = false; return v.play().then(() => true); });
  return { nom: 'temoin-firefox', profil: ff.profil, base, avecReplique: false, lire: () => ff.executer(video, lirePage), stockage: async () => null, fermer: () => ff.fermer() };
}

async function pisteFirefox(base) {
  const xpi = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'banc-ff-paquet-'))).firefox.chemin;
  const ff = await lancerFirefox();
  await ff.installer(xpi);
  ff.outil = await ff.onglet(`moz-extension://${UUID}/traduction.html`);
  await ff.executer(ff.outil, (v) => browser.storage.local.set(v).then(() => true), { cleGroq: 'gsk_test', apiBase: base + '/groq/openai/v1', apiOpenSubtitles: base + '/opensubtitles/api/v1', adresseVersions: base + '/depot/releases/latest' });
  const video = await ff.onglet(PAGE(base));
  const envoyer = (msg) => ff.executer(ff.outil, async (msg) => {
    const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/hls.html'));
    try { return await browser.tabs.sendMessage(t.id, msg); } catch (e) { return null; }
  }, msg);
  await ff.attendre(() => envoyer({ type: 'etat?' }), { delai: 30_000, message: 'script de l’extension' });
  await ff.attendre(() => ff.executer(video, () => document.querySelector('video').readyState >= 1), { delai: 30_000, message: 'film chargé' });
  await ff.executer(video, sondePage);
  await envoyer({ type: 'appliquer', reglages: REGLAGES });
  await ff.executer(video, () => { const v = document.querySelector('video'); v.muted = false; return v.play().then(() => true); });
  return {
    nom: 'firefox', profil: ff.profil, base, avecReplique: true,
    async lire() {
      const p = await ff.executer(video, lirePage);
      p.replique = resumerDebogage(await envoyer({ type: 'debogage' }));
      return p;
    },
    async stockage() { return ff.executer(ff.outil, () => browser.storage.local.get(null).then((x) => JSON.stringify(x).length)); },
    async fermer() { await ff.fermer(); },
  };
}

// ---------- 6. Garder l'écran allumé pendant la mesure (écran éteint = navigateurs de test arrêtés sur ce portable) ----------
function garderEveille() {
  if (process.platform !== 'win32') return null;
  const ps = 'Add-Type -Name V -Namespace B -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\'; '
    + 'while ($true) { [B.V]::SetThreadExecutionState([uint32]"0x80000003") | Out-Null; Start-Sleep -Seconds 30 }';
  return spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore' });
}

// ---------- 7. La mesure ----------
async function principal() {
  fabriquerFilm();
  mkdirSync(SORTIE, { recursive: true });
  const fichier = join(SORTIE, 'echantillons.jsonl');
  const eveil = garderEveille();
  const serveurs = [];
  const pistes = [];
  try {
    const bases = { chromium: 'http://127.0.0.1:4795', temoin: 'http://127.0.0.1:4795', firefox: 'http://127.0.0.1:4796' };
    bases['temoin-firefox'] = bases.temoin;
    if (PISTES.some((p) => p !== 'firefox')) serveurs.push(await serveur(4795));
    if (PISTES.includes('firefox')) serveurs.push(await serveur(4796));
    for (const nom of PISTES) {
      const debut = Date.now();
      pistes.push(nom === 'firefox' ? await pisteFirefox(bases.firefox) : nom === 'temoin-firefox' ? await pisteFirefoxTemoin(bases.temoin) : await pisteChromium(nom, bases[nom], nom !== 'temoin'));
      console.log(`${nom} : lecture lancée (${((Date.now() - debut) / 1000).toFixed(1)} s)`);
    }
    const depart = Date.now(), precedent = {}, appelsVus = {};
    const fin = depart + MINUTES * 60_000;
    let n = 0;
    while (Date.now() < fin) {
      await pause(Math.max(0, depart + (++n) * PAS - Date.now()));
      const liste = processus();
      for (const p of pistes) {
        const e = { piste: p.nom, minute: n, horloge: Math.round((Date.now() - depart) / 1000) };
        try { Object.assign(e, await p.lire()); } catch (err) { e.erreur = String(err && err.message || err).slice(0, 300); }
        if (liste) {
          const a = arbre(liste, p.profil), avant = precedent[p.nom];
          Object.assign(e, { processus: a.n, cpuCumul: +a.cpu.toFixed(2), memoirePrivee: +a.prive.toFixed(1), memoireTravail: +a.travail.toFixed(1) });
          if (avant) e.cpuPct = +(100 * (a.cpu - avant.cpu) / ((Date.now() - avant.quand) / 1000)).toFixed(1);   // % d'un cœur
          precedent[p.nom] = { cpu: a.cpu, quand: Date.now() };
        }
        if (p.avecReplique) {
          try { const c = await compterAppels(p.base, appelsVus[p.base] || 0); e.appels = c; appelsVus[p.base] = c.total; } catch (err) { /* serveur occupé */ }
        }
        appendFileSync(fichier, JSON.stringify(e) + '\n');
      }
      const etat = pistes.map((p) => p.nom).join(', ');
      console.log(`minute ${n} / ${MINUTES} (${etat})`);
      // Le film est fini partout : on s'arrête (le témoin peut finir un peu avant ou après les autres)
      if (n * 60 > DUREE_FILM + 60) break;
    }
    const resume = { debut: new Date(depart).toISOString(), minutes: n, pistes: PISTES, coeurs: (await import('node:os')).cpus().length, stockage: {} };
    for (const p of pistes) resume.stockage[p.nom] = await p.stockage().catch(() => null);
    writeFileSync(join(SORTIE, 'resume.json'), JSON.stringify(resume, null, 2));
    console.log('Mesures : ' + SORTIE);
  } finally {
    for (const p of pistes) await p.fermer().catch(() => {});
    for (const s of serveurs) s.kill();
    if (eveil) eveil.kill();
  }
}
principal().catch((e) => { console.error(e); process.exit(1); });
