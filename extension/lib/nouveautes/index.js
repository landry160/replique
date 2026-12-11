// Module « nouveautes » de l'atelier (skill nouveautes), à copier tel quel dans chaque app.
// Le chef d'orchestre : accueil, puis nouveautés, puis visite ; une seule chose ouverte à la fois ; jamais pendant une saisie,
// en démo ou sur une page exclue ; toute attente est bornée.

                                                                                                                                  
                                          
import { contenuManuel, decider, normaliser, routeExclue, trouverVisite, versionCourte } from './logique.js';
import { creerStockage } from './stockage.js';
import { demarrerJournal } from './journal.js';
import { fusionnerTextes } from './textes.js';
import { estSaisie } from './dom.js';
import { ouvrirAccueil, ouvrirFenetre } from './fenetre.js';
import { lancerVisite as jouerVisite } from './visite.js';
import { ouvrirMenu, preparerBouton } from './aide.js';
import { ouvrirSignaler as ouvrirTiroir, viderFile } from './signaler.js';

                                
export { clesGardees } from './stockage.js';
export { TEXTES } from './textes.js';

/** Le thème de la page : color-scheme de <html>, puis son data-theme ou sa classe, puis le système. */
export function themeDeLaPage()        {
  const html = document.documentElement;
  const cs = getComputedStyle(html).colorScheme || '';
  if (/dark/.test(cs) && !/light/.test(cs)) return 'sombre';
  if (/light/.test(cs) && !/dark/.test(cs)) return 'clair';
  const marque = `${html.dataset.theme ?? ''} ${html.className}`;
  if (/\b(dark|sombre)\b/.test(marque)) return 'sombre';
  if (/\b(light|clair)\b/.test(marque)) return 'clair';
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
}

