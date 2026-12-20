const express = require('express');
const router = express.Router();
const ReservationService = require('../services/ReservationService');
const { rateLimit } = require('express-rate-limit');
const { cleLimite } = require('../middleware/clientIp');
const requireAdmin = require('../middleware/requireAdmin');
const AuthService = require('../services/AuthService');
const ClientService = require('../services/ClientService');
const Conditions = require('../services/Conditions');

// Compte du Service client connecté (en-tête « Authorization: Bearer <session> »), sinon null
async function sessionClient(req) {
  const [type, jeton] = (req.headers.authorization || '').split(' ');
  const donnees = type === 'Bearer' ? AuthService.verifierJeton(jeton) : null;
  if (!donnees || donnees.role !== 'client' || !donnees.cid) return null;
  const client = await ClientService.depuisSession(donnees);
  return client?.statut === ClientService.STATUTS.ACTIF ? client : null;
}

// Limiter les réservations pour éviter le spam
const reservationLimiter = rateLimit({
  keyGenerator: cleLimite, // IP réelle du visiteur (voir middleware/clientIp.js)
  skip: () => process.env.NODE_ENV === 'test', // pas de limite pendant les tests
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 3, // max 3 réservations par IP
  message: { 
    success: false,
    message: 'Trop de réservations envoyées, veuillez réessayer plus tard.' 
  }
});

// Contrôle de la demande de réservation publique : types, formats et longueurs
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)*\.[^\s@<>.]{2,}$/;
const TELEPHONE = /^[+]?[0-9\s\-().]{8,20}$/;
const texte = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;

function validerReservation(corps) {
  const c = corps && typeof corps === 'object' ? corps : {};
  if (![c.residenceId, c.nombrePersonnes].every(v => Number.isInteger(Number(v)) && String(v).trim() !== '')) return 'Résidence ou nombre de personnes invalide';
  if (Number(c.residenceId) < 1 || Number(c.nombrePersonnes) < 1 || Number(c.nombrePersonnes) > 50) return 'Résidence ou nombre de personnes invalide';
  if (!texte(c.nom, 80) || !texte(c.prenom, 80)) return 'Nom et prénom obligatoires (80 caractères maximum)';
  if (!Conditions.acceptees(c)) return Conditions.MESSAGE;
  if (typeof c.email !== 'string' || c.email.length > 120 || !EMAIL.test(c.email.trim())) return 'Adresse email invalide';
  if (typeof c.telephone !== 'string' || !TELEPHONE.test(c.telephone.trim())) return 'Numéro de téléphone invalide';
  if (typeof c.dateArrivee !== 'string' || typeof c.dateDepart !== 'string' || !DATE.test(c.dateArrivee) || !DATE.test(c.dateDepart)) return 'Dates invalides (format AAAA-MM-JJ)';
  if (Number.isNaN(Date.parse(c.dateArrivee)) || Number.isNaN(Date.parse(c.dateDepart))) return 'Dates invalides';
  if (c.notes !== undefined && c.notes !== null && (typeof c.notes !== 'string' || c.notes.length > 1000)) return 'Demandes particulières : 1000 caractères maximum';
  if (c.voyageur !== undefined && c.voyageur !== null) {
    const v = c.voyageur;
    if (typeof v !== 'object' || !texte(v.prenom, 80) || !texte(v.nom, 80)) return 'Indiquez le prénom et le nom de la personne qui séjourne';
    if (typeof v.telephone !== 'string' || !TELEPHONE.test(v.telephone.trim())) return 'Numéro de téléphone du voyageur invalide';
  }
  return null;
}

/**
 * @route   POST /api/reservations
 * @desc    Créer une nouvelle réservation
 * @access  Public
 */
