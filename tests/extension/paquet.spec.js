// Demande du 24 nov. : « un truc facilement téléchargeable, que je mets dans mon repo… une espèce de plug and play »,
// sans Chrome Web Store. Le paquet se fabrique, se dézippe comme le ferait une personne, et l'extension dézippée
// s'installe et affiche des sous-titres.
import { test, expect, chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fabriquerPaquet, manifesteFirefox } from '../../outils/paquet.mjs';
import { lireZip } from '../../outils/signer.mjs';
import { SRT, SERVEUR, RACINE } from './fixture.js';

test('Paquet à télécharger : un ZIP qui se dézippe, s’installe dans Chrome et affiche des sous-titres', async () => {
  const { chemin, version, fichiers } = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-paquet-')));   // hors de dist/ (le .xpi signé y vit)
  const attendue = JSON.parse(readFileSync(join(RACINE, 'package.json'), 'utf8')).version;
  expect(version).toBe(attendue);
  // Le bas du panneau dit la même version (8 déc. : la 0.8.15 est partie avec « Réplique 0.8.14 », vu par la CI après coup)
  expect(readFileSync(join(RACINE, 'extension', 'panneau.html'), 'utf8')).toContain('Réplique ' + attendue + ' ·');
  expect(chemin).toMatch(new RegExp(`replique-${attendue.replace(/\./g, '\\.')}-chrome-edge\\.zip$`));
  expect(fichiers).toContain('manifest.json');   // à la racine : c'est ce dossier qu'on choisit dans Chrome
  expect(fichiers).toContain('LISEZ-MOI.txt');
  expect(fichiers.filter((f) => /^(tests|node_modules|outils)\//.test(f))).toEqual([]);

  // Dézippé par l'outil de Windows (comme « Extraire tout ») : le ZIP est lisible, et les fichiers intacts
  const dossier = mkdtempSync(join(tmpdir(), 'replique-paquet-'));
  const profil = mkdtempSync(join(tmpdir(), 'replique-profil-'));
  try {
    const r = process.platform === 'win32'
      ? spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${chemin}' -DestinationPath '${dossier}' -Force`], { encoding: 'utf8' })
      : spawnSync('unzip', ['-q', chemin, '-d', dossier], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(dossier, 'contenu.js'))).toEqual(readFileSync(join(RACINE, 'extension', 'contenu.js')));
    expect(existsSync(join(dossier, 'polices', 'inter-latin.woff2'))).toBe(true);
    expect(readFileSync(join(dossier, 'LISEZ-MOI.txt'), 'utf8')).toContain('Charger l\'extension non empaquetée');
    expect(readdirSync(dossier).length).toBeGreaterThan(8);

    // Installé dans Chrome comme le ferait une personne (dossier dézippé), il marche
    const context = await chromium.launchPersistentContext(profil, {
      channel: 'chromium', headless: true,
      args: [`--disable-extensions-except=${dossier}`, `--load-extension=${dossier}`],
    });
    try {
      let [sw] = context.serviceWorkers();
      if (!sw) sw = await context.waitForEvent('serviceworker');
      await expect.poll(() => sw.evaluate(() => globalThis.chrome && chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().name).catch(() => null)).toBe('Réplique');
      expect(await sw.evaluate(() => chrome.runtime.getManifest().version)).toBe(attendue);
      const page = context.pages()[0] || (await context.newPage());
      await page.goto(SERVEUR + '/pages/video.html?src=/medias/film.webm');
      await page.waitForFunction(() => document.querySelector('video').readyState >= 1);
      await sw.evaluate((srt) => { self.__srt = srt; }, SRT);
      await expect.poll(() => sw.evaluate(async () => {
        const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes('/pages/video.html'));
        try { const r = await chrome.tabs.sendMessage(t.id, { type: 'fichier', nom: 'film.srt', texte: self.__srt }); return r && r.mode; } catch (e) { return null; }
      }), { timeout: 10_000 }).toBe('fichier');   // le fichier est pris par l'extension installée…
      await page.evaluate(() => new Promise((ok) => { const v = document.querySelector('video'); v.addEventListener('seeked', () => setTimeout(ok, 150), { once: true }); v.currentTime = 5.6; }));
      await expect.poll(() => page.evaluate(() => {
        const h = document.querySelector('stp-sous-titres');
        return h && h.shadowRoot ? [...h.shadowRoot.querySelectorAll('.boite > .carte > .ligne')].map((l) => l.textContent).join(' ') : null;
      })).toBe('Anywhere. Even without a file.');   // …et affiché au bon moment
    } finally { await context.close(); }
  } finally {
    rmSync(dossier, { recursive: true, force: true });
    rmSync(profil, { recursive: true, force: true });
  }
});

