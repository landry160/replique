// Fabrique les paquets à télécharger, à partir du même code (dossier extension/) :
//   dist/replique-<version>-chrome-edge.zip  Chrome, Edge, Brave, Opera… : à dézipper, puis « Charger l'extension non empaquetée »
//   dist/replique-<version>-firefox.xpi      Firefox : à glisser dans Firefox (Developer Edition, ou une fois signé par Mozilla)
// Chacun a son LISEZ-MOI.txt. Faits pour être déposés dans un dépôt ou envoyés à quelqu'un : pas de boutique.
// Aucune dépendance : les ZIP sont écrits à la main (compression de Node).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION = join(RACINE, 'extension');
export const ID_FIREFOX = 'replique@landrytchouela.com';
// Mises à jour de Firefox (3 déc.) : Firefox lit chaque jour la liste des versions jointe à la dernière version du
// dépôt public (updates.json, écrite par npm run signer) et installe la nouvelle tout seul. Pas dans le paquet de la
// fiche publique (addons.mozilla.org) : là, c'est Mozilla qui fait les mises à jour.
export const ADRESSE_MAJ_FIREFOX = 'https://github.com/landry160/replique/releases/latest/download/updates.json';

// Le manifeste de Firefox, tiré de celui de Chrome : Firefox fait tourner la partie de fond comme une page (pas de
// « service worker » d'extension), n'a ni document hors écran ni adresses changeantes pour les fichiers de l'extension,
// et demande un identifiant d'extension (pour la signature de Mozilla). Firefox 140 et plus : la version longue durée (ESR) et la première qui comprend la déclaration de collecte.
export const versionFiche = (v) => v + '.1';
export function manifesteFirefox(m, { liste = false, majUrl = ADRESSE_MAJ_FIREFOX } = {}) {
  const f = JSON.parse(JSON.stringify(m));
  f.background = { scripts: [m.background.service_worker] };
  f.permissions = (f.permissions || []).filter((p) => p !== 'offscreen' && p !== 'sidePanel');
  // Le texte complet (2 déc.) : le panneau latéral de Chrome (side_panel) est la barre latérale de Firefox
  if (f.side_panel) { f.sidebar_action = { default_panel: f.side_panel.default_path, default_title: 'Réplique : texte complet', default_icon: m.action.default_icon, open_at_install: false }; delete f.side_panel; }
  if (f.web_accessible_resources) f.web_accessible_resources = f.web_accessible_resources.map(({ use_dynamic_url, ...reste }) => reste);
  delete f.minimum_chrome_version;
  // Déclaration de collecte exigée par Mozilla : quand l'IA écoute, le son de la vidéo (contenu du site) part chez Groq.
  // Firefox la montre à l'installation ; sans elle, pas de signature.
  // Pas Android : Réplique n'y a jamais été essayée, et la boutique l'y annonçait (1er déc.). Mozilla ne laisse pas
  // retirer Android d'une version dont le manifeste le déclare : c'est donc ici.
  const gecko = { id: ID_FIREFOX, strict_min_version: '140.0', data_collection_permissions: { required: ['websiteContent'] } };
  if (!liste) gecko.update_url = majUrl;
  // Mozilla ne reprend jamais un numéro déjà donné (8 déc. : la 0.8.14 de la fiche refusée, prise par celle de GitHub).
  // La fiche publique a donc le sien : la même version suivie de .1 (0.8.15 → 0.8.15.1), plus petite que la suivante.
  else f.version = versionFiche(m.version);
  f.browser_specific_settings = { gecko };
  return f;
}

const commun = (version) => `RACCOURCIS CLAVIER
  Alt+Maj+S        allumer ou éteindre
  Alt+Maj+R        revoir la dernière réplique
  Alt+Maj+← / →    sous-titres plus tôt / plus tard (0,1 s)

UN FICHIER DE SOUS-TITRES ?
  Glisse-le sur la vidéo. S'il est décalé, il se recale tout seul sur la voix (en quelques secondes).

DEUX LANGUES À LA FOIS (pour apprendre)
  Réglages fins → « Les deux langues à la fois » : l'autre langue s'affiche au-dessus de la réplique, en plus petit.

TROUVER LES SOUS-TITRES D'UN FILM TOUT SEUL (facultatif)
  Avec une clé OpenSubtitles gratuite (https://www.opensubtitles.com/consumers), à coller dans le panneau
  (Réglages fins), Réplique cherche le fichier d'un film ou d'un épisode d'après le titre de la page, puis le
  recale sur la voix. S'il ne correspond pas, il essaie le suivant, puis l'IA prend le relais.

VIE PRIVÉE
  Aucune vidéo n'est gardée. Les sous-titres de chaque film (fichier et décalage) restent sur ton ordinateur,
  pour repartir tels quels au retour sur le film ; « Oublier ce film » dans le panneau les efface. Quand l'IA écoute, le son part chez Google (écoute gratuite de Chrome)
  ou chez Groq (mode précis, avec ta clé). Avec une clé OpenSubtitles, le titre de la vidéo part chez
  OpenSubtitles pour trouver ses sous-titres. Un fichier .srt, lui, ne quitte pas l'ordinateur.

Ne marche pas sur Netflix, Disney+ ni Prime Video (son protégé), sauf avec un fichier .srt.
Réplique ${version}
`;

