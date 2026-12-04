// Texte complet (demande du 2 déc.) : tout le texte de la vidéo, chaque phrase à l'heure où elle est dite. Un clic sur
// une phrase y ramène la vidéo ; la phrase en cours est mise en avant et suivie, sauf quand on fait défiler soi-même
// (« Suivre la vidéo » reprend le suivi). Une recherche filtre les phrases. Dans le panneau latéral du navigateur, la
// page suit l'onglet actif de sa fenêtre ; ouverte dans un onglet (secours, tests), celui donné par ?onglet=.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const liste = $('#liste'), vide = $('#vide'), suivreBtn = $('#suivre'), chercher = $('#chercher'), trouvees = $('#trouvees');
  const fixe = new URLSearchParams(location.search).get('onglet');
  const lent = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ongletId = null, cadreId = 0, empreinte = null, lignes = [], boutons = new Map(), courante = -1;
  let suivre = true, autoA = 0, enCours = false, deuxLangues = false;

  const heure = (s) => {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x;
  };
  // Minuscules sans accents, caractère pour caractère (les positions restent celles du texte d'origine, pour surligner)
  const plier = (t) => String(t).split('').map((c) => {
    const p = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return p.length === 1 ? p : c;
  }).join('');
  // La première phrase commencée à l'heure t (ou avant) : celle qu'on entend
  const indexA = (t) => {
    let a = 0, b = lignes.length - 1, r = -1;
    while (a <= b) { const m = (a + b) >> 1; if (lignes[m].debut <= t + 0.05) { r = m; a = m + 1; } else b = m - 1; }
    return r;
  };

  function montrerVide(titre, texte) {
    liste.hidden = true; suivreBtn.hidden = true; trouvees.hidden = true; vide.hidden = false;
    $('#vide-titre').textContent = titre;
    $('#vide-texte').textContent = texte || '';
  }

  // Le texte d'une phrase, les mots cherchés surlignés (toujours du texte : jamais interprété comme du code)
  function remplir(el, texte, q) {
    if (!q) { el.textContent = texte; return; }
    const p = plier(texte);
    let i = 0, k;
    while ((k = p.indexOf(q, i)) >= 0) {
      el.append(texte.slice(i, k));
      const m = document.createElement('mark');
      m.textContent = texte.slice(k, k + q.length);
      el.append(m);
      i = k + q.length;
    }
    el.append(texte.slice(i));
  }

  function rendreListe() {
    const brut = chercher.value.trim(), q = plier(brut);
    boutons = new Map();
    const frag = document.createDocumentFragment();
    lignes.forEach((c, i) => {
      const texte = c.musique ? '♪ Musique' : c.chant ? '♪ ' + c.texte + ' ♪' : c.texte;   // paroles chantées : entre deux notes
      if (q && !plier(texte).includes(q) && !(c.orig && plier(c.orig).includes(q))) return;
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.className = 'ligne' + (c.musique ? ' musique' : '') + (c.chant ? ' chant' : ''); b.dataset.i = i;
      const h = document.createElement('span'); h.className = 'heure'; h.textContent = heure(c.debut);
      const p = document.createElement('span'); p.className = 'phrase'; remplir(p, texte, q);
      if (deuxLangues && c.orig) { const o = document.createElement('span'); o.className = 'orig'; remplir(o, c.orig, q); p.append(o); }
      b.append(h, p); li.append(b); frag.append(li);
      boutons.set(i, b);
    });
    autoA = Date.now();   // un défilement causé par le changement de liste n'est pas celui de la personne
    liste.replaceChildren(frag);
    trouvees.hidden = !q;
    if (q) trouvees.textContent = boutons.size ? (boutons.size === 1 ? '1 phrase' : boutons.size + ' phrases') : 'Aucune phrase ne contient « ' + brut + ' ».';
    marquer(true);
  }

  // La phrase en cours : mise en avant, et amenée au milieu de la liste tant que le suivi est actif
  function marquer(force) {
    const ancien = liste.querySelector('.ligne[aria-current="true"]'), nouveau = boutons.get(courante) || null;
    const cherche = !!chercher.value.trim();
    suivreBtn.hidden = suivre || !nouveau || cherche;
    if (ancien === nouveau && !force) return;
    if (ancien && ancien !== nouveau) ancien.removeAttribute('aria-current');
    if (!nouveau) return;
    nouveau.setAttribute('aria-current', 'true');
    if (suivre && !cherche) { autoA = Date.now(); nouveau.scrollIntoView({ block: 'center', behavior: lent ? 'auto' : 'smooth' }); }
  }

  async function ongletVise() {
    if (fixe) return +fixe;
    try { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return t ? t.id : null; } catch (e) { return null; }
  }

  async function lire() {
    if (enCours) return;
    enCours = true;
    try {
      const o = await ongletVise();
      if (o !== ongletId) { ongletId = o; empreinte = null; lignes = []; boutons = new Map(); courante = -1; suivre = true; liste.replaceChildren(); }
      if (ongletId == null) { montrerVide('Aucune vidéo ici.', 'Ouvre une vidéo avec Réplique : son texte s’affichera ici.'); return; }
      try { const t = await chrome.tabs.get(ongletId); $('#titre-video').textContent = (t && t.title) || ''; } catch (e) { /* onglet fermé */ }
      // Le cadre qui a la vidéo, comme le panneau (lib/cible.js)
      const k = 'onglet-' + ongletId;
      const c = STP.choisirCadre(((await chrome.storage.session.get(k)) || {})[k] || {});
      cadreId = c ? c.cadreId : 0;
      let r = null;
      try { r = await chrome.tabs.sendMessage(ongletId, { type: 'texte?', connu: empreinte }, { frameId: cadreId }); } catch (e) { r = null; }
      if (!r) { empreinte = null; montrerVide('Aucune vidéo ici.', 'Ouvre une vidéo avec Réplique : son texte s’affichera ici.'); return; }
      if (r.mode === 'arret') { empreinte = null; lignes = []; montrerVide('Réplique est éteinte sur cette vidéo.', 'Allume-la : le texte s’affichera ici, au fil de la vidéo.'); return; }
      const autresLangues = deuxLangues !== !!r.deuxLangues;
      deuxLangues = !!r.deuxLangues;
      if (r.lignes) { lignes = r.lignes; empreinte = r.empreinte; }
      if (!lignes.length) { montrerVide('Le texte arrive au fil de la vidéo.', 'Chaque phrase s’ajoutera ici dès que Réplique l’aura.'); return; }
      const montrer = liste.hidden;
      if (montrer) { vide.hidden = true; liste.hidden = false; }
      courante = indexA(r.temps);
      if (r.lignes || autresLangues || montrer) rendreListe(); else marquer();
    } finally { enCours = false; }
  }

  // Défiler soi-même arrête le suivi (la molette, le doigt, le clavier ; un défilement qui n'est pas le nôtre)
  const arreterSuivi = () => { if (!suivre) return; suivre = false; marquer(true); };
  liste.addEventListener('wheel', arreterSuivi, { passive: true });
  liste.addEventListener('touchmove', arreterSuivi, { passive: true });
  liste.addEventListener('scroll', () => { if (Date.now() - autoA > 900) arreterSuivi(); }, { passive: true });
  liste.addEventListener('keydown', (e) => { if (['PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) arreterSuivi(); });
  suivreBtn.addEventListener('click', () => { suivre = true; marquer(true); });

  // Un clic sur une phrase : la vidéo y va, et la liste reprend le suivi
  liste.addEventListener('click', async (e) => {
    const b = e.target.closest('.ligne');
    if (!b) return;
    const i = +b.dataset.i, c = lignes[i];
    if (!c) return;
    suivre = true;
    courante = i;
    marquer(true);
    try { await chrome.tabs.sendMessage(ongletId, { type: 'aller', t: c.debut }, { frameId: cadreId }); } catch (e2) { /* page fermée */ }
  });

  chercher.addEventListener('input', () => rendreListe());
  chercher.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chercher.value) { chercher.value = ''; rendreListe(); } });
  // Le panneau change de taille (la personne l'élargit, la fenêtre change) : la phrase en cours reste en vue (vu le
  // 2 déc. dans les tests : centrée dans un grand panneau, elle sortait de la vue quand il rétrécissait)
  addEventListener('resize', () => { if (suivre) marquer(true); });

  // Toutes les 0,4 s (2 s quand le panneau est caché) ; tout de suite quand on change d'onglet
  let tours = 0;
  setInterval(() => { tours++; if (!document.hidden || tours % 5 === 0) lire(); }, 400);
  try {
    chrome.tabs.onActivated.addListener(() => lire());
    chrome.tabs.onUpdated.addListener((id, ch) => { if (id === ongletId && (ch.status === 'complete' || ch.title)) lire(); });
  } catch (e) { /* rien */ }
  lire();
})();
