// Module « nouveautes » : « Signaler un problème ». Un tiroir, trois types, une capture floutée, ce qui part montré en clair,
// un numéro à garder. Hors ligne : le message attend sur l'appareil (sans sa capture) et part tout seul au retour du réseau.

                                                                                                                         
                                              
                                            
import { ajouterALaFile, purgerFile } from './logique.js';
import { lireNavigateur, masquer, windowsSelonVersion } from './contexte.js';
import { attendre, dialogue, el, icone } from './dom.js';

                                
              
                  
                            
                      
                   
                     
                         
 

                                                                                                             

                   
              
                           
 

                                      
                   
                                                       
                                                                                  
    
  

// Ce qui reste écrit si l'on ferme sans envoyer (le temps de la page), avec la clé de l'envoi : un nouvel essai du même
// message garde la même clé, et le serveur rend le même numéro au lieu d'ouvrir un deuxième ticket.
let brouillon                                                             = null;
let vidage                       = null;

export async function lireContexte(ctx            , o                                                      )                         {
  const nav = navigator                     ;
  const lu = lireNavigateur(navigator.userAgent, nav.userAgentData?.brands ?? []);
  let systeme = lu.systeme;
  if (systeme === 'Windows' && nav.userAgentData?.getHighEntropyValues) {
    try {
      systeme = windowsSelonVersion((await nav.userAgentData.getHighEntropyValues(['platformVersion'])).platformVersion);
    } catch {
      /* reste « Windows » */
    }
  }
  return {
    version: o.version,
    ecran: masquer(o.route(), 120),
    navigateur: lu.navigateur,
    systeme,
    taille: `${innerWidth} × ${innerHeight}`,
    theme: ctx.theme(),
    langue: navigator.language || 'fr-CA',
    erreurs: o.journal.lire().map((e) => e.message).slice(-20),
  };
}

/** 15 secondes au plus ; `arret` coupe l'envoi (le tiroir fermé quand même pendant l'envoi). */
export async function envoyer(url        , corps         , jeton               , arret              )                   {
  const c = new AbortController();
  const minuterie = setTimeout(() => c.abort(), 15000);
  const relayer = () => c.abort();
  if (arret?.aborted) c.abort();
  else arret?.addEventListener('abort', relayer, { once: true });
  try {
    let r          ;
    try {
      r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) },
        body: JSON.stringify(corps),
        credentials: 'omit',
        signal: c.signal,
      });
    } catch {
      return { ok: false, reseau: true, statut: 0, erreur: '' };
    }
    let json                                         = {};
    try {
      json = await r.json();
    } catch {
      /* réponse vide */
    }
    if (r.ok && typeof json.numero === 'string' && /^[A-Z]{2,4}-\d+$/.test(json.numero)) return { ok: true, numero: json.numero };
    return { ok: false, reseau: false, statut: r.status, erreur: typeof json.erreur === 'string' ? json.erreur.slice(0, 200) : '' };
  } finally {
    clearTimeout(minuterie);
    arret?.removeEventListener('abort', relayer);
  }
}

function noterTicket(s          , numero        ) {
  const liste = s.lire             ('tickets', []);
  if (liste.some((x) => x.numero === numero)) return;
  liste.push({ numero, date: new Date().toISOString().slice(0, 10) });
  s.ecrire('tickets', liste.slice(-50));
}

/** Envoie les messages en attente, du plus ancien au plus récent, sans jeton (l'appareil peut avoir changé de main). */
export function viderFile(url        , s          )                {
  vidage ??= (async () => {
    let file = purgerFile(s.lire             ('file', []));
    s.ecrire('file', file);
    while (file[0]) {
      const r = await envoyer(url, file[0].corps, null);
      if (r.ok) noterTicket(s, r.numero);
      else if (r.reseau || r.statut === 429 || r.statut >= 500) break;
      file = file.slice(1);
      s.ecrire('file', file);
    }
  })().finally(() => {
    vidage = null;
  });
  return vidage;
}

