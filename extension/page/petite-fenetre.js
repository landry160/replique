// Les sous-titres dans la petite fenêtre, celle de Firefox et celle de Chrome.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { firefox, C, versFond, texteA, lignesChantees, etat } = P;

  // ---------- Firefox : les sous-titres dans SA petite fenêtre (demande du 1er déc.) ----------
  // La petite fenêtre de Firefox affiche elle-même le texte d'une piste « subtitles » de la vidéo en mode « showing »
  // (PictureInPictureChild.sys.mjs, setActiveTextTrack) et, sur YouTube, celui du conteneur de sous-titres du lecteur
  // (#ytp-caption-window-container .captions-text .caption-visual-line, adaptateur youtube.js de Firefox). Réplique
  // tient les deux à jour avec ce qu'elle affiche. Sur la page : piste transparente (::cue, posé par l'extension) et
  // copie YouTube cachée, donc rien en double. Une piste ajoutée ne se retire pas : une seule par vidéo, réutilisée.
  const pistesFirefox = new WeakMap();
  const texteFirefox = {
    video: null, piste: null, cue: null, texte: '', boite: null,
    poser(video, texte) {
      if (video !== this.video) { this.quitter(); this.video = video; }
      const t = video.currentTime;
      const couvre = !this.cue || (t >= this.cue.startTime && t < this.cue.endTime);
      if (texte === this.texte && couvre) return;
      this.texte = texte;
      try {
        if (!this.piste) {
          this.piste = pistesFirefox.get(video) || video.addTextTrack('subtitles', 'Réplique', P.reglages.langueSous || 'fr');
          pistesFirefox.set(video, this.piste);
          video.setAttribute('data-stp-piste', '');
          versFond({ type: 'cue-transparent' });
        }
        if (this.piste.mode !== 'showing') this.piste.mode = 'showing';
        if (this.cue) { this.piste.removeCue(this.cue); this.cue = null; }
        if (texte) {
          this.cue = new VTTCue(Math.max(0, t - 0.05), t + 86400, texte.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
          this.piste.addCue(this.cue);
        }
      } catch (e) { /* piste impossible sur ce lecteur : la page garde ses sous-titres */ }
      this.youtube(video, texte);
    },
    youtube(video, texte) {
      const lecteur = video.closest('#movie_player, #shorts-player');
      const conteneur = lecteur && lecteur.querySelector('#ytp-caption-window-container');
      if (!conteneur) { this.retirerBoite(); return; }
      if (!this.boite || this.boite.parentNode !== conteneur) {
        this.retirerBoite();
        this.boite = document.createElement('div');
        this.boite.className = 'captions-text';
        this.boite.setAttribute('data-stp', '');
        this.boite.style.display = 'none';
        conteneur.appendChild(this.boite);   // après ceux de YouTube : ses propres sous-titres, s'ils sont allumés, passent avant
      }
      // Des lignes neuves (pas un texte modifié) : l'adaptateur de Firefox n'écoute que les ajouts et les retraits
      this.boite.replaceChildren(...(texte ? texte.split('\n') : []).map((l) => { const s = document.createElement('span'); s.className = 'caption-visual-line'; s.textContent = l; return s; }));
    },
    retirerBoite() { if (this.boite) { this.boite.remove(); this.boite = null; } },
    quitter() {
      try { if (this.piste) { if (this.cue) this.piste.removeCue(this.cue); this.piste.mode = 'disabled'; } } catch (e) { /* rien */ }
      if (this.video) this.video.removeAttribute('data-stp-piste');
      this.retirerBoite();
      this.piste = null; this.cue = null; this.texte = ''; this.video = null;
    },
  };

  // ---------- La petite fenêtre (image dans l'image) : les sous-titres y vont aussi (demande du 30 nov.) ----------
  // La petite fenêtre de Chrome ne montre que l'image de la vidéo : rien de ce qu'une extension pose par-dessus. Quand la
  // vidéo y entre, Réplique en fait une copie image par image, avec les sous-titres dessinés dans une bande sous l'image
  // (grands, ils ne cachent jamais l'image et grandissent avec la fenêtre), et la met dans la petite fenêtre à sa place :
  // Chrome permet cet échange sans nouveau clic, puisqu'une vidéo y est déjà. Les images passent par un flux (pas par
  // l'affichage de la page) : la copie continue quand l'onglet est caché, ce qui est justement le cas de la petite fenêtre.
  // Lecture et pause de la petite fenêtre restent celles du vrai lecteur.
  // Firefox (151 et plus) a la petite fenêtre standard, mais pas ces flux d'images ; une copie dessinée sur une toile y
  // marchait, mais Firefox 162 fige la page environ une fois sur trois quand une vidéo dessinée remplace l'originale dans
  // la petite fenêtre (mesuré le 1er déc., même sans Réplique) : pas de copie dans Firefox pour l'instant. Le chemin
  // « toile » reste prêt (dessiner, horloge) pour le jour où Firefox ne fige plus.
  // Le son et l'image d'une vidéo, pour les écouter ou les copier. Une vidéo tirée d'un flux (appel vidéo, caméra :
  // srcObject) : des COPIES de ses pistes. captureStream() y rend les pistes mêmes de la vidéo (même identifiant, vérifié
  // le 3 déc.) : les arrêter, ou les laisser au ramasse-miettes du navigateur, arrêtait la vidéo (figée vers 20 s).
  function fluxDe(video) {
    const s = video.srcObject;
    if (s && typeof s.getTracks === 'function') return new MediaStream(s.getTracks().filter((t) => t.readyState === 'live').map((t) => t.clone()));
    return video.captureStream();
  }
  const fluxImages = () => typeof MediaStreamTrackProcessor === 'function' && typeof MediaStreamTrackGenerator === 'function' && typeof VideoFrame === 'function';
  const petiteFenetrePossible = () => typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function' && fluxImages();
  class PetiteFenetre {
    constructor(video) { this.video = video; this.actif = false; this.images = 0; this.dernier = ''; }
    async ouvrir() {
      let piste = null;
      this.toile = document.createElement('canvas');
      this.g = this.toile.getContext('2d', { alpha: false });
      this.flux = fluxImages();
      if (this.flux) {
        try { piste = fluxDe(this.video).getVideoTracks()[0]; } catch (e) { throw new Error('lecteur d’un autre site'); }
        if (!piste) throw new Error('pas d’image');
        this.source = piste;
      } else {
        // Firefox : sans écouter la vidéo (voir stp-avant-pip) ; une image d'un autre site ne se laisse pas relire
        try { this.toile.width = 2; this.toile.height = 2; this.g.drawImage(this.video, 0, 0, 2, 2); this.g.getImageData(0, 0, 1, 1); } catch (e) { throw new Error('lecteur d’un autre site'); }
      }
      let lecteur = null, sortieCopie;
      if (this.flux) {
        lecteur = this.lecteur = new MediaStreamTrackProcessor({ track: piste }).readable.getReader();
        const generateur = new MediaStreamTrackGenerator({ kind: 'video' });
        this.ecrivain = generateur.writable.getWriter();
        sortieCopie = new MediaStream([generateur]);
      } else {
        this.dessiner(true);
        sortieCopie = this.toile.captureStream(30);
      }
      // La copie : une vidéo cachée dans la page, qui reçoit les images composées
      const copie = this.copie = document.createElement('video');
      copie.muted = true; copie.playsInline = true; copie.disablePictureInPicture = false;
      copie.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
      copie.srcObject = sortieCopie;
      document.documentElement.appendChild(copie);
      this.actif = true;
      // Première image tout de suite (la vidéo peut être en pause : sa piste n'en donne une qu'au prochain changement)
      if (lecteur) { this.boucle(lecteur); await this.premiere; } else this.horloge();
      await copie.play().catch(() => {});
      // Lecture et pause : celles du vrai lecteur, dans les deux sens
      this.surPauseCopie = () => { if (this.actif && !this.video.paused) this.video.pause(); };
      this.surLectureCopie = () => { if (this.actif && this.video.paused) this.video.play().catch(() => {}); };
      this.surPause = () => { if (this.actif && !copie.paused) copie.pause(); };
      this.surLecture = () => { if (this.actif && copie.paused) copie.play().catch(() => {}); };
      copie.addEventListener('pause', this.surPauseCopie); copie.addEventListener('play', this.surLectureCopie);
      this.video.addEventListener('pause', this.surPause); this.video.addEventListener('play', this.surLecture);
      if (this.video.paused) copie.pause();
      // Vidéo en pause (ou qui cale) : la piste ne donne plus d'image ; un saut ou un sous-titre qui change doit quand
      // même se voir dans la petite fenêtre : on recompose sur l'image affichée
      if (this.flux) this.minuterie = setInterval(() => { if (this.actif && performance.now() - this.derniereImage > 300) { try { this.composer(new VideoFrame(this.video, { timestamp: Math.round(performance.now() * 1000) }), true); } catch (e) { /* pas d'image */ } } }, 250);
      copie.addEventListener('leavepictureinpicture', () => this.fermer(), { once: true });
      await copie.requestPictureInPicture();
    }
    async boucle(lecteur) {
      let pret;
      this.premiere = new Promise((ok) => { pret = ok; });
      // Une image composée tout de suite, sur la dernière image affichée par la vidéo
      try { this.composer(new VideoFrame(this.video, { timestamp: 0 }), true); } catch (e) { /* pas encore d'image */ }
      pret();
      for (;;) {
        let r;
        try { r = await lecteur.read(); } catch (e) { break; }
        if (r.done || !this.actif) { if (r.value) r.value.close(); break; }
        await this.composer(r.value);
      }
      if (this.actif) this.fermer();
    }
    // Sans flux d'images (Firefox) : la toile est redessinée au rythme d'un ScriptProcessor (tous les ~21 ms), qui
    // continue quand l'onglet est caché, au contraire des minuteries et de l'affichage de la page
    horloge() {
      try {
        const ctx = this.ctx = new AudioContext();
        const n = this.noeud = ctx.createScriptProcessor(1024, 1, 1);
        n.onaudioprocess = () => this.dessiner();
        n.connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination);
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) { this.minuterie = setInterval(() => this.dessiner(), 33); }
    }
    dessiner(force) {
      if (!force && !this.actif) return;
      const v = this.video, t = v.currentTime, maintenant = performance.now();
      if (!force && t === this.tDessine && maintenant - (this.derniereImage || 0) < 250) return;   // rien de neuf
      if (!v.videoWidth || v.readyState < 2) return;
      this.tDessine = t; this.derniereImage = maintenant;
      const l = Math.min(1280, v.videoWidth) & ~1, h = Math.round((v.videoHeight * l) / v.videoWidth) & ~1, bande = Math.round(h * 0.26) & ~1;
      if (this.toile.width !== l || this.toile.height !== h + bande) { this.toile.width = l; this.toile.height = h + bande; }
      try { this.g.drawImage(v, 0, 0, l, h); this.bande(this.g, l, h, bande); this.images++; } catch (e) { /* image pas prête */ }
    }
    // Une image : la vidéo en haut, la bande des sous-titres en bas
    async composer(image, sansAttendre) {
      this.derniereImage = performance.now();
      try {
        const lv = image.displayWidth, hv = image.displayHeight;
        const l = Math.min(1280, lv) & ~1, h = Math.round((hv * l) / lv) & ~1, bande = Math.round(h * 0.26) & ~1;
        if (this.toile.width !== l || this.toile.height !== h + bande) { this.toile.width = l; this.toile.height = h + bande; }
        const g = this.g;
        g.drawImage(image, 0, 0, l, h);
        const ts = image.timestamp;
        image.close();
        this.bande(g, l, h, bande);
        const sortie = new VideoFrame(this.toile, { timestamp: ts });
        this.images++;
        const ecrit = this.ecrivain.write(sortie).catch(() => sortie.close());
        if (!sansAttendre) await ecrit;
      } catch (e) { try { image.close(); } catch (x) { /* déjà fermée */ } }
    }
    bande(g, l, h, bande) {
      g.fillStyle = '#120D0A';
      g.fillRect(0, h, l, bande);
      // Un filet cuivré entre l'image et la bande : l'identité de Réplique
      const filet = g.createLinearGradient(0, 0, l, 0);
      filet.addColorStop(0, 'rgba(224,144,79,0)'); filet.addColorStop(0.5, 'rgba(224,144,79,.85)'); filet.addColorStop(1, 'rgba(224,144,79,0)');
      g.fillStyle = filet;
      g.fillRect(0, h, l, Math.max(1, Math.round(bande * 0.02)));
      const { texte, cue, autre: autreBrut = null, chant = false } = texteA(this.video.currentTime);
      const langue = P.reglages.langueSous;
      let lignes = [], couleur = '#F4EEE9';
      if (cue && cue.musique) { lignes = ['♪ ' + (langue === 'en' ? 'Music' : 'Musique') + ' ♪']; couleur = '#E9A35F'; }
      else if (texte) lignes = chant ? lignesChantees(STP.couperLignes(texte)) : STP.couperLignes(texte);
      const autre = chant && autreBrut ? '♪ ' + autreBrut + ' ♪' : autreBrut;
      this.dernier = lignes.join(' / ');
      const deux = autre && lignes.length && !(cue && cue.musique);
      if (!lignes.length) return;
      // Deux lignes (trois avec l'autre langue) qui tiennent dans la bande, aussi grandes que possible
      const n = lignes.length + (deux ? 1 : 0);
      let taille = Math.min(bande * 0.34, (bande * 0.84) / (n * 1.18)) * (+P.reglages.taille || 1);
      taille = Math.min(taille, (bande * 0.84) / (n * 1.18));
      const police = (t) => (chant ? 'italic ' : '') + '600 ' + t.toFixed(1) + 'px "STP Inter","Segoe UI",system-ui,sans-serif';
      g.font = police(taille);
      const plusLarge = Math.max(...lignes.map((x) => g.measureText(x).width));
      if (plusLarge > l * 0.94) { taille *= (l * 0.94) / plusLarge; g.font = police(taille); }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const pas = taille * 1.18, haut = h + (bande - pas * n) / 2 + pas / 2;
      let y = haut;
      if (deux) {
        g.font = police(taille * 0.78); g.fillStyle = 'rgba(240,188,142,.9)';
        g.fillText(autre, l / 2, y, l * 0.94); y += pas; g.font = police(taille);
      }
      g.fillStyle = couleur;
      for (const x of lignes) { g.fillText(x, l / 2, y, l * 0.94); y += pas; }
    }
    // Réplique éteinte (ou l'extension désactivée) pendant la petite fenêtre : la vraie vidéo y reprend sa place, sans
    // la bande (question du 2 déc.). Chrome permet l'échange sans nouveau clic, puisqu'une petite fenêtre est ouverte.
    async rendre() {
      if (!this.actif) return;
      this.copie.removeEventListener('pause', this.surPauseCopie); this.copie.removeEventListener('play', this.surLectureCopie);
      if (document.pictureInPictureElement === this.copie) {
        try { await this.video.requestPictureInPicture(); } catch (e) { /* refusée : la petite fenêtre se ferme */ }
      }
      this.fermer();
    }
    fermer() {
      if (!this.actif) return;
      this.actif = false;
      clearInterval(this.minuterie);
      this.video.removeEventListener('pause', this.surPause); this.video.removeEventListener('play', this.surLecture);
      try { if (this.lecteur) this.lecteur.cancel(); } catch (e) { /* rien */ }
      try { if (this.noeud) { this.noeud.onaudioprocess = null; this.noeud.disconnect(); } if (this.ctx) this.ctx.close(); } catch (e) { /* rien */ }
      try { if (this.ecrivain) this.ecrivain.close().catch(() => {}); } catch (e) { /* rien */ }
      try { if (this.source) this.source.stop(); } catch (e) { /* rien */ }
      try { if (document.pictureInPictureElement === this.copie) document.exitPictureInPicture().catch(() => {}); } catch (e) { /* rien */ }
      this.copie.remove();
      if (C.pip === this) C.pip = null;
    }
    debogage() { return { actif: this.actif, flux: this.flux, images: this.images, texte: this.dernier, largeur: this.toile.width, hauteur: this.toile.height }; }
  }
  // La vidéo suivie entre dans la petite fenêtre : la copie avec les sous-titres prend sa place
  document.addEventListener('enterpictureinpicture', (e) => {
    const v = e.target;
    if (!C.video || v !== C.video || C.mode === 'arret' || !petiteFenetrePossible()) return;
    if (C.pip && C.pip.actif) return;
    const pip = C.pip = new PetiteFenetre(v);
    // Un court instant d'abord : la demande du lecteur se termine (Firefox la laisserait sinon en attente pour toujours,
    // et le lecteur avec elle)
    setTimeout(() => {
      if (C.pip !== pip || document.pictureInPictureElement !== v) { if (C.pip === pip) C.pip = null; return; }
      pip.ouvrir().catch((err) => {
        pip.fermer();
        etat('info', 'Petite fenêtre : sous-titres impossibles avec ce lecteur (' + ((err && err.message) || err) + ').');
      });
    }, 150);
  }, true);

  // Firefox fige la page quand une vidéo écoutée (captureStream : relais par Whisper, écoute gratuite, recalage pendant
  // la lecture) est dans la petite fenêtre (mesuré le 1er déc., Firefox 162 : sans écoute, 6 fois sur 6 sans souci ;
  // écoute ouverte, gelé 3 fois sur 4 ; écoute coupée une seconde avant, 4 sur 4 sans souci). Le script de la page
  // prévient juste avant (crochet-page.js) : les écoutes sont coupées et la demande part 0,6 s plus tard.
  // Vu le 2 déc. dans son Firefox : sur YouTube (écoute en direct), la petite fenêtre restait sans sous-titres, car
  // l'écoute restait coupée jusqu'à sa sortie. Depuis la 0.8.3, la petite fenêtre de Firefox affiche ceux de Réplique :
  // l'écoute reprend donc dès que la petite fenêtre est en place (le plantage de Firefox 162 bêta survient à son
  // ouverture, même sans Réplique).
  const REPRISE_APRES_PIP_MS = 1500;
  let capturesSuspendues = false; P.capturesBloquees = false;
  const reprendreCaptures = () => {
    P.capturesBloquees = false;
    if (!capturesSuspendues) return;
    capturesSuspendues = false;
    if (C.mode !== 'arret' && !C.eteint) P.demarrer();
  };
  document.addEventListener('stp-avant-pip', (e) => {
    if (!firefox || !C.video || e.target !== C.video) return;
    P.capturesBloquees = true;
    if (C.mode === 'arret' || (!C.secours && !C.live && !C.recalage)) return;
    capturesSuspendues = true;
    P.arreterSecours(); P.arreterLive(); P.arreterRecalage();
    e.preventDefault();   // le script de la page attend un instant que Firefox ait vraiment lâché l'écoute
  }, true);
  document.addEventListener('stp-apres-pip', (e) => {
    if (!firefox || e.target !== C.video) return;
    const v = e.target;
    setTimeout(reprendreCaptures, document.pictureInPictureElement === v ? REPRISE_APRES_PIP_MS : 300);   // 300 ms : demande refusée, rien n'a changé
  }, true);

  Object.assign(P, { texteFirefox, fluxDe });
})();
