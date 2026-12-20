const Reservation = require('../models/Reservation');
const ResidenceService = require('./ResidenceService');
const EmailService = require('./EmailService');
const db = require('../db');
const Tenant = require('./Tenant');
// Module financier : chargé à la demande (évite une dépendance circulaire)
const finance = () => require('./finance');
const acompte = require('./paiement/acompte');
const PaymentService = require('./paiement/PaymentService');
const RefundService = require('./paiement/RefundService');

const STATUTS_VALIDES = ['en_attente', 'confirmee', 'annulee'];
const FORMAT_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Champs enregistrés en base pour une réservation
const versDocument = (reservation) => ({
  id: reservation.id,
  entrepriseId: reservation.entrepriseId,
  // Conditions financières figées à la création (taux de commission) : un changement de taux
  // n'affecte jamais une réservation existante
  conditionsFinancieres: reservation.conditionsFinancieres || null,
  residenceId: reservation.residenceId,
  residenceInfo: reservation.residenceInfo,
  client: reservation.client,
  clientId: reservation.clientId || null,
  voyageur: reservation.voyageur || null,
  dates: reservation.dates,
  details: reservation.details,
  statut: reservation.statut,
  dateCreation: reservation.dateCreation,
  notes: reservation.notes,
  prixTotal: reservation.prixTotal,
  // Détail du prix au moment de la réservation (saisons, réduction)
  tarification: reservation.tarification || null,
  langue: reservation.langue || 'fr',
  conditions: reservation.conditions || null,
  source: reservation.source || null,
  demandeAnnulation: null,
  acompte: null,
  paiements: [],
});

const aujourdhui = () => new Date().toISOString().slice(0, 10);

// Une demande d'annulation est possible tant que le séjour n'est pas terminé
const peutDemanderAnnulation = (r) =>
  r.statut !== 'annulee' &&
  r.dates.depart > aujourdhui() &&
  r.demandeAnnulation?.statut !== 'en_attente';

// Ce que le client voit de sa réservation (sans données internes)
const vueClient = (r) => Tenant.pour(r, () => ({
  id: r.id,
  residence: {
    id: r.residenceInfo?.id,
    nom: r.residenceInfo?.nom,
    localisation: r.residenceInfo?.localisation,
    photo: r.residenceInfo?.photos?.[0] || null,
  },
  dates: r.dates,
  nombrePersonnes: r.details?.nombrePersonnes,
  voyageur: r.voyageur ? { prenom: r.voyageur.prenom, nom: r.voyageur.nom } : null,
  prixTotal: r.prixTotal,
  statut: r.statut,
  dateCreation: r.dateCreation,
  demandeAnnulation: r.demandeAnnulation || null,
  peutDemanderAnnulation: peutDemanderAnnulation(r),
  peutMasquer: r.statut === 'annulee' || r.dates.depart <= aujourdhui(),
  acompte: { ...acompte.etatAcompte(r), remboursement: r.acompte?.remboursement || null },
  solde: acompte.etatSolde(r),
  // Facture / reçu : disponible après le premier paiement
  facture: r.acompte?.paye || r.solde?.paye ? { numero: r.facture?.numero || null, type: r.facture?.type || null } : null,
  facturation: r.facturation || null,
  etablissement: (({ nom, telephone, whatsapp, email }) => ({ nom, telephone, whatsapp, email }))(require('./SettingsService').etablissement({ publique: true })),
}));

/**
 * Service de gestion des réservations (stockage MongoDB, collection « reservations »)
 */
class ReservationService {
  constructor() {
    this.emailService = new EmailService();
    PaymentService.emailService = this.emailService;
    RefundService.emailService = this.emailService;
  }

  get collection() {
    return db.collection('reservations');
  }

