// Le son joué, transcrit par Whisper : le relais quand rien ne se lit en avance.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { F, C, versFond, sonPourFond, voterLangue, autreLangueEntendue, langueDuFilm, fluxDe, etat, traduireRepliques } = P;

  // ---------- Écoute directe précise : le son joué, transcrit par Whisper (demande du 30 nov.) ----------
  // Quand rien ne peut être préparé d'avance (lecteur illisible ; début, saut ou allumage en cours de route, le temps que
  // la pré-écoute rattrape), le relais était la reconnaissance du navigateur : sans ponctuation, souvent fausse, absente
  // de Firefox. Ici, le son que joue la vidéo est découpé aux pauses de la voix (de 3 à 8 s) et transcrit par Whisper,
  // comme la pré-écoute : quelques secondes de retard, mais des phrases justes et ponctuées, sur n'importe quel site.
  // Chaque morceau paraît dès qu'il est prêt, dans l'ordre, au rythme où il a été dit. Une musique tenue ne part pas
  // chez Groq : l'indicateur « Musique » la remplace.
  // Morceaux de 3 à 8 s (le premier dès 1,5 s, pour un premier sous-titre plus tôt) : en moyenne une quinzaine de
  // transcriptions par minute au plus, sous les 18 que Réplique s'accorde chez Groq (voir fond.js, creneau).
  const DIRECT = { min: 3, premier: 1.5, max: 8, pause: 0.35, vieux: 12 };
  class EcouteDirecte {
    constructor(video, options = {}) {
      this.video = video; this.discret = !!options.discret; this.surLimite = options.surLimite || null;
      this.actif = false; this.enVol = 0; this.enAttente = null; this.controles = 0; this.echecs = 0; this.pauseJusqua = 0;
      this.morceau = null;   // { k0, parts, n, energies, reste } : le son en cours, à 16 kHz, posé sur l'heure de la vidéo
      this.repliques = new STP.Repliques();   // ce qui s'affiche, aux heures où ça s'affiche (décalées du retard)
      this.generation = 0; this.envoyes = 0; this.prochain = 0; this.prets = new Map(); this.finAffichee = 0; this.premier = true;
      this.pistes = new Set();
      this.journal = { extraits: 0, silences: 0, musiques: 0, ecartees: 0, perimes: 0, erreurs: 0, affichees: 0, retard: null };
      // Un saut dans la vidéo : ce qui était en route ne correspond plus à rien
      this.surSaut = () => {
        this.morceau = null; this.enAttente = null; this.repliques.vider(); this.finAffichee = 0; this.premier = true;
        this.generation++; this.envoyes = 0; this.prochain = 0; this.prets.clear();
      };
    }
    async demarrer() {
      if (typeof this.video.captureStream !== 'function') throw new Error('Ce navigateur ne permet pas d’écouter le son d’une vidéo.');
      let flux;
      if (P.capturesBloquees) throw new Error('écoute en pause pendant la petite fenêtre');
      try { flux = this.flux = fluxDe(this.video); } catch (e) { throw new Error('Ce site empêche d’écouter le son de la vidéo.'); }
      const ctx = this.ctx = new AudioContext();
      if (typeof ctx.createScriptProcessor !== 'function') { ctx.close(); throw new Error('Ce navigateur ne permet pas d’écouter le son d’une vidéo.'); }
      // ScriptProcessor : déconseillé, mais il marche partout sans charger de module (une page stricte bloquerait celui
      // d'un AudioWorklet) ; quelques millisecondes de calcul tous les 85 ms
      const noeud = this.noeud = ctx.createScriptProcessor(4096, 1, 1);
      noeud.onaudioprocess = (e) => this.recevoir(e.inputBuffer);
      noeud.connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination);   // muet : rien ne s'entend en double
      // Chaque piste de son de la vidéo (une nouvelle arrive quand le lecteur change de source)
      const brancher = () => {
        for (const piste of flux.getAudioTracks()) {
          if (this.pistes.has(piste.id) || !this.actif) continue;
          this.pistes.add(piste.id);
          ctx.createMediaStreamSource(new MediaStream([piste])).connect(noeud);
        }
      };
      this.actif = true;
      brancher();
      flux.addEventListener('addtrack', brancher);
      this.video.addEventListener('seeking', this.surSaut);
      // Un son qui n'a pas encore le droit de jouer (page pas encore touchée) part dès qu'il l'a
      this.minuterie = setInterval(() => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); }, 1000);
    }
    reprendre() { /* le son reprend tout seul avec la lecture */ }
    // Un bloc de son joué, ajouté au morceau en cours. Le morceau garde le temps du SON (à 2×, la voix va deux fois plus
    // vite que l'heure de la vidéo) : son heure de départ dans la vidéo et la vitesse suffisent à y replacer les répliques.
    recevoir(b) {
      if (!this.actif) return;
      if (this.video.paused || this.video.seeking) { this.couper(); return; }   // en pause : le morceau en cours part
      // Copié dans un tableau à nous : dans Firefox, celui du navigateur appartient à la page (voir plus bas, copier)
      const sr = b.sampleRate, mono = new Float32Array(b.length);
      b.copyFromChannel(mono, 0);
      const vitesse = this.video.playbackRate || 1, duree = mono.length / sr;
      const heure = this.video.currentTime - duree * vitesse;   // heure de la vidéo au début du bloc
      const m0 = this.morceau;
      // Saut dans le temps (plus que ce que la lecture explique) ou autre vitesse : un autre morceau
      if (m0 && (m0.vitesse !== vitesse || Math.abs(heure - (m0.debut + m0.son * vitesse)) > 0.4)) this.couper();
      const m = this.morceau || (this.morceau = this.nouveauMorceau(heure, vitesse));
      const g = STP.versGrille(m.son, sr, mono);   // à 16 kHz, à la suite de ce que le morceau a déjà
      m.son += duree;
      if (!g) return;
      this.ajouter(m, g.data);
      const s = m.n / F;
      if (s >= DIRECT.max) this.couper(true);
      else if (s >= (this.premier ? DIRECT.premier : DIRECT.min) && this.pauseFinale(m)) this.couper();
    }
    // debut : heure de la vidéo au début du morceau ; son : secondes de son reçues (temps réel)
    nouveauMorceau(debut, vitesse) { return { debut, vitesse, son: 0, parts: [], n: 0, energies: [], reste: null }; }
    // Le son, et l'énergie de ses trames de 20 ms au fur et à mesure (pour trouver les pauses sans tout recalculer)
    ajouter(m, data) {
      m.parts.push(data);
      m.n += data.length;
      const T = 320;
      let x = data;
      if (m.reste) { x = new Float32Array(m.reste.length + data.length); x.set(m.reste); x.set(data, m.reste.length); }
      let i = 0;
      for (; i + T <= x.length; i += T) {
        let s = 0;
        for (let j = i; j < i + T; j++) s += x[j] * x[j];
        m.energies.push(10 * Math.log10(s / T + 1e-12));
      }
      m.reste = i < x.length ? x.slice(i) : null;
    }
    // Une pause de la voix à la fin du morceau : 0,35 s nettement plus bas que la voix (15 dB sous ses moments forts), ou
    // silencieux (-46 dB). Une musique de fond ne cache donc pas les pauses entre deux phrases.
    pauseFinale(m) {
      const e = m.energies, n = Math.round(DIRECT.pause / 0.02);
      if (e.length < n + 25) return false;
      const avant = e.slice(0, e.length - n).sort((a, b) => a - b);
      const seuil = Math.max(-46, avant[Math.floor(avant.length * 0.8)] - 15);
      for (let i = e.length - n; i < e.length; i++) if (e[i] > seuil) return false;
      return true;
    }
    // Le morceau part. À 8 s sans pause, il est coupé au moment le plus calme des 2 dernières secondes (pas au milieu
    // d'un mot), et la suite commence le morceau suivant.
    couper(auPlusCalme) {
      const m = this.morceau;
      this.morceau = null;
      if (!m || m.n < 0.5 * F) return;
      let pcm = new Float32Array(m.n);
      let k = 0;
      for (const p of m.parts) { pcm.set(p, k); k += p.length; }
      if (auPlusCalme) {
        const c = STP.pointCalme(pcm, pcm.length - 2 * F, pcm.length);
        if (c > F && c < pcm.length - 0.1 * F) {
          const suite = this.nouveauMorceau(m.debut + (c / F) * m.vitesse, m.vitesse);
          suite.son = (pcm.length - c) / F;
          this.ajouter(suite, pcm.slice(c));
          this.morceau = suite;
          pcm = pcm.subarray(0, c);
        }
      }
      this.premier = false;
      this.envoyer({ pcm, debut: m.debut, vitesse: m.vitesse, fin: m.debut + (pcm.length / F) * m.vitesse });
    }
    // Chaque morceau qui compte reçoit son numéro d'ordre dès qu'il est coupé : l'affichage suit cet ordre
    envoyer(x) {
      const { pcm, debut, vitesse, fin } = x;
      if (x.seq === undefined) {
        if (!STP.voixPresente(pcm)) { this.journal.silences++; return; }
        x.seq = this.envoyes++;
        // Clairement pas une voix (musique tenue) : rien à demander à Whisper. Au moindre doute, il écoute : une voix
        // sur une musique de fond doit être transcrite (demande du 1er déc. : « les paroles priment sur la musique »)
        if (STP.pasUneVoix(pcm, 0, pcm.length)) {
          this.journal.musiques++;
          this.pret(x.seq, [{ debut, fin, texte: '', musique: true }], fin);
          return;
        }
      }
      const seq = x.seq;
      if (Date.now() < this.pauseJusqua) { this.pret(seq, [], fin); return; }   // Groq a demandé d'attendre
      // Relais : la pré-écoute qu'il couvre passe d'abord ; tant qu'elle a une demande chez Groq, il ne demande rien (au
      // démarrage, elle envoie beaucoup de petits morceaux : le relais la ralentissait, mesuré le 1er déc. sur Video.js)
      if (this.discret && C.pre && !C.pre.arrete && C.pre.enVol > 0) { this.journal.cedes = (this.journal.cedes || 0) + 1; this.pret(seq, [], fin); return; }
      if (this.enVol >= (this.discret ? 1 : 2)) {   // le plus récent attend son tour ; celui qui attendait est oublié (relais : un à la fois)
        if (this.enAttente) { this.journal.perimes++; this.pret(this.enAttente.seq, [], this.enAttente.fin); }
        this.enAttente = x;
        return;
      }
      const generation = this.generation;
      this.enVol++;
      this.journal.extraits++;
      // Langue : celle du panneau ; sinon celle retenue pour ce film, sauf un morceau sur trois écouté librement (une
      // langue mal retenue se corrige) ; sinon aucune : Whisper la reconnaît lui-même
      const choisie = P.reglages.langueFilm === 'fr' || P.reglages.langueFilm === 'en';
      const controle = !choisie && !!C.langueEntendue && ++this.controles % 3 === 0;
      const langue = choisie ? P.reglages.langueFilm : controle || C.autreLangue ? null : C.langueEntendue;
      versFond({ type: 'transcrire', wav: sonPourFond(pcm), langue, relais: this.discret }).then(async (rep) => {
        this.enVol--;
        if (!this.actif) return;
        const vaut = generation === this.generation;
        if (rep && rep.code === 'occupe') { this.journal.cedes = (this.journal.cedes || 0) + 1; if (vaut) this.pret(seq, [], fin); this.suivant(); return; }   // la pré-écoute passe d'abord   // pas d'un saut dans la vidéo depuis
        if (!rep || !rep.ok) { if (vaut) this.pret(seq, [], fin); this.echec(rep); this.suivant(); return; }
        this.echecs = 0;
        // En temps du son (0 = début du morceau) : le tri voix/musique lit le son à ces heures-là
        let reps = STP.repliquesDepuisWhisper(rep.segments, rep.mots, 0);
        const tri = STP.trierVoixMusique(reps, pcm, 0);   // phrases inventées sur la musique écartées
        reps = tri.repliques;
        this.journal.ecartees += tri.ecartees;
        this.journal.chantees = (this.journal.chantees || 0) + tri.chantees;   // paroles chantées (♪), pour le diagnostic
        const entendue = STP.langueCourte(rep.langue);
        voterLangue(entendue, !langue && reps.length > 0);   // un morceau sans voix ne vote pas
        const marques = autreLangueEntendue(rep, !langue, reps);
        if (marques) { reps = marques; this.journal.autreLangue = (this.journal.autreLangue || 0) + 1; }
        const de = entendue === 'fr' || entendue === 'en' ? entendue : langueDuFilm(), vers = P.reglages.langueSous;
        if (!marques && reps.length && de && vers && de !== vers) reps = (await traduireRepliques(reps, de, vers, this.discret)) || reps;
        if (!this.actif) return;
        // Replacées sur l'heure de la vidéo
        const surVideo = (c) => ({ ...c, debut: debut + c.debut * vitesse, fin: debut + c.fin * vitesse });
        if (generation === this.generation) this.pret(seq, reps.concat(tri.musiques).map(surVideo), fin);
        this.suivant();
      });
    }
    suivant() {
      const a = this.enAttente;
      this.enAttente = null;
      if (!a) return;
      if (this.video.currentTime - a.fin < DIRECT.vieux * a.vitesse) this.envoyer(a);
      else { this.journal.perimes++; this.pret(a.seq, [], a.fin); }
    }
    // Les morceaux s'affichent dans l'ordre où ils ont été dits, même si Groq les rend dans le désordre
    pret(seq, cues, fin) {
      this.prets.set(seq, { cues, fin });
      while (this.prets.has(this.prochain)) {
        const p = this.prets.get(this.prochain);
        this.prets.delete(this.prochain++);
        this.montrer(p.cues, p.fin);
      }
    }
    // Le morceau paraît maintenant, au rythme où il a été dit ; à la suite du précédent s'il est encore à l'écran (sans
    // ajouter plus de 2 s de retard). Trop vieux (Groq très lent), il ne correspondrait plus à rien : écarté.
    montrer(cues, fin) {
      if (!cues.length) return;
      const t = this.video.currentTime, vitesse = this.video.playbackRate || 1;
      if (t - fin > DIRECT.vieux * vitesse) { this.journal.perimes++; return; }
      cues.sort((a, b) => a.debut - b.debut);
      const debut = Math.min(Math.max(t + 0.1, this.finAffichee), t + 2 * vitesse), d = debut - cues[0].debut;
      // dit : quand c'était dit dans la vidéo (le débogage et les tests le lisent ; l'affichage suit debut et fin)
      const affichees = cues.map((c) => ({ debut: c.debut + d, fin: c.fin + d, texte: c.texte, dit: [c.debut, c.fin], ...(c.orig ? { orig: c.orig } : {}), ...(c.musique ? { musique: true } : {}), ...(c.autreLangue ? { autreLangue: c.autreLangue } : {}), ...(c.chant ? { chant: true } : {}) }));
      this.finAffichee = affichees[affichees.length - 1].fin;
      this.journal.retard = +d.toFixed(2);
      this.journal.affichees += affichees.filter((c) => !c.musique).length;
      this.repliques.ajouter(affichees);
      this.repliques.liste = this.repliques.liste.filter((c) => c.fin > t - 60);   // rien ne s'accumule
    }
    echec(rep) {
      const code = rep && rep.code;
      this.journal.erreurs++;
      this.journal.echec = code || 'sans réponse';
      if (code === 'cle') { if (!this.discret) etat('erreur', rep.erreur || 'La clé Groq est refusée.'); this.arreter(); return; }
      if (code === 'limite') {
        const s = Math.max(5, rep.attente || 20);
        this.pauseJusqua = Date.now() + s * 1000;
        // Limite du jour : l'écoute du navigateur prend le relais (voir demarrerSecours)
        if (s > 120) { P.groqPauseJusqua = this.pauseJusqua; this.arreter(); if (this.surLimite) this.surLimite(this.pauseJusqua); return; }
        if (!this.discret) etat('alerte', 'Limite gratuite de Groq atteinte : reprise dans ' + Math.round(s) + ' s.');
        return;
      }
      if (++this.echecs >= 2 && !this.discret) etat('alerte', (rep && rep.erreur) || 'Groq ne répond pas : nouvel essai dans un instant.');
    }
    // Ce qui s'affiche au temps t (sans mot allumé : les heures sont décalées du retard)
    affichageA(t) {
      const c = this.repliques.active(t);
      if (!c) return { texte: '', cue: null };
      if (c.musique) return { texte: '♪', cue: c };
      return { texte: c.texte, cue: null, autre: P.reglages.deuxLangues && c.orig ? c.orig : null, chant: !!c.chant };
    }
    debogage() {
      return {
        journal: { ...this.journal }, enVol: this.enVol,
        repliques: this.repliques.liste.map((c) => ({ debut: +c.debut.toFixed(2), fin: +c.fin.toFixed(2), texte: c.texte, dit: c.dit ? c.dit.map((x) => +x.toFixed(2)) : null, ...(c.musique ? { musique: true } : {}), ...(c.autreLangue ? { autreLangue: c.autreLangue } : {}), ...(c.chant ? { chant: true } : {}) })),
      };
    }
    arreter() {
      this.actif = false;
      clearInterval(this.minuterie);
      this.video.removeEventListener('seeking', this.surSaut);
      try { if (this.noeud) { this.noeud.onaudioprocess = null; this.noeud.disconnect(); } } catch (e) { /* rien */ }
      try { if (this.ctx) this.ctx.close(); } catch (e) { /* rien */ }
      try { if (this.flux) this.flux.getTracks().forEach((t) => t.stop()); } catch (e) { /* rien */ }
    }
  }

  Object.assign(P, { EcouteDirecte });
})();
