// Module « nouveautes » : tous les mots de l'interface, au même endroit (français du Québec, tutoiement).
// Une app qui vouvoie ou qui nomme autrement une chose passe ses mots par l'option `textes`.

const pluriel = (n        , un        , plusieurs        ) => (n === 1 ? un : plusieurs);

export const TEXTES = {
  // Bouton et menu d'aide
  aide: 'Aide',
  aideEtiquette: 'Aide : nouveautés, visite guidée, signaler un problème',
  /** Le même nom quand l'app n'a pas (encore) « Signaler » : on n'annonce pas ce que le menu n'a pas. */
  aideEtiquetteSansSignaler: 'Aide : nouveautés et visite guidée',
  aideNeuf: 'Aide : des nouveautés à voir',
  nouveautes: 'Nouveautés',
  nouveautesSous: (version        ) => `Ce qui change dans la ${version}`,
  visite: 'Visite guidée',
  visiteSous: (titre        , duree         ) => (duree ? `${titre}, ${duree}` : titre),
  signaler: 'Signaler un problème',
  signalerSous: 'Un bogue, une idée, une question',
  versionPied: (version        ) => `Version ${version}`,
  toutesVersions: 'Toutes les versions',

  // Fenêtre des nouveautés
  puceVersion: (version        ) => `Version ${version}`,
  // Page « En bref » (deux nouveautés ou plus) : le titre en deux morceaux, le second en couleur.
  enBrefTitre: (nom        , version        )                   => ['Ce qui change dans ', `${nom} ${version}`],
  enBrefSous: (n        ) => `${['', 'Une', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six'][n] ?? n} nouveautés. Une minute pour les voir.`,
  enBref: 'En bref',
  commencer: 'Commencer',
  voir: 'Voir',
  voirEtiquette: (titre        ) => `Voir la nouveauté : ${titre}`,
  fermer: 'Fermer',
  retourNouveautes: 'Retour aux nouveautés',
  agrandir: 'Agrandir',
  agrandirEtiquette: (titre        ) => `Agrandir l’image : ${titre}`,
  imageAbsente: 'Image indisponible',
  genres: { nouveau: 'Nouveau', ameliore: 'Amélioré', corrige: 'Corrigé' },
  pourToi: 'Pour toi :',
  montreMoi: 'Montre-moi',
  essayer: 'Essayer',
  precedent: 'Précédent',
  suivant: 'Suivant',
  termine: 'Terminé',
  compteur: (n        , total        ) => `${n} sur ${total}`,
  clavierTourner: 'pour tourner',
  clavierFermer: 'pour fermer',
  etAussi: 'Et aussi',
  corrigeDans: (version        ) => `Corrigé dans la ${version}`,
  aussiDans: (version        ) => `Aussi dans la ${version}`,
  depuisVisite: 'Depuis ta dernière visite',
  versionsSautees: (n        ) => `Tu as sauté ${n} ${pluriel(n, 'version', 'versions')}`,
  voirToutes: 'Voir toutes les versions',
  tuLavaisSignale: 'Tu l’avais signalé',
  merci: 'merci !',
  taVersion: 'Ta version',
  revoir: 'Revoir les nouveautés',

  // Accueil d'une nouvelle personne
  bienvenue: (nom        ) => `Bienvenue dans ${nom}`,
  bienvenueSous: (duree         ) => `Un tour rapide${duree ? ` (${duree})` : ''} pour trouver l’essentiel.`,
  faireLeTour: 'Faire le tour',
  plusTard: 'Plus tard',

  // Visite guidée
  visiteEtape: (n        , total        ) => `étape ${n} sur ${total}`,
  visiteAttente: 'Un instant…',
  fermerVisite: 'Fermer la visite',
  passer: 'Passer',

  // Signaler un problème
  types: { probleme: 'Problème', idee: 'Idée', question: 'Question' },
  typeEtiquette: 'Type de message',
  questions: { probleme: 'Qu’est-ce qui se passe ?', idee: 'Quelle est ton idée ?', question: 'Quelle est ta question ?' },
  bloquant: 'Ça m’empêche de travailler',
  capture: 'Joindre une capture de l’écran',
  captureImage: 'Joindre une image',
  captureChoisir: 'Choisir',
  imageIllisible: 'Cette image ne s’ouvre pas. Essaie une capture en PNG ou en JPEG.',
  captureRefaire: 'Refaire',
  captureRetirer: 'Retirer',
  captureRefusee: 'Pas de capture : le partage a été annulé.',
  captureEcran: 'L’écran entier peut montrer autre chose : partage plutôt cet onglet ou cette fenêtre.',
  noteFlou: 'Les zones privées sont floutées.',
  contexteTitre: 'Ce qui part avec ton message',
  elements: (n        ) => `${n} ${pluriel(n, 'élément', 'éléments')}`,
  ctx: { app: 'App', ecran: 'Écran', navigateur: 'Navigateur', taille: 'Taille d’écran', theme: 'Thème', erreurs: 'Erreurs de la page', compte: 'Compte' },
  erreursValeur: (n        ) => (n === 0 ? 'Aucune' : `${n} (messages seulement)`),
  themes: { clair: 'Clair', sombre: 'Sombre' },
  compteLie: 'Lié, pour te prévenir',
  noteSansNom: 'Ton nom n’est jamais joint.',
  noteCompte: 'Lié à ton compte, pour te prévenir quand c’est réglé.',
  annuler: 'Annuler',
  envoyer: 'Envoyer',
  envoi: 'Envoi…',
  dicter: 'Dicter',
  courriel: 'Ton courriel (facultatif)',
  courrielAide: 'Seulement pour te répondre.',
  messageVide: 'Écris quelques mots avant d’envoyer.',
  erreurEnvoi: 'L’envoi n’a pas marché. Réessaie dans un instant.',

  // Reçu
  recu: 'C’est reçu, merci',
  recuTexte: 'Garde ce numéro. Tu verras ici quand ce sera réglé.',
  suivi: ['Reçu · à l’instant', 'En cours', 'Réglé dans une prochaine version'],
  copier: 'Copier le numéro',
  copie: 'Copié',
  retourA: (nom        ) => `Retour à ${nom}`,

  // Hors ligne
  enAttente: 'Pas de réseau pour l’instant',
  enAttenteTexte: 'Ton message est gardé sur cet appareil, sans la capture. Il partira tout seul au retour du réseau.',
};

                                   