  // Créer une nouvelle réservation
  async createReservation(dataReservation) {
    try {
      const { residenceId, dateArrivee, dateDepart } = dataReservation;

      // Dates au format AAAA-MM-JJ (permet de comparer les dates en base comme du texte)
      if (!FORMAT_DATE.test(dateArrivee) || !FORMAT_DATE.test(dateDepart)) {
        throw new Error('Les dates doivent être au format AAAA-MM-JJ');
      }

      const residence = await ResidenceService.getResidenceById(residenceId);
      if (!residence) {
        throw new Error('Résidence non trouvée');
      }

      if (!(await this.checkDisponibilite(residenceId, dateArrivee, dateDepart))) {
        throw new Error('La résidence n\'est pas disponible pour ces dates');
      }

      // Capacité et durée de séjour
      if (dataReservation.nombrePersonnes > residence.capacite) {
        throw new Error(`Cette résidence accueille au maximum ${residence.capacite} personnes`);
      }
      const nuits = this.calculerNombreNuits(dateArrivee, dateDepart);
      const { sejourMin, sejourMax } = residence.disponibilite;
      if (nuits < sejourMin || nuits > sejourMax) {
        throw new Error(`La durée du séjour doit être comprise entre ${sejourMin} et ${sejourMax} nuits`);
      }

      // Prix du séjour : saisons et réductions longs séjours (voir services/Tarifs.js)
      let devis = require('./Tarifs').devis(residence, dateArrivee, dateDepart);
      if (!devis) throw new Error('Dates de séjour invalides');
      // Code promo du partenaire : appliqué puis compté (une utilisation par réservation envoyée)
      const Promo = require('./PromoService');
      if (dataReservation.codePromo) {
        ({ devis } = await Promo.appliquer(devis, dataReservation.codePromo, residence));
        if (devis.promo && !(await Promo.utiliser(devis.promo))) throw new Error('Ce code promo a atteint son nombre d\'utilisations');
      }
      const reservation = new Reservation({
        ...dataReservation,
        residenceInfo: {
          id: residence.id,
          nom: residence.nom,
          reference: residence.reference,
          localisation: residence.localisation,
          ville: residence.ville,
          quartier: residence.quartier,
          photos: residence.photos
        },
        prixTotal: devis.total,
        tarification: devis,
      });

      reservation.entrepriseId = residence.entrepriseId || Tenant.PRINCIPALE;
      reservation.conditionsFinancieres = await finance().Commission.conditionsPour(reservation.entrepriseId);
      const validation = reservation.valider();
      if (!validation.valide) {
        throw new Error(`Validation échouée: ${validation.erreurs.join(', ')}`);
      }

      await this.collection.insertOne(versDocument(reservation));

      // Notification sur les appareils du partenaire (application installée)
      require('./PushService').pourReservation(reservation, 'reservation');

      // Envoyer les emails (au nom de l'entreprise de la résidence) : un échec d'envoi ne doit pas annuler la réservation
      let emailEnvoye = false;
      try {
        await Tenant.pour(reservation, () => this.emailService.sendReservationEmail(reservation));
        emailEnvoye = true;
      } catch (emailError) {
        console.error('⚠️ Réservation enregistrée mais email non envoyé:', emailError.message);
      }

      return {
        success: true,
        reservation,
        emailEnvoye,
        message: 'Réservation créée avec succès'
      };

    } catch (error) {
      console.error('Erreur lors de la création de la réservation:', error.message);
      return {
        success: false,
        error: error.message
      };
    }
  }

  calculerNombreNuits(dateArrivee, dateDepart) {
    return Math.round((new Date(dateDepart) - new Date(dateArrivee)) / (1000 * 60 * 60 * 24));
  }

