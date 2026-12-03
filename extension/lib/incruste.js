// Sous-titres déjà dans l'image (demande du 2 déc. : « fais la détection des sous-titres dans l'image »). Beaucoup de
// vidéos (films nigérians sur YouTube, séries, extraits) ont leurs sous-titres dessinés dans l'image, en bas : ceux de
// Réplique s'y superposaient (sa capture du 2 déc.). Sans lire le texte, on reconnaît une ligne de sous-titres à sa
// forme : des bords de lettres (du clair au sombre en deux pixels, ou l'inverse), serrés, sur une bande de quelques
// pour cent de la hauteur de l'image, centrée, avec peu de bords juste au-dessus et juste en dessous.
// La décision (contenu.js) se prend sur plusieurs secondes : une ligne qui apparaît et change, pas un logo fixe.
(function (g) {
  'use strict';
  const STP = g.STP = g.STP || {};
  const CASES = 24;       // le remplissage d'une ligne : des bords d'un bout à l'autre
  const SIGNATURE = 64;   // la signature d'une ligne : où sont ses bords, sur toute la largeur de l'image

  // img : ImageData du BAS de l'image (découpé par l'appelant) ; part : la hauteur de cette bande, en fraction de
  // la hauteur de l'image entière. Rend { texte, haut, bas, centre, etendue, signature } (haut et bas : dans la bande).
  STP.texteIncruste = function (img, part) {
    const L = img.width, H = img.height, d = img.data;
    const non = { texte: false };
    if (!L || !H || !d) return non;
    const lum = new Uint8Array(L * H);
    for (let i = 0, j = 0; j < lum.length; i += 4, j++) lum[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    const x0 = Math.floor(L * 0.05), x1 = Math.ceil(L * 0.95);
    // Les bords de lettres de chaque rangée de pixels
    const bords = new Uint16Array(H);
    for (let y = 0; y < H; y++) {
      const o = y * L;
      let n = 0;
      for (let x = x0 + 2; x < x1; x++) {
        const a = lum[o + x - 2], b = lum[o + x];
        if ((a >= 165 && b <= 95) || (a <= 95 && b >= 165)) n++;
      }
      bords[y] = n;
    }
    const seuil = Math.max(6, Math.round((x1 - x0) * 0.03));
    const riche = Array.from(bords, (n) => n >= seuil);
    for (let y = 1; y + 1 < H; y++) if (!riche[y] && riche[y - 1] && riche[y + 1]) riche[y] = true;   // un trou d'une rangée
    // La plus haute suite de rangées riches (la ligne de texte)
    let debut = -1, meilleur = null;
    for (let y = 0; y <= H; y++) {
      if (y < H && riche[y]) { if (debut < 0) debut = y; continue; }
      if (debut >= 0) { if (!meilleur || y - debut > meilleur.fin - meilleur.debut) meilleur = { debut, fin: y }; debut = -1; }
    }
    if (!meilleur) return non;
    const haute = (meilleur.fin - meilleur.debut) / H * part;   // hauteur de la ligne, en fraction de l'image entière
    if (haute < 0.012 || haute > 0.16) return non;
    // Une ligne de texte se détache : peu de bords juste au-dessus et juste en dessous (pas une texture, un grillage)
    let dedans = 0;
    for (let y = meilleur.debut; y < meilleur.fin; y++) dedans += bords[y];
    dedans /= meilleur.fin - meilleur.debut;
    const marge = Math.max(2, Math.round((meilleur.fin - meilleur.debut) * 0.5));
    let autour = 0, n = 0;
    for (let y = meilleur.debut - marge; y < meilleur.debut; y++) if (y >= 0) { autour += bords[y]; n++; }
    for (let y = meilleur.fin; y < meilleur.fin + marge; y++) if (y < H) { autour += bords[y]; n++; }
    if (n && autour / n > dedans * 0.35) return non;
    // Des sous-titres sont clairs sur une image plus sombre : une ligne posée sur un fond surtout blanc (le carton
    // d'ouverture d'une conférence TED, une diapositive, un document) n'en est pas un (vu le 2 déc. sur YouTube)
    let clairs = 0, pixels = 0;
    for (let y = meilleur.debut; y < meilleur.fin; y++) for (let x = x0; x < x1; x++) { pixels++; if (lum[y * L + x] >= 200) clairs++; }
    if (clairs / pixels > 0.5) return non;
    // Où sont les bords, de gauche à droite : une ligne centrée, assez longue, sans grand vide au milieu
    const colonnes = new Float32Array(L);
    for (let y = meilleur.debut; y < meilleur.fin; y++) {
      const o = y * L;
      for (let x = x0 + 2; x < x1; x++) {
        const a = lum[o + x - 2], b = lum[o + x];
        if ((a >= 165 && b <= 95) || (a <= 95 && b >= 165)) colonnes[x]++;
      }
    }
    let total = 0;
    for (let x = 0; x < L; x++) total += colonnes[x];
    if (!total) return non;
    let cumul = 0, gauche = -1, droite = -1;
    for (let x = 0; x < L; x++) { cumul += colonnes[x]; if (gauche < 0 && cumul >= total * 0.03) gauche = x; if (droite < 0 && cumul >= total * 0.97) droite = x; }
    const centre = (gauche + droite) / 2 / L, etendue = (droite - gauche) / L;
    if (Math.abs(centre - 0.5) > 0.14 || etendue < 0.1 || etendue > 0.93) return non;
    const remplissage = new Float32Array(CASES);
    for (let x = gauche; x <= droite; x++) remplissage[Math.min(CASES - 1, Math.floor((x - gauche) / (droite - gauche + 1) * CASES))] += colonnes[x];
    let pleines = 0;
    for (let k = 0; k < CASES; k++) if (remplissage[k] > 0) pleines++;
    if (pleines < CASES * 0.6) return non;   // des lettres partout sur la ligne, pas deux objets aux deux bouts
    // Des lettres, pas une rangée de traits réguliers (clavier, grille) : les écarts entre groupes de bords varient
    const departs = [];
    for (let x = gauche; x <= droite; x++) if (colonnes[x] > 0 && !(colonnes[x - 1] > 0)) departs.push(x);
    if (departs.length >= 6) {
      const ecarts = departs.slice(1).map((x, k) => x - departs[k]);
      const moyenne = ecarts.reduce((s, e) => s + e, 0) / ecarts.length;
      const ecartType = Math.sqrt(ecarts.reduce((s, e) => s + (e - moyenne) * (e - moyenne), 0) / ecarts.length);
      if (ecartType / moyenne < 0.2) return non;
    }
    // La signature : les bords sur toute la largeur de l'image, en cases fines (les mots et leurs espaces)
    const signature = new Float32Array(SIGNATURE);
    for (let x = 0; x < L; x++) signature[Math.min(SIGNATURE - 1, Math.floor(x / L * SIGNATURE))] += colonnes[x];
    return { texte: true, haut: meilleur.debut / H, bas: meilleur.fin / H, centre, etendue, signature: Array.from(signature, (v) => v / total) };
  };

  // La décision, sur la durée (un échantillon toutes les 0,7 s environ ; t : l'heure de la vidéo) : au moins 3 lignes
  // différentes (une ligne différente de la précédente vue), étalées sur au moins 15 s de vidéo, dans la dernière
  // minute et demie. Des répliques, pas un logo (une ligne qui reste, ou qui disparaît et revient pareille, ne compte
  // qu'une fois), ni le nom de l'orateur au début d'une conférence (vu le 2 déc. chez TED : deux lignes en 10 s).
  // Une fois décidé, c'est pour toute la vidéo (les sous-titres de Réplique ne sautent pas en haut et en bas).
  STP.SuiviIncruste = class {
    constructor() { this.vus = []; this.lignes = []; this.derniere = null; this.detecte = false; }
    ajouter(r, t) {
      const texte = !!(r && r.texte);
      this.vus.push(texte);
      if (this.vus.length > 20) this.vus.shift();
      if (texte) {
        if (!this.derniere || STP.signaturesDifferentes(this.derniere, r.signature)) this.lignes.push(t);
        this.derniere = r.signature;
      }
      this.lignes = this.lignes.filter((x) => x <= t && t - x <= 90);   // la dernière minute et demie (un saut en arrière repart de là)
      if (!this.detecte && this.lignes.length >= 3 && this.lignes[this.lignes.length - 1] - this.lignes[0] >= 15) this.detecte = true;
      return this.detecte;
    }
    positifs() { return this.vus.filter(Boolean).length; }
    renouvellements() { return this.lignes.length; }
  };

  // Deux lignes de texte différentes ? (une réplique qui change ; pas un logo qui reste)
  STP.signaturesDifferentes = function (a, b) {
    if (!a || !b || a.length !== b.length) return true;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
    // Mesuré le 2 déc. : une même ligne sur des fonds différents ≥ 0,997 ; deux répliques différentes ≤ 0,90
    return !(aa && bb) || ab / Math.sqrt(aa * bb) < 0.95;
  };
})(globalThis);
