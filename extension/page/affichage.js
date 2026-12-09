// Les sous-titres sur l'image : la plaque, sa place, les mots allumés, et la boucle qui les tient à jour.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { firefox, C, versFond, surVideo } = P;

  // ---------- L'affichage sur l'image ----------
  function contient(a, b) { let n = b; while (n) { if (n === a) return true; n = n.parentNode || n.host; } return false; }
  function pleinEcran() { let el = document.fullscreenElement; while (el && el.shadowRoot && el.shadowRoot.fullscreenElement) el = el.shadowRoot.fullscreenElement; return el; }

  // Un mot sans sa ponctuation ni ses majuscules (pour reconnaître un mot déjà affiché)
  const motNu = (m) => String(m || '').toLowerCase().replace(/[^\p{L}\p{N}'’-]/gu, '');

  class Affichage {
    constructor() {
      const hote = this.hote = document.createElement('stp-sous-titres');
      hote.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;display:block;';
      const ombre = hote.attachShadow({ mode: 'open' });
      // Construit élément par élément. (Les règles Trusted Types d'une page comme YouTube ne s'appliquent pas
      // aux scripts d'extension — vérifié le 24 nov. —, mais l'affichage n'a pas besoin d'innerHTML de toute façon.)
      const style = document.createElement('style');
      // Style « Signature » (par défaut, aux couleurs cuivre de Verbe) : les deux lignes réunies sur une même plaque
      // de verre brun, liseré cuivré ; en pré-écoute, le mot prononcé s'allume en cuivre, les mots à venir sont estompés.
      // Styles au choix : « fond » (une plaque par ligne) et « contour » (blanc contouré classique).
      // Le texte monte quand les commandes du lecteur sont visibles.
      style.textContent =
        '.zone{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;padding:0 5% 7%;box-sizing:border-box;overflow:hidden;transition:padding-bottom .25s ease}' +
        '.boite{display:flex;flex-direction:column;align-items:center;gap:.14em;max-width:88%;text-align:center;color:#fff;' +
        'font:600 var(--taille,22px)/1.3 "STP Inter","Segoe UI Variable Display","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;letter-spacing:.004em}' +
        '.boite:empty{display:none}.boite > span{display:block}.boite.fond{gap:0}' +
        '.boite.fond > span{background:rgba(16,12,10,.74);padding:.05em .45em .09em;border-radius:.2em;' +
        'text-shadow:0 1px 2px rgba(0,0,0,.45)}' +
        '.boite.contour > span{text-shadow:0 0 2px #000,0 0 3px #000,0 1px 4px rgba(0,0,0,.85)}' +
        '.carte{display:inline-block;padding:.32em .95em .4em;border-radius:.62em;color:#F7F1EC;' +
        'background:linear-gradient(180deg,rgba(30,22,17,.7),rgba(16,12,10,.8));border:1px solid rgba(233,163,95,.26);' +
        'box-shadow:0 12px 34px rgba(0,0,0,.36),inset 0 1px 0 rgba(255,255,255,.07);-webkit-backdrop-filter:blur(14px) saturate(130%);backdrop-filter:blur(14px) saturate(130%)}' +
        '.carte .ligne{display:block;text-shadow:0 1px 2px rgba(0,0,0,.35)}' +
        // Deux langues à la fois : l'autre langue au-dessus, plus petite et plus douce (la réplique principale reste lisible)
        '.autre{display:block;font-size:.74em;font-weight:500;color:rgba(247,241,236,.74);letter-spacing:.01em;margin-bottom:.12em}' +
        '.boite.fond > span.autre,.boite.contour > span.autre{color:#E9E1DA}' +
        '.carte.entree{animation:stp-entree .2s cubic-bezier(.2,.7,.2,1)}' +
        '.mot.nouveau{animation:stp-mot .24s ease-out}' +
        '.suivi .mot{color:rgba(247,241,236,.6);transition:color .14s ease,text-shadow .14s ease}' +
        '.suivi .mot.dit{color:#F7F1EC}' +
        '.suivi .mot.courant{color:#F5C99D;text-shadow:0 0 16px rgba(233,163,95,.55),0 1px 2px rgba(0,0,0,.4)}' +
        '@keyframes stp-entree{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}' +
        '@keyframes stp-mot{from{opacity:0}to{opacity:1}}' +
        '.puce{position:absolute;top:12px;left:12px;max-width:72%;font:600 13px/1.35 "STP Inter","Segoe UI",system-ui,sans-serif;color:#F7F1EC;background:rgba(22,16,12,.8);' +
        'border:1px solid rgba(233,163,95,.3);padding:7px 12px;border-radius:999px;opacity:0;transform:translateY(-4px);transition:opacity .25s,transform .25s}' +
        '.puce.visible{opacity:1;transform:none}' +
        '.depot{position:absolute;inset:8px;border:2px dashed rgba(245,201,157,.85);border-radius:14px;display:none;align-items:center;justify-content:center;' +
        'font:600 18px/1.3 "STP Inter","Segoe UI",system-ui,sans-serif;color:#fff;background:rgba(182,95,39,.26);text-shadow:0 1px 3px #000}' +
        '.depot.visible{display:flex}' +
        // De la musique, sans parole (demande du 30 nov.) : une petite plaque discrète, barres cuivrées qui bougent au
        // rythme lent d'un égaliseur, le mot en italique ; arrêtées en pause
        '.carte.musique{display:inline-flex;align-items:center;gap:.55em;padding:.28em .85em .32em;font-size:.8em;font-weight:500;font-style:italic;letter-spacing:.02em;color:rgba(247,241,236,.84)}' +
        '.egaliseur{display:inline-flex;align-items:flex-end;gap:.14em;height:.95em}' +
        '.egaliseur i{display:block;width:.18em;height:.35em;border-radius:.09em;background:linear-gradient(180deg,#F5C99D,#C9773A);animation:stp-eg 1.15s ease-in-out infinite}' +
        '.egaliseur i:nth-child(2){animation-delay:-.45s}.egaliseur i:nth-child(3){animation-delay:-.8s}.egaliseur i:nth-child(4){animation-delay:-.25s}' +
        '.zone.pause .egaliseur i{animation-play-state:paused}' +
        '@keyframes stp-eg{0%,100%{height:.3em}50%{height:.95em}}' +
        '.boite > span.musique{font-style:italic;opacity:.9}' +
        // Paroles chantées (demande du 4 déc.) : en italique, entre deux notes cuivrées (hors des mots : le mot allumé suit)
        '.carte.chant .ligne,.boite > span.chant{font-style:italic}' +
        '.carte.chant .note{color:#E9A35F;font-style:normal;font-weight:600}' +
        '@media (prefers-reduced-motion:reduce){.puce,.suivi .mot{transition:none}.carte.entree,.mot.nouveau{animation:none}.egaliseur i{animation:none;height:.6em}}';
      const element = (classe, texte) => { const el = document.createElement('div'); el.className = classe; if (texte) el.textContent = texte; return el; };
      this.zone = element('zone');
      this.boite = element('boite');
      this.puce = element('puce');
      this.puce.setAttribute('role', 'status');
      this.depot = element('depot', 'Dépose le fichier de sous-titres ici');
      this.zone.append(this.boite, this.puce, this.depot);
      ombre.append(style, this.zone);
      this.natif = false; this.taille = 1; this.style = 'signature'; this.place = '';
      this.mots = null; this.spans = []; this.motCourant = -2; this.derniersMots = []; this.aRedessiner = true;
    }
    suivre(video) {
      if (this.video !== video) { this.retirerNatif(); this.video = video; this.place = ''; }
      this.monter();
    }
    monter() {
      const fs = pleinEcran();
      if (fs && fs === this.video) {
        this.natif = true;
        this.hote.style.display = 'none';
        if (!this.hote.isConnected) document.documentElement.appendChild(this.hote);
        return;
      }
      if (this.natif) { this.natif = false; this.retirerNatif(); }
      const parent = fs && contient(fs, this.video) ? fs : document.documentElement;
      if (this.hote.parentNode !== parent) parent.appendChild(this.hote);
      this.place = '';
    }
    // Hauteur des commandes du lecteur réellement affichées au bas de la vidéo (barre de lecture, boutons), mesurée au
    // plus 4 fois par seconde : ce qui est visible par-dessus la vidéo, en remontant depuis le bas tant qu'il y en a.
    // Vu le 30 nov. : commandes plus hautes que les 15 % prévus, texte posé sur la barre de lecture du lecteur.
    mesurerCommandes(r) {
      const t = performance.now();
      if (t - (this.mesureA || 0) < 250) return this.commandes || 0;
      this.mesureA = t;
      const vus = new Map();
      const visible = (el) => {
        if (vus.has(el)) return vus.get(el);
        let ok = true;
        for (let e = el; e && e.nodeType === 1 && ok; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.15) ok = false;
        }
        vus.set(el, ok);
        return ok;
      };
      // Un élément de commande à ce point : par-dessus la vidéo, visible, pas un voile de toute la hauteur
      const commandeEn = (x, y) => {
        for (const el of document.elementsFromPoint(x, y)) {
          if (el === this.video || el === this.hote || el.contains(this.video)) return null;   // dessous : la vidéo et ses cadres
          const b = el.getBoundingClientRect();
          if (b.height < 2 || b.height > r.height * 0.45 || b.width < 8) continue;
          if (visible(el)) return b;
        }
        return null;
      };
      let haut = 0, vides = 0;
      try {
        for (let k = 1; k <= 20 && vides < 2; k++) {   // de 2 % à 40 % de la hauteur, depuis le bas
          const y = r.bottom - r.height * 0.02 * k;
          const b = commandeEn(r.left + r.width * 0.5, y) || commandeEn(r.left + r.width * 0.25, y) || commandeEn(r.left + r.width * 0.75, y);
          if (b) { vides = 0; haut = Math.max(haut, r.bottom - Math.max(b.top, r.top)); } else vides++;
        }
      } catch (e) { /* rien */ }
      this.commandes = Math.min(haut, r.height * 0.45);
      return this.commandes;
    }
    positionner() {
      if (this.natif || !this.video) return;
      const r = this.video.getBoundingClientRect(), s = this.hote.style;
      if (r.width < 40 || r.height < 30) { if (s.display !== 'none') s.display = 'none'; this.place = ''; return; }
      // Commandes du lecteur : mesurées quand le lecteur dessine les siennes ; sinon (commandes du navigateur, ou que la
      // mesure ne voit pas) on les suppose visibles en pause ou quand la souris vient de bouger sur la vidéo
      const commandes = this.mesurerCommandes(r);
      const releve = this.video.paused || Date.now() - C.souris < 2600;
      if (this.zone.classList.contains('pause') !== this.video.paused) this.zone.classList.toggle('pause', this.video.paused);   // l'égaliseur s'arrête en pause
      const enHaut = this.position === 'haut' || (this.position === 'auto' && !!this.incruste);
      const cle = [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), this.taille, releve, this.style, Math.round(commandes)].join(',');
      if (cle === this.place) return;
      this.place = cle;
      s.display = 'block';
      s.left = r.left + 'px'; s.top = r.top + 'px'; s.width = r.width + 'px'; s.height = r.height + 'px';
      const px = Math.max(15, Math.min(40, r.height * 0.045)) * (this.taille || 1);
      this.zone.style.setProperty('--taille', px.toFixed(1) + 'px');
      // En haut (réglage « Place ») : pour une vidéo qui a déjà ses sous-titres dans l'image, au bas (question du 2 déc.)
      if (enHaut) {
        this.zone.style.justifyContent = 'flex-start';
        this.zone.style.paddingTop = Math.round(r.height * 0.06) + 'px';
        this.zone.style.paddingBottom = '0px';
      } else {
        this.zone.style.justifyContent = '';
        this.zone.style.paddingTop = '';
        const bas = commandes ? commandes + r.height * 0.025 : r.height * (releve ? 0.15 : 0.065);
        this.zone.style.paddingBottom = Math.round(Math.max(r.height * 0.065, bas)) + 'px';
      }
      const style = { contour: 'contour', boite: 'fond' }[this.style] || 'signature';
      if (!this.boite.classList.contains(style)) { this.boite.classList.remove('signature', 'fond', 'contour'); this.boite.classList.add(style); this.aRedessiner = true; }
    }
    // cue : la réplique (pré-écoute), avec l'heure de chaque mot quand on la connaît
    // De la musique, sans parole : l'indicateur (dans la langue des sous-titres)
    afficherMusique(langue) {
      const mot = langue === 'en' ? 'Music' : 'Musique';
      if (this.natif) { this.texteNatif('♪ ' + mot + ' ♪'); return; }
      this.boite.lang = langue || '';
      this.mots = null; this.motCourant = -2; this.derniersMots = [];
      this.boite.classList.remove('suivi');
      if (this.style !== 'signature') { const sp = document.createElement('span'); sp.className = 'musique'; sp.textContent = '♪ ' + mot + ' ♪'; this.boite.replaceChildren(sp); return; }
      const carte = document.createElement('div');
      carte.className = 'carte musique' + (this.boite.childElementCount ? '' : ' entree');
      carte.setAttribute('role', 'img'); carte.setAttribute('aria-label', mot);
      const barres = document.createElement('span');
      barres.className = 'egaliseur';
      barres.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 4; i++) barres.append(document.createElement('i'));
      const libelle = document.createElement('span');
      libelle.className = 'etiquette';
      libelle.textContent = mot;
      carte.append(barres, libelle);
      this.boite.replaceChildren(carte);
    }
    afficher(texte, langue, cue, autre, chant) {
      if (cue && cue.musique) { this.afficherMusique(langue); return; }
      if (this.natif) { this.texteNatif(texteFenetre(texte, autre, chant)); return; }
      this.boite.lang = langue || '';
      const lignes = STP.couperLignes(texte);
      this.mots = null; this.motCourant = -2;
      this.boite.classList.remove('suivi');
      if (!lignes.length) { this.boite.replaceChildren(); this.derniersMots = []; return; }
      // Deux langues : la même réplique dans l'autre langue, au-dessus (jamais découpée en mots : le mot allumé reste sur la principale)
      const ligneAutre = (balise) => { if (!autre) return []; const el = document.createElement(balise); el.className = (balise === 'div' ? 'ligne ' : '') + 'autre'; el.lang = langue === 'fr' ? 'en' : 'fr'; el.textContent = chant ? '♪ ' + autre + ' ♪' : autre; return [el]; };
      if (this.style !== 'signature') {
        this.boite.replaceChildren(...ligneAutre('span'), ...(chant ? lignesChantees(lignes) : lignes).map((l) => { const sp = document.createElement('span'); sp.textContent = l; if (chant) sp.className = 'chant'; return sp; }));
        this.derniersMots = [];
        return;
      }
      const etaitVide = !this.boite.childElementCount;
      const carte = document.createElement('div');
      carte.className = 'carte' + (chant ? ' chant' : '') + (etaitVide ? ' entree' : '');
      const spans = [];
      carte.append(...ligneAutre('div'));
      const note = () => { const n = document.createElement('span'); n.className = 'note'; n.setAttribute('aria-hidden', 'true'); n.textContent = '♪'; return n; };
      lignes.forEach((l, k) => {
        const ligne = document.createElement('div');
        ligne.className = 'ligne';
        if (chant && k === 0) ligne.append(note(), ' ');
        l.split(' ').forEach((m, i) => { if (i) ligne.append(' '); const sp = document.createElement('span'); sp.className = 'mot'; sp.textContent = m; ligne.append(sp); spans.push(sp); });
        if (chant && k === lignes.length - 1) ligne.append(' ', note());
        carte.append(ligne);
      });
      // Écoute en direct : seuls les mots nouveaux apparaissent en fondu. Le texte qui défile, un mot corrigé
      // ou une ponctuation ajoutée (« bonjour » → « Bonjour, ») ne refont pas clignoter ce qui était déjà là.
      const textes = spans.map((s) => motNu(s.textContent)), avant = this.derniersMots;
      if (!etaitVide && !cue && avant.length) {
        let deja = 0;
        for (let o = 0; o < avant.length && deja < textes.length; o++) {
          let n = 0;
          while (o + n < avant.length && n < textes.length && avant[o + n] === textes[n]) n++;
          if (n > deja) deja = n;
        }
        for (let i = deja; i < spans.length; i++) spans[i].classList.add('nouveau');
      }
      this.derniersMots = textes;
      this.boite.replaceChildren(carte);
      // Le mot prononcé s'allume : seulement avec l'heure de chaque mot, et sans traduction (mots différents)
      if (cue && cue.mots && !cue.orig && cue.mots.length === spans.length) { this.mots = cue.mots; this.spans = spans; this.boite.classList.add('suivi'); }
    }
    suivreMots(t) {
      if (!this.mots) return;
      let k = -1;
      for (let i = 0; i < this.mots.length; i++) { if (this.mots[i].t0 <= t + 0.04) k = i; else break; }
      if (k === this.motCourant) return;
      this.motCourant = k;
      this.spans.forEach((sp, i) => { sp.classList.toggle('dit', i < k); sp.classList.toggle('courant', i === k); });
    }
    texteNatif(texte) {
      const v = this.video;
      if (!v) return;
      try {
        if (!this.piste || this.pisteDe !== v) { this.piste = v.addTextTrack('subtitles', 'Réplique', P.reglages.langueSous); this.pisteDe = v; }
        this.piste.mode = 'showing';
        if (this.cue) { try { this.piste.removeCue(this.cue); } catch (e) { /* déjà retirée */ } this.cue = null; }
        if (texte) {
          const t = v.currentTime;
          this.cue = new VTTCue(Math.max(0, t - 0.05), t + 600, STP.couperLignes(texte).join('\n'));
          this.piste.addCue(this.cue);
        }
      } catch (e) { /* piste impossible */ }
    }
    retirerNatif() {
      if (!this.piste) return;
      if (this.cue) { try { this.piste.removeCue(this.cue); } catch (e) { /* rien */ } this.cue = null; }
      try { this.piste.mode = 'disabled'; } catch (e) { /* rien */ }
    }
    signaler(message, duree = 3800) {
      if (!message) return;
      this.puce.textContent = message;
      this.puce.classList.add('visible');
      clearTimeout(this.minuteriePuce);
      this.minuteriePuce = setTimeout(() => this.puce.classList.remove('visible'), duree);
    }
    zoneDepot(visible) { this.depot.classList.toggle('visible', !!visible); }
    detruire() { this.retirerNatif(); this.hote.remove(); }
  }

  // La police Inter de Verbe, ajoutée à la page pour les sous-titres (sinon la police du système prend le relais).
  // Le jeu « latin » suffit au français et à l'anglais (é, à, ç, œ, guillemets, tirets…).
  // Ses octets viennent du service de fond, pas d'une adresse : le Chrome récent refusait de la charger dans une page
  // YouTube depuis l'adresse de l'extension (« Unsafe attempt to load URL », vu le 27 nov. dans le vrai Chrome).
  // Sans adresse, rien à refuser ; et aucun fichier de l'extension n'est visible des sites.
  let policePrete = false;
  function chargerPolice() {
    if (policePrete) return;
    policePrete = true;
    versFond({ type: 'police?' }).then((r) => {
      if (!r || !r.b64) return;
      const plage = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
      const f = new FontFace('STP Inter', STP.depuisBase64(r.b64).buffer, { weight: '400 900', unicodeRange: plage, display: 'swap' });
      document.fonts.add(f);
      f.load().catch(() => { /* police refusée : celle du système prend le relais */ });
    }).catch(() => { /* rien */ });
  }

  function assurerAffichage() {
    if (!C.video) return null;
    chargerPolice();
    if (!C.affichage) C.affichage = new Affichage();
    C.affichage.taille = +P.reglages.taille || 1;
    C.affichage.style = P.reglages.style;
    C.affichage.position = P.reglages.position;
    C.affichage.incruste = !!(C.incrustes && C.incrustes.video === C.video && C.incrustes.detecte);
    C.affichage.suivre(C.video);
    C.affichage.positionner();
    return C.affichage;
  }

  document.addEventListener('fullscreenchange', () => { if (C.affichage) { C.affichage.monter(); C.dernierTexte = null; } }, true);

  // ---------- Ce qui s'affiche à chaque instant ----------
  // Ce qui s'affiche au temps t : { texte, cue } (cue = la réplique de la pré-écoute, avec l'heure de ses mots)
  function texteA(t) {
    if (C.mode === 'fichier') { const c = C.fichier && C.fichier.repliques.active(t, C.fichier.echelle || 1, +P.reglages.decalage || 0); return { texte: c ? c.texte : '', cue: null, autre: c ? P.autreTexte(c, C.fichier) : null }; }
    if (C.mode === 'precis') {
      const c = C.ia.active(t, 1, +P.reglages.decalage || 0);
      if (c && c.musique) {   // de la musique, sans parole… sauf si le relais en direct y a entendu des paroles : elles priment
        const r = C.secours ? C.secours.affichageA(t) : null;
        if (r && r.texte && !(r.cue && r.cue.musique)) return r;
        return { texte: '♪', cue: c };
      }
      if (c) return { texte: c.texte, cue: c, autre: P.autreTexte(c, null), chant: !!c.chant };
      // Rien de prêt ici : l'écoute en direct prend le relais. Sauf là où la pré-écoute a déjà tout entendu : c'est un
      // silence, et une phrase du relais, dite plus tôt, y serait de trop.
      if (C.secours && !(C.pre && C.pre.couvre(t - (+P.reglages.decalage || 0)))) return C.secours.affichageA(t);
      return { texte: '', cue: null };
    }
    if (C.mode === 'gratuit' && C.live) return C.live.affichageA(t);
    return { texte: '', cue: null };
  }
  function boucle() {
    C.boucle = 0;
    if (C.mode === 'arret' || !C.video || !C.affichage) return;
    if (!C.video.isConnected) { surVideo(); return; }
    C.affichage.positionner();
    const t = C.video.currentTime, { texte, cue, autre = null, chant = false } = texteA(t);
    // Redessiner quand le texte change, quand une autre réplique commence (même texte, autres heures de mots),
    // quand sa traduction arrive (deux langues), ou quand le style change
    // (deux plages de musique qui se suivent restent le même indicateur : pas de nouvelle entrée en fondu)
    const memeMusique = cue && cue.musique && C.derniereCue && C.derniereCue.musique;
    if (texte !== C.dernierTexte || (cue !== C.derniereCue && !memeMusique) || autre !== C.dernierAutre || chant !== C.dernierChant || C.affichage.aRedessiner) {
      C.dernierTexte = texte; C.derniereCue = cue; C.dernierAutre = autre; C.dernierChant = chant; C.affichage.aRedessiner = false;
      C.affichage.afficher(texte, P.reglages.langueSous, cue, texte ? autre : null, chant);
    }
    C.affichage.suivreMots(t - (+P.reglages.decalage || 0));
    if (firefox) P.texteFirefox.poser(C.video, texteFenetre(texte, autre, chant));
    C.boucle = requestAnimationFrame(boucle);
  }

  // Paroles chantées (demande du 4 déc.) : « ♪ » au début de la première ligne et à la fin de la dernière, comme YouTube
  // et Netflix (le texte de la réplique, lui, reste sans notes : traduction, mot allumé)
  const lignesChantees = (lignes) => lignes.map((l, i) => (i === 0 ? '♪ ' : '') + l + (i === lignes.length - 1 ? ' ♪' : ''));
  // Le texte pour la petite fenêtre de Firefox et le plein écran : les lignes affichées (et la traduction au-dessus)
  const texteFenetre = (texte, autre, chant) => {
    if (!texte) return '';
    let lignes = texte === '♪' ? ['♪ ' + (P.reglages.langueSous === 'en' ? 'Music' : 'Musique') + ' ♪'] : STP.couperLignes(texte);
    if (chant && texte !== '♪') { lignes = lignesChantees(lignes); if (autre) autre = '♪ ' + autre + ' ♪'; }
    return (autre ? [autre, ...lignes] : lignes).join('\n');
  };
  const lancerBoucle = () => { if (!C.boucle) C.boucle = requestAnimationFrame(boucle); };

  // Firefox : la petite fenêtre se regarde souvent depuis un autre onglet. La page cachée n'a plus d'images, donc plus
  // de requestAnimationFrame, et la piste que lit la petite fenêtre ne changeait plus : un minuteur prend le relais
  // tant que la page est cachée (un onglet qui joue du son n'est pas ralenti par Firefox).
  if (firefox) setInterval(() => { if (document.hidden && C.boucle) { cancelAnimationFrame(C.boucle); boucle(); } }, 200);

  Object.assign(P, { assurerAffichage, texteA, lignesChantees, lancerBoucle });
})();