  // Obtenir une réservation par ID
  async getReservationById(id) {
    return this.collection.findOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { projection: { _id: 0 } });
  }

  // Obtenir toutes les réservations, les plus récentes d'abord (pour l'admin)
  async getAllReservations() {
    const reservations = await this.collection
      .find(Tenant.filtre(), { projection: { _id: 0 } })
      .sort({ dateCreation: -1 })
      .toArray();

    return reservations.map(reservation => ({
      id: reservation.id,
      residence: reservation.residenceInfo,
      client: reservation.client,
      voyageur: reservation.voyageur || null,
      dates: reservation.dates,
      details: reservation.details,
      notes: reservation.notes,
      statut: reservation.statut,
      statutLe: reservation.statutLe || null,
      dateCreation: reservation.dateCreation,
      prixTotal: reservation.prixTotal,
      demandeAnnulation: reservation.demandeAnnulation || null,
      acompte: { ...acompte.etatAcompte(reservation), remboursement: reservation.acompte?.remboursement || null },
      solde: acompte.etatSolde(reservation),
    }));
  }

  // ---------- Espace client (sans compte) ----------

  // Réservation dont la référence et l'email correspondent (null sinon)
  async trouverPourClient(reference, email) {
    return this.collection.findOne(
      { id: { $eq: String(reference).trim() }, 'client.email': { $eq: String(email).trim().toLowerCase() } },
      { projection: { _id: 0 } }
    );
  }

  async compterPourEmail(email) {
    return this.collection.countDocuments({ 'client.email': { $eq: String(email).trim().toLowerCase() } });
  }

  // Historique du client ; limité à une réservation si l'accès vient d'une référence
  async getReservationsClient({ email, ref }) {
    const filtre = { 'client.email': { $eq: String(email) }, masqueeParClient: { $ne: true }, ...(ref ? { id: { $eq: String(ref) } } : {}) };
    const docs = await this.collection.find(filtre, { projection: { _id: 0 } }).sort({ dateCreation: -1 }).toArray();
    // Service de notation : note déjà donnée, ou possibilité de noter un séjour terminé
    const Avis = require('./AvisService');
    const notes = await Avis.pourReservations(docs.map(d => d.id));
    // Messagerie : messages du partenaire non lus
    const nonLus = await require('./MessageService').nonLusVoyageur(docs.map(d => d.id));
    // Livret d'accueil : disponible quelques jours avant l'arrivée
    const livrets = await require('./LivretService').etatPourReservations(docs);
    return docs.map(d => ({ ...vueClient(d), maNote: notes.get(d.id) ?? null, peutNoter: !notes.has(d.id) && Avis.notable(d), messagesNonLus: nonLus[d.id] || 0, livret: livrets.get(d.id) || null }));
  }

  /**
   * Le client retire de son historique des réservations annulées ou terminées.
   * Elles restent visibles par l'admin (comptabilité). ids = liste, ou null pour « toutes ».
   * @returns nombre de réservations masquées
   */
  async masquerPourClient({ email, ref }, ids = null) {
    const filtre = {
      'client.email': { $eq: String(email) },
      $or: [{ statut: 'annulee' }, { 'dates.depart': { $lte: aujourdhui() } }],
      ...(ids ? { id: { $in: ids.map(String) } } : {}),
      ...(ref ? { id: { $eq: String(ref) } } : {}),
    };
    const res = await this.collection.updateMany(filtre, { $set: { masqueeParClient: true, masqueeLe: new Date() } });
    return res.modifiedCount;
  }

  // L'admin relance le remboursement automatique (après un échec)
  async relancerRemboursement(id) {
    const r = await this.collection.findOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { projection: { _id: 0, acompte: 1, statut: 1 } });
    if (!r?.acompte?.paye || r.statut !== 'annulee') throw new ErreurClient('Aucun acompte à rembourser pour cette réservation', 404);
    if (r.acompte.remboursement?.statut === 'rembourse') throw new ErreurClient('Acompte déjà remboursé');
    await this.collection.updateOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { $set: { 'acompte.remboursement.statut': 'a_rembourser' } });
    // Relance par l'admin : y compris un acompte non remboursable (geste commercial)
    return RefundService.rembourser(id, { ignorerPolitique: true });
  }

  // L'admin indique que l'acompte a été remboursé hors PI-SPI (après un échec)
  async marquerRembourse(id, reference = '') {
    // Remboursement et écriture comptable : tout ou rien
    const res = await db.transaction(async (session) => {
      const maj = await this.collection.findOneAndUpdate(
        { id: { $eq: String(id) }, ...Tenant.filtre(), 'acompte.remboursement.statut': { $in: ['a_rembourser', 'echec'] } },
        { $set: { 'acompte.remboursement.statut': 'rembourse', 'acompte.remboursement.le': new Date(), 'acompte.remboursement.reference': String(reference || '').slice(0, 80) } },
        { returnDocument: 'after', projection: { _id: 0 }, session }
      );
      if (maj) await finance().remboursementEffectue(maj, 'acompte', maj.acompte.remboursement.montant ?? maj.acompte.montant, {}, session);
      return maj;
    });
    if (!res) throw new ErreurClient('Aucun remboursement en attente pour cette réservation', 404);
    return res;
  }

  /**
   * Le client demande l'annulation ; l'admin décide ensuite.
   * Retourne { reservation, emailEnvoye } ou lève une erreur explicite.
   */
  async demanderAnnulation(id, { email, ref }, motif) {
    if (ref && ref !== String(id)) {
      throw new ErreurClient('Accès non autorisé à cette réservation', 403);
    }
    const reservation = await this.collection.findOne({ id: { $eq: String(id) }, 'client.email': { $eq: String(email) } }, { projection: { _id: 0 } });
    if (!reservation) throw new ErreurClient('Réservation introuvable', 404);
    if (reservation.statut === 'annulee') throw new ErreurClient('Cette réservation est déjà annulée');
    if (reservation.demandeAnnulation?.statut === 'en_attente') {
      throw new ErreurClient('Une demande d\'annulation est déjà en cours pour cette réservation');
    }
    if (reservation.dates.depart <= aujourdhui()) {
      throw new ErreurClient('Ce séjour est terminé : il ne peut plus être annulé en ligne');
    }

    const demande = {
      statut: 'en_attente',
      motif: String(motif || '').trim().slice(0, 500),
      dateDemande: new Date(),
      reponse: null,
      dateReponse: null,
    };
    await this.collection.updateOne({ id: reservation.id }, { $set: { demandeAnnulation: demande } });
    const misAJour = { ...reservation, demandeAnnulation: demande };
    require('./PushService').pourReservation(misAJour, 'annulation');

    let emailEnvoye = false;
    try {
      await Tenant.pour(misAJour, () => this.emailService.sendDemandeAnnulationAdmin(misAJour));
      emailEnvoye = true;
    } catch (emailError) {
      console.error('⚠️ Demande d\'annulation enregistrée mais admin non prévenu:', emailError.message);
    }
    return { reservation: vueClient(misAJour), emailEnvoye };
  }

  /**
   * L'admin accepte (→ réservation annulée, dates libérées) ou refuse la demande.
   * Retourne null si introuvable, sinon { reservation, emailEnvoye }.
   */
  async traiterDemandeAnnulation(id, decision, message = '') {
    if (!['accepter', 'refuser'].includes(decision)) throw new ErreurClient('Décision invalide');
    const reservation = await this.collection.findOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { projection: { _id: 0 } });
    if (!reservation) return null;
    if (reservation.demandeAnnulation?.statut !== 'en_attente') {
      throw new ErreurClient('Aucune demande d\'annulation en attente pour cette réservation');
    }

    const reponse = String(message || '').trim().slice(0, 500) || null;
    await this.collection.updateOne({ id: reservation.id }, {
      $set: {
        'demandeAnnulation.statut': decision === 'accepter' ? 'acceptee' : 'refusee',
        'demandeAnnulation.reponse': reponse,
        'demandeAnnulation.dateReponse': new Date(),
      },
    });

    if (decision === 'accepter') {
      // Annule, libère les dates et envoie l'email d'annulation (avec le message éventuel)
      const resultat = await this.updateReservationStatus(reservation.id, 'annulee', { message: reponse, surDemandeClient: true });
      return resultat;
    }

    const refusee = await this.getReservationById(reservation.id);
    let emailEnvoye = false;
    try {
      await this.emailService.sendRefusAnnulation(refusee);
      emailEnvoye = true;
    } catch (emailError) {
      console.error('⚠️ Refus enregistré mais email client non envoyé:', emailError.message);
    }
    return { reservation: refusee, emailEnvoye };
  }

  // Mettre à jour le statut d'une réservation et prévenir le client.
  // Retourne null si introuvable, sinon { reservation, emailEnvoye }.
  async updateReservationStatus(id, nouveauStatut, { message = null, surDemandeClient = false } = {}) {
    if (!STATUTS_VALIDES.includes(nouveauStatut)) {
      throw new Error('Statut invalide');
    }

    // Une réservation confirmée ne s'annule que sur demande du client
    if (nouveauStatut === 'annulee' && !surDemandeClient) {
      const actuelle = await this.collection.findOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { projection: { _id: 0, statut: 1, demandeAnnulation: 1 } });
      if (actuelle?.statut === 'confirmee') {
        throw new ErreurClient(
          actuelle.demandeAnnulation?.statut === 'en_attente'
            ? 'Le client a demandé l\'annulation : utilisez « Accepter l\'annulation ».'
            : 'Une réservation confirmée ne peut être annulée que si le client en fait la demande depuis « Mes réservations ».',
          409
        );
      }
    }

    const avant = await this.collection.findOneAndUpdate(
      { id: { $eq: String(id) }, ...Tenant.filtre() },
      { $set: { statut: nouveauStatut, statutLe: new Date() } },
      { returnDocument: 'before', projection: { _id: 0 } }
    );
    if (!avant) return null;

    // Acompte déjà payé : remboursement automatique (retour de fonds PI-SPI)
    if (nouveauStatut === 'annulee' && avant.acompte?.paye && !avant.acompte.remboursement) {
      await RefundService.rembourser(avant.id);
    }

    // Solde déjà payé : remboursé intégralement par l'établissement (séjour non effectué)
    if (nouveauStatut === 'annulee' && avant.solde?.paye && !avant.solde.remboursement) {
      await this.collection.updateOne({ id: avant.id }, {
        $set: { 'solde.remboursement': { statut: 'a_rembourser', montant: avant.solde.montant, depuis: new Date() } },
      });
    }

    // Une annulation décidée par l'admin clôt aussi une demande du client en attente
    if (nouveauStatut === 'annulee' && avant.demandeAnnulation?.statut === 'en_attente') {
      await this.collection.updateOne({ id: avant.id }, {
        $set: { 'demandeAnnulation.statut': 'acceptee', 'demandeAnnulation.dateReponse': new Date() },
      });
    }

    const reservation = await this.collection.findOne({ id: avant.id }, { projection: { _id: 0 } });

    // Dates libérées : les voyageurs qui attendaient ces dates sont prévenus
    if (nouveauStatut === 'annulee' && avant.statut !== 'annulee') require('./AlerteService').verifierEnFond(avant.residenceId);

    // Email au client seulement si le statut change vers « confirmée » ou « annulée »
    let emailEnvoye = false;
    if (avant.statut !== nouveauStatut && nouveauStatut !== 'en_attente') {
      try {
        await this.emailService.sendStatusEmail(reservation, { message });
        emailEnvoye = true;
      } catch (emailError) {
        console.error('⚠️ Statut mis à jour mais email client non envoyé:', emailError.message);
      }
    }

    return { reservation, emailEnvoye };
  }

  // Obtenir les statistiques des réservations
  async getReservationStats() {
    const groupes = await this.collection
      .aggregate([{ $match: Tenant.filtre() }, { $group: { _id: '$statut', total: { $sum: 1 } } }])
      .toArray();
    const compte = (statut) => groupes.find(g => g._id === statut)?.total || 0;

    return {
      total: groupes.reduce((somme, g) => somme + g.total, 0),
      enAttente: compte('en_attente'),
      confirmees: compte('confirmee'),
      annulees: compte('annulee')
    };
  }

  // ---------- Solde du séjour ----------

  /** L'admin enregistre le solde reçu sur place (espèces, Mobile Money, carte, virement…). */
  async enregistrerSoldeSurPlace(id, { moyen, reference = '' } = {}) {
    if (!acompte.MOYENS_SUR_PLACE[moyen]) throw new ErreurClient('Moyen de paiement invalide');
    const r = await this.collection.findOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { projection: { _id: 0 } });
    if (!r) throw new ErreurClient('Réservation introuvable', 404);
    if (r.statut !== 'confirmee') throw new ErreurClient('Seul le solde d\'un séjour confirmé peut être enregistré', 409);
    if (r.solde?.paye) throw new ErreurClient('Le solde de ce séjour est déjà enregistré', 409);
    const etat = acompte.etatSolde(r);
    // Solde encaissé par l'entreprise : la commission due est comptabilisée dans la même transaction
    await db.transaction(async (session) => {
      const res = await this.collection.updateOne({ id: r.id, 'solde.paye': { $ne: true } }, {
        $set: {
          solde: {
            paye: true, enLigne: false, moyen, montant: etat.montant, payeLe: new Date(),
            reference: String(reference || '').trim().slice(0, 80) || null,
            ...(r.solde?.rappelLe ? { rappelLe: r.solde.rappelLe } : {}),
          },
        },
      }, { session });
      if (res.modifiedCount === 1) await finance().soldeSurPlace(r, etat.montant, session);
    });
    const maj = await this.collection.findOne({ id: r.id }, { projection: { _id: 0 } });
    return acompte.etatSolde(maj);
  }

  /** Le solde d'un séjour annulé a été rendu au client (hors ligne). */
  async marquerSoldeRembourse(id, reference = '') {
    const res = await db.transaction(async (session) => {
      const maj = await this.collection.findOneAndUpdate(
        { id: { $eq: String(id) }, ...Tenant.filtre(), 'solde.remboursement.statut': 'a_rembourser' },
        { $set: { 'solde.remboursement.statut': 'rembourse', 'solde.remboursement.le': new Date(), 'solde.remboursement.reference': String(reference || '').slice(0, 80) } },
        { returnDocument: 'after', projection: { _id: 0 }, session }
      );
      if (maj) await finance().remboursementEffectue(maj, 'solde', maj.solde.remboursement.montant ?? maj.solde.montant, { enLigne: Boolean(maj.solde.enLigne) }, session);
      return maj;
    });
    if (!res) throw new ErreurClient('Aucun solde à rembourser pour cette réservation', 404);
    return acompte.etatSolde(res);
  }

  /**
   * Rappel par email du solde restant, une fois, dans les 3 jours avant l'arrivée
   * (séjour confirmé, acompte payé, solde non réglé).
   */
  async envoyerRappelsSolde(joursAvant = 3) {
    if (!this.emailService) return 0;
    const limite = new Date(Date.now() + joursAvant * 86400000).toISOString().slice(0, 10);
    const candidates = await this.collection.find({
      statut: 'confirmee',
      'acompte.paye': true,
      'solde.paye': { $ne: true },
      'solde.rappelLe': { $exists: false },
      'dates.arrivee': { $gte: aujourdhui(), $lte: limite },
    }, { projection: { _id: 0 } }).toArray();
    let envoyes = 0;
    for (const r of candidates) {
      // Réserver l'envoi avant d'écrire (évite un double rappel si deux minuteries tournent)
      const pris = await this.collection.updateOne({ id: r.id, 'solde.rappelLe': { $exists: false } }, { $set: { 'solde.rappelLe': new Date() } });
      if (pris.modifiedCount !== 1) continue;
      try {
        await Tenant.pour(r, () => this.emailService.sendRappelSolde(r));
        envoyes += 1;
      } catch (error) {
        console.error('⚠️ Rappel de solde non envoyé (%s) :', String(r.id), error.message);
        await this.collection.updateOne({ id: r.id }, { $unset: { 'solde.rappelLe': '' } });
      }
    }
    return envoyes;
  }

  /**
   * Rappel la veille de l'arrivée (séjour confirmé), une fois, envoyé à partir de 8 h (heure d'Abidjan = UTC) :
   * adresse, contacts du partenaire, lien vers la réservation.
   */
  async envoyerRappelsVeille(maintenant = new Date()) {
    if (!this.emailService || maintenant.getUTCHours() < 8) return 0;
    const demain = new Date(maintenant.getTime() + 86400000).toISOString().slice(0, 10);
    const candidates = await this.collection.find({
      statut: 'confirmee', 'dates.arrivee': demain, rappelVeilleLe: { $exists: false },
    }, { projection: { _id: 0 } }).toArray();
    let envoyes = 0;
    for (const r of candidates) {
      const pris = await this.collection.updateOne({ id: r.id, rappelVeilleLe: { $exists: false } }, { $set: { rappelVeilleLe: maintenant } });
      if (pris.modifiedCount !== 1) continue;
      try {
        await Tenant.pour(r, () => this.emailService.sendRappelVeille(r));
        envoyes += 1;
      } catch (error) {
        console.error('⚠️ Rappel de la veille non envoyé (%s) :', String(r.id), error.message);
        await this.collection.updateOne({ id: r.id }, { $unset: { rappelVeilleLe: '' } });
      }
    }
    return envoyes;
  }

  demarrerRappelsSolde(intervalleMs = 60 * 60 * 1000) {
    if (this.minuterieRappels) return;
    const lancer = () => {
      this.envoyerRappelsSolde().catch(e => console.error('⚠️ Rappels de solde :', e.message));
      require('./AvisService').envoyerInvitations(this.emailService).catch(e => console.error('⚠️ Invitations à noter :', e.message));
      require('./BoosterService').envoyerRappels(this.emailService).catch(e => console.error('⚠️ Rappels des boosters :', e.message));
      this.envoyerRappelsVeille().catch(e => console.error('⚠️ Rappels de la veille :', e.message));
      require('./AlerteService').verifier({ emails: this.emailService }).catch(e => console.error('⚠️ Alertes de disponibilité :', e.message));
      require('./ResumeService').envoyer({ emails: this.emailService }).catch(e => console.error('⚠️ Résumés de la semaine :', e.message));
      require('./CarteService').positions().catch(e => console.error('⚠️ Carte :', e.message)); // géocode les nouveaux quartiers
      require('./CalendrierService').synchroniserTout().catch(e => console.error('⚠️ Calendriers externes :', e.message));
    };
    lancer();
    this.minuterieRappels = setInterval(lancer, intervalleMs);
    this.minuterieRappels.unref?.();
  }

  // La résidence doit être réservable et aucune réservation non annulée ne doit chevaucher les dates
  // (dates AAAA-MM-JJ : la comparaison de textes suit l'ordre chronologique)
  async checkDisponibilite(residenceId, dateArrivee, dateDepart) {
    if (!(await ResidenceService.checkDisponibilite(residenceId))) {
      return false;
    }

    const conflit = await this.collection.findOne({
      residenceId: parseInt(residenceId),
      statut: { $ne: 'annulee' },
      'dates.arrivee': { $lt: String(dateDepart) },
      'dates.depart': { $gt: String(dateArrivee) },
    });
    if (conflit) return false;

    // Nuits réservées sur une autre plateforme (calendriers iCal synchronisés)
    return !(await require('./CalendrierService').bloquee(residenceId, dateArrivee, dateDepart));
  }

  /** Identifiants des résidences libres sur la période (hors maintenance et dates déjà prises). */
  async residencesLibres(dateArrivee, dateDepart) {
    const occupees = await this.collection.distinct('residenceId', {
      statut: { $ne: 'annulee' },
      'dates.arrivee': { $lt: String(dateDepart) },
      'dates.depart': { $gt: String(dateArrivee) },
    });
    const bloquees = await require('./CalendrierService').residencesBloquees(dateArrivee, dateDepart);
    const prises = new Set([...occupees, ...bloquees].map(Number));
    const residences = await ResidenceService.getAllResidences();
    const ids = [];
    for (const r of residences) {
      if (prises.has(Number(r.id))) continue;
      if (await ResidenceService.checkDisponibilite(r.id)) ids.push(Number(r.id));
    }
    return ids;
  }
}

// Erreur à renvoyer telle quelle au client (avec un code HTTP)
class ErreurClient extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const service = new ReservationService();
service.ErreurClient = ErreurClient;

module.exports = service;
