// Module « nouveautes » : la visite guidée. Un voile troué autour de l'élément montré, un anneau, une bulle.
// Couche du dessus (popover="manual") : rien de l'app ne passe par-dessus, aucune règle CSS globale ajoutée à l'app.

                                                          
import { cheminVoile, gonfler, placerBulle } from './logique.js';
import { attendre, el, icone, mouvementReduit, telephone } from './dom.js';

                                
                        
                       
                                                     
                                                                                  
                                          
 

const SVG = 'http://www.w3.org/2000/svg';
const MARGE = 6;
const ATTENTE_CIBLE = 3000;
const px = (v        ) => `${Math.round(v)}px`;

export function montrerCouche(n             ) {
  if (typeof n.showPopover === 'function') {
    try {
      n.showPopover();
      return;
    } catch {
      /* navigateur sans couche du dessus : on retombe sur un z-index */
    }
  }
  n.classList.add('nv-sans-couche');
}

export function cacherCouche(n             ) {
  try {
    if (typeof n.hidePopover === 'function' && n.matches(':popover-open')) n.hidePopover();
  } catch {
    /* déjà fermée */
  }
}

const estVisible = (n         ) => {
  const r = n.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== 'hidden';
};

/** La première cible VISIBLE : une app réactive a souvent deux copies d'un élément (barre latérale et barre du bas). */
const trouverVisible = (selecteur        ) => Array.from(document.querySelectorAll(selecteur)).find(estVisible) ?? null;

function attendreCible(selecteur        , annule               )                          {
  const debut = performance.now();
  return new Promise((ok) => {
    const essai = () => {
      if (annule()) return ok(null);
      const n = trouverVisible(selecteur);
      if (n) return ok(n);
      if (performance.now() - debut > ATTENTE_CIBLE) return ok(null);
      setTimeout(essai, 100);
    };
    essai();
  });
}

