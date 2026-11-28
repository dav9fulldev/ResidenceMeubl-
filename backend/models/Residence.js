/**
 * Modèle de données pour une résidence
 */
const Tarifs = require('../services/Tarifs');

const STATUTS = ['disponible', 'occupé', 'réservé', 'maintenance'];

class Residence {
  constructor(data) {
    this.id = data.id;
    this.entrepriseId = data.entrepriseId;
    this.nom = data.nom;
    this.reference = data.reference;
    this.typeAppartement = data.typeAppartement;
    this.description = data.description || '';
    this.localisation = data.localisation;
    this.ville = data.ville;
    this.quartier = data.quartier;
    this.prix = data.prix;
    this.nombreChambres = data.nombreChambres;
    this.nombreSallesDeBain = data.nombreSallesDeBain || 1;
    this.capacite = data.capacite;
    this.note = data.note ?? null;
    this.photos = data.photos || [];
    this.equipements = data.equipements || [];
    this.disponibilite = {
      statut: 'disponible',
      prochaineDisponibilite: null,
      occupant: null,
      arrivee: null,
      depart: null,
      sejourMin: 2,
      sejourMax: 30,
      ...(data.disponibilite || {}),
    };
    // Saisons et réductions longs séjours (voir services/Tarifs.js)
    const { tarifs, erreurs } = Tarifs.normaliser(data.tarifs);
    this.tarifs = tarifs;
    Object.defineProperty(this, 'erreursTarifs', { value: erreurs, enumerable: false });
    this.actif = data.actif !== false; // Par défaut actif
    // Vérification par la plateforme (voir VerificationService) : seule « verifiee » est publiée
    this.statutVerification = data.statutVerification || 'brouillon';
  }

  // Valider les données saisies par l'administrateur
  valider() {
    const erreurs = [];
    const texteRequis = { nom: 'Nom', reference: 'Référence', typeAppartement: 'Type', localisation: 'Localisation', ville: 'Ville', quartier: 'Quartier' };

    for (const [champ, libelle] of Object.entries(texteRequis)) {
      if (!this[champ] || String(this[champ]).trim() === '') {
        erreurs.push(`${libelle} obligatoire`);
      }
    }
    if (!Number.isFinite(this.prix) || this.prix <= 0) erreurs.push('Le prix doit être un nombre positif');
    if (!Number.isInteger(this.nombreChambres) || this.nombreChambres < 1) erreurs.push('Au moins 1 chambre');
    if (!Number.isInteger(this.capacite) || this.capacite < 1) erreurs.push('Capacité d\'au moins 1 personne');
    if (!STATUTS.includes(this.disponibilite.statut)) erreurs.push('Statut de disponibilité invalide');
    const { sejourMin, sejourMax } = this.disponibilite;
    if (!Number.isInteger(sejourMin) || sejourMin < 1) erreurs.push('Séjour minimum : au moins 1 nuit');
    if (!Number.isInteger(sejourMax) || sejourMax < sejourMin) erreurs.push('Séjour maximum : au moins égal au minimum');
    erreurs.push(...this.erreursTarifs);

    return { valide: erreurs.length === 0, erreurs };
  }

  // La résidence peut-elle être réservée ? (les conflits de dates sont gérés par ReservationService)
  estReservable() {
    return this.actif && this.disponibilite.statut !== 'maintenance';
  }

  toJSON() {
    return {
      id: this.id,
      entrepriseId: this.entrepriseId,
      nom: this.nom,
      reference: this.reference,
      typeAppartement: this.typeAppartement,
      description: this.description,
      localisation: this.localisation,
      ville: this.ville,
      quartier: this.quartier,
      prix: this.prix,
      nombreChambres: this.nombreChambres,
      nombreSallesDeBain: this.nombreSallesDeBain,
      capacite: this.capacite,
      note: this.note,
      photos: this.photos,
      equipements: this.equipements,
      disponibilite: this.disponibilite,
      tarifs: this.tarifs,
      actif: this.actif,
      statutVerification: this.statutVerification,
    };
  }
}

Residence.STATUTS = STATUTS;

module.exports = Residence;
