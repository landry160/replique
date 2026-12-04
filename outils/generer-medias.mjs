// Fabrique les médias de test : des répliques anglaises en voix de synthèse, placées à des moments connus,
// puis la même bande son en WebM, en MP4 et en flux HLS (comme sur un site de streaming).
// Résultat dans tests/medias (ignoré par git) : repliques.json donne l'heure exacte de chaque réplique.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const racine = join(ici, '..');
const sortie = join(racine, 'tests', 'medias');
const brut = join(sortie, 'brut');
const FFMPEG = process.env.FFMPEG || (existsSync('C:\\ffmpeg\\bin\\ffmpeg.exe') ? 'C:\\ffmpeg\\bin\\ffmpeg.exe' : 'ffmpeg');
const SR = 48000;

const REPLIQUES = [
  ['Do you think we can read subtitles anywhere?', 'Zira'],
  ['Anywhere. Even without a file.', 'David'],
  ["Then let's start tonight.", 'Zira'],
  ['The movie begins in five minutes, so grab your seat.', 'David'],
  ['Bring the popcorn. I will get the drinks.', 'Zira'],
  ['Wait. The subtitles are early again.', 'David'],
  ['Not anymore. Now they follow the voice.', 'Zira'],
  ['That is exactly what I wanted.', 'David'],
  ['Press play and stop talking.', 'Zira'],
  ['Fine, but I am keeping the remote.', 'David'],
  ['Can you turn the volume down a little?', 'Zira'],
  ['Sure. Is this better?', 'David'],
  ['Much better, thank you.', 'Zira'],
  ['Good night, everyone.', 'David'],
  ['See you tomorrow for the next episode.', 'Zira'],
  ['The end. Roll the credits.', 'David'],
];
// Silences entre les répliques (secondes) : variés, avec quelques longues pauses.
// La dernière (30 s) dépasse deux extraits de 14 s : où que tombent les coupes, au moins un extrait
// est entièrement silencieux, et les tests vérifient qu'il n'est jamais envoyé à Whisper.
const DEBUT = 1.6;
const PAUSES = [1.4, 2.2, 3.0, 1.8, 2.6, 1.2, 4.5, 2.0, 1.6, 3.4, 2.4, 1.5, 2.8, 1.9, 30.0];
const FIN = 3.0;

function lireWav(chemin) {
  const b = readFileSync(chemin);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('WAV illisible : ' + chemin);
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), taille = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { canaux: b.readUInt16LE(p + 10), taux: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') data = b.subarray(p + 8, p + 8 + taille);
    p += 8 + taille + (taille % 2);
  }
  if (!fmt || !data || fmt.bits !== 16 || fmt.canaux !== 1 || fmt.taux !== SR) throw new Error('Format WAV inattendu : ' + chemin);
  const s = new Float32Array(data.length / 2);
  for (let i = 0; i < s.length; i++) s[i] = data.readInt16LE(i * 2) / 32768;
  return s;
}

function bornesParole(s) {
  const trame = SR / 100; // 10 ms
  let premier = -1, dernier = -1;
  for (let i = 0; i + trame <= s.length; i += trame) {
    let e = 0; for (let j = i; j < i + trame; j++) e += s[j] * s[j];
    const db = 10 * Math.log10(e / trame + 1e-12);
    if (db > -40) { if (premier < 0) premier = i; dernier = i + trame; }
  }
  if (premier < 0) throw new Error('Aucune parole détectée dans un clip de synthèse');
  return [premier, dernier];
}

function ecrireWav(chemin, s) {
  const b = Buffer.alloc(44 + s.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + s.length * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(s.length * 2, 40);
  for (let i = 0; i < s.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s[i] * 32767))), 44 + i * 2);
  writeFileSync(chemin, b);
}

const tc = (t, sep) => {
  const ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + sep + String(ms % 1000).padStart(3, '0');
};

// cwd : ffmpeg écrit le segment d'initialisation HLS (init.mp4) dans le dossier courant, pas à côté de la liste de lecture
function ffmpeg(args, cwd) { execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit', cwd: cwd || sortie }); }

// 1. Synthèse vocale, une réplique par fichier
rmSync(sortie, { recursive: true, force: true });
mkdirSync(brut, { recursive: true });
const liste = REPLIQUES.map(([texte, voix], i) => ({ texte, voix: 'Microsoft ' + voix + ' Desktop', fichier: join(brut, 'r' + String(i + 1).padStart(2, '0') + '.wav') }));
writeFileSync(join(brut, 'liste.json'), JSON.stringify(liste), 'utf8');
execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ici, 'tts.ps1'), '-Liste', join(brut, 'liste.json')], { stdio: 'inherit' });

