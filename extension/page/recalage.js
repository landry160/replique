// Caler un fichier sur la voix, tout seul ou à la main (le calcul est dans lib/recalage.js).
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { C, fluxDe, etat, rapporter, PreEcoute } = P;

  // ---------- Recalage automatique d'un fichier sur la voix ----------
  // Demande d'origine : « souvent, les sous-titres ne suivent pas la vidéo ». Le son vient de la pré-écoute (décodé
  // avant d'être joué : recalé dès les premières répliques) ou, pour un lecteur simple, de la vidéo pendant qu'elle
  // joue. Le calcul est dans lib/recalage.js. La personne qui recale à la main garde la main.
  class Recalage {
    constructor(video, fichier) {
      // La voix appartient à la vidéo, pas au fichier : un fichier trouvé qui remplace un candidat écarté reprend la
      // voix déjà entendue (le lecteur a souvent tout chargé : il n'en viendrait plus de nouvelle)
      const r = fichier.trouve;
      this.video = video; this.fichier = fichier; this.voix = r && r.voix && r.videoVoix === video ? r.voix : new STP.Voix();
      this.etat = 'ecoute';   // ecoute → cale ; impossible ; manuel (la personne a recalé elle-même)
      this.source = null; this.dernierAjout = 0; this.essais = 0; this.dernier = null; this.arrete = false;
      this.vus = 0; this.dernierSon = Date.now();   // quand le dernier son nouveau est arrivé (fichier trouvé : voir verifierTrouve)
    }
    async demarrer() {
      const pre = this.pre = new PreEcoute(this.video, {
        surSon: (g) => this.voix.ajouterBloc(g.k0, g.data),
        surEchec: () => { this.pre = null; this.direct(); },
      });
      const ok = await pre.armer();
      if (this.arrete) { pre.arreter(); return; }
      if (ok) this.source = 'pre-ecoute';
      else if (this.pre === pre) { pre.arreter(); this.pre = null; this.direct(); }
      this.minuterie = setInterval(() => this.essayer(), 1500);
    }
    // Lecteur sans pré-écoute (vidéo simple) : l'énergie de la bande de la voix, mesurée pendant la lecture
    direct() {
      if (this.arrete || this.ctx || P.capturesBloquees) return;
      let flux, ctx;
      try { flux = this.flux = fluxDe(this.video); ctx = this.ctx = new AudioContext(); } catch (e) { this.impossible(); return; }
      this.source = 'lecture';
      const brancher = () => {
        const piste = flux.getAudioTracks()[0];
        if (!piste || this.analyse || this.arrete) return;
        const analyse = this.analyse = new AnalyserNode(ctx, { fftSize: 512 });
        ctx.createMediaStreamSource(new MediaStream([piste]))
          .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 250 }))
          .connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3500 }))
          .connect(analyse)
          .connect(new GainNode(ctx, { gain: 0 }))   // muet : rien ne s'entend en double
          .connect(ctx.destination);
        const buf = new Float32Array(analyse.fftSize);
        this.mesure = setInterval(() => {
          if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); return; }
          if (this.video.paused || this.video.seeking) return;
          analyse.getFloatTimeDomainData(buf);
          let e = 0;
          for (let i = 0; i < buf.length; i++) e += buf[i] * buf[i];
          this.voix.ajouterMesure(this.video.currentTime, e / buf.length);
        }, 20);
      };
      brancher();
      flux.addEventListener('addtrack', brancher);
    }
    impossible() { if (this.etat === 'ecoute') { this.etat = 'impossible'; rapporter(); } }
    // Fichier trouvé sur OpenSubtitles qui ne se cale pas : ce n'est pas le bon, on passe au suivant. Jugé après 90 s
    // de voix (ou presque tout le son d'une vidéo plus courte), ou dès 40 s quand plus aucun son n'arrive depuis 8 s :
    // la pré-écoute livre souvent d'un coup tout ce que le lecteur a chargé (défaut vu le 25 nov. : avec 50 s de son
    // et rien de plus, le mauvais fichier restait affiché).
    verifierTrouve() {
      const d = this.video.duration, plein = 100 * Math.min(90, isFinite(d) && d > 0 ? 0.8 * d : 90);
      const tari = this.voix.ajouts >= 4000 && Date.now() - this.dernierSon > 8000;
      if (this.fichier.trouve && this.etat === 'ecoute' && this.dernier && !this.dernier.ok && (this.voix.ajouts >= plein || tari)) P.ecarterFichierTrouve(this.fichier);
    }
    essayer() {
      if (this.arrete || this.etat === 'impossible') return;
      if (this.voix.ajouts !== this.vus) { this.vus = this.voix.ajouts; this.dernierSon = Date.now(); }
      if (this.voix.ajouts - this.dernierAjout < 150) { this.verifierTrouve(); return; }   // au moins 1,5 s de son nouveau
      this.dernierAjout = this.voix.ajouts;
      const t = this.video.currentTime;
      this.voix.oublierAvant(t - 300);
      this.essais++;
      const r = this.dernier = STP.aligner(this.voix, this.fichier.repliques.liste, { de: t - 240, detail: true });
      if (!r.ok) { this.verifierTrouve(); return; }
      const b = +P.reglages.decalage || 0, a = this.fichier.echelle || 1;
      // Une fois calé, on ne bouge plus que pour un vrai saut (passage coupé, publicité insérée)
      const seuil = this.etat === 'cale' ? 0.4 : 0.1;
      if (Math.abs(r.decalage - b) < seuil && r.echelle === a) { if (this.etat === 'ecoute') { this.etat = 'cale'; rapporter(); if (this.fichier === C.fichier) P.memoriser(); } return; }
      P.reglages.decalage = r.decalage; this.fichier.echelle = r.echelle; this.etat = 'cale';
      C.dernierTexte = null;
      etat('ok', 'Calé sur la voix : ' + signe(r.decalage) + (r.echelle !== 1 ? ' (fichier fait pour une autre cadence d’images)' : ''));
      if (this.fichier === C.fichier) P.memoriser();   // retenu pour ce film, calé
    }
    manuel() { this.etat = 'manuel'; this.arreter(); }
    arreter() {
      this.arrete = true;
      clearInterval(this.minuterie); clearInterval(this.mesure);
      if (this.pre) { this.pre.arreter(); this.pre = null; }
      try { if (this.ctx) this.ctx.close(); } catch (e) { /* rien */ }
      try { if (this.flux) this.flux.getTracks().forEach((p) => p.stop()); } catch (e) { /* rien */ }
    }
    debogage() {
      const d = this.dernier;
      return {
        etat: this.etat, source: this.source, essais: this.essais, mesures: this.voix.ajouts,
        dernier: d ? { ok: !!d.ok, raison: d.raison || null, decalage: d.ok ? d.decalage : null, calees: d.calees ?? null, candidates: d.candidates ?? null } : null,
      };
    }
  }
  // +2,4 s / −0,8 s / 0,0 s
  const signe = (s) => (s > 0.04 ? '+' : s < -0.04 ? '−' : '') + Math.abs(s).toFixed(1).replace('.', ',') + ' s';

  function lancerRecalage(v) {
    if (C.recalage && C.recalage.fichier === C.fichier && C.recalage.video === v && !C.recalage.arrete) return;
    arreterRecalage();
    if (!C.fichier) return;
    C.recalage = new Recalage(v, C.fichier);
    // Film retrouvé que la personne avait recalé à la main : on garde son réglage, sans recaler
    if (C.fichier.manuel) { C.recalage.manuel(); return; }
    C.recalage.demarrer();
  }

  function arreterRecalage() { if (C.recalage) { C.recalage.arreter(); C.recalage = null; } }

  // La personne recale elle-même (panneau, raccourci clavier) : le recalage automatique s'arrête, elle garde la main
  function reglerDecalage(valeur) {
    P.reglages.decalage = Math.round(valeur * 100) / 100;
    if (C.recalage && !C.recalage.arrete) C.recalage.manuel();
    C.dernierTexte = null;
    if (C.affichage) C.affichage.signaler('Décalage : ' + signe(P.reglages.decalage), 1800);
    // Le réglage à la main est retenu pour ce film (recaler un fichier à la main, c'est l'adopter)
    if (C.fichier) P.memoriser();
    rapporter(true);
  }

  Object.assign(P, { signe, lancerRecalage, arreterRecalage, reglerDecalage });
})();
