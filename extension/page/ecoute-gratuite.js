// La reconnaissance vocale du navigateur, branchée sur le son de la vidéo.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { firefox, versFond, langueDuFilm, fluxDe, etat } = P;

  // ---------- Écoute gratuite : la reconnaissance vocale de Chrome branchée sur le son de la vidéo ----------
  class EcouteGratuite {
    constructor(video, options = {}) {
      this.discret = !!options.discret;   // en secours de la pré-écoute : pas de messages
      this.video = video; this.de = langueDuFilm(); this.vers = P.reglages.langueSous;
      // Le texte défile ligne par ligne : mots des phrases finies (ponctuées) + mots encore provisoires
      this.finaux = []; this.provisoire = []; this.defilement = new STP.Defilement(42);
      this.retires = 0; this.generation = 0;   // pour retrouver une phrase déjà affichée (ponctuation affinée)
      this.ponctuation = { demandees: 0, remplacees: 0, gardees: 0 };   // gardées : réponse refusée, la version rapide reste
      this.majA = 0; this.final = true; this.actif = false; this.erreurs = 0;
      this.file = Promise.resolve();   // les traductions s'affichent dans l'ordre des phrases
      // Pour le texte complet (2 déc.) : chaque phrase finie, avec l'heure de la vidéo où elle a commencé
      this.historique = []; this.debutPhrase = null;
    }
    async demarrer() {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) throw new Error('La reconnaissance gratuite n’existe pas dans ce navigateur. Essaie le mode précis.');
      if (typeof this.video.captureStream !== 'function') throw new Error('Ce navigateur ne permet pas d’écouter le son d’une vidéo.');
      let flux;
      if (P.capturesBloquees) throw new Error('écoute en pause pendant la petite fenêtre');
      try { flux = fluxDe(this.video); } catch (e) { throw new Error('Ce site empêche d’écouter le son de la vidéo.'); }
      this.flux = flux;
      let piste = flux.getAudioTracks()[0];
      if (!piste) {
        piste = await new Promise((ok) => {
          const f = (e) => { if (e.track.kind === 'audio') { flux.removeEventListener('addtrack', f); ok(e.track); } };
          flux.addEventListener('addtrack', f);
          setTimeout(() => ok(null), 6000);
        });
      }
      if (!piste) throw new Error('Aucun son à écouter pour l’instant : lance la vidéo.');
      this.piste = piste; this.SR = SR; this.actif = true;
      this.lancer();
    }
    lancer() {
      if (!this.actif || this.rec) return;
      if (this.video.paused) { this.enAttente = true; return; }
      this.enAttente = false;
      const rec = this.rec = new this.SR();
      rec.lang = STP.codeReconnaissance(this.de);
      rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
      if (P.reconnaissanceLocale && 'processLocally' in rec) rec.processLocally = true;   // Firefox : sur l'ordinateur
      // Firefox : la langue du film doit être téléchargée (sinon la reconnaissance échoue sans un mot)
      if (P.languesFirefox && P.languesFirefox[rec.lang] !== 'available') {
        this.rec = null; this.actif = false;
        etat('alerte', 'Firefox n’a pas encore téléchargé la langue de ce film (' + (rec.lang === 'en-US' ? 'anglais' : 'français') + ') : télécharge-la depuis le panneau.');
        return;
      }
      rec.onresult = (e) => this.resultat(e);
      rec.onerror = (e) => this.erreur(e);
      rec.onend = () => { if (this.rec === rec) this.rec = null; if (this.actif) setTimeout(() => this.lancer(), this.erreurs > 2 ? 2500 : 200); };
      try { rec.start(this.piste); } catch (e) { this.rec = null; this.erreur({ error: 'demarrage' }); }
    }
    reprendre() { if (this.actif && !this.rec) this.lancer(); }
    resultat(e) {
      let nouveau = '', provisoire = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) nouveau += r[0].transcript; else provisoire += r[0].transcript; }
      nouveau = nouveau.replace(/\s+/g, ' ').trim();
      provisoire = provisoire.replace(/\s+/g, ' ').trim();
      if (!nouveau && !provisoire) return;
      // Début de la phrase dans la vidéo : au premier mot entendu (la reconnaissance a environ une seconde de retard)
      const maintenant = Math.max(0, this.video.currentTime - 1);
      if (this.debutPhrase === null) this.debutPhrase = maintenant;
      if (this.erreurs) { this.erreurs = 0; if (!this.discret) etat('info', 'L’IA écoute…', false); }
      const t = performance.now();
      if (t - this.majA > 3500) { this.finaux = []; this.defilement.reinitialiser(); this.retires = 0; this.generation++; }   // après un silence : on repart à zéro
      this.majA = t;
      const memeLangue = this.de === this.vers;
      if (nouveau) { this.finaliser(nouveau, memeLangue, this.debutPhrase); this.debutPhrase = provisoire ? maintenant : null; }
      // En traduction, on n'affiche que les phrases finies et traduites (une traduction mot à mot bougerait sans cesse)
      this.provisoire = memeLangue && provisoire ? provisoire.split(' ') : [];
      this.final = !provisoire;
    }
    // La reconnaissance gratuite n'a ni majuscules ni ponctuation. Tout de suite : majuscule, et point ou point
    // d'interrogation (« est-ce que… », « what… »). Avec une clé Groq, un modèle de Groq remet ensuite la vraie ponctuation
    // (virgules, points d'exclamation, phrases coupées), sans changer un mot ; elle remplace la phrase affichée.
    finaliser(brut, memeLangue, debut) {
      const vite = STP.ponctuer(brut, this.de);
      if (memeLangue) {
        const ref = this.ajouter(vite, debut);
        if (P.cleGroq) {
          this.ponctuation.demandees++;
          versFond({ type: 'ponctuer', langue: this.de, texte: brut }).then((r) => {
            if (!this.actif) return;
            if (r && r.ok && this.remplacer(ref, r.texte)) this.ponctuation.remplacees++; else this.ponctuation.gardees++;
          });
        }
        return;
      }
      // À traduire : on attend la phrase bien ponctuée, qui se traduit mieux
      const fine = P.cleGroq ? versFond({ type: 'ponctuer', langue: this.de, texte: brut }).then((r) => (r && r.ok ? r.texte : vite)) : Promise.resolve(vite);
      this.traduire(fine, debut);
    }
    ajouter(phrase, debut) {
      const mots = STP.mots(phrase);
      const ref = { generation: this.generation, i: this.retires + this.finaux.length, n: mots.length, h: this.historique.length };
      this.historique.push({ debut: isFinite(debut) ? debut : Math.max(0, this.video.currentTime - 2), texte: mots.join(' ') });   // comme à l'écran
      this.finaux.push(...mots);
      if (this.finaux.length > 240) { this.finaux.splice(0, 120); this.retires += 120; this.defilement.oublier(120); }
      this.majA = performance.now();
      return ref;
    }
    // Remplace une phrase déjà affichée par sa version mieux ponctuée (mêmes mots, donc même place à l'écran)
    remplacer(ref, texte) {
      const mots = STP.mots(texte);
      if (ref && this.historique[ref.h] && mots.length === ref.n) this.historique[ref.h].texte = mots.join(' ');   // le texte complet prend la version ponctuée (mêmes mots)
      if (!ref || ref.generation !== this.generation || mots.length !== ref.n) return false;
      const i = ref.i - this.retires;
      if (i < 0 || i + ref.n > this.finaux.length) return false;
      this.finaux.splice(i, ref.n, ...mots);
      return true;
    }
    traduire(phraseOuPromesse, debut) {
      this.file = this.file.then(async () => {
        const phrase = await phraseOuPromesse;
        let r = await versFond({ type: 'traduire-local', de: this.de, vers: this.vers, textes: [phrase] });
        if ((!r || !r.ok) && P.cleGroq) {
          const g = await versFond({ type: 'traduire-groq', de: this.de, vers: this.vers, lignes: [phrase] });
          if (g && g.ok) r = { ok: true, textes: g.lignes };
        }
        if (!this.actif) return;
        if (r && r.ok) { this.ajouter(String(r.textes[0] || phrase), debut); return; }
        if (!this.avertiTraduction && !this.discret) {
          this.avertiTraduction = true;
          etat('alerte', r && r.code === 'a-preparer'
            ? 'Traduction à préparer : ouvre le panneau et clique « Préparer la traduction ».'
            : 'Traduction indisponible : texte original affiché.');
        }
        this.ajouter(phrase, debut);
      });
    }
    texteActuel() {
      if (performance.now() - this.majA > (this.final ? 4000 : 7000)) return '';
      const mots = this.finaux.concat(this.provisoire);
      return mots.length ? this.defilement.lignes(mots).join('\n') : '';
    }
    erreur(e) {
      const code = e && e.error;
      if (code === 'no-speech' || code === 'aborted') return;
      this.erreurs++;
      if (this.discret) { if (this.erreurs >= 6) this.arreter(); return; }
      const MESSAGES = {
        network: 'La reconnaissance gratuite ne répond pas. Vérifie ta connexion, ou passe au mode précis.',
        'not-allowed': 'Chrome refuse la reconnaissance gratuite sur ce site.',
        'service-not-allowed': 'Chrome refuse la reconnaissance gratuite sur ce site.',
        'audio-capture': 'Le son de la vidéo n’a pas pu être capté.',
        'language-not-supported': 'Cette langue n’est pas reconnue par la reconnaissance gratuite.',
      };
      // Firefox ne donne souvent aucun code : on dit quoi faire plutôt que « arrêtée () »
      etat('erreur', MESSAGES[code] || (!code && firefox
        ? 'La reconnaissance de Firefox n’a rien pu écrire. Vérifie dans le panneau que la langue du film est téléchargée.'
        : 'La reconnaissance gratuite s’est arrêtée (' + code + ').'));
      if (this.erreurs >= 6) this.arreter();
    }
    arreter() {
      this.actif = false;
      try { if (this.rec) this.rec.abort(); } catch (e) { /* rien */ }
      this.rec = null;
      try { if (this.flux) this.flux.getTracks().forEach((t) => t.stop()); } catch (e) { /* rien */ }
    }
    affichageA() { return { texte: this.texteActuel(), cue: null }; }
  }

  Object.assign(P, { EcouteGratuite });
})();