/** Les mêmes mots au vouvoiement (le salon, une app pour des clientes) : `textes: VOUVOIEMENT`. */
export const VOUVOIEMENT                  = {
  pourToi: 'Pour vous :',
  montreMoi: 'Montrez-moi',
  essayer: 'Essayer',
  depuisVisite: 'Depuis votre dernière visite',
  versionsSautees: (n        ) => `Vous avez sauté ${n} ${pluriel(n, 'version', 'versions')}`,
  tuLavaisSignale: 'Vous l’aviez signalé',
  taVersion: 'Votre version',
  questions: { probleme: 'Qu’est-ce qui se passe ?', idee: 'Quelle est votre idée ?', question: 'Quelle est votre question ?' },
  imageIllisible: 'Cette image ne s’ouvre pas. Essayez une capture en PNG ou en JPEG.',
  captureEcran: 'L’écran entier peut montrer autre chose : partagez plutôt cet onglet ou cette fenêtre.',
  contexteTitre: 'Ce qui part avec votre message',
  compteLie: 'Lié, pour vous prévenir',
  noteSansNom: 'Votre nom n’est jamais joint.',
  noteCompte: 'Lié à votre compte, pour vous prévenir quand c’est réglé.',
  courriel: 'Votre courriel (facultatif)',
  courrielAide: 'Seulement pour vous répondre.',
  messageVide: 'Écrivez quelques mots avant d’envoyer.',
  erreurEnvoi: 'L’envoi n’a pas marché. Réessayez dans un instant.',
  recuTexte: 'Gardez ce numéro. Vous verrez ici quand ce sera réglé.',
  enAttenteTexte: 'Votre message est gardé sur cet appareil, sans la capture. Il partira tout seul au retour du réseau.',
};

/** Les mots de l'app : TEXTES, avec ses remplacements (les groupes comme `genres` se fusionnent clé par clé). */
export function fusionnerTextes(remplacements                  = {})         {
  const sortie                          = { ...TEXTES };
  for (const [cle, valeur] of Object.entries(remplacements)) {
    const base = (TEXTES                           )[cle];
    const groupe = base && typeof base === 'object' && !Array.isArray(base);
    sortie[cle] = groupe && valeur && typeof valeur === 'object' ? { ...(base          ), ...(valeur          ) } : valeur;
  }
  return sortie          ;
}

/** « 2026-12-10 » → « 10 décembre 2026 » (ou « 10 déc. » en court), sans décalage de fuseau. */
export function dateLisible(iso        , court = false)         {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return iso ?? '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const texte = new Intl.DateTimeFormat('fr-CA', court ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  return texte.replace(/^1 /, '1er ');
}