const LISEZ_MOI_CHROME = (version) => `Réplique ${version} : des sous-titres français ou anglais sur n'importe quelle vidéo
Pour Google Chrome, Microsoft Edge, Brave, Opera, Vivaldi
=========================================================================

INSTALLER (2 minutes, une seule fois)

1. Dézippe ce fichier : clic droit, puis « Extraire tout… ».
   Range le dossier obtenu à un endroit où il restera (par exemple dans Documents) :
   le navigateur s'en sert tant que l'extension est installée.
2. Ouvre la page des extensions : chrome://extensions (Edge : edge://extensions).
3. Active « Mode développeur » (Chrome : en haut à droite ; Edge : à gauche).
4. Clique « Charger l'extension non empaquetée » (Edge : « Charger l'extension décompressée »),
   puis choisis le dossier dézippé (celui qui contient le fichier manifest.json).
5. Épingle l'icône : la pièce de casse-tête à droite de la barre d'adresse, puis l'épingle à côté de « Réplique ».

C'est tout. Lance une vidéo avec le son : les sous-titres arrivent tout seuls.
L'icône ouvre le panneau : langue des sous-titres, fichier .srt ou .vtt, mode précis, réglages fins.
Les raccourcis se changent sur la page chrome://extensions/shortcuts.

MODE PRÉCIS (facultatif, gratuit)
  Une clé Groq : https://console.groq.com/keys, à coller dans le panneau.
  Le texte est alors prêt avant la voix, bien ponctué.

METTRE À JOUR
  Remplace le contenu du dossier par celui de la nouvelle version, puis clique ↻ sur Réplique
  dans la page des extensions, et recharge la page de la vidéo.

` + commun(version);

const LISEZ_MOI_FIREFOX = (version) => `Réplique ${version} : des sous-titres français ou anglais sur n'importe quelle vidéo
Pour Firefox (140 et plus)
=========================================================================

INSTALLER

Avec Firefox Developer Edition (ou Nightly), version non signée :
1. Ouvre la page about:config, accepte l'avertissement, cherche  xpinstall.signatures.required
   et mets-le à « false » (double-clic).
2. Glisse le fichier replique-${version}-firefox.xpi dans une fenêtre de Firefox, puis clique « Ajouter ».

Avec le Firefox ordinaire : il n'installe que les extensions signées par Mozilla. Une fois le fichier signé
(signature gratuite et « non listée » : l'extension n'apparaît pas sur la boutique), glisse-le de la même façon.

Pour un simple essai, sans rien changer : about:debugging → « Ce Firefox » → « Charger un module complémentaire
temporaire… » → choisis le fichier .xpi (il disparaît au redémarrage de Firefox).

La première fois, autorise Réplique sur tous les sites si Firefox le demande (Modules complémentaires → Réplique
→ Permissions) : il en a besoin pour trouver la vidéo et y poser les sous-titres.

À l'installation, Firefox indique que Réplique transmet du « contenu de site web » : c'est le son de la
vidéo, envoyé à Groq seulement quand l'IA écoute avec ta clé ; et, avec une clé OpenSubtitles, le titre de la vidéo,
pour trouver ses sous-titres. Rien d'autre ne sort de ton ordinateur.

C'est tout. L'icône ouvre le panneau : langue des sous-titres, fichier .srt ou .vtt, clé Groq, réglages fins.

ÉCOUTE GRATUITE DANS FIREFOX (162 et plus)
  Firefox reconnaît la parole sur ton ordinateur, une fois ses langues téléchargées : ouvre le panneau pendant
  une vidéo, clique « Télécharger le français et l'anglais » (une seule fois, quelques minutes).
  Sinon, avec une clé Groq (https://console.groq.com/keys, à coller dans le panneau), le texte est prêt avant la voix,
  bien ponctué. Un fichier .srt, lui, marche sans clé.
  Les raccourcis se changent dans Modules complémentaires → roue dentée → « Gérer les raccourcis ».

METTRE À JOUR
  Rien à faire : Firefox regarde chaque jour s'il existe une nouvelle version de Réplique et l'installe tout seul.
  Jamais pendant une vidéo qui a ses sous-titres : elle attend la pause, ou que la vidéo se ferme.
  Pour la chercher tout de suite : Modules complémentaires (about:addons) → roue dentée → « Rechercher des mises à jour ».
  Avant la 0.8.11, Firefox ne savait pas où regarder : glisse le nouveau fichier .xpi dans Firefox, une dernière fois.

` + commun(version);

