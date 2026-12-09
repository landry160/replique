// Des sous-titres déjà dessinés dans l'image : ceux de Réplique passent en haut.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { C, etat } = P;

  // ---------- Sous-titres déjà dans l'image (demande du 2 déc.) ----------
  // Place « Auto » : tant que Réplique tourne et que la vidéo joue, un regard sur le bas de l'image toutes les 0,7 s,
  // sur l'ordinateur (rien n'est gardé ni envoyé). Des répliques déjà dessinées dans l'image (lib/incruste.js) : celles
  // de Réplique passent en haut, pour toute la vidéo. Image d'un autre site qui ne se laisse pas relire : rien à faire.
  const INCRUSTE = { pas: 700, part: 0.38, largeur: 480 };
  class Incrustes {
    constructor(video) {
      this.video = video; this.src = video.currentSrc || ''; this.suivi = new STP.SuiviIncruste();
      this.impossible = false; this.echantillons = 0;
      this.toile = document.createElement('canvas');
      this.g = this.toile.getContext('2d', { willReadFrequently: true });
    }
    get detecte() { return this.suivi.detecte; }
    regarder() {
      const v = this.video;
      if (this.impossible || this.suivi.detecte || v.paused || v.readyState < 2 || document.hidden || v.mediaKeys) return;
      // Ni les 10 premières secondes ni les 30 dernières : cartons d'ouverture et générique de fin (texte qui change,
      // centré) ne sont pas des sous-titres (vu le 2 déc. : le début d'une conférence TED)
      if (v.currentTime < 10 || (isFinite(v.duration) && v.duration - v.currentTime < 30)) return;
      const vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) return;
      const H = Math.max(8, Math.round(INCRUSTE.largeur * vh * INCRUSTE.part / vw));
      if (this.toile.width !== INCRUSTE.largeur || this.toile.height !== H) { this.toile.width = INCRUSTE.largeur; this.toile.height = H; }
      let img;
      try {
        this.g.drawImage(v, 0, vh * (1 - INCRUSTE.part), vw, vh * INCRUSTE.part, 0, 0, INCRUSTE.largeur, H);
        img = this.g.getImageData(0, 0, INCRUSTE.largeur, H);
      } catch (e) { this.impossible = true; return; }   // image d'un autre site, sans autorisation : illisible
      this.echantillons++;
      if (!this.suivi.ajouter(STP.texteIncruste(img, INCRUSTE.part), v.currentTime)) return;
      if (C.affichage && C.video === v) { C.affichage.incruste = true; C.affichage.place = ''; }
      etat('info', 'Cette vidéo a déjà ses sous-titres dans l’image : les miens passent en haut.');
    }
    debogage() { return { detecte: this.suivi.detecte, positifs: this.suivi.positifs(), renouvellements: this.suivi.renouvellements(), echantillons: this.echantillons, impossible: this.impossible }; }
  }
  setInterval(() => {
    const v = C.video;
    if (!v || C.mode === 'arret' || P.reglages.position !== 'auto') return;
    if (!C.incrustes || C.incrustes.video !== v || C.incrustes.src !== (v.currentSrc || '')) {
      C.incrustes = new Incrustes(v);   // une autre vidéo : on regarde de nouveau
      if (C.affichage && C.affichage.incruste) { C.affichage.incruste = false; C.affichage.place = ''; }
    }
    C.incrustes.regarder();
  }, INCRUSTE.pas);
})();
