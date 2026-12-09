// Raccourcis clavier, et fichier déposé sur la vidéo.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { C, surVideo, assurerAffichage, etat, reglerDecalage, arreter, appliquer, chargerFichier } = P;

  // ---------- Raccourcis clavier : Alt+Maj+S, Alt+Maj+R, Alt+Maj+← et → (modifiables dans Chrome) ----------
  async function sauverSite() {
    try {
      const d = await chrome.storage.local.get('sites');
      const sites = d.sites || {};
      sites[P.site] = { ...P.reglages, v: 2 };
      await chrome.storage.local.set({ sites });
    } catch (e) { /* extension rechargée */ }
  }
  // Revoir la dernière réplique : retour au début de la réplique en cours (ou de la précédente si elle vient de
  // commencer) ; sans répliques connues à l'avance (écoute en direct), cinq secondes en arrière
  function rejouer() {
    const v = C.video;
    if (!v) return;
    const t = v.currentTime;
    let cible = Math.max(0, t - 5);
    const liste = C.mode === 'fichier' && C.fichier ? C.fichier.repliques.liste : C.mode === 'precis' ? C.ia.liste : null;
    if (liste) {
      const a = C.mode === 'fichier' ? C.fichier.echelle || 1 : 1, b = +P.reglages.decalage || 0;
      let debut = null;
      for (const c of liste) { const d = a * c.debut + b; if (d <= t - 1) debut = d; else break; }
      if (debut !== null) cible = Math.max(0, debut - 0.3);
    }
    v.currentTime = cible;
    if (v.paused) v.play().catch(() => {});
    if (C.affichage) C.affichage.signaler('↺ Réplique rejouée', 1500);
  }
  async function commande(nom) {
    if (nom === 'basculer') {   // comme l'interrupteur du panneau : retenu pour ce site
      if (C.mode !== 'arret') { P.reglages.actif = false; C.eteint = true; arreter(); } else await appliquer({ actif: true });
      await sauverSite();
      return;
    }
    if (C.mode === 'arret') return;
    if (nom === 'rejouer') rejouer();
    else if (nom === 'plus-tot') reglerDecalage((+P.reglages.decalage || 0) - 0.1);
    else if (nom === 'plus-tard') reglerDecalage((+P.reglages.decalage || 0) + 0.1);
  }

  // ---------- Glisser-déposer un fichier sur la vidéo ----------
  const aDesFichiers = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  function surLaVideo(e) {
    if (!C.video) return false;
    const r = C.video.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  let minuterieDepot = 0;
  document.addEventListener('dragover', (e) => {
    if (!aDesFichiers(e) || !surVideo() || !surLaVideo(e)) { if (C.affichage) C.affichage.zoneDepot(false); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const a = assurerAffichage();
    if (a) { a.zoneDepot(true); if (C.mode === 'arret') { a.positionner(); } }
    clearTimeout(minuterieDepot);
    minuterieDepot = setTimeout(() => { if (C.affichage) C.affichage.zoneDepot(false); }, 400);
  }, true);
  document.addEventListener('drop', async (e) => {
    if (!aDesFichiers(e) || !C.video || !surLaVideo(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (C.affichage) C.affichage.zoneDepot(false);
    const fichier = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!fichier) return;
    if (!/\.(srt|vtt)$/i.test(fichier.name)) { assurerAffichage(); etat('erreur', 'Format non pris en charge : choisis un fichier .srt ou .vtt.'); return; }
    chargerFichier(fichier.name, await fichier.text());
  }, true);

  Object.assign(P, { commande });
})();
