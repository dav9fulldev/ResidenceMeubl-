const express = require('express');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();
const AuthService = require('../services/AuthService');
const ReservationService = require('../services/ReservationService');
const requireClient = require('../middleware/requireClient');
const ClientService = require('../services/ClientService');
const PaymentService = require('../services/paiement/PaymentService');
const PiSpi = require('../services/paiement/PiSpiClient');
const GeniusPay = require('../services/paiement/GeniusPayClient');
const { cleLimite } = require('../middleware/clientIp');

/**
 * Espace client « Mes réservations » (Service client).
 * Le compte est créé en arrière-plan à la réservation ; le voyageur choisit son mot de passe depuis
 * le lien reçu par email, puis se connecte avec email + mot de passe (voir services/ClientService.js).
 */

// Limite les essais (deviner une référence, spammer une boîte mail)
const accesLimiter = rateLimit({
  keyGenerator: cleLimite,
  skip: () => process.env.NODE_ENV === 'test',
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Trop de tentatives, réessayez dans 15 minutes.' },
});

// Domaine découpé en parties sans point : pas de retour arrière coûteux (ReDoS) ; longueur bornée
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const emailValide = (email) => {
  const e = String(email || '').trim();
  return e.length <= 254 && EMAIL.test(e);
};

const MessageService = require('../services/MessageService');
const FactureService = require('../services/FactureService');
const LivretService = require('../services/LivretService');

// Messagerie : 30 messages par 15 minutes
const messageLimiter = rateLimit({
  keyGenerator: cleLimite,
  skip: () => process.env.NODE_ENV === 'test',
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { success: false, message: 'Trop de messages envoyés, réessayez dans quelques minutes.' },
});

const gererErreur = (res, error, contexte) => {
  if (error instanceof MessageService.ErreurMessage || error instanceof FactureService.ErreurFacture || error instanceof LivretService.ErreurLivret) return res.status(error.status).json({ success: false, message: error.message });
  if (error instanceof ReservationService.ErreurClient || error instanceof PaymentService.ErreurPaiement || error instanceof ClientService.ErreurClient) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`Erreur ${contexte}:`, error);
  return res.status(500).json({ success: false, message: `Erreur ${contexte}` });
};

/**
 * @route   POST /api/client/acces
 * @desc    Accès immédiat à une réservation avec email + référence
 */
router.post('/acces', accesLimiter, async (req, res) => {
  try {
    const { email, reference } = req.body || {};
    if (!emailValide(email) || !reference) {
      return res.status(400).json({ success: false, message: 'Indiquez votre email et la référence de réservation' });
    }
    const reservation = await ReservationService.trouverPourClient(reference, email);
    if (!reservation) {
      return res.status(404).json({ success: false, message: 'Aucune réservation ne correspond à cet email et cette référence' });
    }
    const token = AuthService.creerJetonClient(email, { reference: reservation.id });
    res.json({ success: true, data: { token } });
  } catch (error) {
    gererErreur(res, error, 'lors de l\'accès à la réservation');
  }
});

/**
 * @route   POST /api/client/lien   (alias : /mot-de-passe/lien)
 * @desc    « Première connexion ou mot de passe oublié » : envoie un lien pour choisir son mot de passe.
 *          Réponse identique que l'adresse ait un compte, des réservations ou rien (confidentialité).
 */
router.post(['/lien', '/mot-de-passe/lien'], accesLimiter, async (req, res) => {
  const { email } = req.body || {};
  if (!emailValide(email)) {
    return res.status(400).json({ success: false, message: 'Adresse email invalide' });
  }
  try {
    const demande = await ClientService.demanderLien(email);
    if (demande) {
      ReservationService.emailService.sendLienMotDePasseClient(demande.client, demande.url)
        .catch(e => console.error('⚠️ Lien client non envoyé :', String(e?.message).replace(/\n|\r/g, '')));
    }
  } catch (error) {
    console.error('⚠️ Lien client non préparé :', String(error.message).replace(/\n|\r/g, ''));
  }
  res.json({
    success: true,
    message: 'Si des réservations sont associées à cette adresse, vous allez recevoir un lien pour choisir votre mot de passe.',
  });
});

/**
 * @route   POST /api/client/mot-de-passe   { jeton, motDePasse }
 * @desc    Choix du mot de passe depuis le lien reçu par email ; connecte le client.
 */
router.post('/mot-de-passe', accesLimiter, async (req, res) => {
  try {
    const client = await ClientService.definirMotDePasse(req.body?.jeton, req.body?.motDePasse);
    res.json({ success: true, data: { token: AuthService.creerSessionClient(client), client: ClientService.public(client) } });
  } catch (error) {
    gererErreur(res, error, 'lors de l\'enregistrement du mot de passe');
  }
});

