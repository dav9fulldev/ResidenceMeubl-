require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const { rateLimit } = require('express-rate-limit');
const { clientIp, cleLimite } = require('./middleware/clientIp');

// Import des routes
const residencesRoutes = require('./routes/residences');
const reservationsRoutes = require('./routes/reservations');
const adminRoutes = require('./routes/admin');
const clientRoutes = require('./routes/client');

const app = express();

// Render (et la plupart des hébergeurs) placent un relais devant le serveur :
// sans ce réglage, tous les visiteurs auraient la même IP et partageraient
// les mêmes limites (ex. 3 réservations / 15 min pour tout le site).
if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
}

// ✅ Robots d'attaque (scanners de failles) : refusés avant tout traitement, IP bannie une heure
app.use(require('./middleware/antiRobots'));

// ✅ Surveillance des erreurs : réponses 5xx et erreurs non gérées enregistrées et signalées par email
const Surveillance = require('./services/Surveillance');
Surveillance.installer({ processus: require.main === module });
app.use(Surveillance.middleware());

// ✅ Logger toutes les requêtes
if (process.env.NODE_ENV !== 'test') {
  // Format « combined » avec l'IP réelle du visiteur
  morgan.token('client-ip', (req) => clientIp(req));
  app.use(morgan(':client-ip - :remote-user [:date[clf]] ":method :url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"'));
}

// ✅ En-têtes de sécurité (API JSON : rien à afficher dans une page, ni à intégrer en iframe)
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(process.env.NODE_ENV === 'production' ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
  });
  next();
});

// ✅ Configuration CORS
const allowedOrigins = [
  // FRONTEND_URL peut contenir plusieurs adresses séparées par des virgules
  ...(process.env.FRONTEND_URL || 'https://sankofart-residence.vercel.app')
    .split(',').map(url => url.trim().replace(/\/$/, '')).filter(Boolean),
  // Adresses de développement : jamais en production
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:5173']),
];

app.use(cors({
  origin: function (origin, callback) {
    // Permettre les requêtes sans origine (comme les apps mobiles)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      // Refus normal (ex. aperçus automatiques Vercel) : le navigateur bloque la réponse.
      // Une seule ligne d'information, pas d'erreur avec trace.
      if (process.env.NODE_ENV !== 'test') console.log('🚫 Origine non autorisée (CORS) :', origin);
      callback(null, false);
    }
  },
  credentials: false // authentification par jeton (en-tête), aucun cookie
}));

// Webhooks des prestataires de paiement. Chaque entreprise a sa propre adresse
// (…/webhook/<entreprise>) et son propre secret ; l'adresse sans entreprise est celle de la plateforme.
const PaymentService = require('./services/paiement/PaymentService');
const Tenant = require('./services/Tenant');
const EntrepriseService = require('./services/EntrepriseService');
const Finance = require('./services/finance');
const contexteWebhook = (req, res, next) => {
  const id = req.params.entrepriseId || Tenant.PRINCIPALE;
  if (!/^[a-z0-9_]{1,40}$/.test(id) || !EntrepriseService.statut(id)) return res.status(404).json({ success: false, message: 'Entreprise inconnue' });
  req.entrepriseWebhook = id;
  next();
};
// Le traitement (après lecture du corps) s'exécute avec les clés de cette entreprise
const dansEntreprise = (traitement) => (req, res) => Tenant.run(req.entrepriseWebhook, () => traitement(req, res));

