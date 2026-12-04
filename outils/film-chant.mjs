// Demande du 4 déc. : « ♪ les paroles ♪ » quand on chante, comme YouTube. Fabrique tests/medias/film-chant.webm : une
// voix synthétique qui CHANTE (a cappella) une petite mélodie inventée : syllabes tenues de 0,38 à 0,65 s sur des
// notes de la gamme, vibrato de 5,5 Hz, une consonne soufflée devant chaque syllabe, une respiration entre les lignes.
// Une voix qui parle glisse d'une hauteur à l'autre ; celle-ci tient ses notes (STP.notesTenues).
// Lancé par generer-medias.mjs, ou seul (après lui) : node outils/film-chant.mjs
import { execFileSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const sortie = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'medias');
const FFMPEG = process.env.FFMPEG || (existsSync('C:\\ffmpeg\\bin\\ffmpeg.exe') ? 'C:\\ffmpeg\\bin\\ffmpeg.exe' : 'ffmpeg');
const SR = 48000;

// Mélodie (demi-tons au-dessus de do 3 = 130,8 Hz) et durées de chaque syllabe, ligne par ligne : toujours la même
// (le même fichier à chaque fabrication)
const LIGNES = [
  [[7, 0.5], [9, 0.45], [11, 0.4], [12, 0.65], [11, 0.5]],
  [[9, 0.45], [7, 0.45], [5, 0.5], [4, 0.6], [2, 0.55]],
  [[4, 0.4], [5, 0.45], [7, 0.5], [9, 0.5], [7, 0.65]],
  [[12, 0.5], [11, 0.4], [9, 0.45], [7, 0.55], [5, 0.6]],
  [[4, 0.45], [7, 0.45], [9, 0.5], [7, 0.4], [4, 0.65]],
  [[2, 0.5], [4, 0.45], [5, 0.5], [7, 0.45], [0, 0.65]],
];
const DEBUT = 1.5, RESPIRATION = 0.9, CONSONNE = 0.06;

// Le bruit est tiré d'une suite fixe (même fichier à chaque fois)
let graine = 12345;
const hasard = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff * 2 - 1; };

const notes = [];
let t = DEBUT;
for (const ligne of LIGNES) {
  for (const [demiTons, duree] of ligne) { notes.push({ debut: t, fin: t + CONSONNE + duree, f0: 130.81 * 2 ** (demiTons / 12) }); t += CONSONNE + duree; }
  t += RESPIRATION;
}
const duree = t + 1.5, x = new Float32Array(Math.round(duree * SR));
// Voyelle « a » : formants de 700, 1 200 et 2 600 Hz (enveloppe des harmoniques)
const formants = (f) => Math.exp(-((f - 700) ** 2) / (2 * 130 ** 2)) + 0.6 * Math.exp(-((f - 1200) ** 2) / (2 * 160 ** 2)) + 0.25 * Math.exp(-((f - 2600) ** 2) / (2 * 220 ** 2)) + 0.03;
let phase = 0;
for (const n of notes) {
  const a = Math.round(n.debut * SR), c = Math.round((n.debut + CONSONNE) * SR), b = Math.round(n.fin * SR);
  let bruit = 0;
  for (let i = a; i < c; i++) { bruit = 0.7 * bruit + 0.3 * hasard(); x[i] = 0.05 * bruit; }   // consonne soufflée
  for (let i = c; i < b; i++) {
    const u = (i - c) / SR, d = (b - c) / SR;
    const f0 = n.f0 * 2 ** ((0.35 * Math.sin(2 * Math.PI * 5.5 * u) * Math.min(1, u / 0.15)) / 12);   // vibrato qui s'installe
    phase += (2 * Math.PI * f0) / SR;
    let s = 0;
    for (let k = 1; k * f0 < 4000; k++) s += (formants(k * f0) * Math.sin(k * phase)) / Math.sqrt(k);
    const env = Math.min(1, u / 0.03) * Math.min(1, (d - u) / 0.05);   // attaque et fin douces
    x[i] = 0.12 * env * s;
  }
}

const wav = Buffer.alloc(44 + x.length * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + x.length * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(x.length * 2, 40);
for (let i = 0; i < x.length; i++) wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
const fichierWav = join(sortie, 'film-chant.wav');
writeFileSync(fichierWav, wav);
execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-t', duree.toFixed(3), '-i', 'color=c=0x1e1746:s=640x360:r=24', '-i', fichierWav, '-shortest',
  '-c:v', 'libvpx-vp9', '-b:v', '150k', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-g', '48', '-c:a', 'libopus', '-b:a', '64k', join(sortie, 'film-chant.webm')], { stdio: 'inherit' });
writeFileSync(join(sortie, 'film-chant.json'), JSON.stringify({ lignes: LIGNES.length, debut: DEBUT, notes: notes.map((n) => [+n.debut.toFixed(3), +n.fin.toFixed(3)]) }));
console.log('film-chant.webm : une voix qui chante, ' + LIGNES.length + ' lignes (' + duree.toFixed(1) + ' s)');
