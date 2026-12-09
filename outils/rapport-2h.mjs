// Rapport de la mesure de 2 h (outils/banc-2h.mjs) : chiffres clés, graphiques minute par minute, tableau, en HTML
// et en PDF dans le dossier de la mesure.
//   node outils/rapport-2h.mjs mesures/<date> [conclusions.html]
// conclusions.html (facultatif) : le verdict écrit à la main après lecture des chiffres, placé en tête du rapport.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const dossier = resolve(process.argv[2] || '');
const conclusions = process.argv[3] && existsSync(process.argv[3]) ? readFileSync(process.argv[3], 'utf8') : '';
const E = readFileSync(join(dossier, 'echantillons.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const resume = existsSync(join(dossier, 'resume.json')) ? JSON.parse(readFileSync(join(dossier, 'resume.json'), 'utf8')) : {};
const de = (piste) => E.filter((e) => e.piste === piste && !e.erreur);
const moy = (l) => (l.length ? l.reduce((s, x) => s + x, 0) / l.length : 0);
const q = (l, p) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
const f = (x, d = 0) => (x == null || !isFinite(x) ? '–' : x.toLocaleString('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d }));

// ---------- Chiffres par navigateur ----------
function chiffres(nom, temoin) {
  const a = de(nom), t = de(temoin);
  if (!a.length) return null;
  const derniere = a[a.length - 1], r = derniere.replique || {};
  const appels = {}; for (const e of a) for (const [k, v] of Object.entries((e.appels && e.appels.parType) || {})) appels[k] = (appels[k] || 0) + v;
  const parMin = (type) => a.map((e) => (e.appels && e.appels.parType && e.appels.parType[type]) || 0);
  // Processeur et mémoire : seulement les minutes où la vidéo avec Réplique jouait (une pause fausserait la comparaison)
  const joue = a.filter((e) => !e.pause && !e.fini), finJeu = joue.length ? joue[joue.length - 1].minute : a[a.length - 1].minute;
  const aj = a.filter((e) => e.minute <= finJeu), tj = t.filter((e) => e.minute <= finJeu);
  const cpuA = aj.map((e) => e.cpuPct).filter((x) => x != null), cpuT = tj.map((e) => e.cpuPct).filter((x) => x != null);
  const memA = aj.map((e) => e.memoirePrivee).filter((x) => x != null), memT = tj.map((e) => e.memoirePrivee).filter((x) => x != null);
  return {
    nom, minutes: a.length, minutesJouees: finJeu, filmVu: derniere.t, fini: !!derniere.fini,
    cpu: moy(cpuA), cpuTemoin: moy(cpuT), cpu95: q(cpuA, 0.95),
    memDebut: memA[1] ?? memA[0], memFin: memA[memA.length - 1], memMax: Math.max(...memA), memTemoinFin: memT[memT.length - 1], memTemoinMax: memT.length ? Math.max(...memT) : null,
    tasDebut: a[1] && a[1].tas, tasFin: derniere.tas, noeudsFin: derniere.noeuds,
    retard95: q(a.map((e) => e.retard95), 0.5), retardMax: Math.max(...a.map((e) => e.retardMax || 0)), retardMaxTemoin: t.length ? Math.max(...t.map((e) => e.retardMax || 0)) : null,
    attentes: derniere.attentes, attentesTemoin: t.length ? t[t.length - 1].attentes : null,
    longues: derniere.longues, dureeLongues: derniere.dureeLongues,
    repliques: r.repliques, passees: r.passees, enRetard: r.enRetard, avance: r.avanceMoy, traduites: r.traduites, musique: r.musique, tailleEtat: r.taille, message: r.message,
    avanceMin: Math.min(...a.map((e) => e.replique && e.replique.preAvance).filter((x) => x != null)),
    transcriptions: appels.transcription || 0, traductions: appels.traduction || 0, autres: Object.entries(appels).filter(([k]) => !['transcription', 'traduction'].includes(k)),
    secondesEnvoyees: a.reduce((s, e) => s + ((e.appels && e.appels.secondesEnvoyees) || 0), 0),
    pointeTranscriptions: Math.max(...parMin('transcription')), pointeTraductions: Math.max(...parMin('traduction')),
    stockage: resume.stockage && resume.stockage[nom],
  };
}
const FF = chiffres('firefox', 'temoin-firefox'), CH = chiffres('chromium', 'temoin');

// ---------- Graphiques SVG (deux séries : avec Réplique, cuivre ; témoin, vert d'eau) ----------
const COUL = { replique: '#B65F27', temoin: '#009e80', traduction: '#B65F27', transcription: '#009e80' };
function courbes(titre, series, { unite = '', yMax, h = 150 } = {}) {
  const W = 330, H = h, g = 34, d = 8, haut = 10, bas = 22;
  const xs = series.flatMap((s) => s.points.map((p) => p[0])), ys = series.flatMap((s) => s.points.map((p) => p[1]));
  if (!xs.length) return '';
  const xM = Math.max(...xs), yM = yMax || niceMax(Math.max(...ys) * 1.08);
  const X = (x) => g + (x / xM) * (W - g - d), Y = (y) => H - bas - (Math.min(y, yM) / yM) * (H - bas - haut);
  const grilles = [0, 0.5, 1].map((k) => `<line x1="${g}" x2="${W - d}" y1="${Y(yM * k)}" y2="${Y(yM * k)}" class="grille"/><text x="${g - 4}" y="${Y(yM * k) + 3}" class="axe" text-anchor="end">${f(yM * k)}</text>`).join('');
  const heures = [0, 30, 60, 90, 120].filter((m) => m <= xM).map((m) => `<text x="${X(m)}" y="${H - 6}" class="axe" text-anchor="middle">${m === 0 ? '0' : m % 60 ? Math.floor(m / 60) + ' h 30' : m / 60 + ' h'}</text>`).join('');
  const traits = series.map((s) => `<polyline fill="none" stroke="${s.couleur}" stroke-width="1.6" stroke-linejoin="round" ${s.tirets ? 'stroke-dasharray="4 3"' : ''} points="${s.points.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ')}"/>`).join('');
  const legende = series.map((s) => `<span><i style="background:${s.couleur}"></i>${s.nom}</span>`).join('');
  return `<figure><figcaption>${titre}<small>${unite}</small></figcaption><div class="legende">${legende}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${titre}">${grilles}${heures}${traits}</svg></figure>`;
}
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
const pts = (piste, champ) => de(piste).filter((e) => typeof champ === 'function' ? champ(e) != null : e[champ] != null).map((e) => [e.minute, typeof champ === 'function' ? champ(e) : e[champ]]);
const paire = (avec, sans, champ) => [
  { nom: 'Avec Réplique', couleur: COUL.replique, points: pts(avec, champ) },
  { nom: 'Sans Réplique (témoin)', couleur: COUL.temoin, points: pts(sans, champ), tirets: true },
];
const appelsSeries = (piste) => [
  { nom: 'Traductions', couleur: COUL.traduction, points: pts(piste, (e) => e.appels ? (e.appels.parType.traduction || 0) : null) },
  { nom: 'Transcriptions', couleur: COUL.transcription, points: pts(piste, (e) => e.appels ? (e.appels.parType.transcription || 0) : null), tirets: true },
];

// ---------- Tuiles ----------
function tuiles(c, nom) {
  if (!c) return '';
  const cpuAjoute = c.cpu - c.cpuTemoin, memAjoutee = c.memFin - c.memTemoinFin;
  const t = (val, lib, detail) => `<div class="tuile"><b>${val}</b><span>${lib}</span><small>${detail}</small></div>`;
  return `<div class="bloc"><h3>${nom}</h3><div class="tuiles">
    ${t(f(cpuAjoute, 0) + ' %', 'processeur ajouté', `d’un cœur (${f(c.cpu, 0)} % contre ${f(c.cpuTemoin, 0)} % sans Réplique)`)}
    ${t(f(memAjoutee, 0) + ' Mo', 'mémoire ajoutée', `${c.minutesJouees < c.minutes ? 'à la minute ' + c.minutesJouees : 'à la fin'} (${f(c.memDebut, 0)} → ${f(c.memFin, 0)} Mo)`)}
    ${t(f(c.enRetard) + ' / ' + f(c.passees), 'répliques en retard', `prêtes ${f(c.avance, 0)} s d’avance en moyenne`)}
    ${t(f(c.transcriptions + c.traductions), 'appels à Groq', `${f(c.transcriptions)} transcriptions, ${f(c.traductions)} traductions`)}
  </div></div>`;
}

// ---------- Tableau ----------
function ligne(lib, a, b) { return `<tr><th>${lib}</th><td>${a}</td><td>${b}</td></tr>`; }
const tab = (fn) => [FF, CH].map((c) => (c ? fn(c) : '–'));
const tableau = `<table><thead><tr><th></th><th>Firefox</th><th>Chromium</th></tr></thead><tbody>
${ligne('Film regardé', ...tab((c) => `${f(c.filmVu / 60, 0)} min${c.fini ? ' (jusqu’au bout)' : c.minutesJouees < c.minutes ? ' (puis en pause ; processeur et mémoire comptés jusque-là)' : ''}`))}
${ligne('Processeur, moyenne (pointe 95 %)', ...tab((c) => `${f(c.cpu, 0)} % (${f(c.cpu95, 0)} %) d’un cœur`))}
${ligne('Processeur sans Réplique', ...tab((c) => `${f(c.cpuTemoin, 0)} % d’un cœur`))}
${ligne('Mémoire : début → fin (max)', ...tab((c) => `${f(c.memDebut, 0)} → ${f(c.memFin, 0)} Mo (${f(c.memMax, 0)})`))}
${ligne('Mémoire sans Réplique, fin (max)', ...tab((c) => `${f(c.memTemoinFin, 0)} Mo (${f(c.memTemoinMax, 0)})`))}
${ligne('Mémoire de la page : début → fin', ...tab((c) => (c.tasDebut != null ? `${f(c.tasDebut, 1)} → ${f(c.tasFin, 1)} Mo` : 'non mesurable')))}
${ligne('Pire retard de la page (sans Réplique)', ...tab((c) => `${f(c.retardMax, 0)} ms (${f(c.retardMaxTemoin, 0)} ms)`))}
${ligne('Tâches longues (plus de 50 ms)', ...tab((c) => (c.longues == null ? 'non mesurable' : `${f(c.longues)} (${f(c.dureeLongues / 1000, 1)} s en tout)`)))}
${ligne('Arrêts de la lecture (sans Réplique)', ...tab((c) => `${f(c.attentes)} (${f(c.attentesTemoin)})`))}
${ligne('Répliques préparées', ...tab((c) => `${f(c.repliques)} (${f(c.traduites)} traduites, ${f(c.musique)} musique)`))}
${ligne('Répliques en retard sur la voix', ...tab((c) => `${f(c.enRetard)} sur ${f(c.passees)}`))}
${ligne('Avance la plus courte annoncée', ...tab((c) => `${f(c.avanceMin, 0)} s`))}
${ligne('Transcriptions (pointe par minute)', ...tab((c) => `${f(c.transcriptions)} (${f(c.pointeTranscriptions)})`))}
${ligne('Son envoyé à Whisper', ...tab((c) => `${f(c.secondesEnvoyees / 60, 0)} min`))}
${ligne('Traductions (pointe par minute)', ...tab((c) => `${f(c.traductions)} (${f(c.pointeTraductions)})`))}
${ligne('Taille de l’état gardé en mémoire', ...tab((c) => `${f(c.tailleEtat / 1024, 0)} Ko`))}
${ligne('Stockage de l’extension', ...tab((c) => `${f(c.stockage)} octets`))}
</tbody></table>`;

const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Réplique · mesure sur 2 h</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,500..900&display=swap">
<style>
@font-face { font-family: "Inter"; src: url("${pathToFileURL(resolve('extension/polices/inter-latin.woff2')).href}") format("woff2"); font-weight: 100 900; }
@page { size: A4; margin: 11mm 12mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font: 400 9.2pt/1.4 "Inter", system-ui, sans-serif; color: #1C1714; }
.page { max-width: 186mm; margin: 0 auto; }
header { border-bottom: 2px solid #B65F27; padding-bottom: 2.4mm; }
.marque { font: 700 8pt "Inter"; letter-spacing: .14em; text-transform: uppercase; color: #B65F27; }
h1 { margin: 1mm 0 0; font: 850 20pt/1.05 "Archivo", "Arial Narrow", sans-serif; font-stretch: 82%; letter-spacing: -.02em; }
.sous { margin: 1.2mm 0 0; color: #5E534B; }
h2 { font: 800 11pt "Archivo", sans-serif; font-stretch: 86%; color: #8A4418; margin: 4mm 0 1.6mm; }
h3 { font: 750 9.6pt "Archivo", sans-serif; font-stretch: 90%; margin: 0 0 1.4mm; }
.verdict { margin-top: 3mm; padding: 2.6mm 3.4mm; background: #F6E8DE; border-radius: 8px; }
.verdict p, .verdict ul { margin: .6mm 0; } .verdict ul { padding-left: 4.4mm; }
.blocs { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin-top: 3mm; }
.tuiles { display: grid; grid-template-columns: 1fr 1fr; gap: 1.6mm; }
.tuile { border: 1px solid #E6DDD5; border-radius: 7px; padding: 1.8mm 2.4mm; display: grid; }
.tuile b { font: 850 15pt/1.05 "Archivo", sans-serif; font-stretch: 84%; font-variant-numeric: tabular-nums; }
.tuile span { font-weight: 600; } .tuile small { color: #5E534B; font-size: 7.6pt; }
.graphiques { display: grid; grid-template-columns: 1fr 1fr; gap: 2.4mm 4mm; }
figure { margin: 0; break-inside: avoid; } figcaption { font-weight: 650; } figcaption small { font-weight: 400; color: #5E534B; margin-left: 1.4mm; }
.legende { display: flex; gap: 3mm; font-size: 7.6pt; color: #5E534B; } .legende i { display: inline-block; width: 3mm; height: 1.6mm; border-radius: 1mm; margin-right: 1mm; vertical-align: middle; }
svg { width: 100%; height: auto; display: block; } .grille { stroke: #E6DDD5; stroke-width: .6; } .axe { font: 7px "Inter"; fill: #5E534B; }
table { width: 100%; border-collapse: collapse; font-size: 8.4pt; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 1mm 1.6mm; border-bottom: 1px solid #E6DDD5; } thead th { color: #8A4418; font-weight: 700; } tbody th { font-weight: 500; color: #5E534B; width: 42%; }
.note { color: #5E534B; font-size: 7.8pt; margin-top: 2mm; }
.saut { break-before: page; }
</style></head><body><div class="page">
<header><div class="marque">Réplique 0.8.18 · mesure de vitesse</div><h1>Un film de 2 h, du début à la fin</h1>
<p class="sous">Mesuré le ${new Date(resume.debut || Date.now()).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}, en temps réel, minute par minute. Mode précis, film anglais, sous-titres français : transcription et traduction, le cas le plus lourd. Chaque navigateur avec Réplique est comparé au même navigateur sans Réplique, devant le même film.</p></header>
${conclusions ? `<div class="verdict">${conclusions}</div>` : ''}
<div class="blocs">${tuiles(FF, 'Firefox (ton navigateur)')}${tuiles(CH, 'Chromium (Chrome, Edge)')}</div>
<h2>Minute par minute</h2>
<div class="graphiques">
${courbes('Processeur, Firefox', paire('firefox', 'temoin-firefox', 'cpuPct'), { unite: '% d’un cœur' })}
${courbes('Processeur, Chromium', paire('chromium', 'temoin', 'cpuPct'), { unite: '% d’un cœur' })}
${courbes('Mémoire, Firefox', paire('firefox', 'temoin-firefox', 'memoirePrivee'), { unite: 'Mo, tout le navigateur' })}
${courbes('Mémoire, Chromium', paire('chromium', 'temoin', 'memoirePrivee'), { unite: 'Mo, tout le navigateur' })}
${courbes('Appels à Groq par minute, Firefox', appelsSeries('firefox'), { unite: 'demandes' })}
${courbes('Avance des sous-titres, Firefox', [{ nom: 'Avance annoncée', couleur: COUL.replique, points: pts('firefox', (e) => e.replique ? e.replique.preAvance : null) }], { unite: 'secondes prêtes d’avance' })}
</div>
<h2 class="saut">Tous les chiffres</h2>
${tableau}
<p class="note">Le film : 2 h de son en boucle (paroles, paroles sur bruit de fond, chanson, musique entre deux répliques), image et son en pistes séparées, comme sur un site de séries ; le lecteur garde 60 s d’avance. Groq est imité sur l’ordinateur (il répond tout de suite et ne compte pas de limite) : la vitesse et le nombre d’appels sont réels, pas la justesse des mots ni le temps de réponse du vrai Groq. Les quatre navigateurs tournaient en même temps, sans écran (${resume.coeurs || '?'} cœurs) ; « % d’un cœur » : 100 % = un cœur entier occupé. Outils : outils/banc-2h.mjs, outils/rapport-2h.mjs.</p>
</div></body></html>`;

writeFileSync(join(dossier, 'rapport.html'), html);
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(pathToFileURL(join(dossier, 'rapport.html')).href, { waitUntil: 'networkidle' });
await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: join(dossier, 'rapport.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
await p.setViewportSize({ width: 794, height: 1123 });
await p.emulateMedia({ media: 'print' });
await p.screenshot({ path: join(dossier, 'rapport.png'), fullPage: true });
await b.close();
console.log(JSON.stringify({ firefox: FF, chromium: CH }, null, 1));
console.log('Rapport : ' + join(dossier, 'rapport.pdf'));
