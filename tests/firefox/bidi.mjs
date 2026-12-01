// Pilote minimal de Firefox par WebDriver BiDi, le protocole standard que Firefox parle lui-même : lancer Firefox
// Developer Edition sur un profil neuf, y installer l'extension (installation temporaire : la version non signée est
// acceptée), ouvrir des pages et y exécuter du code. Aucune dépendance (WebSocket de Node).
// Playwright ne sait pas charger d'extension dans Firefox : d'où ce pilote.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const FIREFOX = process.env.FIREFOX || join(process.env.LOCALAPPDATA || '', 'Firefox Developer Edition', 'firefox.exe');
export const ID_EXTENSION = 'replique@landrytchouela.com';
export const UUID = '7d3c9a52-5b8e-4c1f-9a6e-2f1d4b8c6e01';   // adresse fixe des pages de l'extension : moz-extension://UUID/
let prochainPort = 9330 + Math.floor(Math.random() * 40);

// prefsEnPlus : préférences propres à un test (ex. couper une API pour jouer une version plus ancienne de Firefox)
export async function lancerFirefox(prefsEnPlus = {}) {
  if (!existsSync(FIREFOX)) throw new Error('Firefox Developer Edition introuvable : ' + FIREFOX + ' (variable FIREFOX pour un autre chemin)');
  const profil = mkdtempSync(join(tmpdir(), 'replique-firefox-'));
  const prefs = {
    'extensions.webextensions.uuids': JSON.stringify({ [ID_EXTENSION]: UUID }),
    'media.autoplay.default': 0,
    'media.autoplay.blocking_policy': 0,
    'browser.shell.checkDefaultBrowser': false,
    'browser.startup.homepage_override.mstone': 'ignore',
    'browser.startup.page': 0,
    'browser.aboutwelcome.enabled': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.reportingpolicy.firstRun': false,
    'app.update.disabledForTesting': true,
    'extensions.update.enabled': false,
    'browser.tabs.warnOnClose': false,
    'remote.prefs.recommended': true,
    ...prefsEnPlus,
  };
  writeFileSync(join(profil, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  const port = prochainPort++;
  // Sans rapporteur de plantage : Firefox 162 bêta plante parfois en ouvrant la petite fenêtre (1er déc., signature
  // nsGlobalWindowOuter::QueryInterface, même sans Réplique) ; chaque plantage ouvrait une fenêtre sur l'écran de la
  // personne et envoyait un rapport à Mozilla.
  // Depuis Firefox 162, le pilotage à distance n'ouvre plus les pages d'une extension (moz-extension://), sauf avec
  // l'« accès système » des outils de test (variable d'environnement, pour ce Firefox de test seulement)
  const proc = spawn(FIREFOX, ['--headless', '--no-remote', '--profile', profil, '--remote-debugging-port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1', MOZ_CRASHREPORTER_DISABLE: '1' } });
  const adresse = await new Promise((ok, ko) => {
    let lu = '';
    const lire = (d) => { lu += d; const m = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(lu); if (m) ok(m[1]); };
    proc.stdout.on('data', lire);
    proc.stderr.on('data', lire);
    proc.on('exit', (code) => ko(new Error('Firefox s’est arrêté (' + code + ') : ' + lu.slice(-600))));
    setTimeout(() => ko(new Error('Firefox ne répond pas : ' + lu.slice(-600))), 40_000);
  });
  const ws = new WebSocket(adresse.replace(/\/$/, '') + '/session');
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = () => ko(new Error('Connexion BiDi impossible : ' + adresse)); });
  const ff = new Firefox(ws, proc, profil);
  await ff.envoyer('session.new', { capabilities: {} });
  return ff;
}

class Firefox {
  constructor(ws, proc, profil) {
    this.ws = ws; this.proc = proc; this.profil = profil; this.n = 0; this.attente = new Map(); this.mort = null;
    // Firefox qui meurt (plantage) : chaque appel en cours échoue tout de suite, marqué « plantageFirefox », au lieu
    // d'attendre une réponse qui ne viendra jamais (le test finissait en « délai dépassé », sans dire pourquoi)
    const mourir = (raison) => {
      if (this.mort) return;
      this.mort = raison;
      for (const { ko } of this.attente.values()) ko(this.erreurMort());
      this.attente.clear();
    };
    proc.on('exit', (code) => mourir('processus arrêté (code ' + code + ')'));
    ws.addEventListener('close', () => mourir('connexion fermée'));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id === undefined || !this.attente.has(m.id)) return;
      const { ok, ko } = this.attente.get(m.id);
      this.attente.delete(m.id);
      if (m.type === 'error') ko(new Error(m.error + ' : ' + m.message)); else ok(m.result);
    };
  }
  erreurMort() { const e = new Error('Firefox a planté : ' + this.mort); e.plantageFirefox = true; return e; }
  envoyer(method, params = {}) {
    if (this.mort) return Promise.reject(this.erreurMort());
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, ko) => this.attente.set(id, { ok, ko }));
  }
  // Installe l'extension (dossier, ou fichier .xpi) : installation temporaire, comme « Charger un module temporaire »
  async installer(chemin) {
    const type = /\.(xpi|zip)$/i.test(chemin) ? 'archivePath' : 'path';
    return (await this.envoyer('webExtension.install', { extensionData: { type, path: chemin } })).extension;
  }
  async onglet(url) {
    const { context } = await this.envoyer('browsingContext.create', { type: 'tab' });
    if (url) await this.aller(context, url);
    return context;
  }
  aller(context, url) { return this.envoyer('browsingContext.navigate', { context, url, wait: 'complete' }); }
  // Exécute fn(arg) dans la page (fonction async permise) et rend son résultat (passé par JSON)
  async executer(context, fn, arg) {
    const expression = `(async () => JSON.stringify(await (${fn.toString()})(${JSON.stringify(arg === undefined ? null : arg)}) ?? null))()`;
    const r = await this.envoyer('script.evaluate', { expression, target: { context }, awaitPromise: true });
    if (r.type === 'exception') throw new Error('Erreur dans la page : ' + (r.exceptionDetails && r.exceptionDetails.text));
    return JSON.parse(r.result.value);
  }
  // Réessaie jusqu'à ce que la condition soit vraie (comme expect.poll)
  async attendre(fnCondition, { delai = 15_000, pas = 200, message = 'condition' } = {}) {
    const fin = Date.now() + delai;
    let dernier;
    for (;;) {
      try { dernier = await fnCondition(); if (dernier) return dernier; } catch (e) { if (e.plantageFirefox) throw e; dernier = e; }
      if (Date.now() > fin) throw new Error('Délai dépassé (' + message + ') ; dernier résultat : ' + (dernier && dernier.message ? dernier.message : JSON.stringify(dernier)));
      await new Promise((ok) => setTimeout(ok, pas));
    }
  }
  async fermer() {
    try { await Promise.race([this.envoyer('browser.close', {}), new Promise((ok) => setTimeout(ok, 3000))]); } catch (e) { /* déjà fermé */ }
    try { this.ws.close(); } catch (e) { /* rien */ }
    try { this.proc.kill(); } catch (e) { /* rien */ }
    await new Promise((ok) => setTimeout(ok, 500));
    try { rmSync(this.profil, { recursive: true, force: true }); } catch (e) { /* fichiers encore pris : le dossier temporaire sera nettoyé plus tard */ }
  }
}
