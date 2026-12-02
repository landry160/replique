// Le cadre de l'onglet qui a LA vidéo : la plus grande, en lecture de préférence, et celle où Réplique tourne.
// Commun au panneau et au texte complet (pour qu'ils parlent toujours de la même vidéo).
(function (g) {
  'use strict';
  const STP = g.STP = g.STP || {};
  STP.choisirCadre = function (cadres) {
    let meilleur = null, max = -1;
    for (const c of Object.values(cadres || {})) {
      if (!c || !c.video) continue;
      const s = c.video.largeur * c.video.hauteur * (c.video.lecture ? 2 : 1) * (c.mode !== 'arret' ? 4 : 1);
      if (s > max) { max = s; meilleur = c; }
    }
    return meilleur;
  };
})(globalThis);
