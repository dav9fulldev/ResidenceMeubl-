const { clientIp } = require('./clientIp');

/**
 * Bouclier contre les robots d'attaque (scanners de failles).
 *
 * Ils cherchent des fichiers qui n'existent pas ici (/.env, /wp-login.php, /.git/config…) ou
 * s'annoncent avec le nom de leur outil (sqlmap, nikto, nuclei…). Ces requêtes sont refusées
 * aussitôt, et l'adresse IP est bannie une heure : ses requêtes suivantes, même normales,
 * sont refusées sans être traitées. Les robots utiles (Google, aperçus WhatsApp…) ne sont
 * jamais concernés : ils ne demandent pas ces chemins.
 */

// Chemins qu'aucun visiteur ni robot honnête ne demande à cette API (Node.js, aucun PHP)
const CHEMINS_PIEGES = new RegExp([
  String.raw`\.(php\d?|phtml|asp|aspx|jsp|cgi|pl|env|ini|sql|bak|old|swp|log|yml|yaml|config|htaccess|htpasswd|ds_store)$`,
  String.raw`/\.(env|git|svn|hg|aws|ssh|docker|vscode|idea)(/|$)`,
  String.raw`/(wp-admin|wp-login|wp-content|wp-includes|wordpress|xmlrpc|phpmyadmin|pma|myadmin|adminer|cgi-bin|vendor/phpunit|boaform|hnap1|owa|autodiscover|actuator|server-status|solr|console|_ignition|telescope|debug/default)(/|$)`,
].join('|'), 'i');
// Remontée de dossiers ou lecture de fichiers système, y compris dans les paramètres
const TRAVERSEE = /(\.\.\/|\.\.%2f|%2e%2e|\/etc\/passwd|\/proc\/self|win\.ini)/i;

// Outils d'attaque et de recherche de failles (nom présent dans l'en-tête User-Agent)
const OUTILS = /(sqlmap|nikto|nmap|masscan|zgrab|nuclei|wpscan|acunetix|nessus|openvas|dirbuster|gobuster|feroxbuster|ffuf|wfuzz|hydra|jorgee|zmeu|morfeus|l9explore|l9tcpid|libredtail|netsparker|appscan|w3af|whatweb|fuzz faster)/i;

const DUREE_BAN = 60 * 60 * 1000; // une heure
const MAX_BANNIS = 10000;          // mémoire bornée, même sous une attaque massive
const bannis = new Map();          // ip -> fin du ban (ms)
let bloques = 0;

// Texte écrit dans les journaux : sans retour à la ligne ni caractère de contrôle (un robot
// ne peut pas y fabriquer de fausses lignes)
// (le .replace final est la forme que CodeQL reconnaît comme nettoyage des journaux)
const pourJournal = (valeur, max = 120) => [...String(valeur ?? '')]
  .map(c => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c))
  .join('')
  .replace(/[\r\n\u2028\u2029]/g, ' ')
  .slice(0, max);

function banni(ip) {
  const fin = bannis.get(ip);
  if (!fin) return false;
  if (fin > Date.now()) return true;
  bannis.delete(ip);
  return false;
}

function bannir(ip) {
  if (bannis.size >= MAX_BANNIS) bannis.delete(bannis.keys().next().value); // le plus ancien
  bannis.set(ip, Date.now() + DUREE_BAN);
}

/** Motif de blocage d'une requête, ou null si elle est normale. */
function motif(req) {
  let chemin = req.path || '';
  try { chemin = decodeURIComponent(chemin); } catch { /* chemin mal encodé : testé tel quel */ }
  // Le chemin seul (pas les paramètres : une recherche peut contenir n'importe quel texte)
  if (CHEMINS_PIEGES.test(chemin) || TRAVERSEE.test(chemin) || TRAVERSEE.test(req.originalUrl || '')) return 'chemin';
  if (OUTILS.test(req.get('user-agent') || '')) return 'outil';
  return null;
}

function antiRobots(req, res, next) {
  const ip = clientIp(req);
  if (ip && banni(ip)) {
    bloques += 1;
    return res.status(403).end();
  }
  const raison = motif(req);
  if (!raison) return next();
  bloques += 1;
  // Requêtes relayées par Vercel (référencement) : une seule IP pour tous ses visiteurs, jamais bannie
  if (ip && !req.path.startsWith('/api/seo/')) {
    if (process.env.NODE_ENV !== 'test') console.log(`🛡️ Robot d'attaque bloqué (${raison}) : ${pourJournal(ip, 45)} ${pourJournal(req.method, 10)} ${pourJournal(req.originalUrl)}`);
    bannir(ip);
  }
  return res.status(403).end();
}

/** Compteurs pour l'administration. */
antiRobots.etat = () => ({ bloques, bannis: [...bannis.values()].filter(fin => fin > Date.now()).length });
/** Pour les tests. */
antiRobots.reinitialiser = () => { bannis.clear(); bloques = 0; };
antiRobots.motif = motif;

module.exports = antiRobots;
