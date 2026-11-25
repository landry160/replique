import { defineConfig } from '@playwright/test';

// Deux projets :
// - « extension » : l'extension chargée dans le Chromium de Playwright (Chrome et Edge n'acceptent plus
//   le chargement d'extension en ligne de commande) ; la fausse API de Groq remplace la vraie.
// - « chrome » : des pages de preuve, sans extension, dans le vrai Google Chrome du poste
//   (reconnaissance vocale de Google, codecs AAC).
export default defineConfig({
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4791' },
  webServer: {
    command: 'node tests/serveur.mjs',
    url: 'http://127.0.0.1:4791/__sante',
    // Jamais un serveur déjà ouvert : il pourrait servir une vieille version de la fausse API ou des pages.
    // Si le port est pris (npm run serveur lancé à la main), le test échoue franchement : ferme-le d'abord.
    reuseExistingServer: false,
    timeout: 20_000,
  },
  projects: [
    { name: 'extension', testDir: './tests/extension' },
    { name: 'chrome', testDir: './tests/preuves', use: { channel: 'chrome', headless: true } },
    // Firefox Developer Edition, piloté par WebDriver BiDi (tests/firefox/bidi.mjs) : npm run test:firefox
    { name: 'firefox', testDir: './tests/firefox', timeout: 120_000 },
  ],
});
