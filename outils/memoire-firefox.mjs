// Où va la mémoire de Firefox pendant un film ? Le relevé de Firefox lui-même (celui d'about:memory), par processus,
// au début et à la fin, puis après un grand ménage : ce qui reste est gardé, ce qui part n'était que des déchets.
//   node outils/memoire-firefox.mjs [--minutes 12] [--vitesse 1.5] [--temoin]
// Le film de 2 h vient de outils/banc-2h.mjs (tests/medias/hls-2h/).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lancerFirefox, UUID } from '../tests/firefox/bidi.mjs';
import { fabriquerPaquet } from './paquet.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const option = (nom, defaut) => { const i = process.argv.indexOf('--' + nom); return i < 0 ? defaut : process.argv[i + 1]; };
const MINUTES = +option('minutes', 12), VITESSE = +option('vitesse', 1.5), TEMOIN = process.argv.includes('--temoin'), PORT = TEMOIN ? 4798 : 4797;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
if (!existsSync(join(RACINE, 'tests/medias/hls-2h/master.m3u8'))) throw new Error('Film absent : lancer d’abord outils/banc-2h.mjs');

// Dans la fenêtre de Firefox lui-même : tous les processus, regroupés sur les premiers niveaux du chemin
async function releve(menage) {
  const g = Components.classes['@mozilla.org/memory-reporter-manager;1'].getService(Components.interfaces.nsIMemoryReporterManager);
  if (menage) for (let i = 0; i < 3; i++) await new Promise((ok) => g.minimizeMemoryUsage(ok));
  const r = {};
  await new Promise((fin) => g.getReports((proc, chemin, sorte, unite, n) => {
    if (unite !== 0) return;
    const p = r[proc || 'principal'] = r[proc || 'principal'] || {};
    if (chemin === 'resident-unique' || chemin === 'private' || chemin === 'heap-allocated') { p['= ' + chemin] = n; return; }
    if (!chemin.startsWith('explicit/')) return;
    // le détail d'une page ou d'un compartiment, sans ses adresses
    const c = chemin.split('/').slice(1).map((x) => x.replace(/\(.*/, '').replace(/0x[0-9a-f]+/gi, '').trim());
    const cle = (/^explicit\/(window-objects|js-non-window|add-ons)/.test(chemin) ? [c[0], ...c.slice(-3)] : c.slice(0, 3)).join('/');
    p[cle] = (p[cle] || 0) + n;
  }, null, fin, null, false));
  return r;
}

const serveur = spawn(process.execPath, [join(RACINE, 'tests/serveur.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => serveur.stdout.on('data', (d) => /Serveur de test/.test(d) && ok()));
const base = 'http://127.0.0.1:' + PORT, ff = await lancerFirefox();
const releves = [];
try {
  const page = `${base}/pages/hls.html?flux=/medias/hls-2h/master.m3u8&tampon=60&titre=Film`;
  let envoyer = null;
  if (!TEMOIN) {
    await ff.installer(fabriquerPaquet(mkdtempSync(join(tmpdir(), 'memoire-ff-'))).firefox.chemin);
    const outil = await ff.onglet(`moz-extension://${UUID}/traduction.html`);
    await ff.executer(outil, (v) => browser.storage.local.set(v).then(() => true), { cleGroq: 'gsk_test', apiBase: base + '/groq/openai/v1', apiOpenSubtitles: base + '/opensubtitles/api/v1', adresseVersions: base + '/depot/releases/latest' });
    envoyer = (msg) => ff.executer(outil, async (m) => { const t = (await browser.tabs.query({})).find((x) => (x.url || '').includes('/pages/hls.html')); try { return await browser.tabs.sendMessage(t.id, m); } catch (e) { return null; } }, msg);
  }
  const video = await ff.onglet(page);
  await ff.attendre(() => ff.executer(video, () => document.querySelector('video').readyState >= 1), { delai: 30_000, message: 'film chargé' });
  if (envoyer) { await ff.attendre(() => envoyer({ type: 'etat?' }), { delai: 30_000 }); await envoyer({ type: 'appliquer', reglages: { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'fr' } }); }
  await ff.executer(video, (v) => { const e = document.querySelector('video'); e.muted = false; e.playbackRate = v; return e.play().then(() => true); }, VITESSE);
  const chrome = (await ff.envoyer('browsingContext.getTree', { 'moz:scope': 'chrome' })).contexts[0].context;
  const prendre = async (nom, menage) => { const t = await ff.executer(video, () => document.querySelector('video').currentTime); releves.push({ nom, film: t, proc: await ff.executer(chrome, releve, !!menage) }); console.log(nom, 'film à', Math.round(t), 's'); };
  await pause(120_000); await prendre('départ');
  await pause(MINUTES * 30_000); await prendre('milieu');
  await pause(MINUTES * 30_000); await prendre('fin');
  if (envoyer) { const d = await envoyer({ type: 'debogage' }); console.log('mode', d.mode, '; répliques', d.repliques.length, '; avance', d.pre && d.pre.avance); }
  await prendre('ménage', true);
} finally { await ff.fermer(); serveur.kill(); }

mkdirSync(join(RACINE, 'mesures'), { recursive: true });
const sortie = join(RACINE, 'mesures', 'memoire-firefox' + (TEMOIN ? '-temoin' : '') + '.json');
writeFileSync(sortie, JSON.stringify(releves, null, 1));
const Mo = (n) => ((n || 0) / 1048576).toFixed(1).padStart(8);
const [a, , z, m] = releves, minutes = (z.film - a.film) / 60;
console.log(`\nMo au départ, à la fin, après ménage (${minutes.toFixed(0)} min de film)`);
for (const p of Object.keys(z.proc)) {
  const l = Object.keys(z.proc[p]).map((k) => [k, (a.proc[p] || {})[k] || 0, z.proc[p][k], ((m.proc[p] || {})[k]) || 0]).sort((x, y) => (y[2] - y[1]) - (x[2] - x[1]));
  const gros = l.filter((x) => x[0].startsWith('= ') || x[2] - x[1] > 2e6);
  if (!gros.some((x) => x[2] - x[1] > 2e6)) continue;
  console.log('\n' + p.replace(/\(pid.*/, '').slice(0, 90));
  for (const [k, x, y, w] of gros.slice(0, 16)) console.log(Mo(x), Mo(y), Mo(w), ' ', k.slice(0, 110));
}