/** Réduit une image (1600 px de large au plus) et la met en WebP (JPEG là où WebP ne s'écrit pas), 600 Ko au plus. */
async function versImage(source                   , largeur        , hauteur        , max = 600_000)                          {
  if (!largeur || !hauteur) return null;
  let echelle = Math.min(1, 1600 / largeur);
  for (let essai = 0; essai < 4; essai++) {
    const toile = document.createElement('canvas');
    toile.width = Math.max(1, Math.round(largeur * echelle));
    toile.height = Math.max(1, Math.round(hauteur * echelle));
    const g = toile.getContext('2d');
    if (!g) return null;
    g.drawImage(source, 0, 0, toile.width, toile.height);
    for (const type of ['image/webp', 'image/jpeg']) {
      for (const q of [0.85, 0.7, 0.55]) {
        const url = toile.toDataURL(type, q);
        if (!url.startsWith(`data:${type}`)) break;
        if (url.length * 0.75 <= max) return { url, toile };
      }
    }
    echelle *= 0.7;
  }
  return null;
}

/** Capture de l'onglet (ordinateur) : le tiroir caché, les zones [data-prive] floutées, une seule image, puis on arrête tout.
 *  L'écran entier est refusé (« ecran ») : il peut montrer d'autres fenêtres, que le flou de l'app ne couvre pas. */
async function capturerOnglet()                                    {
  const html = document.documentElement;
  html.classList.add('nv-capture-en-cours');
  let flux                     = null;
  try {
    flux = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser' },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
      monitorTypeSurfaces: 'exclude',
    }                             );
    if (flux.getVideoTracks()[0]?.getSettings().displaySurface === 'monitor') return 'ecran';
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = flux;
    await video.play();
    await attendre(400);
    return await versImage(video, video.videoWidth, video.videoHeight);
  } catch {
    return null;
  } finally {
    flux?.getTracks().forEach((p) => p.stop());
    html.classList.remove('nv-capture-en-cours');
  }
}

async function lireFichier(f      )                          {
  try {
    const image = await createImageBitmap(f);
    return await versImage(image, image.width, image.height);
  } catch {
    return null;
  }
}