test('Paquet Firefox : le même code, avec le manifeste que Firefox attend', () => {
  const chrome = JSON.parse(readFileSync(join(RACINE, 'extension', 'manifest.json'), 'utf8'));
  const f = manifesteFirefox(chrome);
  expect(f.background).toEqual({ scripts: ['fond.js'] });               // pas de « service worker » d'extension dans Firefox
  expect(f.permissions).not.toContain('offscreen');                      // pas de document hors écran
  expect(f.permissions).toEqual(chrome.permissions.filter((x) => x !== 'offscreen' && x !== 'sidePanel'));
  // Le texte complet (2 déc.) : le panneau latéral de Chrome devient la barre latérale de Firefox (même page)
  expect(chrome.side_panel).toEqual({ default_path: 'texte.html' });
  expect(chrome.permissions).toContain('sidePanel');
  expect(f.side_panel).toBeUndefined();
  expect(f.sidebar_action).toEqual({ default_panel: 'texte.html', default_title: 'Réplique : texte complet', default_icon: chrome.action.default_icon, open_at_install: false });
  expect(f.browser_specific_settings.gecko_android).toBeUndefined();   // pas annoncée sur Android (jamais essayée)
  expect(f.browser_specific_settings.gecko).toEqual({ id: 'replique@landrytchouela.com', strict_min_version: '140.0', data_collection_permissions: { required: ['websiteContent'] },
    update_url: 'https://github.com/landry160/replique/releases/latest/download/updates.json' });   // mises à jour toutes seules (3 déc.)
  // Aucun fichier de l'extension visible des sites (la police passe par le service de fond, depuis le 27 nov.)
  expect(chrome.web_accessible_resources).toBeUndefined();
  expect(f.web_accessible_resources).toBeUndefined();
  expect(f.content_scripts).toEqual(chrome.content_scripts);              // mêmes scripts, MAIN world compris (Firefox 140+)
  expect(f.commands).toEqual(chrome.commands);
  expect(chrome.background).toEqual({ service_worker: 'fond.js' });      // le manifeste de Chrome, lui, n'a pas bougé
  const { firefox } = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-paquet-')));
  expect(firefox.chemin).toMatch(/-firefox.xpi$/);
  expect(firefox.fichiers).toContain('LISEZ-MOI.txt');
});

// Le 3 déc. : Firefox se met à jour tout seul. Son paquet lui dit où regarder chaque jour (la liste jointe à la dernière
// version du dépôt, écrite par npm run signer) ; celui de la fiche publique, non : là, c'est Mozilla qui met à jour.
test('Paquet Firefox : il dit où trouver les nouvelles versions ; celui de la fiche publique non ; celui de Chrome jamais', () => {
  const manifesteDe = (chemin) => JSON.parse(lireZip(readFileSync(chemin))['manifest.json']);
  const p = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-paquet-')));
  expect(manifesteDe(p.firefox.chemin).browser_specific_settings.gecko.update_url).toBe('https://github.com/landry160/replique/releases/latest/download/updates.json');
  expect(manifesteDe(p.chrome.chemin)).not.toHaveProperty('browser_specific_settings');
  const liste = fabriquerPaquet(mkdtempSync(join(tmpdir(), 'replique-paquet-')), { liste: true });
  const gecko = manifesteDe(liste.firefox.chemin).browser_specific_settings.gecko;
  expect(gecko.id).toBe('replique@landrytchouela.com');   // témoin : c'est bien le manifeste de Firefox
  expect(gecko).not.toHaveProperty('update_url');
  // Mozilla ne reprend jamais un numéro : la fiche a le sien, la même version suivie de .1 (8 déc.)
  expect(manifesteDe(liste.firefox.chemin).version).toBe(p.version + '.1');
  expect(liste.version).toBe(p.version + '.1');
  expect(liste.firefox.chemin.endsWith('replique-' + p.version + '.1-firefox.xpi')).toBe(true);
  expect(manifesteDe(p.firefox.chemin).version).toBe(p.version);   // celle de GitHub garde le numéro du dépôt
  expect(readFileSync(p.firefox.chemin).length).toBeGreaterThan(0);
  expect(lireZip(readFileSync(p.firefox.chemin))['LISEZ-MOI.txt'].toString('utf8')).toContain('Firefox regarde chaque jour s\'il existe une nouvelle version');
});