// PI-SPI : corps brut indispensable pour vérifier la signature X-Signature
app.post(['/api/paiements/pispi/webhook', '/api/paiements/pispi/webhook/:entrepriseId'], contexteWebhook, express.raw({ type: '*/*', limit: '1mb' }), dansEntreprise((req, res) => {
  const corpsBrut = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  const valide = PaymentService.signatureValide(corpsBrut, req.get('X-Signature'));
  const trace = Finance.tracerWebhook('pispi', corpsBrut, valide).catch(() => null);
  if (!valide) {
    return res.status(401).json({ success: false, message: 'Signature invalide' });
  }
  let corps;
  try {
    corps = JSON.parse(corpsBrut.toString('utf8'));
  } catch {
    return res.status(400).json({ success: false, message: 'JSON invalide' });
  }
  res.status(204).end(); // répondre en moins de 5 s, traiter ensuite
  PaymentService.traiterEvenements(corps)
    .then(async () => Finance.webhookTraite((await trace)?._id, 'TRAITE'))
    .catch(async (e) => { console.error('⚠️ Webhook PI-SPI :', e.message); Finance.webhookTraite((await trace)?._id, 'ECHEC', e.message).catch(() => {}); });
}));

// Webhook GeniusPay : signature X-Webhook-Signature = HMAC-SHA256(timestamp + "." + corps)
app.post(['/api/paiements/geniuspay/webhook', '/api/paiements/geniuspay/webhook/:entrepriseId'], contexteWebhook, express.raw({ type: '*/*', limit: '1mb' }), dansEntreprise((req, res) => {
  const GeniusPay = require('./services/paiement/GeniusPayClient');
  const corpsBrut = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  const valide = GeniusPay.signatureValide(corpsBrut, req.get('X-Webhook-Signature'), req.get('X-Webhook-Timestamp'));
  const trace = Finance.tracerWebhook('geniuspay', corpsBrut, valide).catch(() => null);
  if (!valide) {
    return res.status(401).json({ success: false, message: 'Signature invalide' });
  }
  let corps;
  try {
    corps = JSON.parse(corpsBrut.toString('utf8'));
  } catch {
    return res.status(400).json({ success: false, message: 'JSON invalide' });
  }
  res.status(200).json({ success: true }); // répondre vite, traiter ensuite
  PaymentService.traiterEvenementGeniusPay(corps)
    .then(async () => Finance.webhookTraite((await trace)?._id, 'TRAITE'))
    .catch(async (e) => { console.error('⚠️ Webhook GeniusPay :', e.message); Finance.webhookTraite((await trace)?._id, 'ECHEC', e.message).catch(() => {}); });
}));

// Taille maximale des requêtes : 100 ko pour le public, 2 Mo pour le back-office (fiches résidences),
// 8 Mo pour l'envoi d'un fichier (5 Mo encodés en base64)
app.use(/^\/api\/admin\/(residences\/\d+\/(verification\/(documents|preuves)|photos)|finance\/reversements\/[0-9a-f]{24}\/preuve)$/, express.json({ limit: '8mb' }));
app.use('/api/admin', express.json({ limit: '2mb' }));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// ✅ Limiter les requêtes globales pour protéger contre le spam
// Utilisateur connecté (jeton signé valide : partenaire, administrateur, voyageur) : son propre quota,
// compté par compte et plus large (le back-office charge beaucoup de données et se rafraîchit seul).
// Visiteurs anonymes et jetons invalides : quota par adresse IP. La connexion a sa propre limite.
const AuthServiceLimite = require('./services/AuthService');
const cleSession = (req) => {
  const [type, jeton] = String(req.headers.authorization || '').split(' ');
  if (type !== 'Bearer' || !jeton) return null;
  const d = AuthServiceLimite.verifierJeton(jeton);
  if (!d) return null;
  return `${d.role || 'session'}:${d.uid || d.cid || d.email || d.sub || ''}`;
};
app.use('/api/', (req, res, next) => { req.cleSession = cleSession(req); next(); });

const sessionLimiter = rateLimit({
  keyGenerator: (req) => req.cleSession,
  skip: (req) => process.env.NODE_ENV === 'test' || !req.cleSession,
  windowMs: 15 * 60 * 1000,
  max: 2000,
  message: { success: false, message: 'Trop de requêtes, veuillez réessayer dans quelques minutes.' },
});

