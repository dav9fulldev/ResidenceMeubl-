/**
 * Petit serveur pour les tests d'affichage : sert dist/ comme Vercel (voir vercel.json).
 * - un fichier qui existe est servi tel quel ;
 * - une adresse sous /static/ qui n'existe pas renvoie 404 (fichier d'une ancienne version) ;
 * - /_vercel/… (statistiques, fournies par Vercel seulement) renvoie 404 ;
 * - toute autre adresse renvoie index.html (le routeur React affiche la bonne page) ;
 * - les en-têtes de vercel.json sont envoyés, dont la politique de sécurité (CSP) :
 *   un script bloqué par la CSP fait donc aussi échouer les tests.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const RACINE = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT) || 4173;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// En-têtes de vercel.json. « upgrade-insecure-requests » est retiré : le site de test est en http.
const REGLES = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'vercel.json'), 'utf8')).headers
  .map(({ source, headers }) => ({ motif: new RegExp(`^${source}$`), headers }));
function entetes(chemin) {
  const resultat = {};
  for (const { motif, headers } of REGLES) {
    if (!motif.test(chemin)) continue;
    for (const { key, value } of headers) {
      resultat[key] = key === 'Content-Security-Policy' ? value.replace(/;\s*upgrade-insecure-requests/, '') : value;
    }
  }
  return resultat;
}

function envoyer(res, chemin, fichier, statut = 200) {
  res.writeHead(statut, { ...entetes(chemin), 'Content-Type': TYPES[path.extname(fichier).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(fichier).pipe(res);
}

const serveur = http.createServer((req, res) => {
  let chemin;
  try { chemin = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { chemin = '/'; }
  const fichier = path.join(RACINE, chemin);
  if (fichier.startsWith(RACINE + path.sep) && fs.existsSync(fichier) && fs.statSync(fichier).isFile()) return envoyer(res, chemin, fichier);
  if (chemin.startsWith('/static/') || chemin.startsWith('/_vercel/')) { res.writeHead(404, entetes(chemin)); return res.end(); }
  return envoyer(res, chemin, path.join(RACINE, 'index.html'));
});
serveur.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} déjà utilisé : arrêtez l'autre serveur ou choisissez PORT_AFFICHAGE.` : e.message);
  process.exit(1);
});
serveur.listen(PORT, '127.0.0.1', () => console.log(`Site de test : http://127.0.0.1:${PORT}`));