// --- ZIP minimal (méthode « deflate »), date fixe : le même code donne le même paquet ---
const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = TABLE[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const DATE_DOS = ((2026 - 1980) << 9) | (11 << 5) | 24, HEURE_DOS = 0;
export function zip(entrees) {
  const locaux = [], centraux = [];
  let decalage = 0;
  for (const { nom, donnees } of entrees) {
    const nomB = Buffer.from(nom, 'utf8'), comp = deflateRawSync(donnees, { level: 9 }), crc = crc32(donnees);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(HEURE_DOS, 10); local.writeUInt16LE(DATE_DOS, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(donnees.length, 22); local.writeUInt16LE(nomB.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10); central.writeUInt16LE(HEURE_DOS, 12); central.writeUInt16LE(DATE_DOS, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(donnees.length, 24); central.writeUInt16LE(nomB.length, 28);
    central.writeUInt32LE(decalage, 42);
    locaux.push(local, nomB, comp);
    centraux.push(central, nomB);
    decalage += 30 + nomB.length + comp.length;
  }
  const tailleCentrale = centraux.reduce((s, b) => s + b.length, 0);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(entrees.length, 8); fin.writeUInt16LE(entrees.length, 10);
  fin.writeUInt32LE(tailleCentrale, 12); fin.writeUInt32LE(decalage, 16);
  return Buffer.concat([...locaux, ...centraux, fin]);
}

function fichiers(dossier) {
  return readdirSync(dossier).sort().flatMap((n) => {
    const p = join(dossier, n);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });
}
const texte = (s) => Buffer.from(s.replace(/\r?\n/g, '\r\n'), 'utf8');

function paquet(dossier, nomFichier, entrees) {
  mkdirSync(dossier, { recursive: true });
  const chemin = join(dossier, nomFichier);
  writeFileSync(chemin, zip(entrees));
  return { chemin, fichiers: entrees.map((e) => e.nom) };
}

// dossier : dist/ par défaut ; les tests fabriquent ailleurs (sinon ils écraseraient le .xpi signé par Mozilla rangé dans dist/)
// liste : le paquet de la fiche publique de Firefox (sans adresse de mises à jour). majUrl : pour les tests.
export function fabriquerPaquet(dossier = join(RACINE, 'dist'), { liste = false, majUrl } = {}) {
  const manifeste = JSON.parse(readFileSync(join(EXTENSION, 'manifest.json'), 'utf8'));
  const version = manifeste.version;
  const source = fichiers(EXTENSION).map((p) => ({ nom: relative(EXTENSION, p).split(sep).join('/'), donnees: readFileSync(p) }));
  const chrome = paquet(dossier, `replique-${version}-chrome-edge.zip`, [...source, { nom: 'LISEZ-MOI.txt', donnees: texte(LISEZ_MOI_CHROME(version)) }]);
  const firefox = paquet(dossier, `replique-${liste ? versionFiche(version) : version}-firefox.xpi`, [
    ...source.map((e) => (e.nom === 'manifest.json' ? { nom: e.nom, donnees: Buffer.from(JSON.stringify(manifesteFirefox(manifeste, { liste, majUrl }), null, 2) + '\n', 'utf8') } : e)),
    { nom: 'LISEZ-MOI.txt', donnees: texte(LISEZ_MOI_FIREFOX(version)) },
  ]);
  return { version: liste ? versionFiche(version) : version, chrome, firefox, chemin: chrome.chemin, fichiers: chrome.fichiers };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = fabriquerPaquet();
  console.log(`Paquets prêts (version ${r.version}) :\n  ${relative(RACINE, r.chrome.chemin)}  (Chrome, Edge…)\n  ${relative(RACINE, r.firefox.chemin)}  (Firefox)`);
}
