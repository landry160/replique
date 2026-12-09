// Trouver la vidéo principale de la page, même cachée dans une ombre.
(() => {
  'use strict';
  const STP = globalThis.STP, P = STP && STP.page;
  if (!P) return;   // déjà actif dans ce cadre (voir page/etat.js)
  const { C, rapporter } = P;

  // ---------- Trouver la vidéo principale ----------
  function toutesLesVideos(profond) {
    const liste = Array.from(document.getElementsByTagName('video'));
    if ((profond || !liste.length) && document.body) {
      const pile = [document.body];
      let n = 0;
      while (pile.length && n < 6000) {
        const el = pile.pop(); n++;
        if (el.shadowRoot) { for (const v of el.shadowRoot.querySelectorAll('video')) { liste.push(v); brancherOmbre(v); } pile.push(...el.shadowRoot.children); }
        pile.push(...el.children);
      }
    }
    return [...new Set(liste)];
  }
  // Vidéo dans un composant à « ombre » (shadow DOM), comme le lecteur d'Internet Archive (vu le 27 nov.) : ses
  // événements (playing, pause…) ne sortent pas de l'ombre, nos écouteurs du document ne les entendent pas. On les
  // pose sur la vidéo elle-même, une fois.
  const ombresBranchees = new WeakSet();
  function brancherOmbre(v) {
    if (ombresBranchees.has(v)) return;
    ombresBranchees.add(v);
    for (const [type, f] of Object.entries(P.ECOUTEURS_VIDEO)) v.addEventListener(type, f);
  }
  function score(v) {
    const r = v.getBoundingClientRect();
    if (r.width < 160 || r.height < 90) return 0;
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    let s = Math.max(w * h, 1);
    if (!v.paused && !v.ended) s *= 2;
    if (v.readyState >= 2) s *= 1.2;
    return s;
  }
  function videoPrincipale(profond) {
    let meilleure = null, max = 0;
    for (const v of toutesLesVideos(profond)) { const s = score(v); if (s > max) { max = s; meilleure = v; } }
    return meilleure;
  }
  function surVideo(profond) {
    // Pendant les sous-titres, on garde la même vidéo tant qu'elle est là (pas de saut vers une pub ou un aperçu)
    const garder = C.video && C.video.isConnected && C.mode !== 'arret' && score(C.video) > 0;
    const v = garder ? C.video : videoPrincipale(profond);
    if (v !== C.video) {
      const avant = C.video;
      C.video = v;
      if (v && C.mode !== 'arret' && avant) P.demarrer();
      else if (v && P.peutDemarrerSeul(v)) P.demarrer();   // trouvée alors qu'elle joue déjà (vidéo dans une ombre, trouvée tard)
      if (!v && avant) P.arreter(true);
      rapporter(true);
    }
    return C.video;
  }

  Object.assign(P, { surVideo });
})();