/**
 * @route   POST /api/client/connexion   { email, motDePasse }
 * @desc    Connexion au compte client (session de 30 jours)
 */
router.post('/connexion', accesLimiter, async (req, res) => {
  try {
    const { email, motDePasse } = req.body || {};
    const client = emailValide(email) ? await ClientService.connexion(email, motDePasse) : null;
    if (!client) {
      return res.status(401).json({ success: false, message: 'Email ou mot de passe incorrect. Première visite ? Recevez un lien pour choisir votre mot de passe.' });
    }
    res.json({ success: true, data: { token: AuthService.creerSessionClient(client), client: ClientService.public(client) } });
  } catch (error) {
    gererErreur(res, error, 'lors de la connexion');
  }
});

/**
 * @route   GET /api/client/moi
 * @desc    Compte connecté (pré-remplissage de la réservation) ; null pour un accès limité à une réservation
 */
router.get('/moi', requireClient, async (req, res) => {
  try {
    const client = req.client.id ? await ClientService.trouver(req.client.id) : null;
    res.json({ success: true, data: ClientService.public(client), email: req.client.email, limiteA: req.client.ref });
  } catch (error) {
    gererErreur(res, error, 'lors de la lecture du compte');
  }
});

/**
 * @route   GET /api/client/favoris        identifiants des résidences favorites du compte
 * @route   PUT /api/client/favoris        { ids: [...] }   remplace la liste
 * @desc    Favoris retrouvés sur tous les appareils (session d'un compte, pas un accès limité)
 */
router.get('/favoris', requireClient, async (req, res) => {
  if (!req.client.id) return res.status(403).json({ success: false, message: 'Connectez-vous à votre compte pour retrouver vos favoris' });
  try { res.json({ success: true, data: await ClientService.favoris(req.client.id) }); } catch (error) { gererErreur(res, error, 'lors de la lecture des favoris'); }
});

router.put('/favoris', requireClient, async (req, res) => {
  if (!req.client.id) return res.status(403).json({ success: false, message: 'Connectez-vous à votre compte pour retrouver vos favoris' });
  try { res.json({ success: true, data: await ClientService.definirFavoris(req.client.id, req.body?.ids) }); } catch (error) { gererErreur(res, error, 'lors de l\'enregistrement des favoris'); }
});

/**
 * @route   GET /api/client/reservations
 * @desc    Historique des réservations du client
 */
router.get('/reservations', requireClient, async (req, res) => {
  try {
    const reservations = await ReservationService.getReservationsClient(req.client);
    res.json({ success: true, data: reservations, email: req.client.email });
  } catch (error) {
    gererErreur(res, error, 'lors de la récupération des réservations');
  }
});

/**
 * @route   POST /api/client/reservations/:id/annulation
 * @desc    Demande d'annulation (traitée ensuite par l'admin)
 * @body    { motif? }
 */
router.post('/reservations/:id/annulation', requireClient, async (req, res) => {
  try {
    const resultat = await ReservationService.demanderAnnulation(req.params.id, req.client, req.body?.motif);
    res.json({
      success: true,
      message: 'Votre demande d\'annulation a été envoyée. Vous serez prévenu par email de la réponse.',
      data: resultat.reservation,
    });
  } catch (error) {
    gererErreur(res, error, 'lors de la demande d\'annulation');
  }
});

/**
 * @route   GET /api/client/reservations/:id/livret
 * @desc    Livret d'accueil de la résidence (séjour confirmé, à partir de 2 jours avant l'arrivée)
 */
router.get('/reservations/:id/livret', requireClient, async (req, res) => {
  try {
    const r = await MessageService.reservationVoyageur(req.params.id, req.client);
    res.json({ success: true, data: await LivretService.pourVoyageur(r) });
  } catch (error) {
    gererErreur(res, error, 'lors de la lecture du livret d\'accueil');
  }
});

/**
 * @route   GET /api/client/reservations/:id/facture        facture ou reçu (numéro attribué à la première émission)
 * @route   PUT /api/client/reservations/:id/facturation    { societe, adresse, ncc } : avant l'émission
 */
router.get('/reservations/:id/facture', requireClient, async (req, res) => {
  try {
    const r = await MessageService.reservationVoyageur(req.params.id, req.client);
    res.json({ success: true, data: await FactureService.document(r) });
  } catch (error) {
    gererErreur(res, error, 'lors de la préparation de la facture');
  }
});

router.put('/reservations/:id/facturation', requireClient, async (req, res) => {
  try {
    const r = await MessageService.reservationVoyageur(req.params.id, req.client);
    res.json({ success: true, data: await FactureService.definirFacturation(r, req.body || {}) });
  } catch (error) {
    gererErreur(res, error, 'lors de l\'enregistrement des coordonnées de facturation');
  }
});

