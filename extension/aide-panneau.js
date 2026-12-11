// Le coin d'aide du panneau de Réplique (module « nouveautes » de l'atelier, copié dans lib/nouveautes : ne rien y
// modifier, refaire la copie pour le mettre à jour) : les nouveautés une fois par version, la visite du panneau et
// « Signaler un problème », qui part à la boîte des tickets du portail (numéro REP-…), sans nom ni compte.
import { demarrerNouveautes } from './lib/nouveautes/index.js';

// La porte d'entrée des tickets du portail : elle admet toute page d'extension pour Réplique (son adresse change à
// chaque installation sous Firefox). Elle ne peut qu'ajouter un ticket.
const TICKETS = 'https://mprlnedrtwhiikedyzjm.supabase.co/functions/v1/tickets';

const nv = demarrerNouveautes({
  app: 'replique',
  nom: 'Réplique',
  version: chrome.runtime.getManifest().version,
  // Le fichier est dans l'extension : fetch le lit sous Chrome comme sous Firefox. Images relatives à lui.
  donnees: chrome.runtime.getURL('nouveautes/nouveautes.json'),
  // Réplique est déjà utilisée : sans rien en mémoire, on voit les nouveautés de la version (pas l'accueil).
  premiereVisite: 'nouveautes',
  signaler: {
    url: TICKETS,
    // Réplique est publique, sans compte : un courriel facultatif, pour qu'on puisse répondre.
    courriel: true,
    noteFlou: 'Le nom de la vidéo et ta clé sont floutés.',
  },
});

const bouton = document.getElementById('aide');
if (bouton) nv.attacher(bouton);
