// Module « nouveautes » : la fenêtre des nouveautés (une page par nouveauté, « Et aussi », toutes les versions) et l'accueil.

                                                                                                                                                    
import { comparerVersions, versionCourte, versionsJusqua } from './logique.js';
import { dateLisible } from './textes.js';
import { dialogue, el, icone, mouvementReduit } from './dom.js';

                                 
                                       
                          
                             
                     
                       
                               
                                       
                                       
                         
 

const norme = (s        ) => s.trim().toUpperCase();
const ICONE_GENRE = { nouveau: 'etincelles', ameliore: 'idee', corrige: 'cle' }         ;
const iconeGenre = (g           ) => ICONE_GENRE[g] ?? 'etincelles';
/** La ligne d'une carte « En bref » : son résumé, sinon la première phrase de son texte. */
const ligneCarte = (p               ) => {
  const l = (p.resume ?? p.texte.match(/^[\s\S]*?[.!?](?=\s)/)?.[0] ?? p.texte).trim();
  return l.length > 96 ? `${l.slice(0, 95).trimEnd()}…` : l;
};

export function ouvrirFenetre(ctx            , o                )                     {
  const t = ctx.t;
  const c = o.contenu;
  const d = dialogue('nv-fenetre', 'nv-f-titre');
  const annonce = el('p', { classe: 'nv-sr', attrs: { 'aria-live': 'polite' } });
  const aAussi = !!c && (c.aussi.length > 0 || c.manquees.length > 0);
  // Deux nouveautés ou plus : une page « En bref » les annonce d'abord, une carte chacune.
  const enBref = !!c && c.pages.length >= 2 ? 1 : 0;
  // Aucune image dans la version : la fenêtre se resserre autour de son contenu (pas de grand vide).
  const sansImages = !!c && c.pages.every((p) => !p.image);
  const nbPages = c ? enBref + c.pages.length + (aAussi ? 1 : 0) : 0;
  let vue                         = c && nbPages ? (o.vue ?? 'pages') : 'historique';
  let index = 0;
  let apres                      = null;

  const fermer = (ensuite             ) => {
    apres = ensuite ?? null;
    if (d.open) d.close();
  };
  d.addEventListener('close', () => {
    o.surFermer?.();
    const f = apres;
    apres = null;
    f?.();
  });

  const signale = (num        ) =>
    el('span', { classe: 'nv-signale' }, icone('coche'), `${t.tuLavaisSignale} · `, el('span', { classe: 'nv-num', texte: num }));

  const urlImage = (img                ) => ctx.image(ctx.theme() === 'sombre' && img.sombre ? img.sombre : img.clair);

  function tete(titre        )              {
    const retour = vue === 'historique' && nbPages > 0;
    return el('header', { classe: 'nv-tete' },
      retour ? el('button', { classe: 'nv-icone', attrs: { type: 'button', 'aria-label': t.retourNouveautes, 'data-nv-role': 'retour' }, on: { click: () => montrer('pages', 0) } }, icone('retour')) : null,
      c ? el('span', { classe: 'nv-puce' }, icone('etincelles'), t.puceVersion(versionCourte(c.version.version))) : null,
      el('h2', { attrs: { id: 'nv-f-titre' }, texte: titre }),
      c && vue === 'pages' ? el('span', { classe: 'nv-tete-date nv-large', texte: dateLisible(c.version.date) }) : null,
      el('div', { classe: 'nv-droite' },
        vue === 'pages'
          ? el('button', { classe: 'nv-lien nv-large', attrs: { type: 'button', 'data-nv-role': 'versions' }, on: { click: () => montrer('historique') } }, icone('historique'), t.toutesVersions)
          : null,
        el('button', { classe: 'nv-icone', attrs: { type: 'button', 'aria-label': t.fermer }, on: { click: () => fermer() } }, icone('x'))));
  }

  /** Le cercle cuivre qui montre où se trouve la nouveauté sur l'image (en % de l'image). */
  function repere(img                )                {
    const rp = img.repere;
    if (!rp || !Number.isFinite(rp.x) || !Number.isFinite(rp.y)) return [];
    const x = Math.max(0, Math.min(100, rp.x));
    const y = Math.max(0, Math.min(100, rp.y));
    // Près d’un bord, l’anneau reste dans le cadre (centré au plus près de la cible, qu’il entoure toujours) : rien de rogné.
    const borne = (v        ) => `clamp(var(--nv-repere-r, 28px), ${v}%, calc(100% - var(--nv-repere-r, 28px)))`;
    const placer = (e             ) => {
      e.style.left = borne(x);
      e.style.top = borne(y);
      return e;
    };
    const rond = placer(el('span', { classe: 'nv-repere', attrs: { 'aria-hidden': 'true' } }));
    if (!rp.etiquette) return [rond];
    return [rond, placer(el('span', { classe: `nv-repere-etiquette${x > 66 ? ' nv-a-gauche' : ''}`, texte: rp.etiquette }))];
  }

  function corpsPage(p               )              {
    let figure                     = null;
    if (p.image) {
      const src = urlImage(p.image);
      const alt = p.image.alt;
      const img = el('img', { attrs: { src, alt, decoding: 'async' } });
      // Le cadre prend les proportions de l'image : elle se montre entière, aussi grande que la scène le permet,
      // et le repère tombe au bon endroit.
      const cadre = el('div', { classe: 'nv-capture' }, img, ...repere(p.image));
      const proportions = () => {
        if (img.naturalWidth && img.naturalHeight) cadre.style.setProperty('--nv-ratio', String(img.naturalWidth / img.naturalHeight));
      };
      if (img.complete) proportions();
      else img.addEventListener('load', proportions, { once: true });
      figure = el('figure', { classe: 'nv-scene' }, cadre,
        el('button', { classe: 'nv-agrandir', attrs: { type: 'button', 'aria-label': t.agrandirEtiquette(p.titre) }, on: { click: () => loupe(src, alt) } }, icone('agrandir'), t.agrandir));
      img.addEventListener('error', () => figure?.replaceChildren(el('div', { classe: 'nv-image-absente' }, icone('image'), t.imageAbsente)), { once: true });
    } else if (!sansImages) {
      // Une page sans image parmi d'autres qui en ont : une grande icône garde la même mise en page.
      figure = el('div', { classe: 'nv-scene nv-scene-icone', attrs: { 'aria-hidden': 'true' } }, el('span', { classe: 'nv-grande-icone' }, icone(iconeGenre(p.genre))));
    }
    const actions = [
      p.montreMoi && o.surMontreMoi
        ? el('button', { classe: 'nv-btn nv-btn-2', attrs: { type: 'button', 'data-nv-role': 'montre' }, on: { click: () => fermer(() => o.surMontreMoi?.(p.montreMoi ?? '')) } }, icone('jouer'), t.montreMoi)
        : null,
      p.essayer && o.surEssayer
        ? el('button', { classe: 'nv-lien', attrs: { type: 'button', 'data-nv-role': 'essayer' }, on: { click: () => fermer(() => o.surEssayer?.(p.essayer ?? '')) } }, t.essayer, icone('droite'))
        : null,
    ].filter(Boolean)                 ;
    const points = (p.points ?? []).slice(0, 3);
    const tuiles = !figure;
    const texte = el('div', { classe: 'nv-texte' },
      tuiles ? el('span', { classe: 'nv-texte-icone', attrs: { 'aria-hidden': 'true' } }, icone(iconeGenre(p.genre))) : null,
      el('p', { classe: 'nv-etape' },
        el('span', { classe: 'nv-point', attrs: { 'aria-hidden': 'true' } }),
        el('span', { classe: 'nv-type', texte: t.genres[p.genre] ?? t.genres.nouveau })),
      el('h3', { texte: p.titre }),
      el('p', { classe: 'nv-desc', texte: p.texte }),
      points.length
        ? el('ul', { classe: `nv-points${tuiles ? ' nv-tuiles' : ''}${tuiles && points.length === 2 ? ' nv-deux' : ''}` },
            ...points.map((x) => el('li', {}, el('span', { classe: 'nv-pastille' }, icone('coche')), el('span', { texte: x }))))
        : null,
      p.pourToi ? el('p', { classe: 'nv-pourtoi' }, el('b', { texte: t.pourToi }), ` ${p.pourToi}`) : null,
      actions.length ? el('div', { classe: 'nv-actions' }, ...actions) : null);
    return el('div', { classe: `nv-corps${figure ? '' : ' nv-sans-image'}` }, figure, texte);
  }

  function corpsEnBref()              {
    if (!c) return el('div');
    const [avant, enCouleur] = t.enBrefTitre(ctx.nom, versionCourte(c.version.version));
    const carte = (p               , i        ) => {
      let vignette             ;
      if (p.image) {
        const img = el('img', { attrs: { src: urlImage(p.image), alt: '', decoding: 'async' } });
        // La vignette se cadre sur le repère, s'il y en a un : on voit tout de suite où est la nouveauté.
        if (p.image.repere) img.style.objectPosition = `${p.image.repere.x}% ${p.image.repere.y}%`;
        vignette = el('span', { classe: 'nv-vignette' }, img);
        img.addEventListener('error', () => vignette.replaceChildren(el('span', { classe: 'nv-vignette-icone' }, icone(iconeGenre(p.genre)))), { once: true });
      } else {
        vignette = el('span', { classe: 'nv-vignette nv-vignette-sans' }, el('span', { classe: 'nv-vignette-icone' }, icone(iconeGenre(p.genre))));
      }
      return el('button', { classe: 'nv-carte', attrs: { type: 'button', 'aria-label': t.voirEtiquette(p.titre), 'data-nv-role': `carte-${i}` }, on: { click: () => montrer('pages', enBref + i) } },
        vignette,
        el('span', { classe: 'nv-carte-bas' },
          el('span', { classe: 'nv-carte-type' }, icone(iconeGenre(p.genre)), t.genres[p.genre] ?? t.genres.nouveau),
          el('span', { classe: 'nv-carte-titre', texte: p.titre }),
          el('span', { classe: 'nv-carte-ligne', texte: ligneCarte(p) }),
          el('span', { classe: 'nv-carte-voir' }, t.voir, icone('droite'))));
    };
    return el('div', { classe: 'nv-enbref' },
      el('div', {},
        el('h3', { classe: 'nv-enbref-titre' }, avant, el('em', { texte: enCouleur })),
        el('p', { classe: 'nv-enbref-sous', texte: t.enBrefSous(c.pages.length) })),
      el('div', { classe: 'nv-cartes' }, ...c.pages.map(carte)));
  }

  function ligneAussi(a             )                {
    const genre             = a.genre ?? 'corrige';
    const autreVersion = !!c && a.version !== c.version.version;
    return el('li', { classe: a.aMoi ? 'nv-toi' : '' },
      el('span', { classe: 'nv-ic' }, icone(a.aMoi ? 'coche' : genre === 'corrige' ? 'cle' : 'etincelles')),
      el('div', {},
        el('p', { texte: a.texte }),
        a.aMoi || autreVersion
          ? el('div', { classe: 'nv-meta' },
              a.aMoi ? signale(a.aMoi) : null,
              a.aMoi ? el('span', { classe: 'nv-date', texte: t.merci }) : null,
              autreVersion ? el('span', { classe: 'nv-version', texte: versionCourte(a.version) }) : null)
          : null));
  }

  function corpsAussi()              {
    if (!c) return el('div');
    const v = versionCourte(c.version.version);
    const toutCorrige = c.aussi.every((a) => (a.genre ?? 'corrige') === 'corrige');
    const gauche = c.aussi.length
      ? el('section', {},
          el('h3', { texte: t.etAussi }),
          el('p', { classe: 'nv-sous', texte: toutCorrige ? t.corrigeDans(v) : t.aussiDans(v) }),
          el('ul', { classe: 'nv-liste' }, ...c.aussi.map(ligneAussi)))
      : null;
    const droite = c.manquees.length
      ? el('section', {},
          el('h3', { texte: t.depuisVisite }),
          el('p', { classe: 'nv-sous', texte: t.versionsSautees(c.manquees.length) }),
          el('ul', { classe: 'nv-liste' }, ...c.manquees.map((m) =>
            el('li', {}, el('span', { classe: 'nv-ic' }, icone('historique')),
              el('div', {}, el('p', { texte: m.resume }),
                el('div', { classe: 'nv-meta' }, el('span', { classe: 'nv-version', texte: versionCourte(m.version) }), el('span', { classe: 'nv-date', texte: dateLisible(m.date, true) })))))),
          el('button', { classe: 'nv-lien', attrs: { type: 'button' }, on: { click: () => montrer('historique') } }, t.voirToutes, icone('droite')))
      : null;
    return el('div', { classe: `nv-aussi${gauche && droite ? '' : ' nv-aussi-un'}` }, gauche, droite);
  }

  function corpsHistorique()              {
    const mien = new Set(o.mesTickets.map(norme));
    const ligne = (genre            , texte        , num               ) =>
      el('li', {}, el('span', { classe: `nv-tag nv-tag-${genre}`, texte: t.genres[genre] }), el('span', { texte }), num ? signale(num) : null);
    return el('div', { classe: 'nv-histo' }, ...versionsJusqua(o.fichier, o.versionApp).map((v) => {
      const items = [
        ...(v.pages ?? []).map((p) => ligne(p.genre, p.titre, null)),
        ...(v.aussi ?? []).map((a) => ligne(a.genre ?? 'corrige', a.texte, (a.tickets ?? []).find((x) => mien.has(norme(x))) ?? null)),
      ];
      const montree = !!c && v.version === c.version.version && nbPages > 0;
      return el('article', { classe: 'nv-histo-v' },
        el('div', { classe: 'nv-g' },
          el('b', { texte: versionCourte(v.version) }),
          el('div', { texte: dateLisible(v.date) }),
          comparerVersions(v.version, o.versionApp) === 0 ? el('span', { classe: 'nv-puce', texte: t.taVersion }) : null),
        el('div', {},
          el('h4', { texte: v.resume }),
          items.length ? el('ul', {}, ...items) : null,
          montree ? el('button', { classe: 'nv-lien', attrs: { type: 'button' }, on: { click: () => montrer('pages', 0) } }, icone('jouer'), t.revoir) : null));
    }));
  }

  function pied()              {
    const dernier = index >= nbPages - 1;
    const plusieurs = nbPages > 1;
    return el('footer', { classe: 'nv-pied' },
      plusieurs ? el('div', { classe: 'nv-progres', attrs: { 'aria-hidden': 'true' } }, ...Array.from({ length: nbPages }, (_, i) => el('i', { classe: i === index ? 'nv-on' : i < index ? 'nv-fait' : '' }))) : null,
      plusieurs ? el('span', { classe: 'nv-compteur', texte: compteur() }) : null,
      plusieurs ? el('span', { classe: 'nv-clavier nv-large' }, el('kbd', { texte: '←' }), el('kbd', { texte: '→' }), ` ${t.clavierTourner} · `, el('kbd', { texte: 'Échap' }), ` ${t.clavierFermer}`) : null,
      el('div', { classe: 'nv-droite' },
        index > 0 ? el('button', { classe: 'nv-btn nv-btn-2 nv-large', attrs: { type: 'button', 'data-nv-role': 'precedent' }, on: { click: () => tourner(-1) } }, icone('gauche'), t.precedent) : null,
        el('button', { classe: 'nv-btn nv-btn-1', attrs: { type: 'button', 'data-nv-role': 'suivant' }, on: { click: () => (dernier ? fermer() : tourner(1)) } },
          dernier ? t.termine : enBref && index === 0 ? t.commencer : t.suivant, dernier ? null : icone('droite'))));
  }

  function compteur()         {
    return enBref && index === 0 ? t.enBref : t.compteur(index + 1 - enBref, nbPages - enBref);
  }

  function rendre(role         ) {
    const histo = vue === 'historique';
    d.classList.toggle('nv-vue-histo', histo);
    d.classList.toggle('nv-compacte', !histo && sansImages);
    const ouverture = !histo && enBref === 1 && index === 0;
    const iPage = index - enBref;
    const page = c && !histo && !ouverture && iPage < c.pages.length ? c.pages[iPage] : null;
    const corps = histo ? corpsHistorique() : ouverture ? corpsEnBref() : page ? corpsPage(page) : corpsAussi();
    d.replaceChildren(tete(histo ? t.toutesVersions : t.nouveautes), corps, histo ? '' : pied(), annonce);
    annonce.textContent = histo ? t.toutesVersions : `${compteur()} : ${ouverture ? t.enBref : page ? page.titre : t.etAussi}`;
    if (!mouvementReduit()) corps.classList.add('nv-entre');
    focaliser(role);
  }

  function focaliser(role         ) {
    const voulu = (role && d.querySelector             (`[data-nv-role="${role}"]`)) || d.querySelector             ('[data-nv-role="suivant"], [data-nv-role="retour"]') || d.querySelector             ('.nv-icone');
    voulu?.focus({ preventScroll: true });
  }

  function montrer(v                        , i = index) {
    vue = v;
    index = Math.max(0, Math.min(i, nbPages - 1));
    rendre();
  }

  function tourner(sens        ) {
    const role = (document.activeElement                      )?.dataset?.nvRole;
    index = Math.max(0, Math.min(index + sens, nbPages - 1));
    rendre(role);
  }

  d.addEventListener('keydown', (e) => {
    if (vue !== 'pages' || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' && index < nbPages - 1) {
      e.preventDefault();
      tourner(1);
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      tourner(-1);
    }
  });

  // Au doigt : glisser vers la gauche ou la droite tourne la page.
  let x0 = 0;
  let y0 = 0;
  d.addEventListener('pointerdown', (e) => {
    x0 = e.clientX;
    y0 = e.clientY;
  });
  d.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch' || vue !== 'pages') return;
    const dx = e.clientX - x0;
    if (Math.abs(dx) > 60 && Math.abs(e.clientY - y0) < 45) {
      if (dx < 0 && index < nbPages - 1) tourner(1);
      else if (dx > 0 && index > 0) tourner(-1);
    }
  });

  function loupe(src        , alt        ) {
    const l = dialogue('nv-loupe', 'nv-l-titre');
    l.append(
      el('h2', { classe: 'nv-sr', attrs: { id: 'nv-l-titre' }, texte: alt }),
      el('img', { attrs: { src, alt } }),
      el('button', { classe: 'nv-icone nv-loupe-fermer', attrs: { type: 'button', 'aria-label': t.fermer, autofocus: true }, on: { click: () => l.close() } }, icone('x')));
    l.addEventListener('click', (e) => {
      if (e.target === l || (e.target               ).tagName === 'IMG') l.close();
    });
    l.showModal();
  }

  rendre();
  d.showModal();
  focaliser();
  return { fermer: () => fermer() };
}

                                 
                 
                      
                          
 

/** Première visite : « Faire le tour » ou « Plus tard », rien d'autre. */
export function ouvrirAccueil(ctx            , o                )                     {
  const t = ctx.t;
  const d = dialogue('nv-accueil', 'nv-a-titre');
  let tour = false;
  d.append(
    el('span', { classe: 'nv-accueil-tuile' }, icone('boussole')),
    el('h2', { attrs: { id: 'nv-a-titre' }, texte: t.bienvenue(ctx.nom) }),
    el('p', { texte: t.bienvenueSous(o.visite.duree) }),
    el('div', { classe: 'nv-accueil-actions' },
      el('button', { classe: 'nv-btn nv-btn-2', attrs: { type: 'button' }, on: { click: () => d.close() } }, t.plusTard),
      el('button', { classe: 'nv-btn nv-btn-1', attrs: { type: 'button', autofocus: true }, on: { click: () => { tour = true; d.close(); } } }, icone('boussole'), t.faireLeTour)));
  d.addEventListener('close', () => (tour ? o.surTour() : o.surPlusTard()));
  d.showModal();
  return { fermer: () => d.open && d.close() };
}
