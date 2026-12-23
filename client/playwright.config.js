// Tests d'affichage : le site compilé (dist/) est ouvert dans un vrai navigateur.
// Lancer « npm run build » avant « npm run test:affichage ».
const { defineConfig, devices } = require('@playwright/test');

// Port du site de test (PORT_AFFICHAGE pour en changer si 4173 est déjà pris)
const PORT = Number(process.env.PORT_AFFICHAGE) || 4173;

module.exports = defineConfig({
  testDir: './e2e',
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'fr-FR', // le site suit la langue du navigateur : les tests vérifient les textes français
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'ordinateur', use: { ...devices['Desktop Chrome'], locale: 'fr-FR' } },
    { name: 'mobile', use: { ...devices['Pixel 7'], locale: 'fr-FR' } },
  ],
  webServer: {
    command: 'node e2e/serveur.js',
    url: `http://127.0.0.1:${PORT}`,
    env: { PORT: String(PORT) },
    reuseExistingServer: false, // jamais un autre serveur déjà lancé : on teste toujours ce dist/
  },
});