// 2. Montage de la bande son, avec l'heure exacte de chaque réplique
const clips = liste.map(it => { const s = lireWav(it.fichier); const [a, b] = bornesParole(s); return s.subarray(a, b); });
const duree = DEBUT + clips.reduce((t, c) => t + c.length / SR, 0) + PAUSES.reduce((a, b) => a + b, 0) + FIN;
const piste = new Float32Array(Math.ceil(duree * SR));
const repliques = [];
let t = DEBUT;
clips.forEach((c, i) => {
  const debut = Math.round(t * SR);
  piste.set(c, debut);
  const d = c.length / SR;
  repliques.push({ n: i + 1, debut: +t.toFixed(3), fin: +(t + d).toFixed(3), texte: REPLIQUES[i][0] });
  t += d + (PAUSES[i] ?? 0);
});
ecrireWav(join(sortie, 'parole.wav'), piste);
writeFileSync(join(sortie, 'repliques.json'), JSON.stringify({ duree: +(piste.length / SR).toFixed(3), repliques }, null, 2), 'utf8');

// Sous-titres de référence : .srt et .vtt calés sur la voix
const fins = repliques.map((r, i) => Math.min(r.fin + 0.4, (repliques[i + 1]?.debut ?? Infinity) - 0.1));
writeFileSync(join(sortie, 'film.srt'), repliques.map((r, i) => `${r.n}\n${tc(r.debut, ',')} --> ${tc(fins[i], ',')}\n${r.texte}\n`).join('\n'), 'utf8');
writeFileSync(join(sortie, 'film.vtt'), 'WEBVTT\n\n' + repliques.map((r, i) => `${tc(r.debut, '.')} --> ${tc(fins[i], '.')}\n${r.texte}\n`).join('\n'), 'utf8');

// 3. Vidéos : un fond uni (la couleur d'une scène de nuit) et la bande son.
// La durée du fond est donnée explicitement : « -shortest » ne coupe pas une source lavfi infinie dans le muxeur HLS.
const dureeTxt = (piste.length / SR).toFixed(3);
const fond = ['-f', 'lavfi', '-t', dureeTxt, '-i', 'color=c=0x1e1746:s=640x360:r=24'];
const son = ['-i', join(sortie, 'parole.wav'), '-shortest'];
const vp9 = ['-c:v', 'libvpx-vp9', '-b:v', '150k', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-g', '48'];
const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'baseline', '-level', '3.0', '-pix_fmt', 'yuv420p', '-g', '48'];
// Noms relatifs : ffmpeg est lancé dans le dossier du flux
const hls = () => ['-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod', '-hls_segment_type', 'fmp4',
  '-hls_fmp4_init_filename', 'init.mp4', '-hls_segment_filename', 'seg%03d.m4s', 'index.m3u8'];

ffmpeg([...fond, ...son, ...vp9, '-c:a', 'libopus', '-b:a', '64k', join(sortie, 'film.webm')]);
// Son seul en WebM/Opus, en grappes de 2 s : ce que YouTube donne à Chrome (la page de test le découpe n'importe où)
ffmpeg(['-i', join(sortie, 'parole.wav'), '-c:a', 'libopus', '-b:a', '64k', '-cluster_time_limit', '2000', '-f', 'webm', join(sortie, 'son.webm')]);
ffmpeg([...fond, ...son, ...h264, '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', join(sortie, 'film.mp4')]);

// HLS « mélangé » : image et son dans les mêmes segments (un seul tampon côté lecteur)
for (const [nom, video, audio, codecs] of [
  ['hls-opus', vp9, ['-c:a', 'libopus', '-b:a', '64k'], 'vp09.00.10.08,opus'],
  ['hls-aac', h264, ['-c:a', 'aac', '-b:a', '96k'], 'avc1.42c01e,mp4a.40.2'],
]) {
  const d = join(sortie, nom); mkdirSync(d, { recursive: true });
  ffmpeg([...fond, ...son, ...video, ...audio, ...hls()], d);
  writeFileSync(join(d, 'master.m3u8'), `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,CODECS="${codecs}"\nindex.m3u8\n`, 'utf8');
}