/**
 * @route   GET  /api/client/reservations/:id/messages
 * @route   POST /api/client/reservations/:id/messages   { texte }
 * @desc    Messagerie avec le partenaire qui propose la résidence
 */
router.get('/reservations/:id/messages', requireClient, async (req, res) => {
  try {
    const r = await MessageService.reservationVoyageur(req.params.id, req.client);
    res.json({ success: true, data: await MessageService.fil(r, 'voyageur') });
  } catch (error) {
    gererErreur(res, error, 'lors de la lecture des messages');
  }
});

router.post('/reservations/:id/messages', messageLimiter, requireClient, async (req, res) => {
  try {
    const r = await MessageService.reservationVoyageur(req.params.id, req.client);
    const nom = [r.client.prenom, r.client.nom].filter(Boolean).join(' ');
    const { message } = await MessageService.ecrire(r, 'voyageur', nom, req.body?.texte);
    res.status(201).json({ success: true, data: message });
  } catch (error) {
    gererErreur(res, error, 'lors de l\'envoi du message');
  }
});

/**
 * @route   POST /api/client/reservations/:id/avis   { note, criteres: { proprete, conformite, accueil, qualitePrix }, commentaire? }
 * @desc    Service de notation : le voyageur note son séjour terminé (une fois)
 */
router.post('/reservations/:id/avis', accesLimiter, requireClient, async (req, res) => {
  const Avis = require('../services/AvisService');
  try {
    const avis = await Avis.deposer(req.params.id, req.client, req.body || {});
    res.status(201).json({ success: true, message: 'Merci ! Votre avis aide les prochains voyageurs.', data: { note: avis.note } });
  } catch (error) {
    if (error instanceof Avis.ErreurAvis) return res.status(error.status).json({ success: false, message: error.message });
    gererErreur(res, error, 'lors de l\'envoi de l\'avis');
  }
});

/**
 * @route   POST /api/client/reservations/masquer
 * @desc    Retire de l'historique des réservations annulées ou terminées : { ids? } (sans ids : toutes)
 */
router.post('/reservations/masquer', requireClient, async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 100) : null;
    const nombre = await ReservationService.masquerPourClient(req.client, ids);
    res.json({ success: true, data: { masquees: nombre } });
  } catch (error) {
    gererErreur(res, error, 'lors du nettoyage de l\'historique');
  }
});

// ---------- Acompte PI-SPI ----------

const paiementLimiter = rateLimit({
  keyGenerator: cleLimite,
  skip: () => process.env.NODE_ENV === 'test',
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: { success: false, message: 'Trop de tentatives de paiement, réessayez dans 15 minutes.' },
});

/**
 * @route   POST /api/client/reservations/:id/acompte
 * @desc    Démarre le paiement de l'acompte : { methode: 'qr' } ou { methode: 'demande', payeurAlias }
 */
router.post('/reservations/:id/acompte', paiementLimiter, requireClient, async (req, res) => {
  try {
    const data = await PaymentService.demarrer(req.params.id, req.client, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (error) {
    if (error instanceof GeniusPay.ErreurGeniusPay) {
      console.error('Erreur GeniusPay :', error.message);
      return res.status(502).json({ success: false, message: 'Le service de paiement GeniusPay est momentanément indisponible. Réessayez dans un instant.' });
    }
    if (error instanceof PiSpi.ErreurPiSpi || error?.name === 'TimeoutError') {
      // Erreur ou délai dépassé côté PI-SPI
      console.error('Erreur PI-SPI :', error.message);
      return res.status(502).json({ success: false, message: 'Le service de paiement PI-SPI a refusé la demande. Réessayez dans un instant.' });
    }
    gererErreur(res, error, 'lors du démarrage du paiement');
  }
});

/**
 * @route   GET /api/client/reservations/:id/acompte/:txId
 * @desc    Suivi du paiement (vérifie auprès de PI-SPI)
 */
router.get('/reservations/:id/acompte/:txId', requireClient, async (req, res) => {
  try {
    res.json({ success: true, data: await PaymentService.statutPourClient(req.params.id, req.client, req.params.txId) });
  } catch (error) {
    gererErreur(res, error, 'lors du suivi du paiement');
  }
});

/**
 * @route   POST /api/client/reservations/:id/acompte/:txId/simuler
 * @desc    Mode simulation uniquement (démonstrations) : marque l'acompte comme payé
 */
router.post('/reservations/:id/acompte/:txId/simuler', requireClient, async (req, res) => {
  try {
    await PaymentService.simuler(req.params.id, req.client, req.params.txId);
    res.json({ success: true, data: await PaymentService.statutPourClient(req.params.id, req.client, req.params.txId) });
  } catch (error) {
    gererErreur(res, error, 'lors de la simulation');
  }
});

module.exports = router;
