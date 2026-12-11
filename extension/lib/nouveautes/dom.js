// Module « nouveautes » : construire la page sans innerHTML ni attribut style (CSP stricte, aucune injection de HTML).

                                                           
                                                       

                             
                  
                                 
                 
                                                                                  
 

export function el                                       (tag   , p             = {}, ...enfants          )                           {
  const n = document.createElement(tag);
  if (p.classe) n.className = p.classe;
  for (const [k, v] of Object.entries(p.attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    n.setAttribute(k, v === true ? '' : String(v));
  }
  if (p.texte !== undefined) n.textContent = p.texte;
  for (const [type, f] of Object.entries(p.on ?? {})) n.addEventListener(type, f                 );
  for (const e of enfants) if (e !== null && e !== undefined && e !== false) n.append(e);
  return n;
}

// Icônes de la famille Lucide (MIT), écrites ici : un chemin = une chaîne ; sinon [balise, attributs].
                                                       
const FORMES = {
  x: ['M18 6 6 18', 'm6 6 12 12'],
  aide: [['circle', { cx: 12, cy: 12, r: 10 }], 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'M12 17h.01'],
  etincelles: ['M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z'],
  boussole: [['circle', { cx: 12, cy: 12, r: 10 }], 'm16.24 7.76-1.8 5.41a2 2 0 0 1-1.27 1.27L7.76 16.24l1.8-5.41a2 2 0 0 1 1.27-1.27z'],
  bogue: ['m8 2 1.88 1.88', 'M14.12 3.88 16 2', 'M9 7.13v-1a3 3 0 1 1 6 0v1', 'M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6', 'M12 20v-9', 'M6.53 9C4.6 8.8 3 7.1 3 5', 'M6 13H2', 'M3 21c0-2.1 1.7-3.9 3.8-4', 'M20.97 5c0 2.1-1.6 3.8-3.5 4', 'M22 13h-4', 'M17.2 17c2.1.1 3.8 1.9 3.8 4'],
  idee: ['M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5', 'M9 18h6', 'M10 22h4'],
  question: ['M7.9 20A9 9 0 1 0 4 16.1L2 22Z', 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'M12 17h.01'],
  droite: ['m9 18 6-6-6-6'],
  gauche: ['m15 18-6-6 6-6'],
  retour: ['m12 19-7-7 7-7', 'M19 12H5'],
  coche: ['M20 6 9 17l-5-5'],
  jouer: ['M7 4 20 12 7 20Z'],
  micro: ['M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z', 'M19 10v2a7 7 0 0 1-14 0v-2', 'M12 19v3'],
  appareil: ['M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z', ['circle', { cx: 12, cy: 13, r: 3 }]],
  agrandir: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
  historique: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2'],
  cle: ['M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z'],
  oeil: ['M9.88 9.88a3 3 0 1 0 4.24 4.24', 'M10.73 5.08A10.4 10.4 0 0 1 12 5c7 0 10 7 10 7a13 13 0 0 1-1.67 2.68', 'M6.61 6.61A13.5 13.5 0 0 0 2 12s3 7 10 7a9.7 9.7 0 0 0 5.39-1.61', 'M2 2l20 20'],
  envoyer: ['m22 2-7 20-4-9-9-4Z', 'M22 2 11 13'],
  copier: [['rect', { width: 14, height: 14, x: 8, y: 8, rx: 2 }], 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
  bouclier: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
  image: [['rect', { width: 18, height: 18, x: 3, y: 3, rx: 2 }], ['circle', { cx: 9, cy: 9, r: 2 }], 'm21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21'],
  horsLigne: ['M2 2l20 20', 'M16.72 11.06A10.94 10.94 0 0 1 19 12.55', 'M5 12.55a10.94 10.94 0 0 1 5.17-2.39', 'M10.71 5.05A16 16 0 0 1 22.58 9', 'M1.42 9a15.91 15.91 0 0 1 4.7-2.88', 'M8.53 16.11a6 6 0 0 1 6.95 0', 'M12 20h.01'],
  alerte: ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
}                                  ;

                                           
const SVG = 'http://www.w3.org/2000/svg';

export function icone(nom          , classe = '')                {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('class', `nv-i${classe ? ' ' + classe : ''}`);
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  for (const f of FORMES[nom]           ) {
    const [tag, attrs] = typeof f === 'string' ? ['path', { d: f }] : f;
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    s.append(n);
  }
  return s;
}

/** Un champ où l'on écrit : on n'ouvre rien par-dessus. */
export function estSaisie(n                )          {
  if (!n || !(n instanceof HTMLElement)) return false;
  if (n.isContentEditable) return true;
  if (n instanceof HTMLTextAreaElement || n instanceof HTMLSelectElement) return true;
  if (n instanceof HTMLInputElement) return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes(n.type);
  return false;
}

export const mouvementReduit = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const telephone = () => innerWidth < 640;
export const attendre = (ms        ) => new Promise      ((r) => setTimeout(r, ms));

/** Une fenêtre modale du module (<dialog>), retirée de la page à sa fermeture. */
export function dialogue(classe        , etiquette        )                    {
  const d = el('dialog', { classe: `nv ${classe}`, attrs: { 'aria-labelledby': etiquette } });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  return d;
}