router.post('/', reservationLimiter, async (req, res) => {
  try {
    const erreur = validerReservation(req.body);
    if (erreur) {
      return res.status(400).json({ success: false, message: erreur });
    }
    const { residenceId, dateArrivee, dateDepart, nombrePersonnes, notes, voyageur } = req.body;

    // Qui réserve : le compte connecté (Service client), sinon les coordonnées saisies, dont le
    // compte est créé en arrière-plan. Réserver avec l'email d'un compte ne connecte personne.
    const session = await sessionClient(req);
    const reservant = session
      ? { nom: session.nom, prenom: session.prenom, email: session.email, telephone: session.telephone }
      : { nom: req.body.nom.trim(), prenom: req.body.prenom.trim(), email: req.body.email.trim().toLowerCase(), telephone: req.body.telephone.trim() };
    const compte = session || await ClientService.assurerCompte(reservant);

    // Créer la réservation (champs connus uniquement, convertis et nettoyés)
    const resultat = await ReservationService.createReservation({
      residenceId: Number(residenceId),
      ...reservant,
      clientId: compte?._id || null,
      voyageur: voyageur ? { prenom: voyageur.prenom.trim(), nom: voyageur.nom.trim(), telephone: voyageur.telephone.trim() } : null,
      dateArrivee,
      dateDepart,
      nombrePersonnes: Number(nombrePersonnes),
      notes: typeof notes === 'string' ? notes.trim() : '',
      conditions: Conditions.trace(),
      langue: req.body.langue === 'en' ? 'en' : 'fr',
      codePromo: typeof req.body.codePromo === 'string' ? req.body.codePromo.slice(0, 30) : '',
      source: require('../services/CampagneService').nettoyer(req.body.source),
    });

    if (resultat.success) {
      res.status(201).json({
        success: true,
        message: 'Réservation créée avec succès',
        data: {
          id: resultat.reservation.id,
          reference: resultat.reservation.id,
          statut: resultat.reservation.statut,
          prixTotal: resultat.reservation.prixTotal,
          emailEnvoye: resultat.emailEnvoye,
          // Sans session : accès immédiat à cette seule réservation (le reste demande le mot de passe)
          acces: session ? null : AuthService.creerJetonClient(reservant.email, { reference: resultat.reservation.id }),
        }
      });
    } else {
      res.status(400).json({
        success: false,
        message: resultat.error
      });
    }

  } catch (error) {
    console.error('Erreur lors de la création de la réservation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la création de la réservation'
    });
  }
});

/**
 * @route   GET /api/reservations
 * @desc    Obtenir toutes les réservations (pour l'admin)
 * @access  Admin
 */
router.get('/', requireAdmin, async (req, res) => {
  try {
    const reservations = await ReservationService.getAllReservations();
    res.json({
      success: true,
      data: reservations,
      total: reservations.length
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des réservations:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération des réservations'
    });
  }
});

/**
 * @route   GET /api/reservations/stats
 * @desc    Obtenir les statistiques des réservations
 * @access  Admin
 */
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const stats = await ReservationService.getReservationStats();
    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error('Erreur lors de la récupération des statistiques:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération des statistiques'
    });
  }
});

/**
 * @route   GET /api/reservations/:id
 * @desc    Obtenir une réservation par ID (contient les coordonnées du client)
 * @access  Admin
 */
router.get('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const reservation = await ReservationService.getReservationById(id);
    
    if (!reservation) {
      return res.status(404).json({
        success: false,
        message: 'Réservation non trouvée'
      });
    }

    res.json({
      success: true,
      data: {
        id: reservation.id,
        residence: reservation.residenceInfo,
        client: reservation.client,
        dates: reservation.dates,
        details: reservation.details,
        statut: reservation.statut,
        dateCreation: reservation.dateCreation,
        prixTotal: reservation.prixTotal
      }
    });
  } catch (error) {
    console.error('Erreur lors de la récupération de la réservation:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération de la réservation'
    });
  }
});

/**
 * @route   PUT /api/reservations/:id/status
 * @desc    Mettre à jour le statut d'une réservation
 * @access  Admin
 */
router.put('/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { statut } = req.body;

    if (!statut) {
      return res.status(400).json({
        success: false,
        message: 'Le statut est requis'
      });
    }

    const resultat = await ReservationService.updateReservationStatus(id, statut);
    if (!resultat) {
      return res.status(404).json({ success: false, message: 'Réservation non trouvée' });
    }
    
    res.json({
      success: true,
      message: 'Statut mis à jour avec succès',
      data: {
        id: resultat.reservation.id,
        statut: resultat.reservation.statut,
        emailEnvoye: resultat.emailEnvoye
      }
    });
  } catch (error) {
    if (error instanceof ReservationService.ErreurClient) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Erreur lors de la mise à jour du statut:', error);
    res.status(error.message === 'Statut invalide' ? 400 : 500).json({
      success: false,
      message: error.message || 'Erreur lors de la mise à jour du statut'
    });
  }
});

/**
 * @route   POST /api/reservations/:id/remboursement/relancer
 * @desc    Relancer le remboursement automatique PI-SPI
 * @access  Admin
 */