// HLS « séparé » : le son dans sa propre piste (un tampon audio à part, comme beaucoup de sites)
{
  const d = join(sortie, 'hls-separe'); mkdirSync(join(d, 'video'), { recursive: true }); mkdirSync(join(d, 'audio'), { recursive: true });
  ffmpeg([...fond, ...son, '-an', ...vp9, ...hls()], join(d, 'video'));
  ffmpeg(['-i', join(sortie, 'parole.wav'), '-c:a', 'libopus', '-b:a', '64k', ...hls()], join(d, 'audio'));
  writeFileSync(join(d, 'master.m3u8'), '#EXTM3U\n#EXT-X-VERSION:7\n' +
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="audio/index.m3u8"\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,CODECS="vp09.00.10.08,opus",AUDIO="aud"\nvideo/index.m3u8\n', 'utf8');
  // Le même flux deux fois à la suite, avec une rupture (long.m3u8) : assez d'extraits pour les tests de langue
  // (retenue, imposée, contrôlée, corrigée), sans rien réencoder
  for (const sous of ['video', 'audio']) {
    const l = readFileSync(join(d, sous, 'index.m3u8'), 'utf8').split(/\r?\n/);
    const tete = l.filter((x) => /^#EXT(M3U|-X-(VERSION|TARGETDURATION|MEDIA-SEQUENCE|PLAYLIST-TYPE|MAP))/.test(x));
    const corps = []; for (let i = 0; i < l.length; i++) if (/^#EXTINF/.test(l[i])) corps.push(l[i], l[i + 1]);
    writeFileSync(join(d, sous, 'long.m3u8'), [...tete, ...corps, '#EXT-X-DISCONTINUITY', l.find((x) => /^#EXT-X-MAP/.test(x)), ...corps, '#EXT-X-ENDLIST', ''].join('\n'), 'utf8');
  }
  writeFileSync(join(d, 'long.m3u8'), readFileSync(join(d, 'master.m3u8'), 'utf8').replace('audio/index.m3u8', 'audio/long.m3u8').replace('video/index.m3u8', 'video/long.m3u8'), 'utf8');
}

// Un bruit de fond sous tout le film (bruit rose vers -43 dB, comme l'ambiance d'une scène) : entre deux phrases, plus
// jamais de vrai silence. L'écoute directe doit quand même couper aux pauses de la voix (demande du 30 nov.).
ffmpeg([...fond, '-i', join(sortie, 'parole.wav'), '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=0.035:duration=${dureeTxt}:seed=7:sample_rate=48000`,
  '-filter_complex', '[1:a][2:a]amix=inputs=2:normalize=0:duration=first[a]', '-map', '0:v', '-map', '[a]', '-shortest', ...vp9, '-c:a', 'libopus', '-b:a', '64k', join(sortie, 'film-bruit.webm')]);

// De la musique sans parole entre deux répliques (de 70 à 90 s, dans la longue pause du film) : une mélodie continue.
// Whisper y invente des phrases (vu le 30 nov.) ; Réplique doit les écarter et afficher « Musique ». Même image que
// hls-separe, son à part.
{
  const d = join(sortie, 'hls-musique'); mkdirSync(join(d, 'audio'), { recursive: true });
  ffmpeg(['-f', 'lavfi', '-i', "aevalsrc='0.12*sin(2*PI*(392+98*floor(mod(t*2\\,4)))*t)+0.08*sin(2*PI*(587+73*floor(mod(t*3\\,3)))*t)+0.05*sin(2*PI*196*t)':s=48000:d=20",
    '-ac', '1', join(d, 'musique.wav')]);
  ffmpeg(['-i', join(sortie, 'parole.wav'), '-i', join(d, 'musique.wav'), '-filter_complex', '[1]adelay=70000|70000[m];[0][m]amix=inputs=2:normalize=0:duration=first',
    '-ac', '1', '-ar', '48000', join(d, 'film-musique.wav')]);
  ffmpeg(['-i', join(d, 'film-musique.wav'), '-c:a', 'libopus', '-b:a', '64k', ...hls()], join(d, 'audio'));
  // Le même film en simple fichier (sans lecteur à lire d'avance) : pour l'écoute directe par Whisper
  ffmpeg([...fond, '-i', join(d, 'film-musique.wav'), '-shortest', ...vp9, '-c:a', 'libopus', '-b:a', '64k', join(sortie, 'film-musique.webm')]);
  writeFileSync(join(d, 'master.m3u8'), '#EXTM3U\n#EXT-X-VERSION:7\n' +
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="audio/index.m3u8"\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,CODECS="vp09.00.10.08,opus",AUDIO="aud"\n../hls-separe/video/index.m3u8\n', 'utf8');
}

// Des répliques dans une pièce qui résonne, sur une musique de fond (demande du 1er déc. : les paroles priment)
execFileSync(process.execPath, [join(ici, 'film-fond.mjs')], { stdio: 'inherit' });

// Une voix qui chante, a cappella (demande du 4 déc. : « ♪ les paroles ♪ », comme YouTube)
execFileSync(process.execPath, [join(ici, 'film-chant.mjs')], { stdio: 'inherit' });

// Deux pistes de son dans un même fichier (un film « MULTI », VF + VO) : une tonalité continue et la voix, dans les
// deux ordres, la seconde marquée « par défaut » ; et la voix seule (témoin). Preuve pistes-audio, dans le vrai Chrome.
{
  const d = join(sortie, 'pistes'); mkdirSync(d, { recursive: true });
  const ton = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=' + dureeTxt];
  const fmp4 = ['-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '1', '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-frag_duration', '2000000'];
  ffmpeg([...ton, '-i', join(sortie, 'parole.wav'), '-map', '0:a', '-map', '1:a', ...fmp4, '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=fre',
    '-disposition:a:0', '0', '-disposition:a:1', 'default', join(d, 'ton-puis-voix.mp4')]);
  ffmpeg([...ton, '-i', join(sortie, 'parole.wav'), '-map', '1:a', '-map', '0:a', ...fmp4, '-metadata:s:a:0', 'language=fre', '-metadata:s:a:1', 'language=eng',
    '-disposition:a:0', '0', '-disposition:a:1', 'default', join(d, 'voix-puis-ton.mp4')]);
  ffmpeg(['-i', join(sortie, 'parole.wav'), ...fmp4, '-metadata:s:a:0', 'language=fre', join(d, 'voix-seule.mp4')]);
}

// Flux .ts H.264 + AAC, comme celui du site de séries du 30 nov. (Video.js les convertit lui-même ; preuve
// pre-ecoute-videojs, dans le vrai Chrome) : continu, et avec une rupture avant chaque morceau de 6 s (morceaux
// datés de zéro : Video.js colle alors l'en-tête devant chacun). Durées de la liste : les vraies, 6 s (la durée
// lue par ffprobe, un peu plus longue, faisait ranger les morceaux trop loin par le lecteur).
{
  const x264 = ['-c:v', 'libx264', '-profile:v', 'high', '-level', '3.1', '-g', '48', '-keyint_min', '48', '-sc_threshold', '0'];
  const aac = ['-c:a', 'aac', '-b:a', '96k', '-ar', '44100'];
  const d = join(sortie, 'hls-ts'); mkdirSync(d, { recursive: true });
  ffmpeg(['-i', join(sortie, 'film.mp4'), ...x264, ...aac, '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod',
    '-hls_segment_type', 'mpegts', '-hls_segment_filename', 'seg%03d.ts', 'index.m3u8'], d);
  const r = join(sortie, 'hls-ts-ruptures'); mkdirSync(r, { recursive: true });
  ffmpeg(['-i', join(sortie, 'film.mp4'), ...x264, '-force_key_frames', 'expr:gte(t,n_forced*6)', ...aac,
    '-f', 'segment', '-segment_time', '6', '-segment_format', 'mpegts', '-reset_timestamps', '1', 'seg%03d.ts'], r);
  const n = readdirSync(r).filter((f) => /^seg\d+\.ts$/.test(f)).length, duree = piste.length / SR;
  let liste = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n';
  for (let i = 0; i < n; i++) {
    if (i > 0) liste += '#EXT-X-DISCONTINUITY\n';
    liste += '#EXTINF:' + (i < n - 1 ? 6 : duree - 6 * (n - 1)).toFixed(3) + ',\nseg' + String(i).padStart(3, '0') + '.ts\n';
  }
  writeFileSync(join(r, 'index.m3u8'), liste + '#EXT-X-ENDLIST\n', 'utf8');
}

rmSync(brut, { recursive: true, force: true });
console.log(`Médias prêts dans ${sortie} : ${repliques.length} répliques, ${(piste.length / SR).toFixed(1)} s.`);