const nouvelleCle = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function ouvrirSignaler(ctx            , o               )                     {
  const t = ctx.t;
  const d = dialogue('nv-tiroir', 'nv-s-titre');
  const peutCapturer = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  let type              = brouillon?.type ?? 'probleme';
  let capture                 = null;
  let jeton                = null;
  let contexte                       = null;
  let envoye = false;
  // Une clé par message, gardée d'un essai à l'autre (et dans le brouillon) : jamais deux tickets pour un même message.
  const cle = brouillon?.cle ?? nouvelleCle();
  // Pendant l'envoi, le tiroir ne se ferme pas (croix et « Annuler » grisées, Échap sans effet). S'il se ferme quand même
  // (l'app, ou Échap répété), l'envoi est coupé : rien ne part dans la file et le message reste en brouillon avec sa clé.
  let envoiEnCours                         = null;
  let captureEnCours = false;

  // --- Les champs ---
  const zone = el('textarea', { attrs: { id: 'nv-s-msg', maxlength: 4000, rows: 4 } });
  zone.value = brouillon?.message ?? '';
  const etiquette = el('label', { attrs: { for: 'nv-s-msg' } });
  const segs = (['probleme', 'idee', 'question']                 ).map((k) =>
    el('button', { attrs: { type: 'button', 'aria-pressed': 'false', 'data-type': k }, on: { click: () => choisirType(k) } },
      icone(k === 'probleme' ? 'bogue' : k === 'idee' ? 'idee' : 'question'), t.types[k]));
  const bloquant = el('input', { attrs: { type: 'checkbox', id: 'nv-s-bloquant' } });
  const ligneBloquant = el('label', { classe: 'nv-coche', attrs: { for: 'nv-s-bloquant' } }, bloquant, el('span', { texte: t.bloquant }));
  const courriel = o.signaler.courriel ? el('input', { attrs: { type: 'email', id: 'nv-s-courriel', autocomplete: 'email', maxlength: 200, inputmode: 'email' } }) : null;
  const piege = el('input', { classe: 'nv-piege', attrs: { type: 'text', name: 'site-web', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' } });
  const erreur = el('p', { classe: 'nv-erreur', attrs: { role: 'alert', hidden: true } });

  // --- La capture ---
  const interrupteur = el('button', { classe: 'nv-interrupteur', attrs: { type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-label': t.capture }, on: { click: () => void basculerCapture() } });
  const fichier = el('input', { classe: 'nv-sr', attrs: { type: 'file', accept: 'image/*', tabindex: '-1', 'aria-hidden': 'true' } });
  fichier.addEventListener('change', async () => {
    const f = fichier.files?.[0];
    fichier.value = '';
    if (!f) return;
    const c = await lireFichier(f);
    montrerCapture(c);
    if (!c) montrerErreur(t.imageIllisible);
  });
  // Sans capture d'onglet (téléphone, Safari) : « Joindre une image » et un bouton « Choisir ».
  // Avec : l'interrupteur, et « Joindre une image » en secours si le partage est refusé.
  const boutonImage = el('button', { classe: 'nv-btn nv-btn-2 nv-btn-petit', attrs: { type: 'button' }, on: { click: () => fichier.click() } }, icone('image'), peutCapturer ? t.captureImage : t.captureChoisir);
  const secours = peutCapturer ? el('div', { classe: 'nv-secours', attrs: { hidden: true } }, boutonImage) : null;
  const apercu = el('div', { classe: 'nv-miniature', attrs: { hidden: true } });
  const noteFlou = el('p', { classe: 'nv-note-flou', attrs: { hidden: true } }, icone('oeil'), el('span', { texte: o.signaler.noteFlou ?? t.noteFlou }));
  const blocCapture = el('section', { classe: 'nv-bloc' },
    el('div', { classe: 'nv-bloc-tete' }, icone(peutCapturer ? 'appareil' : 'image'), el('span', { texte: peutCapturer ? t.capture : t.captureImage }), el('span', { classe: 'nv-droite' }, peutCapturer ? interrupteur : boutonImage, fichier)),
    secours, apercu, noteFlou);

  // --- Ce qui part ---
  const listeContexte = el('ul', { classe: 'nv-contexte' });
  const compteContexte = el('span', {});
  const blocContexte = el('details', { classe: 'nv-bloc' },
    el('summary', { classe: 'nv-bloc-tete' }, icone('bouclier'), el('span', { texte: t.contexteTitre }), el('span', { classe: 'nv-droite' }, compteContexte, icone('droite', 'nv-chevron'))),
    listeContexte);
  const note = el('span', { classe: 'nv-note', texte: t.noteSansNom });
  const boutonEnvoyer = el('button', { classe: 'nv-btn nv-btn-1', attrs: { type: 'button' }, on: { click: () => void envoyerMessage() } }, icone('envoyer'), el('span', { texte: t.envoyer }));

  const tete = () =>
    el('header', { classe: 'nv-tete' },
      el('h2', { attrs: { id: 'nv-s-titre' }, texte: t.signaler }),
      el('div', { classe: 'nv-droite' }, el('button', { classe: 'nv-icone', attrs: { type: 'button', 'aria-label': t.fermer, 'data-nv-fermer': '' }, on: { click: fermerSiLibre } }, icone('x'))));

  d.append(
    el('div', { classe: 'nv-poignee', attrs: { 'aria-hidden': 'true' } }),
    tete(),
    el('div', { classe: 'nv-tiroir-corps' },
      el('div', { classe: 'nv-seg', attrs: { role: 'group', 'aria-label': t.typeEtiquette } }, ...segs),
      el('div', { classe: 'nv-champ' }, etiquette,
        el('div', { classe: 'nv-zone' }, zone,
          o.signaler.dicter ? el('button', { classe: 'nv-micro', attrs: { type: 'button', 'aria-label': t.dicter }, on: { click: () => o.signaler.dicter?.(zone) } }, icone('micro')) : null)),
      ligneBloquant,
      courriel ? el('div', { classe: 'nv-champ' }, el('label', { attrs: { for: 'nv-s-courriel' }, texte: t.courriel }), courriel, el('small', { texte: t.courrielAide })) : null,
      blocCapture,
      blocContexte,
      erreur,
      piege),
    el('footer', { classe: 'nv-tiroir-pied' }, note,
      el('button', { classe: 'nv-btn nv-btn-2', attrs: { type: 'button', 'data-nv-fermer': '' }, on: { click: fermerSiLibre } }, t.annuler),
      boutonEnvoyer));

  function choisirType(k             ) {
    type = k;
    for (const b of segs) b.setAttribute('aria-pressed', String(b.dataset.type === k));
    etiquette.textContent = t.questions[k];
    ligneBloquant.hidden = k !== 'probleme';
  }

  function montrerErreur(texte        ) {
    erreur.replaceChildren(icone('alerte'), el('span', { texte }));
    erreur.hidden = !texte;
  }

  /** onglet : la capture vient de l'écran (zones privées floutées) ; sinon c'est une image choisie, montrée telle quelle. */
  function montrerCapture(c                , refus = false, onglet = false) {
    capture = c;
    interrupteur.setAttribute('aria-checked', String(!!c));
    apercu.hidden = !c;
    noteFlou.hidden = !(c && onglet);
    if (secours) secours.hidden = !refus;
    apercu.replaceChildren();
    if (c) {
      const toile = document.createElement('canvas');
      toile.width = 400;
      toile.height = Math.round((400 * c.toile.height) / c.toile.width);
      toile.getContext('2d')?.drawImage(c.toile, 0, 0, toile.width, toile.height);
      toile.setAttribute('role', 'img');
      toile.setAttribute('aria-label', onglet ? t.capture : t.captureImage);
      apercu.append(toile,
        el('div', { classe: 'nv-mini-actions' },
          onglet ? el('button', { classe: 'nv-btn nv-btn-2 nv-btn-petit', attrs: { type: 'button' }, on: { click: () => void basculerCapture(true) } }, t.captureRefaire) : null,
          el('button', { classe: 'nv-btn nv-btn-2 nv-btn-petit', attrs: { type: 'button' }, on: { click: () => montrerCapture(null) } }, t.captureRetirer)));
    }
    montrerErreur(refus ? t.captureRefusee : '');
    remplirContexte();
  }

  async function basculerCapture(refaire = false) {
    if (captureEnCours) return; // un deuxième clic pendant que le navigateur demande quoi partager
    if (capture && !refaire) return montrerCapture(null);
    captureEnCours = true;
    try {
      const c = await capturerOnglet();
      if (c === 'ecran') {
        montrerCapture(null, true, true);
        montrerErreur(t.captureEcran);
      } else {
        montrerCapture(c, !c, true);
      }
    } finally {
      captureEnCours = false;
    }
  }

  function fermerSiLibre() {
    if (!envoiEnCours) d.close();
  }

  function occupe(oui         ) {
    boutonEnvoyer.disabled = oui;
    if (oui) boutonEnvoyer.setAttribute('aria-busy', 'true');
    else boutonEnvoyer.removeAttribute('aria-busy');
    (boutonEnvoyer.lastChild               ).textContent = oui ? t.envoi : t.envoyer;
    for (const b of d.querySelectorAll                   ('[data-nv-fermer]')) b.disabled = oui;
  }

  function remplirContexte() {
    if (!contexte) return;
    const lignes                          = [
      [t.ctx.app, `${ctx.nom} ${o.version}`],
      [t.ctx.ecran, contexte.ecran || '/'],
      [t.ctx.navigateur, `${contexte.navigateur} · ${contexte.systeme}`],
      [t.ctx.taille, contexte.taille],
      [t.ctx.theme, t.themes[contexte.theme]],
      [t.ctx.erreurs, t.erreursValeur(contexte.erreurs.length)],
    ];
    if (jeton) lignes.push([t.ctx.compte, t.compteLie]);
    listeContexte.replaceChildren(...lignes.map(([k, v]) => el('li', {}, el('span', { texte: k }), el('span', { texte: v }))));
    compteContexte.textContent = t.elements(lignes.length);
    note.textContent = jeton ? t.noteCompte : t.noteSansNom;
  }

  async function envoyerMessage() {
    if (envoiEnCours) return;
    const message = zone.value.trim();
    if (message.length < 3) {
      montrerErreur(t.messageVide);
      zone.focus();
      return;
    }
    montrerErreur('');
    const arret = new AbortController();
    envoiEnCours = arret;
    occupe(true);
    let corps                 = null;
    let r         ;
    try {
      contexte ??= await lireContexte(ctx, o);
      corps = {
        app: o.app,
        cle,
        type,
        message: message.slice(0, 4000),
        bloquant: type === 'probleme' && bloquant.checked,
        capture: capture?.url ?? null,
        contexte,
        ...(courriel && courriel.value.trim() ? { courriel: courriel.value.trim().slice(0, 200) } : {}),
        piege: piege.value,
      };
      r = await envoyer(o.signaler.url, corps, jeton, arret.signal);
    } catch {
      r = { ok: false, reseau: false, statut: 0, erreur: '' }; // imprévu : le tiroir ne reste jamais bloqué
    } finally {
      envoiEnCours = null;
    }
    if (!d.open) {
      // Fermé pendant l'envoi : le brouillon (posé à la fermeture) garde le message et sa clé. Si le ticket a été
      // créé malgré tout, il va dans « Mes tickets » et le brouillon s'efface.
      if (r.ok) {
        noterTicket(o.stockage, r.numero);
        brouillon = null;
      }
      return;
    }
    occupe(false);
    if (r.ok) {
      envoye = true;
      noterTicket(o.stockage, r.numero);
      return vueFinale('recu', r.numero);
    }
    if (r.reseau && corps) {
      envoye = true;
      o.stockage.ecrire('file', ajouterALaFile(o.stockage.lire             ('file', []), corps));
      return vueFinale('attente');
    }
    montrerErreur(r.erreur || t.erreurEnvoi);
  }

  function vueFinale(genre                    , numero = '') {
    const recu = genre === 'recu';
    const libelle = el('span', { texte: t.copier });
    const copier = () =>
      navigator.clipboard?.writeText(numero).then(() => {
        libelle.textContent = t.copie;
        setTimeout(() => (libelle.textContent = t.copier), 1600);
      }).catch(() => undefined);
    const retour = el('button', { classe: 'nv-btn nv-btn-1', attrs: { type: 'button' }, on: { click: () => d.close() } }, recu ? t.retourA(ctx.nom) : t.fermer);
    d.setAttribute('aria-labelledby', 'nv-s-fin');
    d.replaceChildren(
      el('div', { classe: 'nv-poignee', attrs: { 'aria-hidden': 'true' } }),
      tete(),
      el('div', { classe: `nv-recu${recu ? '' : ' nv-attente'}`, attrs: { role: 'status' } },
        el('span', { classe: 'nv-rond' }, icone(recu ? 'coche' : 'horsLigne')),
        el('h3', { attrs: { id: 'nv-s-fin' }, texte: recu ? t.recu : t.enAttente }),
        recu ? el('span', { classe: 'nv-gros-num', texte: numero }) : null,
        el('p', { texte: recu ? t.recuTexte : t.enAttenteTexte }),
        recu ? el('ol', { classe: 'nv-suivi' }, ...t.suivi.map((s, k) => el('li', { classe: k === 0 ? 'nv-on' : '' }, el('i'), el('span', { texte: s })))) : null),
      el('footer', { classe: 'nv-tiroir-pied' },
        recu ? el('button', { classe: 'nv-btn nv-btn-2', attrs: { type: 'button' }, on: { click: () => void copier() } }, icone('copier'), libelle) : null,
        retour));
    retour.focus({ preventScroll: true });
  }

  d.addEventListener('cancel', (e) => {
    if (envoiEnCours) e.preventDefault();
  });
  d.addEventListener('close', () => {
    envoiEnCours?.abort();
    brouillon = envoye || !zone.value.trim() ? null : { type, message: zone.value, cle };
    o.surFermer?.();
  });

  choisirType(type);
  void lireContexte(ctx, o).then((c) => {
    contexte = c;
    remplirContexte();
  });
  void Promise.resolve()
    .then(() => o.signaler.jeton?.())
    .then((j) => {
      jeton = j || null;
      remplirContexte();
    })
    .catch(() => undefined);
  d.showModal();
  zone.focus();
  return { fermer: () => d.open && d.close() };
}