export function lancerVisite(ctx            , o               )                      {
  const t = ctx.t;
  const avant = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const conteneur = el('div', { classe: 'nv nv-visite', attrs: { popover: 'manual' } });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'nv-masque');
  svg.setAttribute('aria-hidden', 'true');
  const voile = document.createElementNS(SVG, 'path');
  voile.setAttribute('fill-rule', 'evenodd');
  svg.append(voile);
  const anneau = el('div', { classe: 'nv-anneau', attrs: { hidden: true } });
  const fleche = el('span', { classe: 'nv-bulle-fleche', attrs: { 'aria-hidden': 'true' } });
  const bulle = el('div', { classe: 'nv-bulle', attrs: { role: 'dialog', hidden: true } });
  conteneur.append(svg, anneau, bulle);
  document.body.append(conteneur);
  montrerCouche(conteneur);
  const rayon = parseFloat(getComputedStyle(conteneur).getPropertyValue('--nv-rayon-moyen')) || 12;

  let i = 0;
  let etape = o.etapes[0]               ; // sans étape, la visite s'arrête plus bas avant tout affichage
  let cible                 = null;
  let selecteur = '';
  let fini = false;
  let jeton = 0;
  let raf = 0;
  let derniere = '';

  async function aller(n        ) {
    const mon = ++jeton;
    const annule = () => mon !== jeton || fini;
    const suivante = o.etapes[n];
    if (!suivante) return;
    i = n;
    etape = suivante;
    cible = null;
    selecteur = '';
    bulle.hidden = true;
    // Une attente qui se voit (changement de page, élément lent) : une bulle « Un instant… » avec de quoi
    // passer ou fermer. Jamais un voile seul, sans issue au toucher.
    const patience = window.setTimeout(() => {
      if (!annule()) rendreAttente(mon);
    }, 250);
    try {
      if (etape.route && o.route && o.route() !== etape.route) {
        if (!o.naviguer) return sauter(mon);
        const navigue = etape.route;
        await Promise.race([Promise.resolve().then(() => o.naviguer?.(navigue)), attendre(ATTENTE_CIBLE)]).catch(() => undefined);
        if (annule()) return;
      }
      if (etape.cible) {
        selecteur = `[data-visite="${CSS.escape(etape.cible)}"]`;
        cible = await attendreCible(selecteur, annule);
      }
    } finally {
      window.clearTimeout(patience);
    }
    if (annule()) return;
    if (etape.cible) {
      if (!cible) return sauter(mon);
      const r = cible.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) {
        cible.scrollIntoView({ block: 'center', inline: 'nearest', behavior: mouvementReduit() ? 'auto' : 'smooth' });
      }
    }
    rendreBulle();
    derniere = '';
    positionner();
    bulle.querySelector             ('[data-nv-role="suivant"]')?.focus({ preventScroll: true });
  }

  /** L'élément n'est pas venu en 3 secondes : on passe à l'étape suivante (ou on termine). */
  function sauter(mon        ) {
    if (mon !== jeton || fini) return;
    if (i < o.etapes.length - 1) void aller(i + 1);
    else terminer('fini');
  }

  const enTete = (total        ) =>
    el('p', { classe: 'nv-etape' },
      el('span', { attrs: { id: 'nv-v-etape' } }, el('span', { classe: 'nv-type', texte: t.visite }), ` · ${t.visiteEtape(i + 1, total)}`),
      el('button', { classe: 'nv-icone nv-icone-petite', attrs: { type: 'button', 'aria-label': t.fermerVisite }, on: { click: () => terminer('ferme') } }, icone('x')));

  /** L'étape se fait attendre : on le dit, et on laisse passer ou fermer. */
  function rendreAttente(mon        ) {
    const total = o.etapes.length;
    bulle.setAttribute('aria-labelledby', 'nv-v-etape');
    bulle.removeAttribute('aria-describedby');
    const suite = el('button', { classe: 'nv-btn nv-btn-2', attrs: { type: 'button' }, on: { click: () => sauter(mon) } }, i < total - 1 ? t.suivant : t.termine);
    bulle.replaceChildren(fleche, enTete(total), el('p', { classe: 'nv-attente', attrs: { role: 'status' }, texte: t.visiteAttente }), el('div', { classe: 'nv-bulle-pied' }, el('div', { classe: 'nv-droite' }, suite)));
    bulle.hidden = false;
    derniere = '';
    positionner();
    suite.focus({ preventScroll: true });
  }

  function rendreBulle() {
    const total = o.etapes.length;
    const dernier = i === total - 1;
    // Le nom de la bulle : « Visite guidée · étape n sur N » et le titre ; sa description : le texte de l'étape.
    bulle.setAttribute('aria-labelledby', 'nv-v-etape nv-v-titre');
    bulle.setAttribute('aria-describedby', 'nv-v-texte');
    bulle.replaceChildren(
      fleche,
      enTete(total),
      el('h3', { attrs: { id: 'nv-v-titre' }, texte: etape.titre }),
      el('p', { attrs: { id: 'nv-v-texte' }, texte: etape.texte }),
      el('div', { classe: 'nv-bulle-pied' },
        total > 1 ? el('span', { classe: 'nv-points-v', attrs: { 'aria-hidden': 'true' } }, ...Array.from({ length: total }, (_, k) => el('i', { classe: k === i ? 'nv-on' : '' }))) : null,
        dernier ? null : el('button', { classe: 'nv-lien nv-passer', attrs: { type: 'button' }, on: { click: () => terminer('ferme') } }, t.passer),
        el('div', { classe: 'nv-droite' },
          i > 0 ? el('button', { classe: 'nv-btn nv-btn-2 nv-btn-carre', attrs: { type: 'button', 'aria-label': t.precedent }, on: { click: () => void aller(i - 1) } }, icone('gauche')) : null,
          el('button', { classe: 'nv-btn nv-btn-1', attrs: { type: 'button', 'data-nv-role': 'suivant' }, on: { click: () => (dernier ? terminer('fini') : void aller(i + 1)) } },
            dernier ? t.termine : t.suivant, dernier ? null : icone('droite')))));
    bulle.hidden = false;
    if (!mouvementReduit()) {
      bulle.classList.remove('nv-entre');
      void bulle.offsetWidth;
      bulle.classList.add('nv-entre');
    }
  }

  function positionner() {
    if (selecteur && (!cible || !cible.isConnected || !estVisible(cible))) cible = trouverVisible(selecteur) ?? cible;
    const vw = document.documentElement.clientWidth || innerWidth;
    const vh = innerHeight;
    const r0 = cible && estVisible(cible) ? cible.getBoundingClientRect() : null;
    const trou = r0 ? gonfler({ left: r0.left, top: r0.top, width: r0.width, height: r0.height }, MARGE) : null;
    const tel = telephone();
    const bw = bulle.offsetWidth;
    const bh = bulle.offsetHeight;
    const cle = [vw, vh, tel, bw, bh, bulle.hidden, trou ? [trou.left, trou.top, trou.width, trou.height].map(Math.round).join(',') : '-'].join('|');
    if (cle === derniere) return;
    derniere = cle;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    voile.setAttribute('d', cheminVoile(vw, vh, trou, rayon));
    anneau.hidden = !trou;
    if (trou) Object.assign(anneau.style, { left: px(trou.left), top: px(trou.top), width: px(trou.width), height: px(trou.height) });
    if (bulle.hidden) return;
    bulle.classList.toggle('nv-bulle-tel', tel);
    if (tel) {
      bulle.classList.toggle('nv-bulle-haut', !!trou && trou.top + trou.height / 2 > vh / 2);
      bulle.style.left = '';
      bulle.style.top = '';
      fleche.hidden = true;
      return;
    }
    const p = placerBulle(trou, { width: bw, height: bh }, { width: vw, height: vh }, etape.cote ?? 'auto');
    bulle.style.left = px(p.left);
    bulle.style.top = px(p.top);
    fleche.hidden = p.fleche === null;
    fleche.dataset.cote = p.cote;
    if (p.fleche !== null) {
      const horizontale = p.cote === 'bas' || p.cote === 'haut';
      fleche.style.left = horizontale ? px(p.fleche - 7) : '';
      fleche.style.top = horizontale ? '' : px(p.fleche - 7);
    }
  }

  // Suit l'élément à chaque image : défilement, redimensionnement, page qui bouge, élément remplacé par l'app.
  const boucle = () => {
    if (fini) return;
    positionner();
    raf = requestAnimationFrame(boucle);
  };

  const surTouche = (e               ) => {
    const a = document.activeElement;
    if (a && a !== document.body && !bulle.contains(a)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      terminer('ferme');
    } else if (e.key === 'ArrowRight' && !bulle.hidden) {
      e.preventDefault();
      if (i < o.etapes.length - 1) void aller(i + 1);
      else terminer('fini');
    } else if (e.key === 'ArrowLeft' && i > 0 && !bulle.hidden) {
      e.preventDefault();
      void aller(i - 1);
    }
  };

  function terminer(fin                  ) {
    if (fini) return;
    fini = true;
    jeton++;
    cancelAnimationFrame(raf);
    document.removeEventListener('keydown', surTouche, true);
    cacherCouche(conteneur);
    conteneur.remove();
    if (avant?.isConnected) avant.focus({ preventScroll: true });
    o.surFin(fin);
  }

  document.addEventListener('keydown', surTouche, true);
  if (!o.etapes.length) {
    terminer('fini');
  } else {
    raf = requestAnimationFrame(boucle);
    void aller(0);
  }
  return { arreter: () => terminer('ferme') };
}
