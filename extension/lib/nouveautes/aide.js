// Module « nouveautes » : le bouton d'aide (?) en haut à droite et son menu.

                                             
                                         
import { el, icone, telephone } from './dom.js';
import { cacherCouche, montrerCouche } from './visite.js';

                           
                  
                
               
                 
                  
                     
 

const px = (v        ) => `${Math.round(v)}px`;

/** Prépare un bouton (créé par le module ou rendu par l'app). Rend la fonction qui le débranche. */
export function preparerBouton(b             , ctx            , surClic            , surApproche            )             {
  b.classList.add('nv-aide-btn');
  if (b instanceof HTMLButtonElement && !b.getAttribute('type')) b.type = 'button';
  b.setAttribute('aria-label', ctx.t.aideEtiquette);
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', 'false');
  if (!b.querySelector('svg')) b.append(icone('aide'));
  const clic = () => surClic();
  const approche = () => surApproche();
  b.addEventListener('click', clic);
  b.addEventListener('pointerenter', approche, { once: true });
  b.addEventListener('focus', approche, { once: true });
  return () => {
    b.removeEventListener('click', clic);
    b.removeEventListener('pointerenter', approche);
    b.removeEventListener('focus', approche);
  };
}

/** Ouvre le menu sous le bouton (feuille du bas sur téléphone). Rend la fonction qui le ferme. */
export function ouvrirMenu(
  bouton             ,
  ctx            ,
  items            ,
  pied                                                ,
  surFermer            ,
)             {
  const t = ctx.t;
  const menu = el('div', { classe: 'nv nv-menu', attrs: { popover: 'auto', role: 'menu', 'aria-label': t.aide } });
  const choix                      = [];
  let choisi                      = null;

  const fermer = () => cacherCouche(menu);
  const choisir = (f            ) => {
    choisi = f;
    fermer();
    if (menu.classList.contains('nv-sans-couche')) fin();
  };

  for (const it of items) {
    const b = el('button', { classe: `nv-menu-item${it.neuf ? ' nv-neuf' : ''}`, attrs: { type: 'button', role: 'menuitem' }, on: { click: () => choisir(it.action) } },
      el('span', { classe: 'nv-tuile' }, icone(it.icone)),
      el('span', { classe: 'nv-menu-texte' }, el('b', { texte: it.titre }), el('small', { texte: it.sous })),
      it.compte ? el('span', { classe: 'nv-compte', attrs: { 'aria-label': `${it.compte}` }, texte: String(it.compte) }) : null);
    choix.push(b);
    menu.append(b);
  }
  const histo = el('button', { attrs: { type: 'button', role: 'menuitem' }, texte: t.toutesVersions, on: { click: () => choisir(pied.surHistorique) } });
  choix.push(histo);
  menu.append(el('div', { classe: 'nv-menu-pied' }, el('span', { texte: t.versionPied(pied.version) }), histo));

  let fini = false;
  function fin() {
    if (fini) return;
    fini = true;
    document.removeEventListener('pointerdown', dehors, true);
    bouton.setAttribute('aria-expanded', 'false');
    const focusPerdu = !document.activeElement || document.activeElement === document.body || menu.contains(document.activeElement);
    menu.remove();
    surFermer();
    if (choisi) choisi();
    else if (focusPerdu) bouton.focus({ preventScroll: true });
  }
  menu.addEventListener('toggle', (e) => {
    if ((e               ).newState === 'closed') fin();
  });
  // Sans couche du dessus : fermer au clic dehors et à Échap à la main.
  const dehors = (e       ) => {
    if (!menu.contains(e.target        ) && e.target !== bouton) fin();
  };

  menu.addEventListener('keydown', (e) => {
    const k = choix.indexOf(document.activeElement                     );
    let n = -1;
    if (e.key === 'ArrowDown') n = (k + 1) % choix.length;
    else if (e.key === 'ArrowUp') n = (k - 1 + choix.length) % choix.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = choix.length - 1;
    else if (e.key === 'Tab') fermer();
    else if (e.key === 'Escape' && menu.classList.contains('nv-sans-couche')) fin();
    if (n >= 0) {
      e.preventDefault();
      choix[n]?.focus();
    }
  });

  document.body.append(menu);
  montrerCouche(menu);
  if (menu.classList.contains('nv-sans-couche')) document.addEventListener('pointerdown', dehors, true);
  bouton.setAttribute('aria-expanded', 'true');
  if (telephone()) {
    menu.classList.add('nv-menu-tel');
  } else {
    const r = bouton.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const vw = document.documentElement.clientWidth || innerWidth;
    const left = Math.min(vw - mw - 8, Math.max(8, r.right - mw));
    let top = r.bottom + 8;
    if (top + mh > innerHeight - 8) top = Math.max(8, r.top - 8 - mh);
    menu.style.left = px(left);
    menu.style.top = px(top);
  }
  choix[0]?.focus({ preventScroll: true });
  return fermer;
}
