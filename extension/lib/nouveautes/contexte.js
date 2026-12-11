// Module « nouveautes » : ce qui accompagne un signalement, sans rien de personnel (logique pure, testée).

/** Un mot qui ressemble à une adresse (il a un « / ») perd ce qui suit son premier « ? » ou « # ». */
const sansParametres = (mot        )         => {
  const i = mot.search(/[?#]/);
  return i > 0 && mot.slice(0, i).includes('/') ? mot.slice(0, i) : mot;
};

/**
 * Retire d'un message d'erreur ce qui pourrait être personnel ou secret : paramètres d'adresse, jetons, courriels,
 * téléphones. L'entrée est coupée AVANT toute expression (au dernier blanc, jamais au milieu d'un courriel), et
 * aucune expression ne revient en arrière sans fin : une erreur de 100 000 caractères (une image en « data: »…)
 * ne gèle pas l'onglet.
 */
export function masquer(texte         , max = 300)         {
  let t = String(texte ?? '');
  const entree = max * 3;
  if (t.length > entree) {
    t = t.slice(0, entree);
    const blanc = Math.max(t.lastIndexOf(' '), t.lastIndexOf('\n'), t.lastIndexOf('\t'));
    t = blanc > 0 ? `${t.slice(0, blanc)} […]` : '[coupé]';
  }
  return t
    .replace(/[^\s"'<>]+/g, sansParametres)
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[jeton]')
    .replace(/\bBearer\s+[\w.~+/-]+=*/gi, 'Bearer [jeton]')
    .replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/gi, '[courriel]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[jeton]')
    .replace(/(^|\D)(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g, '$1[téléphone]')   // sans recherche en arrière : iOS < 16.4
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

                  
                
                  
 

const MARQUES                          = [
  [/Microsoft Edge/i, 'Edge'],
  [/Opera/i, 'Opera'],
  [/Brave/i, 'Brave'],
  [/Google Chrome/i, 'Chrome'],
  [/Chromium/i, 'Chromium'],
];

/** « Edge 131 » et « Windows » à partir de l'agent utilisateur (et des marques du navigateur, quand il les donne). */
export function lireNavigateur(ua        , marques           = [])                                          {
  let navigateur = '';
  for (const [motif, nom] of MARQUES) {
    const m = marques.find((x) => motif.test(x.brand));
    if (m) {
      navigateur = `${nom} ${parseInt(m.version, 10) || ''}`.trim();
      break;
    }
  }
  if (!navigateur) {
    const essais                          = [
      [/Edg(?:A|iOS)?\/(\d+)/, 'Edge'],
      [/OPR\/(\d+)/, 'Opera'],
      [/FxiOS\/(\d+)/, 'Firefox'],
      [/Firefox\/(\d+)/, 'Firefox'],
      [/CriOS\/(\d+)/, 'Chrome'],
      [/Chrome\/(\d+)/, 'Chrome'],
      [/Version\/(\d+)(?:\.\d+)*.*Safari/, 'Safari'],
    ];
    for (const [motif, nom] of essais) {
      const m = motif.exec(ua);
      if (m) {
        navigateur = `${nom} ${m[1]}`;
        break;
      }
    }
  }
  let systeme = 'Inconnu';
  let m                        ;
  if ((m = /(?:iPhone|iPad|iPod).*?OS (\d+)_/.exec(ua))) systeme = `iOS ${m[1]}`;
  else if ((m = /Android (\d+)/.exec(ua))) systeme = `Android ${m[1]}`;
  else if (/Windows NT/.test(ua)) systeme = 'Windows';
  else if (/CrOS/.test(ua)) systeme = 'ChromeOS';
  else if (/Mac OS X/.test(ua)) systeme = 'macOS';
  else if (/Linux/.test(ua)) systeme = 'Linux';
  return { navigateur: navigateur || 'Inconnu', systeme };
}

/** Windows 10 et 11 ont le même agent utilisateur : seule la version de la plateforme (13 et plus) dit Windows 11. */
export function windowsSelonVersion(versionPlateforme                    )         {
  const majeure = parseInt(String(versionPlateforme ?? ''), 10);
  if (Number.isNaN(majeure)) return 'Windows';
  return majeure >= 13 ? 'Windows 11' : 'Windows 10';
}
