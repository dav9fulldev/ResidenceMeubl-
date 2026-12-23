/**
 * Tests d'affichage du site compilé, dans un vrai navigateur.
 *
 * Ils attrapent ce qu'un build réussi ne garantit pas : une page qui reste blanche
 * (ex. webpack 5.114.0 en décembre 2026), une erreur JavaScript au chargement, une page
 * à la demande qui ne se charge plus après une mise en ligne.
 *
 * Les tests ne dépendent d'aucun service extérieur : l'API et les polices sont coupées,
 * le site doit quand même afficher sa structure (en-tête, titre de la page).
 */
const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:4173';

// Coupe tout ce qui ne vient pas du site de test (API, polices, statistiques Vercel)
async function couperExterieur(page) {
  await page.route((url) => !url.href.startsWith(BASE), (route) => route.abort());
}

// Erreurs JavaScript non rattrapées : une seule suffit à faire échouer le test
function surveillerErreurs(page) {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  return erreurs;
}

const PAGES = [
  { chemin: '/', titre: /Le confort d'un hôtel/ },
  { chemin: '/residences', titre: /Nos résidences/ },
  { chemin: '/devenir-partenaire', titre: /Devenez partenaire/ },
  { chemin: '/conditions', titre: /Conditions/ },
  { chemin: '/page-qui-n-existe-pas', titre: /./ }, // page 404 du site, pas une page blanche
];

for (const { chemin, titre } of PAGES) {
  test(`la page ${chemin} s'affiche`, async ({ page }) => {
    await couperExterieur(page);
    const erreurs = surveillerErreurs(page);
    await page.goto(chemin);

    await expect(page.locator('#root')).not.toBeEmpty();
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(titre);
    await expect(page.locator('header').first()).toBeVisible();
    await expect(page.getByText('Un problème est survenu')).toHaveCount(0);
    expect(erreurs, 'erreurs JavaScript').toEqual([]);
  });
}

test("la connexion à l'administration s'affiche", async ({ page }) => {
  await couperExterieur(page);
  const erreurs = surveillerErreurs(page);
  await page.goto('/admin/login');

  await expect(page.locator('.admin-login-page')).toBeVisible();
  await expect(page.getByText('Un problème est survenu')).toHaveCount(0);
  expect(erreurs, 'erreurs JavaScript').toEqual([]);
});

test.describe('après une mise en ligne', () => {
  // Le menu du haut est replié sur mobile : ces tests passent par le lien « Résidences » de l'ordinateur
  test.skip(({ isMobile }) => isMobile, 'navigation par le menu de l\'ordinateur');

  test("un onglet resté ouvert se recharge une fois et affiche la page", async ({ page }) => {
    await couperExterieur(page);
    // Le fichier de la page Résidences manque une première fois (ancienne version supprimée)
    let refus = 0;
    await page.route(/\/static\/residences\.[0-9a-f]+\.js$/, (route) => {
      if (refus === 0) { refus += 1; return route.fulfill({ status: 404, body: '' }); }
      return route.continue();
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Le confort d'un hôtel/);

    const rechargement = page.waitForEvent('load');
    await page.locator('header').getByRole('link', { name: 'Résidences', exact: true }).click();
    await rechargement;

    await expect(page).toHaveURL(/\/residences$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Nos résidences/);
    expect(refus).toBe(1);
  });

  test('si le fichier manque encore, un message s\'affiche sans boucle de rechargements', async ({ page }) => {
    await couperExterieur(page);
    await page.route(/\/static\/residences\.[0-9a-f]+\.js$/, (route) => route.fulfill({ status: 404, body: '' }));
    let chargements = 0;
    page.on('load', () => { chargements += 1; });

    await page.goto('/');
    await page.locator('header').getByRole('link', { name: 'Résidences', exact: true }).click();

    await expect(page.getByText('Un problème est survenu')).toBeVisible();
    expect(chargements).toBe(2); // l'accueil, puis un seul rechargement
  });
});
