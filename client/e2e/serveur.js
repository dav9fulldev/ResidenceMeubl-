/**
 * Petit serveur pour les tests d'affichage : sert dist/ comme Vercel (voir vercel.json).
 * - un fichier qui existe est servi tel quel ;
 * - une adresse sous /static/ qui n'existe pas renvoie 404 (fichier d'une ancienne version) ;
 * - /_vercel/… (statistiques, fournies par Vercel seulement) renvoie 404 ;
 * - toute autre adresse renvoie index.html (le routeur React affiche la bonne page).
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

function envoyer(res, fichier, statut = 200) {
  res.writeHead(statut, { 'Content-Type': TYPES[path.extname(fichier).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(fichier).pipe(res);
}

http.createServer((req, res) => {
  let chemin;
  try { chemin = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { chemin = '/'; }
  const fichier = path.join(RACINE, chemin);
  if (fichier.startsWith(RACINE + path.sep) && fs.existsSync(fichier) && fs.statSync(fichier).isFile()) return envoyer(res, fichier);
  if (chemin.startsWith('/static/') || chemin.startsWith('/_vercel/')) { res.writeHead(404); return res.end(); }
  return envoyer(res, path.join(RACINE, 'index.html'));
}).listen(PORT, '127.0.0.1', () => console.log(`Site de test : http://127.0.0.1:${PORT}`));