const globalLimiter = rateLimit({
  keyGenerator: cleLimite, // IP réelle du visiteur (voir middleware/clientIp.js)
  // photos : servies en cache ; référencement : relayé par Vercel (une seule adresse IP pour tous les robots)
  skip: (req) => process.env.NODE_ENV === 'test' || Boolean(req.cleSession) || req.path.startsWith('/photos/') || req.path.startsWith('/seo/') || req.path.startsWith('/calendrier/'),
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // max 100 requêtes par IP
  message: { 
    success: false,
    message: 'Trop de requêtes, veuillez réessayer plus tard.' 
  }
});

app.use('/api/', sessionLimiter, globalLimiter);

// ✅ Routes de l'API
// Identité publique de l'établissement (coordonnées, réseaux) pour le site
app.get('/api/etablissement', (req, res) => {
  const Settings = require('./services/SettingsService');
  res.json({
    success: true,
    data: {
      ...Settings.etablissement({ publique: true }),
      // Moyens de paiement proposés aux clients
      moyensPaiement: require('./services/paiement/fournisseurs').actifs().map(m => ({ id: m.id, nom: m.nom, modes: m.modes })),
      // Règles publiques de l'acompte (affichées avant la réservation)
      acompte: {
        pourcentage: Settings.get('acomptePourcentage'),
        remboursementPourcentage: Settings.get('remboursementPourcentage'),
        integralJours: Settings.get('remboursableApresPaiementJours'),
        avantArriveeJours: Settings.get('nonRemboursableAvantArriveeJours'),
      },
    },
  });
});
// Photos des annonces téléversées par les entreprises (publiques, identifiant non devinable)
app.get('/api/photos/:id', async (req, res) => {
  try {
    const photo = await require('./services/VerificationService').lirePhoto(req.params.id);
    if (!photo) return res.status(404).json({ success: false, message: 'Photo introuvable' });
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    photo.flux.on('error', () => res.destroy()).pipe(res);
  } catch (error) {
    console.error('Erreur photo :', error.message);
    res.status(500).json({ success: false, message: 'Erreur' });
  }
});
app.use('/api/residences', residencesRoutes);
app.use('/api/reservations', reservationsRoutes);
// Module financier (avant le routeur admin général)
const financeRoutes = require('./routes/finance');
app.use('/api/admin/finance', financeRoutes.plateforme);
app.use('/api/admin/revenus', financeRoutes.entreprise);
app.use('/api/admin', adminRoutes);
app.use('/api/entreprises', require('./routes/entreprises'));
app.use('/api/client', clientRoutes);
// Calendrier d'une résidence (lien secret), lu par Airbnb, Booking, Google Agenda…
app.get('/api/calendrier/:fichier', async (req, res) => {
  try {
    const jeton = String(req.params.fichier).replace(/\.ics$/, '');
    const ics = await require('./services/CalendrierService').exporter(jeton);
    if (!ics) return res.status(404).type('text/plain').send('Calendrier introuvable');
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Disposition': 'inline; filename="babi-residence.ics"' }).send(ics);
  } catch (error) {
    console.error('Erreur export du calendrier :', error);
    res.status(500).type('text/plain').send('Erreur');
  }
});
// Suivi des campagnes publicitaires : une visite par session, sans donnée personnelle
app.post('/api/campagnes/visite', async (req, res) => {
  try {
    await require('./services/CampagneService').enregistrerVisite(req.body?.source);
  } catch (error) {
    console.error('Erreur visite de campagne :', error.message);
  }
  res.status(204).end();
});
// Référencement : robots.txt, plan du site, aperçus pour les réseaux sociaux (relayés par Vercel)
app.use('/api/seo', require('./routes/seo'));

