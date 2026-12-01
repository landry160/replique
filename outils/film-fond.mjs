// Demande du 1er déc. : « il y a une musique en fond, il y a des paroles, mais ça met quand même “Musique” ».
// Fabrique tests/medias/film-fond.webm : les répliques du film de test dans une pièce qui résonne (sept reflets de 30 à
// 320 ms, comme le son d'un vrai film) et une nappe d'accords tout le long, 3 dB sous la voix. Mesuré le 1er déc. :
// l'écho et la musique comblent les creux de la voix, et l'ancienne règle ne faisait pas écouter certains morceaux.
// Lancé par generer-medias.mjs, ou seul (après lui) : node outils/film-fond.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const sortie = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'medias');
const FFMPEG = process.env.FFMPEG || (existsSync('C:\\ffmpeg\\bin\\ffmpeg.exe') ? 'C:\\ffmpeg\\bin\\ffmpeg.exe' : 'ffmpeg');
const SR = 48000;

const b = readFileSync(join(sortie, 'parole.wav'));
let p = 12, data = null;
while (p + 8 <= b.length) { const id = b.toString('ascii', p, p + 4), n = b.readUInt32LE(p + 4); if (id === 'data') { data = b.subarray(p + 8, p + 8 + n); break; } p += 8 + n + (n % 2); }
const voix = new Float32Array(data.length / 2);
for (let i = 0; i < voix.length; i++) voix[i] = data.readInt16LE(i * 2) / 32768;
const { repliques } = JSON.parse(readFileSync(join(sortie, 'repliques.json'), 'utf8'));

const reflets = [[30, 0.5], [55, 0.45], [85, 0.4], [120, 0.32], [170, 0.25], [240, 0.18], [320, 0.12]].map(([ms, g]) => [Math.round((ms * SR) / 1000), g]);
const salle = new Float32Array(voix.length);
for (let i = 0; i < voix.length; i++) { let s = 0.8 * voix[i]; for (const [d, g] of reflets) if (i >= d) s += g * voix[i - d]; salle[i] = 0.7 * s; }
let s2 = 0, n = 0;
for (const r of repliques) for (let i = Math.round(r.debut * SR); i < Math.round(r.fin * SR); i++) { s2 += salle[i] ** 2; n++; }
const nappe = (t) => { const k = Math.floor((t / 2) % 4), w = (f) => Math.sin(2 * Math.PI * f * t);
  return (0.05 * w(220 + 27 * k) + 0.04 * w(277 + 30 * k) + 0.04 * w(330 + 33 * k) + 0.03 * w(440 + 54 * k)) * (0.8 + 0.2 * w(0.3)) + 0.08 * w(55 + 7 * k); };
let m2 = 0; for (let i = 0; i < 20 * SR; i++) m2 += nappe(i / SR) ** 2;
const g = (Math.sqrt(s2 / n) * 10 ** (-3 / 20)) / Math.sqrt(m2 / (20 * SR));
const mix = new Float32Array(salle.length);
for (let i = 0; i < mix.length; i++) mix[i] = salle[i] + g * nappe(i / SR);

const wav = Buffer.alloc(44 + mix.length * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + mix.length * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(mix.length * 2, 40);
for (let i = 0; i < mix.length; i++) wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(mix[i] * 32767))), 44 + i * 2);
const fichierWav = join(sortie, 'film-fond.wav');
writeFileSync(fichierWav, wav);
const duree = (mix.length / SR).toFixed(3);
execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-t', duree, '-i', 'color=c=0x1e1746:s=640x360:r=24', '-i', fichierWav, '-shortest',
  '-c:v', 'libvpx-vp9', '-b:v', '150k', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-g', '48', '-c:a', 'libopus', '-b:a', '64k', join(sortie, 'film-fond.webm')], { stdio: 'inherit' });
console.log('film-fond.webm : voix dans une pièce, nappe 3 dB sous la voix (' + duree + ' s)');
