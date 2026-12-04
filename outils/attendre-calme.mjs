// Avant chaque commande de test du bouclier (registre Documents/securite/apps.json) : attendre que le poste soit libre.
// Vu le 4 déc. : les suites de tests d'autres sessions (bouclier de Verbe, test-tier…) saturaient le processeur ; les
// navigateurs de test démarraient alors en plus de 15 s, et un test différent échouait à chaque campagne (reproduit en
// chargeant le processeur : seuls les démarrages lâchent, les vérifications de Réplique tiennent).
// Ce n'est pas un test : il attend qu'aucune autre suite de tests ne tourne et que le processeur soit sous 60 % (deux
// relevés de suite, 10 s d'écart), 13 min au plus (le bouclier coupe chaque commande à 15 min), puis rend la main dans
// tous les cas, en disant ce qu'il a vu. Hors Windows (intégration continue), il ne fait rien.
import { execFileSync } from 'node:child_process';

const MAX = 13 * 60_000, PAS = 10_000, SEUIL = 60;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Les autres suites de tests (Playwright, test-tier, Vitest, campagnes du bouclier), sauf celle de Réplique elle-même
const SONDE = [
  "$s = @(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'playwright|test-tier|vitest|campagne[.]mjs' -and $_.CommandLine -notmatch 'sous-titres|--app replique' }).Count",
  '$c = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average',
  '"$s $c"',
].join('; ');
function releve() {
  try {
    const [s, c] = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', SONDE], { encoding: 'utf8', timeout: 30_000 }).trim().split(/\s+/).map(Number);
    return { suites: s, cpu: c };
  } catch (e) { return null; }
}

async function principal() {
  if (process.platform !== 'win32') { console.log('attendre-calme : rien à faire ici (pas Windows)'); return; }
  const debut = Date.now();
  let calmes = 0, r = null;
  while (Date.now() - debut < MAX) {
    r = releve();
    if (!r) { console.log('attendre-calme : relevé impossible, les tests partent'); return; }
    calmes = r.suites === 0 && r.cpu < SEUIL ? calmes + 1 : 0;
    if (calmes >= 2) { console.log(`attendre-calme : poste libre après ${Math.round((Date.now() - debut) / 1000)} s (processeur ${r.cpu} %)`); return; }
    await pause(PAS);
  }
  console.log(`attendre-calme : pas libre après 13 min (${r.suites} autre(s) suite(s), processeur ${r.cpu} %) : les tests partent quand même`);
}
principal();