// ✅ Route de santé
// Vérifie aussi la base : un service de surveillance (ex. UptimeRobot) peut alerter sur un 503
app.get('/health', async (req, res) => {
  let base = false;
  try {
    await require('./db').ping();
    base = true;
  } catch {
    // base injoignable : 503 ci-dessous
  }
  res.status(base ? 200 : 503).json({
    success: base,
    message: base ? 'BABI RESIDENCE API - Opérationnel' : 'Base de données injoignable',
    base: base ? 'ok' : 'injoignable',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// ✅ Route racine
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Bienvenue sur l\'API BABI RESIDENCE',
    endpoints: {
      residences: '/api/residences',
      reservations: '/api/reservations',
      admin: '/api/admin',
      health: '/health'
    },
    documentation: 'Consultez la documentation pour plus d\'informations'
  });
});

// ✅ Gestion des erreurs 404
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route non trouvée',
    path: req.originalUrl
  });
});

// ✅ Gestion globale des erreurs
app.use((error, req, res, _next) => {
  // Requête trop volumineuse ou JSON mal formé : erreur du client, sans trace ni détail interne
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Requête trop volumineuse' });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Requête invalide' });
  }
  Surveillance.noterErreur(error);
  console.error('❌ Erreur globale:', error);
  
  if (error.message === 'Non autorisé par CORS') {
    return res.status(403).json({
      success: false,
      message: 'Origine non autorisée'
    });
  }

  res.status(500).json({
    success: false,
    message: 'Erreur interne du serveur',
    error: process.env.NODE_ENV === 'development' ? error.message : 'Une erreur est survenue'
  });
});

// ✅ Port dynamique, écouté sur 0.0.0.0 (toutes les interfaces IPv4) : Render cherche le port
// ouvert en IPv4 (voir render.com/docs/web-services#port-binding)
const PORT = process.env.PORT || 5001;
const HOST = '0.0.0.0';

// ✅ Démarrer le serveur (sauf quand le fichier est importé par les tests)
if (require.main === module) {
  const db = require('./db');
  db.connect()
    .then(() => {
      console.log('🗄️  Connecté à MongoDB');
      require('./services/SettingsService').charger()
        .catch(e => console.error('⚠️ Paramètres :', e.message))
        .then(() => {
          const acompte = require('./services/paiement/acompte');
          const moyens = acompte.moyensDisponibles();
          const GeniusPay = require('./services/paiement/GeniusPayClient');
          console.log(`💳 Paiement de l'acompte : ${moyens.length ? moyens.map(m => (m === 'pispi' ? `PI-SPI (${acompte.mode()})` : `GeniusPay (${GeniusPay.environnement})`)).join(', ') : 'désactivé'}`);
          // Toutes les entreprises : chacune peut avoir ses propres moyens de paiement
          PaymentService.demarrerVerificationPeriodique();
          require('./services/ReservationService').demarrerRappelsSolde();
        });
      const AIService = require('./services/AIService');
      if (AIService.estActive()) {
        console.log(`🧠 Recherche intelligente : Voyage AI (${AIService.model})`);
        require('./services/SmartSearchService').synchroniserEnFond();
      } else {
        console.log('🔎 Recherche intelligente : mode mots-clés (VOYAGE_API_KEY non définie)');
      }
      app.listen(PORT, HOST, () => {
        console.log('🏠 BABI RESIDENCE API');
        console.log(`🚀 Serveur démarré sur http://${HOST}:${PORT}`);
        console.log(process.env.BREVO_API_KEY
          ? `📧 Emails : API Brevo (expéditeur ${process.env.EMAIL_FROM || process.env.EMAIL_USER || '❌ non défini'})`
          : `📧 Emails : SMTP Gmail ${process.env.EMAIL_USER ? '✅' : '❌'} (bloqué sur Render gratuit : utiliser BREVO_API_KEY)`);
        console.log(`🌐 CORS autorisé pour: ${allowedOrigins.join(', ')}`);
        console.log(`⏰ ${new Date().toLocaleString('fr-FR')}`);
      });
    })
    .catch((error) => {
      console.error('❌ Impossible de se connecter à MongoDB :', error.message);
      process.exit(1);
    });
}

module.exports = app;
