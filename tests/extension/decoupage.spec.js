// Le script de la page est découpé par métier (extension/page/, 9 déc.) : les morceaux se parlent par l'objet P. Un nom
// mal écrit, ou un morceau oublié dans le manifeste, ne se verrait qu'au moment où la page s'en sert : ici, tout de suite.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
const manifeste = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
const scripts = manifeste.content_scripts.find((c) => c.js.includes('contenu.js')).js;
const morceaux = scripts.filter((f) => !f.startsWith('lib/'));

// Ce que chaque morceau prend en haut, range dans P, et utilise par P.x (sans les commentaires)
function lire(code) {
  const c = code.split(/\r?\n/).filter((l) => !l.trim().startsWith('//')).join('\n');
  const noms = (t) => t.split(',').map((x) => x.trim()).filter(Boolean);
  const pris = [...c.matchAll(/^ {2}const \{([^}]*)\} = P;/gm)].flatMap((m) => noms(m[1]));
  const ranges = [...c.matchAll(/^ {2}Object\.assign\(P, \{([^}]*)\}\);/gm)].flatMap((m) => noms(m[1]))
    .concat([...c.matchAll(/^ {2}(?:let [^;]+; )?P\.(\w+) = /gm)].map((m) => m[1]));
  return { pris, ranges, utilises: [...new Set([...c.matchAll(/(?<![\w$.])P\.([A-Za-z]\w*)/g)].map((m) => m[1]))] };
}
function defauts(liste) {
  const deja = new Set(), tout = new Set(liste.flatMap((m) => m.ranges)), d = [];
  for (const m of liste) {
    for (const x of m.pris) if (!deja.has(x)) d.push(m.nom + ' prend « ' + x + ' » avant qu’il existe');
    for (const x of m.utilises) if (!tout.has(x)) d.push(m.nom + ' utilise P.' + x + ', que personne ne range');
    m.ranges.forEach((x) => deja.add(x));
  }
  return d;
}

test('Script de la page en morceaux : tous dans le manifeste, l’état d’abord, le départ à la fin', () => {
  expect(morceaux.filter((f) => f.startsWith('page/')).sort()).toEqual(readdirSync(join(EXT, 'page')).map((f) => 'page/' + f).sort());
  expect(morceaux[0]).toBe('page/etat.js');
  expect(scripts.at(-1)).toBe('contenu.js');
});

test('Script de la page en morceaux : chaque nom partagé existe, et assez tôt', () => {
  const liste = morceaux.map((nom) => ({ nom, ...lire(readFileSync(join(EXT, nom), 'utf8')) }));
  expect(liste.reduce((n, m) => n + m.ranges.length, 0)).toBeGreaterThan(50);   // témoin : la lecture trouve bien les noms
  expect(defauts(liste)).toEqual([]);
  // Témoin : un nom mal écrit et un ordre inversé se voient
  expect(defauts([{ nom: 'a', pris: [], ranges: ['etat'], utilises: ['etatt'] }])).toHaveLength(1);
  expect(defauts([...liste].reverse()).length).toBeGreaterThan(10);
});
