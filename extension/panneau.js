// Panneau de l'extension : un interrupteur, une langue, et le reste se fait seul.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const DEFAUTS = { actif: undefined, langueSous: /^en/i.test(navigator.language || '') ? 'en' : 'fr', langueFilm: 'auto', source: 'auto', moteur: 'gratuit', decalage: 0, taille: 1, style: 'signature', deuxLangues: false, position: 'auto' };
  const NOMS_LANGUES = { fr: 'français', en: 'anglais' };
  const params = new URLSearchParams(location.search);
  let ongletId = null, cible = null, reglages = { ...DEFAUTS }, cle = '', auto = true;
  let montrerCle = false, dispoTraduction = null, lu = false, pageInterdite = false;
  let cleOs = '', montrerCleOs = false;
  // Ce que la recherche sur OpenSubtitles a donné (voir contenu.js, chercherFichier)
  const NOTES_OS = {
    cherche: 'Recherche des sous-titres sur OpenSubtitles…',
    ecarte: 'Ce fichier ne correspondait pas à la vidéo : essai du suivant…',
    rien: 'Aucun sous-titre trouvé sur OpenSubtitles pour cette vidéo.',
    'aucun-bon': 'Aucun fichier d’OpenSubtitles ne se cale sur cette vidéo.',
    quota: 'Limite de téléchargements OpenSubtitles atteinte pour aujourd’hui.',
    cle: 'Clé OpenSubtitles refusée : change-la dans les réglages fins.',
    reseau: 'OpenSubtitles est injoignable pour l’instant.',
  };

  const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const virgule = (n) => String((Math.round(n * 10) / 10).toFixed(1)).replace('.', ',');
  // Les sous-titres tournent-ils sur cette vidéo ? (allumés par la personne, ou partis tout seuls)
  const allume = () => reglages.actif === true || (!!cible && cible.mode !== 'arret' && reglages.actif !== false);

  // Au cadre choisi ; s'il ne répond plus (lecteur retiré par le site), au cadre vivant suivant
  async function envoyer(msg) {
    for (let essai = 0; essai < 2 && cible; essai++) {
      try { return await chrome.tabs.sendMessage(ongletId, msg, { frameId: cible.cadreId }); }
      catch (e) { repondus.delete(cible.cadreId); await lireEtat(); }
    }
    return null;
  }

  // Allumer ou éteindre ici n'est vrai, côté page, qu'une fois le message reçu. D'ici là, un état de la page plus
  // ancien (qui arrive pendant l'enregistrement) ne doit pas effacer ce choix (défaut vu le 24 nov. : interrupteur
  // qui ne s'allume pas, site pas retenu).
  let allumageEnCours = null;   // { actif, jusqua }
  const retenirAllumage = (actif) => { allumageEnCours = { actif, jusqua: Date.now() + 3000 }; };

  async function sauver() {
    if (!cible) return;
    const site = cible.site, choix = { ...reglages, v: 2 };   // pris tout de suite ; v: 2 = choix faits avec cette version (voir contenu.js)
    const d = await chrome.storage.local.get(['sites']);
    const sites = d.sites || {};
    sites[site] = choix;
    await chrome.storage.local.set({
      sites,
      defauts: { langueSous: choix.langueSous, langueFilm: choix.langueFilm, moteur: choix.moteur, taille: choix.taille, style: choix.style, deuxLangues: !!choix.deuxLangues },
    });
  }

  async function changer(partiel, relancer) {
    reglages = { ...reglages, ...partiel };
    rendre();
    await sauver();
    if (allume()) await envoyer({ type: 'appliquer', reglages, relancer: !!relancer });
  }

  const choisirCible = (cadres) => STP.choisirCadre(cadres);   // lib/cible.js, commun avec le texte complet

  function cocher(nom, valeur) {
    const el = document.querySelector(`input[name="${nom}"][value="${valeur}"]`);
    if (el) el.checked = true;
  }

  const NOTES_MOTEUR = {
    gratuit: 'Reconnaissance de Chrome, sans clé. Le texte arrive juste après la voix.',
    precis: 'Whisper par Groq, avec la pré-écoute : le texte arrive avec la voix, bien ponctué.',
  };

  const langueEffective = () => (cible && cible.langueFilm) || (reglages.langueFilm === 'auto' ? 'fr' : reglages.langueFilm);

  async function verifierTraduction() {
    const besoin = reglages.source !== 'fichier' && langueEffective() !== reglages.langueSous && (reglages.moteur === 'gratuit' || !cle);
    if (!besoin) { dispoTraduction = null; return; }
    try {
      dispoTraduction = typeof Translator !== 'undefined'
        ? await Translator.availability({ sourceLanguage: langueEffective(), targetLanguage: reglages.langueSous })
        : 'unavailable';
    } catch (e) { dispoTraduction = 'unavailable'; }
  }

  function rendre() {
    const ligne = $('#ligne-video'), texte = $('#texte-video'), inter = $('#interrupteur');
    ligne.classList.remove('trouvee', 'protegee');
    $('#auto').setAttribute('aria-checked', String(auto));
    $('#deux-langues').setAttribute('aria-checked', String(!!reglages.deuxLangues));
    if (!cible) {
      texte.textContent = pageInterdite ? 'Page fermée aux extensions' : 'Aucune vidéo';
      // Le nom du navigateur où l'on est (vu le 1er déc. : « Chrome ne laisse pas… » s'affichait dans Firefox)
      const nav = /Firefox\//.test(navigator.userAgent) ? 'Firefox' : /Edg\//.test(navigator.userAgent) ? 'Edge' : 'Chrome';
      $('#vide-titre').textContent = pageInterdite ? nav + ' ne laisse pas les extensions agir sur cette page.' : 'Aucune vidéo trouvée sur cette page.';
      $('#vide-texte').textContent = pageInterdite ? 'C’est le cas des pages de ' + nav + ' et de la boutique d’extensions.' : 'Lance la vidéo, puis rouvre ce panneau.';
      $('#vide').hidden = false; $('#reglages').hidden = true; $('#texte-complet').hidden = true;
      inter.disabled = true; inter.setAttribute('aria-checked', 'false');
      return;
    }
    $('#vide').hidden = true; $('#reglages').hidden = false;
    inter.disabled = false;
    inter.setAttribute('aria-checked', String(allume()));
    const v = cible.video;
    ligne.classList.add(v.protege ? 'protegee' : 'trouvee');
    texte.textContent = (v.protege ? 'Vidéo protégée' : 'Vidéo trouvée') + (v.lecture ? ' · en lecture' : ' · en pause') + (cible.cadre ? ' · lecteur intégré' : '');
    $('#texte-complet').hidden = !allume();

    cocher('langueSous', reglages.langueSous);
    cocher('source', reglages.source === 'fichier' ? 'fichier' : 'ia');
    cocher('langueFilm', reglages.langueFilm === 'fr' || reglages.langueFilm === 'en' ? reglages.langueFilm : 'auto');
    cocher('moteur', reglages.moteur);
    cocher('taille', String(reglages.taille));
    cocher('position', ['haut', 'bas'].includes(reglages.position) ? reglages.position : 'auto');
    $('#note-place').hidden = !(cible.incruste && !['haut', 'bas'].includes(reglages.position));
    cocher('style', ['boite', 'contour'].includes(reglages.style) ? reglages.style : 'signature');
    const fichier = reglages.source === 'fichier';
    $('#bloc-ia').hidden = fichier;
    $('#bloc-fichier').hidden = !fichier;
    const RECALAGE = { ecoute: ' · calage sur la voix…', cale: ' · calé sur la voix', manuel: ' · recalé à la main' };
    $('#nom-fichier').textContent = cible.fichier
      ? (cible.fichier.souvenir ? 'Retrouvé (déjà vu) : ' : 'Fichier chargé : ') + cible.fichier.nom + ' (' + cible.fichier.repliques + ' répliques)' + (RECALAGE[cible.fichier.recalage] || '')
      : 'Ou dépose-le directement sur la vidéo.';
    // Sans reconnaissance vocale (Firefox) : pas de choix de moteur, l'IA écoute avec la clé Groq
    const sansEcoute = cible.ecouteGratuite === false;
    $('#choix-moteur').hidden = sansEcoute;
    // Firefox 162 : sa reconnaissance existe, il lui manque les langues (à télécharger d'un clic, ici)
    const langues = cible.languesFirefox, manquantes = langues ? Object.keys(langues).filter((l) => langues[l] === 'downloadable' || langues[l] === 'downloading') : [];
    $('#bloc-langues-ff').hidden = fichier || !manquantes.length;
    $('#note-moteur').textContent = sansEcoute
      ? (manquantes.length
        ? 'Firefox écoute gratuitement une fois ses langues téléchargées. Un fichier .srt marche aussi.'
        : 'Ce navigateur n’a pas encore de reconnaissance vocale : l’IA écoute avec ta clé Groq gratuite. Un fichier .srt marche aussi.')
      : NOTES_MOTEUR[reglages.moteur] || '';
    const nom = NOMS_LANGUES[langueEffective()] || langueEffective();
    $('#langue-film').textContent = 'Le film parle ' + nom + (cible.langueAuto !== false && reglages.langueFilm === 'auto' ? ', reconnu tout seul.' : '.');
    // Un choix à la fois (vu le 27 nov. dans Firefox : deux cartes, panneau trop haut et coupé) : quand les langues de
    // Firefox sont à télécharger, la clé Groq attend derrière « Plutôt ma clé Groq »
    $('#bloc-cle').hidden = fichier || !(montrerCle || ((reglages.moteur === 'precis' || sansEcoute) && !cle && !manquantes.length));
    $('#plutot-cle').hidden = !!cle || montrerCle;
    // OpenSubtitles : le fichier trouvé tout seul, ou ce que la recherche a donné
    const trouve = cible.fichier && cible.fichier.trouve, rech = cible.recherche;
    const noteOs = cible.fichier && cible.fichier.souvenir ? 'Retrouvé (déjà vu) : ' + cible.fichier.nom + (RECALAGE[cible.fichier.recalage] || '')
      : trouve ? 'Trouvé sur OpenSubtitles : ' + cible.fichier.nom + (RECALAGE[cible.fichier.recalage] || '')
      : rech && rech.etat !== 'trouve' ? (NOTES_OS[rech.etat] || 'OpenSubtitles ne répond pas (' + rech.etat + ').') : '';
    $('#note-os').hidden = fichier || !noteOs;
    $('#note-os').textContent = noteOs;
    $('#oublier-film').hidden = !(cible.fichier && cible.fichier.memorise);
    $('#note-deux').hidden = !(reglages.deuxLangues && cible.mode === 'gratuit');
    $('#bloc-os').hidden = !!cleOs && !montrerCleOs;
    $('#changer-cle-os').hidden = !cleOs || montrerCleOs;
    $('#bloc-traduction').hidden = !(dispoTraduction === 'downloadable' || dispoTraduction === 'downloading' || $('#etat-traduction').textContent);
    const dec = +reglages.decalage || 0;
    $('#decalage').textContent = (dec > 0.04 ? '+' : dec < -0.04 ? '−' : '') + virgule(Math.abs(dec)) + ' s';

    const statut = $('#statut');
    // En mode fichier, le nom du fichier est déjà affiché juste au-dessus : pas de doublon
    const redondant = cible.mode === 'fichier' && cible.ton === 'ok';
    const eteint = reglages.actif === false;
    const message = eteint
      ? 'Éteint pour ce site. Allume l’interrupteur : il repartira tout seul à chaque vidéo de ce site.'
      : (allume() && !redondant ? cible.message : '');
    statut.hidden = !message;
    statut.textContent = message || '';
    statut.className = 'statut ' + (eteint ? 'info' : (cible.ton || 'info'));
  }

  // Un cadre n'est cru qu'une fois qu'il a répondu : le site a pu retirer le lecteur (autre épisode, autre lecteur)
  // sans qu'on le sache. Défaut vu le 30 nov. : le panneau montrait le lecteur d'avant (« en lecture »), et ses
  // choix comme « Copier le diagnostic » partaient vers un cadre qui n'existait plus (« Aucune vidéo… »).
  const repondus = new Set();
  async function repond(c) {
    if (repondus.has(c.cadreId)) return true;
    try { await chrome.tabs.sendMessage(ongletId, { type: 'etat?' }, { frameId: c.cadreId }); repondus.add(c.cadreId); return true; }
    catch (e) { return false; }
  }
  // Une lecture à la fois : oublier un cadre réécrit l'état, ce qui relance une lecture
  let lectures = Promise.resolve();
  function lireEtat() { lectures = lectures.then(lireEtatMaintenant, lireEtatMaintenant); return lectures; }
  async function lireEtatMaintenant() {
    const k = 'onglet-' + ongletId;
    const cadres = (await chrome.storage.session.get(k))[k] || {};
    const avant = cible && cible.cadreId;
    let choix = choisirCible(cadres);
    while (choix && !(await repond(choix))) {
      await chrome.runtime.sendMessage({ type: 'oublier-cadre', onglet: ongletId, cadre: choix.cadreId }).catch(() => {});
      delete cadres[choix.cadreId];
      choix = choisirCible(cadres);
    }
    cible = choix;
    if (cible && (avant !== cible.cadreId || !lu)) { reglages = { ...DEFAUTS, ...cible.reglages }; lu = true; await verifierTraduction(); }
    else if (cible) {
      // La page a pu changer l'allumage elle-même (fichier déposé sur la vidéo) : on suit, sauf si elle n'a pas encore reçu notre choix
      const page = cible.reglages.actif;
      if (allumageEnCours && (page === allumageEnCours.actif || Date.now() > allumageEnCours.jusqua)) allumageEnCours = null;
      if (!allumageEnCours) reglages = { ...reglages, actif: page };
      // Le décalage, c'est la page qui le tient (elle a pu se recaler toute seule sur la voix)
      reglages = { ...reglages, decalage: +cible.reglages.decalage || 0 };
    }
    rendre();
  }

  // Les scripts de l'extension répondent-ils dans cet onglet ? (aucun script = la promesse est rejetée)
  async function sonder() {
    try { await chrome.tabs.sendMessage(ongletId, { type: 'etat?' }); return true; } catch (e) { return false; }
  }
  // Les y mettre, dans tous les cadres, avec les mêmes fichiers que le manifeste
  async function brancher() {
    try {
      for (const cs of chrome.runtime.getManifest().content_scripts || []) {
        await chrome.scripting.executeScript({ target: { tabId: ongletId, allFrames: true }, files: cs.js, world: cs.world === 'MAIN' ? 'MAIN' : 'ISOLATED' });
      }
      return true;
    } catch (e) { return false; }
  }

  async function init() {
    ongletId = params.has('onglet') ? +params.get('onglet') : ((await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0] || {}).id;
    const d = await chrome.storage.local.get(['cleGroq', 'auto', 'cleOpenSubtitles']);
    cle = String(d.cleGroq || '').trim();
    cleOs = String(d.cleOpenSubtitles || '').trim();
    auto = d.auto !== false;
    chrome.storage.onChanged.addListener((ch, zone) => {
      if (zone === 'session' && ch['onglet-' + ongletId]) lireEtat();
      if (zone === 'local' && ch.cleGroq) { cle = String(ch.cleGroq.newValue || '').trim(); rendre(); }
      if (zone === 'local' && ch.cleOpenSubtitles) { cleOs = String(ch.cleOpenSubtitles.newValue || '').trim(); rendre(); }
    });
    if (!(await sonder())) {
      // Onglet ouvert avant l'installation ou la mise à jour de l'extension : Chrome n'y a pas mis nos scripts.
      if (await brancher()) { await attendre(250); await sonder(); }
      else pageInterdite = true;
    }
    await attendre(150);
    await lireEtat();
    if (!cible) { await attendre(700); await lireEtat(); }
  }

  // ---------- Actions ----------
  // Le texte complet (2 déc.) : dans le panneau latéral du navigateur, qui reste ouvert à côté de la vidéo. Chrome et
  // Firefox ne l'ouvrent que pendant le clic : rien d'attendu avant (la fenêtre est lue à l'ouverture du panneau).
  let fenetreId = null;
  try { chrome.windows.getCurrent().then((w) => { fenetreId = w.id; }, () => {}); } catch (e) { /* rien */ }
  const texteDansUnOnglet = () => chrome.tabs.create({ url: chrome.runtime.getURL('texte.html?onglet=' + ongletId) }).then(() => window.close(), () => {});
  $('#texte-complet').addEventListener('click', () => {
    try {
      if (typeof browser !== 'undefined' && browser.sidebarAction && browser.sidebarAction.open) { browser.sidebarAction.open().then(() => window.close(), texteDansUnOnglet); return; }
      if (chrome.sidePanel && chrome.sidePanel.open && fenetreId !== null) { chrome.sidePanel.open({ windowId: fenetreId }).then(() => window.close(), texteDansUnOnglet); return; }
    } catch (e) { /* panneau latéral indisponible */ }
    texteDansUnOnglet();
  });

  $('#interrupteur').addEventListener('click', async () => {
    if (!cible) return;
    if (allume()) {
      reglages = { ...reglages, actif: false };   // éteint par la personne : il ne repartira plus tout seul sur ce site
      retenirAllumage(false);
      rendre();
      await sauver();
      await envoyer({ type: 'arreter' });
    } else {
      retenirAllumage(true);
      await changer({ actif: true });
    }
  });

  for (const nom of ['langueSous', 'source', 'langueFilm', 'moteur', 'style']) {
    document.querySelectorAll(`input[name="${nom}"]`).forEach((el) => el.addEventListener('change', async () => {
      await changer({ [nom]: el.value });
      await verifierTraduction();
      rendre();
    }));
  }
  document.querySelectorAll('input[name="taille"]').forEach((el) => el.addEventListener('change', () => changer({ taille: +el.value })));
  // Place : Auto (en haut quand la vidéo a déjà ses sous-titres dans l'image), en bas, en haut ; retenu pour ce site
  document.querySelectorAll('input[name="position"]').forEach((el) => el.addEventListener('change', () => changer({ position: el.value, positionChoisie: true })));

  // Deux langues à la fois : l'autre langue au-dessus de la réplique (pour qui apprend)
  $('#deux-langues').addEventListener('click', () => changer({ deuxLangues: !reglages.deuxLangues }));

  $('#auto').addEventListener('click', async () => {
    auto = !auto;
    rendre();
    await chrome.storage.local.set({ auto });
  });

  // Plus tôt / plus tard : on envoie le pas, la page répond le nouveau décalage (le sien peut venir du recalage)
  document.querySelectorAll('.nudge button').forEach((b) => b.addEventListener('click', async () => {
    const r = await envoyer({ type: 'decalage', pas: +b.dataset.pas });
    if (r && r.reglages) { reglages = { ...reglages, decalage: +r.reglages.decalage || 0 }; rendre(); await sauver(); }
  }));

  // Les raccourcis clavier, tels que Chrome les a enregistrés (la personne peut les changer)
  async function afficherRaccourcis() {
    try {
      const ORDRE = ['basculer', 'rejouer', 'plus-tot', 'plus-tard'];
      const liste = (await chrome.commands.getAll()).filter((c) => ORDRE.includes(c.name)).sort((x, y) => ORDRE.indexOf(x.name) - ORDRE.indexOf(y.name));
      $('#liste-raccourcis').replaceChildren(...liste.map((c) => {
        const li = document.createElement('li'), kbd = document.createElement('kbd'), d = document.createElement('span');
        // Chrome écrit les flèches « Left arrow », « Right Arrow » : on garde ← et →
        kbd.textContent = c.shortcut ? c.shortcut.replace(/\s*arrow\b/gi, '').replace(/Shift/g, 'Maj').replace(/Left|Gauche/g, '←').replace(/Right|Droite/g, '→') : 'aucun';
        d.textContent = c.description;
        li.append(kbd, d);
        return li;
      }));
      $('#raccourcis').hidden = !liste.length;
    } catch (e) { /* pas de raccourcis dans ce navigateur */ }
  }
  // Chrome : sa page des raccourcis ; Firefox : la sienne (Modules complémentaires, Gérer les raccourcis)
  $('#changer-raccourcis').addEventListener('click', () => {
    if (chrome.commands && chrome.commands.openShortcutSettings) chrome.commands.openShortcutSettings();
    else chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });
  afficherRaccourcis();

  $('#choix-fichier').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (!/\.(srt|vtt)$/i.test(f.name)) { $('#nom-fichier').textContent = 'Format non pris en charge : choisis un fichier .srt ou .vtt.'; return; }
    const texte = await f.text();
    reglages = { ...reglages, actif: true, decalage: 0, source: 'fichier' };
    retenirAllumage(true);
    await sauver();
    await envoyer({ type: 'fichier', nom: f.name, texte });
    await attendre(100);
    await lireEtat();
  });

  $('#enregistrer-cle').addEventListener('click', async () => {
    const valeur = $('#cle').value.trim(), etatCle = $('#etat-cle');
    if (!valeur) { etatCle.textContent = 'Colle ta clé (elle commence par gsk_).'; return; }
    etatCle.textContent = 'Vérification…';
    const r = await chrome.runtime.sendMessage({ type: 'tester-cle', cle: valeur });
    if (!r || !r.ok) { etatCle.textContent = (r && r.erreur) || 'Clé refusée.'; return; }
    await chrome.storage.local.set({ cleGroq: valeur });
    // Avec la clé, le mode précis s'allume tout seul, partout (demande du 30 nov.) ; « Gratuit » reste à un clic
    await chrome.runtime.sendMessage({ type: 'precis-partout' }).catch(() => null);
    reglages = { ...reglages, moteur: 'precis' };
    cle = valeur; montrerCle = false; $('#cle').value = '';
    etatCle.textContent = '';
    rendre();
    if (allume()) await envoyer({ type: 'appliquer', reglages, relancer: true });
  });
  $('#enregistrer-cle-os').addEventListener('click', async () => {
    const valeur = $('#cle-os').value.trim(), etatCle = $('#etat-cle-os');
    if (!valeur) { etatCle.textContent = 'Colle ta clé d’API OpenSubtitles.'; return; }
    etatCle.textContent = 'Vérification…';
    const r = await chrome.runtime.sendMessage({ type: 'tester-cle-os', cle: valeur });
    if (!r || !r.ok) { etatCle.textContent = (r && r.erreur) || 'Clé refusée.'; return; }
    await chrome.storage.local.set({ cleOpenSubtitles: valeur });
    cleOs = valeur; montrerCleOs = false; $('#cle-os').value = '';
    etatCle.textContent = 'Clé enregistrée : les sous-titres des films et épisodes seront cherchés tout seuls.';
    rendre();
    if (allume()) await envoyer({ type: 'appliquer', reglages, relancer: true });
  });
  // Firefox 162 : télécharger les langues de sa reconnaissance vocale (un clic de la personne est obligatoire)
  $('#telecharger-langues').addEventListener('click', async () => {
    const etatL = $('#etat-langues'), SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || typeof SR.install !== 'function') { etatL.textContent = 'Ce Firefox ne permet pas de télécharger sa reconnaissance vocale.'; return; }
    const langues = (cible && cible.languesFirefox) || {};
    const manquantes = Object.keys(langues).filter((l) => langues[l] !== 'available');
    $('#telecharger-langues').disabled = true;
    etatL.textContent = 'Téléchargement… garde ce panneau ouvert (quelques minutes).';
    try {
      const ok = await SR.install({ langs: manquantes, processLocally: true });
      if (!ok) { etatL.textContent = 'Firefox n’a pas pu télécharger les langues. Réessaie plus tard.'; return; }
      // La page revérifie : c'est elle qui dira si l'écoute gratuite marche maintenant
      // 10 s au plus : une page qui ne répond pas ne laisse plus le panneau sur « Téléchargement… » (vu le 7 déc.)
      const r = await Promise.race([envoyer({ type: 'reverifier-ecoute' }), attendre(10_000).then(() => null)]);
      etatL.textContent = r && r.ecouteGratuite
        ? 'Langues prêtes : Firefox écoute maintenant gratuitement, sur ton ordinateur.'
        : 'Téléchargé, mais Firefox ne l’annonce pas encore : rouvre ce panneau dans un moment.';
      await lireEtat();
      if (r && r.ecouteGratuite && allume()) await envoyer({ type: 'appliquer', reglages, relancer: true });
    } catch (e) {
      etatL.textContent = 'Échec du téléchargement : ' + (e && e.message ? e.message : e);
    } finally { $('#telecharger-langues').disabled = false; }
  });
  // « Oublier ce film » : ses sous-titres et son décalage ne sont plus gardés
  $('#oublier-film').addEventListener('click', async () => {
    await envoyer({ type: 'oublier-film' });
    await attendre(100);
    await lireEtat();
  });
  // Diagnostic à coller dans une conversation : ce qui permet de réparer un échec sur un vrai site, sans rien de ce
  // qu'on regarde (ni texte, ni nom de fichier, ni adresse ou titre de la page ; voir diagnostic() dans contenu.js)
  // Avec la clé Groq : un essai réel de Groq (phrase fixe), qui dit si ses modèles répondent encore
  $('#copier-diagnostic').addEventListener('click', async () => {
    const etatD = $('#etat-diagnostic');
    etatD.textContent = 'Préparation du diagnostic' + (cle ? ' (essai de Groq)…' : '…');
    const [d, groq] = await Promise.all([
      envoyer({ type: 'diagnostic' }),
      cle ? chrome.runtime.sendMessage({ type: 'verifier-groq' }).catch(() => null) : Promise.resolve(null),
    ]);
    const nav = /Firefox\/(\d+)/.exec(navigator.userAgent) || /Edg\/(\d+)/.exec(navigator.userAgent) || /Chrome\/(\d+)/.exec(navigator.userAgent);
    const base = d || { replique: chrome.runtime.getManifest().version, navigateur: nav ? nav[0].replace('/', ' ') : 'inconnu', video: null };
    const texte = JSON.stringify({ ...base, groq, panneau: { pageInterdite, cle: !!cle, cleOs: !!cleOs } }, null, 1);
    try {
      await navigator.clipboard.writeText(texte);
      etatD.textContent = d ? 'Diagnostic copié (sans texte ni adresse de la page) : colle-le dans ta conversation.'
        : 'Aucune vidéo trouvée sur cette page : diagnostic copié quand même (Réplique et Groq), colle-le dans ta conversation.';
    } catch (e) { etatD.textContent = 'Copie impossible ici : ' + ((e && e.message) || e); }
  });
  $('#changer-cle-os').addEventListener('click', () => { montrerCleOs = true; rendre(); $('#cle-os').focus(); });
  $('#plutot-cle').addEventListener('click', () => { montrerCle = true; rendre(); $('#cle').focus(); });
  $('#changer-cle').addEventListener('click', () => { montrerCle = true; if (reglages.source === 'fichier') reglages.source = 'ia'; rendre(); $('#cle').focus(); });

  $('#preparer-traduction').addEventListener('click', async () => {
    const etatT = $('#etat-traduction');
    if (typeof Translator === 'undefined') { etatT.textContent = 'La traduction intégrée n’existe pas dans ce navigateur.'; return; }
    etatT.textContent = 'Téléchargement…';
    try {
      const t = await Translator.create({
        sourceLanguage: langueEffective(), targetLanguage: reglages.langueSous,
        monitor(m) { m.addEventListener('downloadprogress', (e) => { etatT.textContent = 'Téléchargement : ' + Math.round(e.loaded * 100) + ' %'; }); },
      });
      if (t && t.destroy) t.destroy();
      etatT.textContent = 'Traduction prête.';
      dispoTraduction = 'available';
      if (allume()) await envoyer({ type: 'appliquer', reglages, relancer: true });
    } catch (e) { etatT.textContent = 'Échec du téléchargement : ' + (e && e.message ? e.message : e); }
  });

  // Une nouvelle version existe (lue sur GitHub une fois par jour au plus, par le service de fond) : une ligne, qui mène
  // à la page de la version (le paquet pour Chrome, le .xpi pour Firefox)
  function annoncer(texte, action, faire) {
    $('#texte-version').textContent = texte;
    $('#nouvelle-version .aller').textContent = action;
    const b = $('#nouvelle-version');
    b.onclick = faire;
    b.hidden = false;
  }
  const plusRecente = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  // Les fichiers sont déjà ceux d'une version plus récente (script « Mettre à jour Réplique » dans Chrome et Edge),
  // mais l'extension tourne encore sur l'ancienne : un clic la relance (plus besoin d'aller dans chrome://extensions)
  async function fichiersPrets() {
    try {
      const disque = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
      if (plusRecente(disque.version, chrome.runtime.getManifest().version)) { annoncer('Réplique ' + disque.version + ' est prête', 'Relancer', () => chrome.runtime.reload()); return true; }
    } catch (e) { /* rien */ }
    return false;
  }
  async function verifierVersion() {
    if (await fichiersPrets()) return;
    const r = await chrome.runtime.sendMessage({ type: 'version?' }).catch(() => null);
    // Firefox l'a déjà téléchargée et attend qu'aucune vidéo ne joue : un clic la pose tout de suite
    if (r && r.prete) { annoncer('Réplique ' + (r.prete === '?' ? '' : r.prete + ' ') + 'est prête', 'Relancer', () => chrome.runtime.reload()); return; }
    if (!r || !r.version || !r.adresse) return;
    const page = () => chrome.tabs.create({ url: r.adresse });
    if ((chrome.runtime.getManifest().browser_specific_settings || {}).gecko) { annoncer('Réplique ' + r.version + ' est disponible', 'Mettre à jour', page); return; }
    // Chrome et Edge (vu le 8 déc. : ce bouton ouvrait seulement GitHub, et rien ne se passait) : une extension chargée
    // depuis un dossier ne se met jamais à jour seule. Le clic dit quoi faire ; la page de la version reste à un second
    // clic. Panneau ouvert, il regarde les fichiers toutes les 2 s : dès que le raccourci a fini, « Relancer » paraît.
    annoncer('Réplique ' + r.version + ' est disponible', 'Mettre à jour', () => annoncer('Double-clique « Mettre à jour Réplique » sur ton bureau', 'GitHub', page));
    const veille = setInterval(async () => { if (await fichiersPrets()) clearInterval(veille); }, 2000);
  }

  init();
  verifierVersion();
})();
