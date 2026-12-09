// Le son déjà chargé par le lecteur, transcrit et traduit avant qu'on l'entende.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { F, C, versFond, sonPourFond, voterLangue, autreLangueEntendue, langueDuFilm, etat, traduireRepliques, TRADUCTION_INDISPONIBLE, EcouteDirecte } = P;

  // ---------- Pré-écoute : le son déjà chargé par le lecteur, transcrit avant qu'on l'entende ----------
  // Les octets du son envoyés par le script de la page. Firefox : ce sont des objets de la page, cloisonnés ; les lecteurs
  // MP4/WebM qui les parcourent directement échouent (« Permission denied »). C'est la COPIE à nous qui règle ça
  // (mesuré le 25 nov. : sans elle, la pré-écoute de Firefox ne reçoit plus rien). wrappedJSObject n'y change rien
  // dans Firefox 151 (mutation équivalente) ; gardé par prudence pour les versions plus anciennes. Chrome : simple copie.
  function octetsDe(b) {
    if (!b) return new Uint8Array(0);
    const vue = new Uint8Array(b.wrappedJSObject || b), copie = new Uint8Array(vue.length);
    copie.set(vue);
    return copie;
  }

  // Deux en-têtes qui décrivent le même son (même codec, même réglage) : le décodeur prêt sert encore
  const memeEntete = (a, b) => a.codec === b.codec && a.frequence === b.frequence && a.canaux === b.canaux && a.piste === b.piste && a.echelle === b.echelle
    && String(a.description ? Array.from(a.description) : '') === String(b.description ? Array.from(b.description) : '');
  // Traductions de la pré-écoute, par lots : elle a souvent une minute d'avance, inutile d'envoyer chaque extrait seul.
  // Mesure du 9 déc. (film de 2 h) : une demande par extrait, soit ~950 traductions par film, pour 1 000 permises par
  // jour chez Groq. Un lot part quand son premier extrait arrive à moins de 15 s de l'image, qu'il compte 40 lignes,
  // ou qu'il attend depuis 45 s (vidéo en pause). Un lecteur qui garde peu d'avance retombe sur un extrait par demande.
  // Une traduction ratée est redemandée ; à 4 s de l'image, la version originale s'affiche plutôt qu'un trou.
  // (Une demande partie depuis moins de 6 s est encore attendue : au début du film, l'image est toujours à moins de 4 s.)
  const LOTS = { marge: 15, lignes: 40, attente: 45_000, originale: 4, lente: 6000 };
  const sourceDe = (video) => video.currentSrc || video.src || '';
  class PreEcoute {
    // options.surSon : le son seulement, sans transcription (recalage d'un fichier) ; options.surEchec : son illisible
    constructor(video, options = {}) {
      this.video = video;
      this.surSon = options.surSon || null; this.surEchec = options.surEchec || null;
      this.fiches = new Map(); this.urls = new Map();
      this.ligne = new STP.LigneSon(); this.pris = new STP.Intervalles(); this.couverts = new STP.Intervalles();
      this.enVol = 0; this.bonjour = false; this.pcmRecu = false; this.arrete = false; this.pauseJusqua = 0; this.echecs = 0;
      this.aTraduire = [];   // extraits transcrits qui attendent leur lot de traduction
      this.enTraduction = [];   // extraits partis à traduire
      this.lotsRates = 0; this.lotsPause = 0;
      this.langues = P.reglages.langueFilm + '>' + P.reglages.langueSous;
      this.src = sourceDe(video);
      if (!this.surSon) { this.reprendreLots(); this.rangerPour(); }
      this.debut = Date.now();
      this.journal = { morceaux: 0, silences: 0, erreurs: 0 };
    }
    armer() {
      return new Promise((ok) => {
        let fait = false;
        const fin = (v) => { if (!fait) { fait = true; ok(v); } };
        const canal = new MessageChannel();
        this.port = canal.port1;
        this.port.onmessage = (e) => this.recevoir(e.data);
        this.surBonjour = () => setTimeout(() => fin(this.utiliseMse()), 350);
        try { window.postMessage({ __soustitres: 'port' }, '*', [canal.port2]); } catch (e) { fin(false); return; }
        setTimeout(() => fin(false), 1500);
        this.minuterie = setInterval(() => this.cycle(), 500);
      });
    }
    // Les répliques gardées valent pour une vidéo et une langue : sans ça, celles d'une vidéo restaient sur la suivante
    // quand le lecteur garde la même balise <video>, comme YouTube (reproduit le 9 déc.)
    rangerPour() {
      const pour = this.src + '|' + P.reglages.langueSous;
      if (C.iaPour !== pour) { C.ia.vider(); C.iaPour = pour; }
    }
    verifierSource() {
      const src = sourceDe(this.video);
      if (!src || src === this.src) return;
      const premiere = !this.src;
      this.src = src;
      if (this.surSon) return;
      if (premiere) { this.rangerPour(); return; }
      this.ligne = new STP.LigneSon();
      this.recommencer();
    }
    utiliseMse() {
      const src = sourceDe(this.video);
      return src.startsWith('blob:') || [...this.fiches.values()].some((f) => this.appartient(f));
    }
    appartient(f) {
      const src = sourceDe(this.video), url = this.urls.get(f.ms);
      return url && src ? url === src : true;
    }
    recevoir(m) {
      if (!m || this.arrete) return;
      this.verifierSource();
      if (m.kind === 'hello') { this.bonjour = true; if (this.surBonjour) this.surBonjour(); return; }
      if (m.kind === 'ms') { this.urls.set(m.ms, m.url); return; }
      if (m.kind === 'sb') {
        const f = this.fiches.get(m.id) || { attente: [], etat: 'nouveau' };
        Object.assign(f, { id: m.id, ms: m.ms, mime: m.mime });
        if (m.url) this.urls.set(m.ms, m.url);
        this.fiches.set(m.id, f);
        return;
      }
      if (m.kind === 'data' || m.kind === 'abort') {
        if (m.kind === 'data') this.journal.donnees = (this.journal.donnees || 0) + 1;   // pour le diagnostic : le lecteur envoie-t-il du son ?
        try { this.donnees(m); } catch (e) { this.journal.erreurs++; this.journal.derniere = String((e && e.message) || e).slice(0, 160); }
      }
    }
    donnees(m) {
      const f = this.fiches.get(m.id);
      if (!f || !this.appartient(f)) return;
      if (/webm/i.test(f.mime)) { this.donneesWebm(f, m); return; }
      if (m.kind === 'abort') return;
      this.donneesMp4(f, m);
    }
    // WebM (YouTube) : flux continu, coupé n'importe où ; lu dans l'ordre d'arrivée, décodé dès que le décodeur est prêt
    donneesWebm(f, m) {
      if (!f.webm) f.webm = new STP.WebmSon();
      if (m.kind === 'abort') { f.webm.reinitialiser(); return; }
      if (m.rupture) f.webm.resynchroniser();
      const ech = f.webm.pousser(octetsDe(m.bytes), m.offset || 0);
      const info = f.webm.info;
      if (info && info.chiffre) { f.etat = 'protege'; this.echec('protege'); return; }
      if (info && !f.decodeur && f.etat !== 'codec') this.preparerDecodeur(f, info);
      if (!ech.length) return;
      if (f.etat === 'ok') f.decodeur.decoder(ech);
      else { f.attenteEch = (f.attenteEch || []).concat(ech); if (f.attenteEch.length > 30000) f.attenteEch.splice(0, f.attenteEch.length - 30000); }
    }
    async preparerDecodeur(f, info) {
      f.info = info;
      if (!info.codec) { f.etat = 'codec'; return; }
      f.etat = 'preparation';
      const d = f.decodeur = new STP.Decodeur(info, (t, sr, mono) => { if (this.appartient(f)) this.pcm(t, sr, mono); }, () => { this.journal.erreurs++; });
      const ok = await d.preparer();
      if (this.arrete || f.decodeur !== d) return;
      if (!ok) { f.etat = 'codec'; return; }
      f.etat = 'ok';
      if (f.attenteEch && f.attenteEch.length) { d.decoder(f.attenteEch); f.attenteEch = []; }
    }
    async donneesMp4(f, m) {
      const u8 = octetsDe(m.bytes);
      if (m.init) {
        const info = STP.fmp4.lireInit(u8);
        if (!info) { f.etat = 'inconnu'; return; }
        if (info.chiffre) { f.etat = 'protege'; this.echec('protege'); return; }
        if (!info.codec) { f.etat = 'codec'; return; }
        // En-tête collé devant un morceau de son (vu le 30 nov.) : le même que d'habitude, on garde le décodeur et on
        // lit le morceau. Avant, chaque envoi refaisait le décodeur et le son était jeté : rien ne sortait, sans erreur.
        const avecSon = STP.fmp4.contientFragment(u8);
        if (f.decodeur && f.info && memeEntete(f.info, info)) {
          if (!avecSon) return;
          if (f.etat === 'ok') this.fragment(f, m);
          else { f.attente.push(m); if (f.attente.length > 40) f.attente.shift(); }
          return;
        }
        if (f.decodeur) f.decodeur.fermer();
        if (avecSon) f.attente.unshift(m);
        f.info = info; f.etat = 'preparation';
        const d = f.decodeur = new STP.Decodeur(info, (t, sr, mono) => { if (this.appartient(f)) this.pcm(t, sr, mono); }, () => { this.journal.erreurs++; });
        const ok = await d.preparer();
        if (this.arrete || f.decodeur !== d) return;
        if (!ok) { f.etat = 'codec'; return; }
        f.etat = 'ok';
        const file = f.attente; f.attente = [];
        for (const q of file) this.fragment(f, q);
        return;
      }
      if (f.etat !== 'ok') { f.attente.push(m); if (f.attente.length > 40) f.attente.shift(); return; }
      this.fragment(f, m);
    }
    fragment(f, m) {
      const ech = STP.fmp4.lireFragment(octetsDe(m.bytes), f.info, m.offset || 0);
      // La vraie place du morceau, vue par le navigateur, prime sur l'heure écrite dedans (règle : STP.fmp4.placer)
      const p = m.place, lue = ech.length ? ech[0].temps : null;
      STP.fmp4.placer(ech, p);
      // Pour le diagnostic (vu le 30 nov. : son décodé, mais aucun extrait envoyé) : heure lue, heure retenue, place, vidéo
      if (ech.length) this.journal.dernierMorceau = { lue: +lue.toFixed(2), heure: +ech[0].temps.toFixed(2), place: p ? +p.debut.toFixed(2) : null, video: +this.video.currentTime.toFixed(1) };
      if (ech.length) f.decodeur.decoder(ech); else this.journal.fragmentsVides = (this.journal.fragmentsVides || 0) + 1;
    }
    pcm(t, sr, mono) {
      const g = STP.versGrille(t, sr, mono);
      if (!g) return;
      if (this.surSon) { this.pcmRecu = true; this.surSon(g); return; }
      this.ligne.inserer(g);
      if (!this.pcmRecu) { this.pcmRecu = true; etat('info', 'Pré-écoute active : les sous-titres se préparent en avance.'); }
      if (!this.prevu) this.prevu = setTimeout(() => { this.prevu = 0; this.lancerMorceaux(); }, 120);
    }
    cycle() {
      if (this.arrete) return;
      this.verifierSource();
      if (this.surSon) {   // son seulement : vérifier qu'il arrive bien
        if (!this.pcmRecu && !this.video.paused && Date.now() - this.debut > 8000 && !this.signale) { this.signale = true; this.echec('aucun son lisible'); }
        return;
      }
      this.lancerMorceaux();
      if (this.aTraduire.length || this.enTraduction.length) this.traduireLots();
      const kp = Math.floor(this.video.currentTime * F);
      this.ligne.oublierAvant(kp - 60 * F);
      if (!this.pcmRecu && !this.video.paused && Date.now() - this.debut > 8000 && !this.signale) {
        // Son lisible (début du flux compris), mais rien de nouveau depuis l'activation : le lecteur avait déjà chargé
        // la suite (image et son mélangés : rien n'est gardé avant l'activation). Ce n'est pas un échec : le son
        // revient avec son prochain morceau ; d'ici là, l'écoute en direct (ci-dessous). Défaut vu le 30 nov. :
        // « format du lecteur non pris en charge » au bout de 8 s, et la pré-écoute abandonnée pour tout l'épisode.
        if ([...this.fiches.values()].some((f) => f.etat === 'ok' && this.appartient(f))) {
          if (!this.journal.attenteSuite) {
            this.journal.attenteSuite = true;
            if (C.ton !== 'erreur' && C.ton !== 'alerte') etat('info', P.directePossible() || P.ecouteGratuitePossible ? 'En attendant la suite du lecteur, l’IA écoute en direct.' : 'Les sous-titres arrivent avec la suite que le lecteur va charger.');
          }
        } else {
          this.signale = true;
          const formats = [...this.fiches.values()].map((f) => f.etat);
          this.echec(formats.includes('codec') ? 'format de son non pris en charge' : 'format du lecteur non pris en charge');
          return;
        }
      }
      // Secours : l'écoute en direct quand rien n'est prêt (démarrage, saut dans la vidéo), coupée dès que la pré-écoute a de l'avance
      const a0 = this.avance(), t0 = Date.now();
      if (a0 >= 8) { this.depuisCouvert = this.depuisCouvert || t0; this.depuisTrou = 0; if (C.secours && t0 - this.depuisCouvert > 6000) P.arreterSecours(); }
      else if (a0 < 1 && !this.video.paused) { this.depuisTrou = this.depuisTrou || t0; this.depuisCouvert = 0; if (!C.secours && t0 - this.depuisTrou > 2500) P.demarrerSecours(); }
      else { this.depuisTrou = 0; this.depuisCouvert = 0; }
      if (this.pcmRecu) {
        const a = this.avance();
        const msg = a >= 1 ? 'Pré-écoute : ' + Math.round(a) + ' s de sous-titres prêtes d’avance.' : 'Pré-écoute : préparation…';
        if (C.ton !== 'erreur' && C.ton !== 'alerte' && msg !== C.message) etat('ok', msg, false);
      }
    }
    couvre(t) { return !!this.couverts.contenant(Math.floor(t * F)); }   // le son au temps t a-t-il déjà été transcrit ?
    avance() {
      const kp = Math.floor(this.video.currentTime * F);
      let c = this.couverts.contenant(kp);
      if (!c) return 0;
      // Un trou de moins de 50 ms (entre deux paquets décodés, vu dans Firefox) ne coupe pas l'avance
      for (let s; (s = this.couverts.contenant(c[1] + Math.round(0.05 * F))) && s[1] > c[1];) c = [c[0], s[1]];
      return (c[1] - kp) / F;
    }
    choisirMorceau() {
      const kp = Math.floor(this.video.currentTime * F);
      let choix = null;
      for (const s of this.ligne.suites) {
        if (s.k1 <= kp - F) continue;
        const x = this.pris.trou(Math.max(s.k0, kp - (F >> 1)));
        if (x >= s.k1) continue;
        const y = Math.min(s.k1, this.pris.suivant(x)), L = y - x;
        const urgent = x - kp < 5 * F;
        const pause = Date.now() - s.maj;   // depuis quand ce son n'a pas grandi (ms)
        const borne = y < s.k1 || pause > 2500;   // le trou ne grandira plus
        // Un morceau court seulement s'il ne grandira plus, ou s'il presse et compte déjà 4 s (ou que le lecteur
        // a fini sa rafale). YouTube ajoute le son par petits bouts : sans cette règle, le début de chaque vidéo
        // partait en extraits d'une seconde (transcription pauvre, quota de Groq gaspillé).
        let coupe = null;
        if (L >= 14 * F) coupe = 'calme14';
        else if (L >= 8 * F && (borne || urgent)) coupe = 'calme';
        else if (L >= 0.3 * F && (borne || (urgent && (L >= 4 * F || pause > 700)))) coupe = 'tout';
        else if (L > 0 && borne) { this.pris.ajouter(x, y); this.couverts.ajouter(x, y); continue; }
        if (!coupe) continue;
        const priorite = Math.abs(x - kp) + (x < kp ? 3 * F : 0);
        if (!choix || priorite < choix.priorite) choix = { s, x, y, coupe, priorite };
      }
      if (!choix) return null;
      const { s, x, y, coupe } = choix;
      let b = y;
      if (coupe !== 'tout') {
        const haut = coupe === 'calme14' ? x + 14 * F : y;
        const zone = this.ligne.extraire(s, x + 8 * F, haut);
        b = Math.min(y, x + 8 * F + STP.pointCalme(zone, 0, zone.length));
      }
      this.pris.ajouter(x, b);
      return { a: x, b, pcm: this.ligne.extraire(s, x, b) };
    }
    lancerMorceaux() {
      if (this.arrete || Date.now() < this.pauseJusqua) return;
      while (this.enVol < 2) {
        const m = this.choisirMorceau();
        if (!m) break;
        this.envoyer(m);
      }
    }
    envoyer(m) {
      if (!STP.voixPresente(m.pcm)) { this.couverts.ajouter(m.a, m.b); this.journal.silences++; return; }
      this.enVol++;
      this.journal.morceaux++;
      const debut = m.a / F;
      // Langue choisie dans le panneau ; sinon celle que Whisper a reconnue pour ce film (et confirmée), sauf un extrait
      // sur trois écouté librement (une langue mal retenue se corrige) ; sinon aucune : Whisper la reconnaît lui-même
      const choisie = P.reglages.langueFilm === 'fr' || P.reglages.langueFilm === 'en';
      const controle = !choisie && !!C.langueEntendue && (this.controles = (this.controles || 0) + 1) % 3 === 0;
      const langue = choisie ? P.reglages.langueFilm : controle || C.autreLangue ? null : C.langueEntendue;
      if (!choisie && langue) C.langueImposee = langue;
      const generation = this.generation;
      versFond({ type: 'transcrire', wav: sonPourFond(m.pcm), langue }).then(async (rep) => {
        this.enVol--;
        if (this.arrete) return;
        if (generation !== this.generation) { this.lancerMorceaux(); return; }   // parti avant un « tout refaire »
        if (!rep || !rep.ok) { this.echecMorceau(m, rep); return; }
        this.echecs = 0;
        let reps = STP.repliquesDepuisWhisper(rep.segments, rep.mots, debut);
        // Phrases inventées sur la musique écartées, plages de musique sans parole repérées (affichées « Musique »)
        const tri = STP.trierVoixMusique(reps, m.pcm, debut);
        reps = tri.repliques;
        this.journal.ecartees = (this.journal.ecartees || 0) + tri.ecartees;
        this.journal.chantees = (this.journal.chantees || 0) + tri.chantees;   // paroles chantées (♪), pour le diagnostic
        this.journal.musiques = (this.journal.musiques || 0) + tri.musiques.length;
        const entendue = STP.langueCourte(rep.langue);
        // Un extrait sans voix (musique, générique) ne vote pas : la langue que Whisper y « entend » ne veut rien dire
        voterLangue(entendue, !langue && reps.length > 0);
        // L'écoute libre a corrigé la langue retenue : ce qui a été préparé en imposant l'autre est faux (traduit deux
        // fois) ; on refait tout ce qui n'est pas encore joué
        if (!choisie && C.langueImposee && C.langueEntendue && C.langueEntendue !== C.langueImposee) {
          this.journal.langueCorrigee = C.langueImposee + '>' + C.langueEntendue;
          C.langueImposee = null;
          this.recommencer();
          return;
        }
        // Une voix entendue dans une autre langue : « [en yoruba] », jamais traduite (vu le 24 nov. : une musique « entendue »
        // dans une autre langue faisait traduire ; le tri voix/musique l'écarte avant). Sans voix : la langue du film.
        const marques = autreLangueEntendue(rep, !langue, reps);
        if (marques) { reps = marques; this.journal.autreLangue = (this.journal.autreLangue || 0) + 1; }
        const de = entendue === 'fr' || entendue === 'en' ? entendue : langueDuFilm(), vers = P.reglages.langueSous;
        if (!marques && reps.length && de && vers && de !== vers) {
          this.aTraduire.push({ m: { a: m.a, b: m.b }, reps, musiques: tri.musiques, de, vers, generation, depuis: Date.now() });
          this.traduireLots();
        } else this.ranger(m, reps.concat(tri.musiques));
        this.lancerMorceaux();
      });
    }
    // Un extrait prêt : ses répliques affichables, et son son compté comme couvert
    ranger(m, reps) {
      const t = +this.video.currentTime.toFixed(2);
      for (const c of reps) c.pretA = t;
      C.ia.ajouter(reps);
      this.couverts.ajouter(m.a, m.b);
    }
    // Un extrait à moins de s secondes de l'image (à la vitesse de lecture), ou déjà passé
    proche(x, s) { return x.m.a / F - this.video.currentTime < s * Math.max(1, this.video.playbackRate || 1); }
    // L'image arrive et la traduction n'est pas là : la version originale plutôt qu'un trou
    enOriginale(liste) {
      if (!liste.length) return;
      for (const x of liste) { x.fait = true; this.ranger(x.m, x.reps.concat(x.musiques)); }
      etat('alerte', TRADUCTION_INDISPONIBLE);
    }
    traduireLots() {
      if (this.arrete) return;
      const enPause = Date.now() < this.lotsPause, joue = !this.video.paused;
      // Vidéo en pause : rien ne presse, la traduction a le temps de revenir ; après 3 échecs, on attend la lecture
      // (un onglet ouvert toute la nuit redemanderait sans fin)
      if (joue) this.enOriginale(this.enTraduction.filter((x) => !x.fait && Date.now() - x.parti > LOTS.lente && x.generation === this.generation && this.proche(x, LOTS.originale)));
      if (joue) this.enOriginale(this.aTraduire.filter((x) => x.generation === this.generation && (x.rates || enPause) && this.proche(x, LOTS.originale)));
      let file = this.aTraduire.filter((x) => !x.fait && x.generation === this.generation).sort((a, b) => a.m.a - b.m.a);
      this.aTraduire = file;
      if (enPause || (!joue && this.lotsRates >= 3)) return;
      while (file.length) {
        const premier = file[0], lignes = file.reduce((n, x) => n + x.reps.length, 0);
        const proche = this.proche(premier, LOTS.marge);
        const vieux = Date.now() - Math.min(...file.map((x) => x.depuis)) > LOTS.attente;
        if (!proche && !vieux && lignes < LOTS.lignes) break;
        // Dans l'ordre du film, jusqu'à 40 lignes de la même paire de langues
        const lot = [];
        let n = 0;
        for (const x of file) {
          if (x.de !== premier.de || x.vers !== premier.vers) continue;
          if (lot.length && n + x.reps.length > LOTS.lignes) break;
          lot.push(x); n += x.reps.length;
        }
        file = file.filter((x) => !lot.includes(x));
        this.envoyerLot(lot);
      }
      this.aTraduire = file;
    }
    async envoyerLot(lot) {
      this.journal.lots = (this.journal.lots || 0) + 1;   // pour le diagnostic : demandes de traduction
      for (const x of lot) x.parti = Date.now();
      this.enTraduction.push(...lot);
      const traduites = await traduireRepliques(lot.flatMap((x) => x.reps), lot[0].de, lot[0].vers, true);
      this.enTraduction = this.enTraduction.filter((x) => !lot.includes(x));
      if (this.arrete) return;   // gardé pour la reprise (voir garderLots)
      const attendus = (x) => !x.fait && x.generation === this.generation;
      if (traduites) {
        this.lotsRates = 0; this.lotsPause = 0;
        let k = 0;
        for (const x of lot) {
          const reps = traduites.slice(k, k += x.reps.length);
          if (attendus(x)) this.ranger(x.m, reps.concat(x.musiques));
        }
      } else {
        // Ratée (réseau, limite, délai) : redemandée après une pause de plus en plus longue, 30 s au plus
        this.lotsPause = Date.now() + Math.min(30_000, 2000 * 2 ** Math.min(5, ++this.lotsRates));
        for (const x of lot) if (attendus(x)) { x.rates = (x.rates || 0) + 1; this.aTraduire.push(x); }
      }
      this.lancerMorceaux();
    }
    // Éteindre puis rallumer (ou passer par un fichier) : le lecteur ne redonne pas ce son. Les extraits déjà transcrits
    // attendent donc la reprise de la même vidéo, dans les mêmes langues ; rien ne part tant que Réplique est éteinte.
    garderLots() {
      if (C.pre !== this) return;   // pas encore en service : ce qu'elle a repris est toujours gardé (voir demarrer)
      const lots = this.aTraduire.concat(this.enTraduction).filter((x) => !x.fait && x.generation === this.generation);
      if (lots.length) C.lotsGardes = { video: this.video, src: this.src, langues: this.langues, lots };
    }
    reprendreLots() {
      const g = C.lotsGardes;
      if (!g || g.video !== this.video || g.src !== this.src || g.langues !== this.langues) return;
      this.aTraduire = g.lots.map((x) => ({ ...x, generation: this.generation, depuis: Date.now() }));
      for (const x of this.aTraduire) this.pris.ajouter(x.m.a, x.m.b);
    }
    echecMorceau(m, rep) {
      this.pris.retirer(m.a, m.b);
      const code = rep && rep.code;
      this.journal.echec = (code || 'sans réponse') + (rep && rep.attente ? ' (attente ' + rep.attente + ' s)' : '');   // pour le diagnostic
      if (code === 'cle') { etat('erreur', rep.erreur || 'La clé Groq est refusée.'); this.pauseJusqua = Date.now() + 15000; return; }
      if (code === 'limite') {
        // On attend ce que Groq demande, sans plafond : une limite du jour peut durer des heures, et « reprise dans
        // 60 s » répété en boucle serait faux (revue du 27 nov.). En attendant, l'écoute gratuite prend le relais.
        const s = Math.max(5, rep.attente || 20);
        this.pauseJusqua = Date.now() + s * 1000;
        if (s <= 120) { etat('alerte', 'Limite gratuite de Groq atteinte : reprise dans ' + Math.round(s) + ' s.'); return; }
        const fin = new Date(this.pauseJusqua), heure = fin.getHours() + ' h ' + String(fin.getMinutes()).padStart(2, '0');
        // Le relais par Whisper tomberait sur la même limite : c'est l'écoute du navigateur qui le prend
        P.groqPauseJusqua = Math.max(P.groqPauseJusqua, this.pauseJusqua);
        if (C.secours instanceof EcouteDirecte) P.arreterSecours();
        P.demarrerSecours();
        etat('alerte', 'Limite du jour de Groq atteinte : reprise vers ' + heure + '.'
          + (P.ecouteGratuitePossible ? ' En attendant, l’écoute gratuite prend le relais.' : ' En attendant, un fichier .srt marche toujours.'));
        return;
      }
      this.echecs++;
      this.pauseJusqua = Date.now() + Math.min(20000, 1000 * 2 ** this.echecs);
      if (this.echecs >= 2) etat('alerte', (rep && rep.erreur) || 'Groq ne répond pas : nouvel essai dans un instant.');
    }
    recommencer() {
      this.langues = P.reglages.langueFilm + '>' + P.reglages.langueSous;
      this.generation = (this.generation || 0) + 1;   // les extraits encore chez Groq ne comptent plus
      C.ia.vider(); C.iaPour = this.src + '|' + P.reglages.langueSous;
      this.pris = new STP.Intervalles(); this.couverts = new STP.Intervalles(); this.aTraduire = [];
      this.lancerMorceaux();
    }
    echec(raison) {
      if (this.arrete) return;
      // Pour le diagnostic : ce que le lecteur donnait quand on a abandonné (la pré-écoute s'arrête, son état part avec)
      C.finPreEcoute = { raison, quand: Math.round(this.video.currentTime), bonjour: this.bonjour, journal: { ...this.journal },
        fiches: [...this.fiches.values()].map((f) => ({ mime: f.mime, etat: f.etat, codec: f.info && f.info.codec, attente: (f.attente || []).length })) };
      if (this.surSon) { this.arreter(); if (this.surEchec) this.surEchec(raison); return; }
      if (raison === 'protege') { P.arreterPre(); C.mode = 'arret'; etat('alerte', 'Vidéo protégée : l’IA ne peut pas l’écouter. Utilise les sous-titres du site, ou un fichier.'); return; }
      P.passerEnDirect('Pré-écoute impossible avec ce lecteur (' + raison + ') : l’IA écoute en direct.');
    }
    arreter() {
      if (!this.surSon && !this.arrete) this.garderLots();
      this.arrete = true; this.aTraduire = []; this.enTraduction = [];
      clearInterval(this.minuterie); clearTimeout(this.prevu);
      try { this.port.postMessage({ kind: 'stop' }); this.port.close(); } catch (e) { /* rien */ }
      for (const f of this.fiches.values()) if (f.decodeur) f.decodeur.fermer();
    }
    debogage() {
      return {
        bonjour: this.bonjour, pcmRecu: this.pcmRecu, enVol: this.enVol, journal: this.journal, aTraduire: this.aTraduire.length,
        fiches: [...this.fiches.values()].map((f) => ({ id: f.id, mime: f.mime, etat: f.etat, codec: f.info && f.info.codec })),
        suites: this.ligne.suites.map((s) => [+(s.k0 / F).toFixed(2), +(s.k1 / F).toFixed(2)]),
        couverts: this.couverts.liste.map(([a, b]) => [+(a / F).toFixed(2), +(b / F).toFixed(2)]),
        avance: +this.avance().toFixed(2),
      };
    }
  }

  Object.assign(P, { PreEcoute });
})();