export function demarrerNouveautes(o                   )             {
  const journal = demarrerJournal();
  const stockage = creerStockage(o.app);
  const t = fusionnerTextes(o.textes);
  // Sans « Signaler », le nom du bouton ne l'annonce pas (un lecteur d'écran dirait une fonction absente du menu).
  if (!o.signaler && !o.textes?.aideEtiquette) t.aideEtiquette = t.aideEtiquetteSansSignaler;
  const adresse = new URL(o.donnees ?? '/nouveautes/nouveautes.json', location.href);
  const route = () => (o.route ? o.route() : location.pathname);
  const enDemo = () => (o.enDemo ? o.enDemo() : document.documentElement.dataset.donnees === 'demo');
  const ctx             = { t, nom: o.nom, theme: o.theme ?? themeDeLaPage, image: (c) => new URL(c, adresse).href };

  let fichier                           = null;
  let chargement                                           = null;
  let ouvert                            = null;
  let enAttente = false;
  let arrete = false;
  let essais = 0;
  let minuterie = 0;
  let neuf = false;
  let aVoir = 0;
  let fermeMenu = -Infinity; // jamais fermé : un clic juste après le chargement (performance.now() < 350 ms) ouvre le menu
  const boutons = new Set             ();
  const nettoyages                    = [];

  const mesTickets = () => stockage.lire             ('tickets', []).map((x) => x.numero);
  const lireVu = () => stockage.lire               ('vu', null);

  function charger()                                    {
    if (fichier) return Promise.resolve(fichier);
    if (o.contenu !== undefined) return Promise.resolve((fichier = normaliser(o.contenu)));
    chargement ??= fetch(adresse, { cache: 'no-cache', credentials: 'same-origin', signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (fichier = normaliser(j)))
      .catch(() => null)
      .finally(() => {
        chargement = null;
      });
    return chargement;
  }

  function marquerNeuf(v         , n = 0) {
    neuf = v;
    aVoir = v ? n : 0;
    for (const b of boutons) {
      b.toggleAttribute('data-nv-neuf', v);
      b.setAttribute('aria-label', v ? t.aideNeuf : t.aideEtiquette);
    }
  }

  /** Une saisie, une fenêtre de l'app ou un de nos écrans est ouvert : on attend. */
  function occupe()          {
    if (ouvert || o.occupe?.()) return true;
    if (estSaisie(document.activeElement)) return true;
    return !!document.querySelector('dialog[open]:not(.nv), [aria-modal="true"]:not(.nv)');
  }

  function ouvrir(handle                    ) {
    ouvert = handle;
  }

  /** Un écran du module vient de se fermer : on reprend ce qui attendait. */
  function liberer() {
    ouvert = null;
    if (enAttente && !arrete) {
      enAttente = false;
      window.setTimeout(() => void verifier(), 400);
    }
  }

  function reessayer() {
    if (essais++ >= 30) return; // une minute au plus ; la pastille du bouton reste
    window.clearTimeout(minuterie);
    minuterie = window.setTimeout(() => void verifier(), 2000);
  }

  async function verifier()                {
    if (arrete) return;
    if (ouvert) {
      enAttente = true;
      return;
    }
    const vu = lireVu();
    if (vu === o.version) return marquerNeuf(false);
    const f = await charger();
    if (!f || arrete) return;
    const d = decider(f, o.version, { vu, mesTickets: mesTickets() }, o.premiereVisite ?? 'accueil');
    if (d.genre === 'rien') {
      if (d.marquerVu) stockage.ecrire('vu', o.version);
      return marquerNeuf(false);
    }
    marquerNeuf(d.genre === 'nouveautes', d.genre === 'nouveautes' ? Math.max(1, d.contenu.pages.length) : 0);
    if (enDemo() || routeExclue(route(), o.routesExclues)) return;
    if (occupe()) return reessayer();
    essais = 0;
    stockage.ecrire('avant', vu);
    stockage.ecrire('vu', o.version);
    marquerNeuf(false);
    if (d.genre === 'accueil') accueil(d.visite);
    else montrerFenetre(d.contenu, f);
  }

  function montrerFenetre(contenu                , f                   , vue                         = 'pages') {
    ouvrir(
      ouvrirFenetre(ctx, {
        contenu,
        fichier: f,
        versionApp: o.version,
        mesTickets: mesTickets(),
        vue,
        surMontreMoi: (ref) => void lancer(ref, true),
        surEssayer: (r) => {
          if (route() !== r) void (o.naviguer ? o.naviguer(r) : location.assign(r));
        },
        surFermer: liberer,
      }),
    );
  }

  function accueil(visite        ) {
    ouvrir(
      ouvrirAccueil(ctx, {
        visite,
        surTour: () => {
          ouvert = null;
          void lancer(visite.id, false);
        },
        surPlusTard: liberer,
      }),
    );
  }

  /** neuves : seulement les étapes apparues depuis la version vue avant (« Montre-moi »). */
  async function lancer(ref                    , neuves         )                {
    if (arrete || ouvert) return;
    const f = await charger();
    const avant = neuves ? stockage.lire               ('avant', null) : null;
    const trouve = trouverVisite(f, ref ?? visitePourIci(f)?.id, avant);
    if (!trouve || ouvert) return;
    const poignee = { fermer: () => {} };
    ouvrir(poignee);
    const v = jouerVisite(ctx, {
      etapes: trouve.etapes,
      route,
      naviguer: o.naviguer,
      surFin: (fin) => {
        if (fin === 'fini') {
          const faites = stockage.lire                        ('visites', {});
          faites[trouve.visite.id] = new Date().toISOString().slice(0, 10);
          stockage.ecrire('visites', faites);
        }
        if (ouvert === poignee) liberer();
      },
    });
    poignee.fermer = () => v.arreter();
  }

  /** Plusieurs visites : celle qui commence sur la page actuelle, sinon la première. */
  function visitePourIci(f                          )                {
    const visites = (f?.visites ?? []).filter((v) => v.etapes.length);
    return visites.find((v) => v.etapes[0]?.route === route()) ?? visites[0] ?? null;
  }

  async function ouvrirNouveautes()                {
    if (arrete || ouvert) return;
    const f = await charger();
    if (!f || ouvert) return;
    const vu = lireVu();
    const reference = vu !== o.version ? vu : stockage.lire               ('avant', null);
    const c = contenuManuel(f, o.version, reference, mesTickets());
    if (vu !== o.version) {
      stockage.ecrire('avant', vu);
      stockage.ecrire('vu', o.version);
    }
    marquerNeuf(false);
    montrerFenetre(c, f, c ? 'pages' : 'historique');
  }

  async function ouvrirHistorique()                {
    if (arrete || ouvert) return;
    const f = await charger();
    if (!f || ouvert) return;
    montrerFenetre(contenuManuel(f, o.version, stockage.lire               ('avant', null), mesTickets()), f, 'historique');
  }

  function ouvrirSignaler() {
    if (arrete || ouvert || !o.signaler) return;
    ouvrir(ouvrirTiroir(ctx, { app: o.app, version: o.version, signaler: o.signaler, route, journal, stockage, surFermer: liberer }));
  }

  async function basculerMenu(b             ) {
    if (performance.now() - fermeMenu < 350 || arrete) return; // le clic qui vient de fermer le menu ne le rouvre pas
    if (ouvert) return;
    const f = await Promise.race([charger(), new Promise      ((ok) => setTimeout(() => ok(null), 1200))]);
    if (ouvert) return;
    const items             = [
      { icone: 'etincelles', titre: t.nouveautes, sous: t.nouveautesSous(versionCourte(o.version)), neuf, compte: aVoir || undefined, action: () => void ouvrirNouveautes() },
    ];
    const visite = visitePourIci(f ?? fichier);
    if (visite) items.push({ icone: 'boussole', titre: t.visite, sous: t.visiteSous(visite.titre, visite.duree), action: () => void lancer(visite.id, false) });
    if (o.signaler) items.push({ icone: 'bogue', titre: t.signaler, sous: t.signalerSous, action: ouvrirSignaler });
    const menu = { fermer: () => {} };
    ouvrir(menu);
    menu.fermer = ouvrirMenu(b, ctx, items, { version: o.version, surHistorique: () => void ouvrirHistorique() }, () => {
      fermeMenu = performance.now();
      if (ouvert === menu) liberer();
    });
  }

  function attacher(b             )             {
    const defaire = preparerBouton(b, ctx, () => void basculerMenu(b), () => void charger());
    boutons.add(b);
    marquerNeuf(neuf, aVoir);
    // Débranché (un composant qui se démonte), le bouton n'est plus retenu : une journée de navigation ne s'accumule pas.
    const fin = () => {
      defaire();
      boutons.delete(b);
      const i = nettoyages.indexOf(fin);
      if (i >= 0) nettoyages.splice(i, 1);
    };
    nettoyages.push(fin);
    return fin;
  }

  function bouton(conteneur                     )                    {
    const b = document.createElement('button');
    attacher(b);
    conteneur?.append(b);
    return b;
  }

  // Au retour du réseau, les messages en attente partent ; un retour arrière dans l'app relance la vérification.
  const surEnLigne = () => {
    if (o.signaler && !arrete) void viderFile(o.signaler.url, stockage);
  };
  const surRetour = () => void verifier();
  window.addEventListener('online', surEnLigne);
  window.addEventListener('popstate', surRetour);
  nettoyages.push(() => {
    window.removeEventListener('online', surEnLigne);
    window.removeEventListener('popstate', surRetour);
  });

  // On laisse l'app se dessiner avant de montrer quoi que ce soit.
  const premier = window.setTimeout(() => {
    void verifier();
    window.setTimeout(surEnLigne, 3000);
  }, 600);

  return {
    bouton,
    attacher,
    verifier,
    ouvrirNouveautes,
    ouvrirHistorique,
    lancerVisite: (ref         ) => lancer(ref, false),
    ouvrirSignaler,
    mesTickets,
    arreter() {
      arrete = true;
      window.clearTimeout(premier);
      window.clearTimeout(minuterie);
      ouvert?.fermer();
      ouvert = null;
      journal.arreter();
      for (const n of nettoyages.splice(0)) n();
    },
  };
}