router.post('/:id/remboursement/relancer', requireAdmin, async (req, res) => {
  try {
    const r = await ReservationService.relancerRemboursement(req.params.id);
    res.json({ success: true, data: { id: r.id, remboursement: r.acompte.remboursement } });
  } catch (error) {
    if (error instanceof ReservationService.ErreurClient) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Erreur relance remboursement :', error);
    res.status(500).json({ success: false, message: 'Erreur lors du remboursement' });
  }
});

/**
 * @route   PUT /api/reservations/:id/remboursement
 * @desc    Marquer l'acompte d'une réservation annulée comme remboursé : { reference? }
 * @access  Admin
 */
router.put('/:id/remboursement', requireAdmin, async (req, res) => {
  try {
    const r = await ReservationService.marquerRembourse(req.params.id, req.body?.reference);
    res.json({ success: true, data: { id: r.id, remboursement: r.acompte.remboursement } });
  } catch (error) {
    if (error instanceof ReservationService.ErreurClient) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Erreur remboursement :', error);
    res.status(500).json({ success: false, message: 'Erreur lors de l\'enregistrement du remboursement' });
  }
});

const erreurSolde = (res, error) => {
  if (error instanceof ReservationService.ErreurClient) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error('Erreur solde :', error);
  return res.status(500).json({ success: false, message: 'Erreur lors de l\'enregistrement du solde' });
};

/**
 * @route   PUT /api/reservations/:id/solde
 * @desc    Solde reçu sur place : { moyen: especes | mobile_money | carte | virement | autre, reference? }
 * @access  Admin
 */
router.put('/:id/solde', requireAdmin, async (req, res) => {
  try {
    const solde = await ReservationService.enregistrerSoldeSurPlace(req.params.id, { moyen: req.body?.moyen, reference: req.body?.reference });
    res.json({ success: true, data: { id: req.params.id, solde } });
  } catch (error) {
    erreurSolde(res, error);
  }
});

/**
 * @route   PUT /api/reservations/:id/solde/remboursement
 * @desc    Le solde d'un séjour annulé a été rendu au client : { reference? }
 * @access  Admin
 */
router.put('/:id/solde/remboursement', requireAdmin, async (req, res) => {
  try {
    const solde = await ReservationService.marquerSoldeRembourse(req.params.id, req.body?.reference);
    res.json({ success: true, data: { id: req.params.id, solde } });
  } catch (error) {
    erreurSolde(res, error);
  }
});

/**
 * @route   PUT /api/reservations/:id/annulation
 * @desc    Accepter ou refuser la demande d'annulation d'un client
 * @body    { decision: 'accepter' | 'refuser', message? }
 * @access  Admin
 */
router.put('/:id/annulation', requireAdmin, async (req, res) => {
  try {
    const { decision, message } = req.body || {};
    const resultat = await ReservationService.traiterDemandeAnnulation(req.params.id, decision, message);
    if (!resultat) {
      return res.status(404).json({ success: false, message: 'Réservation non trouvée' });
    }
    res.json({
      success: true,
      data: {
        id: resultat.reservation.id,
        statut: resultat.reservation.statut,
        demandeAnnulation: resultat.reservation.demandeAnnulation,
        emailEnvoye: resultat.emailEnvoye,
      },
    });
  } catch (error) {
    if (error instanceof ReservationService.ErreurClient) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Erreur lors du traitement de la demande d\'annulation:', error);
    res.status(500).json({ success: false, message: 'Erreur lors du traitement de la demande' });
  }
});

/**
 * @route   POST /api/reservations/check-disponibilite
 * @desc    Vérifier la disponibilité d'une résidence
 * @access  Public
 */
router.post('/check-disponibilite', async (req, res) => {
  try {
    const { residenceId, dateArrivee, dateDepart } = req.body;
    
    if (!residenceId || !dateArrivee || !dateDepart) {
      return res.status(400).json({
        success: false,
        message: 'Tous les champs sont requis'
      });
    }

    const disponible = await ReservationService.checkDisponibilite(
      parseInt(residenceId),
      dateArrivee,
      dateDepart
    );

    res.json({
      success: true,
      data: {
        residenceId: parseInt(residenceId),
        dateArrivee,
        dateDepart,
        disponible
      }
    });
  } catch (error) {
    console.error('Erreur lors de la vérification de disponibilité:', error);
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la vérification de disponibilité'
    });
  }
});

module.exports = router;
