// Module « nouveautes » : la mémoire de l'appareil (localStorage), clés « <app>.nv.* ».
// La déconnexion de l'app ne doit PAS effacer ces clés : voir clesGardees().

const NOMS = ['vu', 'avant', 'visites', 'tickets', 'file']         ;
                                           

                           
                                     
                                             
                             
 

/** Les clés à garder quand l'app vide sa mémoire à la déconnexion. */
export function clesGardees(app        )           {
  return NOMS.map((n) => `${app}.nv.${n}`);
}

function zoneSure()                 {
  try {
    const z = globalThis.localStorage;
    const essai = '__nv__';
    z.setItem(essai, '1');
    z.removeItem(essai);
    return z;
  } catch {
    return null;
  }
}

/** Sans localStorage (navigation privée stricte, quota plein), la mémoire tient le temps de la page. */
export function creerStockage(app        , zone                 = zoneSure())           {
  const memoire = new Map                ();
  const cle = (nom        ) => `${app}.nv.${nom}`;
  const lireBrut = (k        ) => {
    try {
      return zone ? zone.getItem(k) : memoire.get(k) ?? null;
    } catch {
      return memoire.get(k) ?? null;
    }
  };
  return {
    lire   (nom        , defaut   )    {
      const brut = lireBrut(cle(nom));
      if (brut === null) return defaut;
      try {
        return JSON.parse(brut)     ;
      } catch {
        return defaut;
      }
    },
    ecrire(nom, valeur) {
      const texte = JSON.stringify(valeur);
      memoire.set(cle(nom), texte);
      try {
        zone?.setItem(cle(nom), texte);
      } catch {
        /* quota plein : la mémoire de la page suffit */
      }
    },
    retirer(nom) {
      memoire.delete(cle(nom));
      try {
        zone?.removeItem(cle(nom));
      } catch {
        /* rien */
      }
    },
  };
}
