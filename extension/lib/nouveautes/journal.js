// Module « nouveautes » : les 20 dernières erreurs de la page, masquées, pour accompagner un signalement.
// Rien ne part tout seul : le journal n'est lu que si la personne envoie un message.

                                                
import { masquer } from './contexte.js';

                          
                          
                  
 

// Le nom du fichier seul : ni l'adresse, ni ce qui suit « ? » ou « # » (un jeton peut s'y trouver).
const fichier = (u        ) => masquer((String(u ?? '').split(/[?#]/)[0] ?? '').split('/').pop() || '', 80);

export function demarrerJournal(max = 20)          {
  const entrees                  = [];
  const noter = (genre                        , message        ) => {
    const propre = masquer(message);
    if (!propre || entrees[entrees.length - 1]?.message === propre) return;
    entrees.push({ quand: new Date().toISOString(), genre, message: propre });
    if (entrees.length > max) entrees.shift();
  };

  const surErreur = (e       ) => {
    if (e instanceof ErrorEvent) {
      const ou = e.filename ? ` (${fichier(e.filename)}:${e.lineno})` : '';
      noter('erreur', `${e.message || 'Erreur'}${ou}`);
      return;
    }
    const cible = e.target                                                          ;
    if (cible && cible !== (window           ) && cible.tagName) {
      noter('ressource', `Ressource introuvable : ${cible.tagName.toLowerCase()} ${fichier(cible.src || cible.href || '')}`);
    }
  };
  const surPromesse = (e                       ) => {
    const r = e.reason;
    noter('promesse', r instanceof Error ? `${r.name}: ${r.message}` : `Promesse rejetée : ${String(r)}`);
  };

  window.addEventListener('error', surErreur, true);
  window.addEventListener('unhandledrejection', surPromesse);
  return {
    lire: () => entrees.slice(),
    arreter() {
      window.removeEventListener('error', surErreur, true);
      window.removeEventListener('unhandledrejection', surPromesse);
    },
  };
}
