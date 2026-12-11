// Module « nouveautes » : la logique pure (aucun accès à la page), testée avec node:test.

             
                                                                                                                          
                    

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export function lireVersion(v         )                                  {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

/** -1, 0 ou 1. Une version illisible passe avant toutes les autres. */
export function comparerVersions(a        , b        )         {
  const x = lireVersion(a);
  const y = lireVersion(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  return 0;
}

/** « 1.2.0 » → « 1.2 » ; « 1.2.3 » reste « 1.2.3 ». */
export function versionCourte(v        )         {
  const x = lireVersion(v);
  if (!x) return v;
  return x[2] === 0 ? `${x[0]}.${x[1]}` : `${x[0]}.${x[1]}.${x[2]}`;
}

/** Garde ce qui est lisible, du plus récent au plus ancien. Un fichier abîmé ne casse jamais l'app. */
export function normaliser(brut         )                           {
  if (!brut || typeof brut !== 'object') return null;
  const f = brut                              ;
  if (!Array.isArray(f.versions)) return null;
  const versions = f.versions
    .filter((v)                         => !!v && typeof v === 'object' && !!lireVersion(v.version) && typeof v.resume === 'string')
    .map((v) => ({
      ...v,
      pages: Array.isArray(v.pages) ? v.pages.filter((p) => p && typeof p.titre === 'string' && typeof p.texte === 'string') : [],
      aussi: Array.isArray(v.aussi) ? v.aussi.filter((a) => a && typeof a.texte === 'string') : [],
    }))
    .sort((a, b) => comparerVersions(b.version, a.version));
  const visites = Array.isArray(f.visites)
    ? f.visites
        .filter((v)              => !!v && typeof v.id === 'string' && Array.isArray(v.etapes))
        .map((v) => ({ ...v, etapes: v.etapes.filter((e) => e && typeof e.id === 'string' && typeof e.titre === 'string') }))
    : [];
  return { app: String(f.app ?? ''), versions, visites };
}

// ---------------------------------------------------------------------------
// Que montrer ?
// ---------------------------------------------------------------------------

const norme = (t        ) => String(t).trim().toUpperCase();

function aussiDe(v                   , mien             )                {
  return (v.aussi ?? []).map((a) => ({
    ...a,
    version: v.version,
    aMoi: (a.tickets ?? []).find((t) => mien.has(norme(t))) ?? null,
  }));
}

/** Les versions publiées jusqu'à celle de l'app (une entrée plus récente que l'app attend sa mise en ligne). */
export function versionsJusqua(f                   , versionApp        )                      {
  return f.versions.filter((v) => comparerVersions(v.version, versionApp) <= 0);
}

/**
 * Ce qui a changé depuis `vu` : les pages de la plus récente version qui en a, ses petites choses,
 * mes tickets réglés dans les autres, et une ligne par autre version manquée.
 * Sans page : seulement si un correctif règle un de MES tickets ; sinon null (rien ne s'ouvre).
 */
export function contenuDepuis(f                   , versionApp        , vu        , mesTickets          )                 {
  const plage = versionsJusqua(f, versionApp).filter((v) => comparerVersions(v.version, vu) > 0);
  if (!plage.length) return null;
  const mien = new Set(mesTickets.map(norme));
  const avecPages = plage.find((v) => (v.pages ?? []).length > 0);
  if (avecPages) {
    const aussi = plage.flatMap((v) => aussiDe(v, mien).filter((a) => v === avecPages || a.aMoi));
    return { version: avecPages, pages: avecPages.pages ?? [], aussi, manquees: plage.filter((v) => v !== avecPages) };
  }
  const tout = plage.flatMap((v) => aussiDe(v, mien));
  const derniere = plage[0];
  if (!derniere || !tout.some((a) => a.aMoi)) return null;
  return { version: derniere, pages: [], aussi: tout, manquees: [] };
}

/** Les nouveautés d'une version précise (première visite d'une app déjà utilisée). */
export function contenuDeVersion(f                   , version        , mesTickets          )                 {
  const v = f.versions.find((x) => comparerVersions(x.version, version) === 0);
  if (!v || !(v.pages ?? []).length) return null;
  return { version: v, pages: v.pages ?? [], aussi: aussiDe(v, new Set(mesTickets.map(norme))), manquees: [] };
}

/** Ouverture à la main (menu d'aide) : comme à l'ouverture automatique, sinon la dernière version qui a des pages. */
export function contenuManuel(f                   , versionApp        , avant               , mesTickets          )                 {
  const depuis = avant ? contenuDepuis(f, versionApp, avant, mesTickets) : null;
  if (depuis) return depuis;
  const derniere = versionsJusqua(f, versionApp).find((v) => (v.pages ?? []).length > 0);
  return derniere ? contenuDeVersion(f, derniere.version, mesTickets) : null;
}

export function visitePrincipale(f                          )                {
  return f?.visites?.find((v) => v.etapes.length > 0) ?? null;
}

/**
 * La décision à l'ouverture de l'app.
 * - Première fois (rien en mémoire) : l'accueil s'il y a une visite, sinon rien (et la version est marquée vue).
 * - Même version, ou retour en arrière : rien.
 * - Versions manquées : la fenêtre, si une a des pages ou règle un de mes tickets ; sinon rien, et rien n'est marqué vu
 *   (les correctifs seuls s'afficheront dans « Depuis ta dernière visite » de la prochaine vraie nouveauté).
 */
export function decider(
  f                   ,
  versionApp        ,
  etat                                             ,
  premiere                                    = 'accueil',
)           {
  if (!lireVersion(versionApp)) return { genre: 'rien', marquerVu: false };
  if (etat.vu === null || !lireVersion(etat.vu)) {
    const visite = visitePrincipale(f);
    if (etat.vu === null && premiere === 'accueil' && visite) return { genre: 'accueil', visite };
    if (etat.vu === null && premiere === 'nouveautes') {
      const contenu = contenuDeVersion(f, versionApp, etat.mesTickets);
      if (contenu) return { genre: 'nouveautes', contenu };
    }
    return { genre: 'rien', marquerVu: true };
  }
  if (comparerVersions(etat.vu, versionApp) >= 0) return { genre: 'rien', marquerVu: false };
  const contenu = contenuDepuis(f, versionApp, etat.vu, etat.mesTickets);
  return contenu ? { genre: 'nouveautes', contenu } : { genre: 'rien', marquerVu: false };
}

/** « id » ou « id#etape ». Avec « id » seul, un ancien utilisateur ne voit que les étapes neuves depuis `avant`. */
export function trouverVisite(f                          , ref                    , avant                = null)                                                   {
  if (!f) return null;
  const [id, etapeId] = String(ref ?? '').split('#');
  const visite = id ? f.visites?.find((v) => v.id === id) : visitePrincipale(f);
  if (!visite || !visite.etapes.length) return null;
  if (etapeId) {
    const etape = visite.etapes.find((e) => e.id === etapeId);
    return etape ? { visite, etapes: [etape] } : null;
  }
  const neuves = etapesNeuves(visite, avant);
  return { visite, etapes: neuves.length ? neuves : visite.etapes };
}

/** Les étapes apparues après la version `avant` (toutes si `avant` est inconnu). */
export function etapesNeuves(visite        , avant               )                {
  if (!avant || !lireVersion(avant)) return visite.etapes;
  return visite.etapes.filter((e) => !!e.depuis && comparerVersions(e.depuis, avant) > 0);
}

// ---------------------------------------------------------------------------
// Pages exclues, saisie en cours
// ---------------------------------------------------------------------------

/** « /connexion » (exact), « /public/* » (et tout ce qu'il contient) ou une RegExp. */
export function routeExclue(route        , exclues                         = [])          {
  return exclues.some((r) => {
    if (r instanceof RegExp) return r.test(route);
    if (r.endsWith('/*')) {
      const base = r.slice(0, -2);
      return route === base || route.startsWith(base + '/');
    }
    return route === r;
  });
}

// ---------------------------------------------------------------------------
// Visite : où poser la bulle, le voile troué
// ---------------------------------------------------------------------------

const borne = (v        , min        , max        ) => Math.max(min, Math.min(max, v));

/** Agrandit un rectangle de `m` pixels de chaque côté. */
export function gonfler(r      , m        )       {
  return { left: r.left - m, top: r.top - m, width: r.width + 2 * m, height: r.height + 2 * m };
}

/**
 * Pose la bulle à côté de la cible, du côté demandé s'il y a la place, sinon du côté qui en a le plus.
 * Reste toujours dans l'écran ; la flèche vise le milieu de la cible.
 */
export function placerBulle(
  cible             ,
  bulle                                   ,
  vue                                   ,
  cote       = 'auto',
  ecart = 16,
  marge = 12,
)        {
  const bw = bulle.width;
  const bh = bulle.height;
  const maxLeft = Math.max(marge, vue.width - bw - marge);
  const maxTop = Math.max(marge, vue.height - bh - marge);
  if (!cible) return { left: borne((vue.width - bw) / 2, marge, maxLeft), top: borne((vue.height - bh) / 2, marge, maxTop), cote: 'centre', fleche: null };

  const droiteCible = cible.left + cible.width;
  const basCible = cible.top + cible.height;
  const place = {
    bas: vue.height - basCible - ecart - marge - bh,
    haut: cible.top - ecart - marge - bh,
    droite: vue.width - droiteCible - ecart - marge - bw,
    gauche: cible.left - ecart - marge - bw,
  };
  const ordre                            = ['bas', 'haut', 'droite', 'gauche'];
  let choix                    ;
  if (cote !== 'auto' && place[cote] >= 0) choix = cote;
  else choix = ordre.find((c) => place[c] >= 0) ?? (place.bas >= place.haut ? 'bas' : 'haut');

  const milieuX = cible.left + cible.width / 2;
  const milieuY = cible.top + cible.height / 2;
  let left        ;
  let top        ;
  if (choix === 'bas' || choix === 'haut') {
    left = borne(milieuX - bw / 2, marge, maxLeft);
    top = choix === 'bas' ? basCible + ecart : cible.top - ecart - bh;
    top = borne(top, marge, maxTop);
    return { left, top, cote: choix, fleche: borne(milieuX - left, 18, bw - 18) };
  }
  top = borne(milieuY - bh / 2, marge, maxTop);
  left = choix === 'droite' ? droiteCible + ecart : cible.left - ecart - bw;
  left = borne(left, marge, maxLeft);
  return { left, top, cote: choix, fleche: borne(milieuY - top, 18, bh - 18) };
}

/** Le voile de la visite : tout l'écran, troué (règle evenodd) autour de la cible, coins arrondis. */
export function cheminVoile(largeur        , hauteur        , trou             , rayon = 12)         {
  const fond = `M0 0H${largeur}V${hauteur}H0Z`;
  if (!trou) return fond;
  const { left: x, top: y, width: w, height: h } = trou;
  const k = Math.max(0, Math.min(rayon, w / 2, h / 2));
  const n = (v        ) => Math.round(v * 10) / 10;
  return `${fond}M${n(x + k)} ${n(y)}H${n(x + w - k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + w)} ${n(y + k)}V${n(y + h - k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + w - k)} ${n(y + h)}H${n(x + k)}A${n(k)} ${n(k)} 0 0 1 ${n(x)} ${n(y + h - k)}V${n(y + k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + k)} ${n(y)}Z`;
}

// ---------------------------------------------------------------------------
// File d'attente hors ligne : 5 messages au plus, gardés 7 jours
// ---------------------------------------------------------------------------

export const FILE_MAX = 5;
export const FILE_JOURS = 7;

export function purgerFile(file             , maintenant = Date.now())              {
  const limite = maintenant - FILE_JOURS * 24 * 3600 * 1000;
  return (Array.isArray(file) ? file : []).filter((e) => e && e.corps && Date.parse(e.depuis) >= limite);
}

/** Ajoute un message (sans sa capture : trop lourde pour l'appareil) ; le plus ancien part si la file est pleine. */
export function ajouterALaFile(file             , corps                    , maintenant = Date.now())              {
  const propre = purgerFile(file, maintenant);
  propre.push({ corps: { ...corps, capture: null }, depuis: new Date(maintenant).toISOString() });
  return propre.slice(-FILE_MAX);
}
