const crypto = require('crypto');
const db = require('../db');
const Tenant = require('./Tenant');

/**
 * Codes promo créés par les partenaires pour leurs résidences.
 *
 *  - Réduction en % (1 à 90) ou montant fixe en FCFA, appliquée au prix du séjour (après la
 *    réduction longs séjours). Elle est retirée du prix total de la réservation : acompte, solde,
 *    commission et facture en tiennent compte (commission calculée sur le prix réduit).
 *  - Conditions : période de validité (date de la réservation), nombre d'utilisations, nombre de
 *    nuits minimum, résidences concernées (toutes par défaut).
 *  - Une utilisation = une réservation envoyée avec le code (comptée de façon sûre, même avec
 *    plusieurs serveurs) ; une demande annulée ou refusée ne rend pas l'utilisation.
 *
 * Collection codes_promo { _id, entrepriseId, code, type: 'pourcentage'|'montant', valeur, debut?, fin?,
 *   maxUtilisations?, nuitsMin, residences: [id], actif, utilisations, creeLe }
 */
const CODE = /^[A-Z0-9][A-Z0-9-]{2,19}$/;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

class ErreurPromo extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const normaliserCode = (c) => String(c ?? '').trim().toUpperCase().replace(/\s+/g, '');

const vue = (p) => ({
  id: p._id, code: p.code, type: p.type, valeur: p.valeur, debut: p.debut || null, fin: p.fin || null,
  maxUtilisations: p.maxUtilisations ?? null, nuitsMin: p.nuitsMin || 1, residences: p.residences || [],
  actif: p.actif !== false, utilisations: p.utilisations || 0, creeLe: p.creeLe,
});

const PromoService = {
  ErreurPromo,
  normaliserCode,

  get codes() { return db.collection('codes_promo'); },

  /** Contrôle des valeurs saisies par le partenaire. */
  valider(d = {}) {
    const code = normaliserCode(d.code);
    if (!CODE.test(code)) throw new ErreurPromo('Code : 3 à 20 lettres, chiffres ou tirets');
    const type = d.type === 'montant' ? 'montant' : 'pourcentage';
    const valeur = Number(d.valeur);
    if (!Number.isInteger(valeur) || valeur < 1 || (type === 'pourcentage' && valeur > 90) || valeur > 10000000) {
      throw new ErreurPromo(type === 'pourcentage' ? 'Réduction : un pourcentage entier de 1 à 90' : 'Réduction : un montant entier en FCFA');
    }
    const debut = d.debut ? String(d.debut) : null;
    const fin = d.fin ? String(d.fin) : null;
    if ((debut && !JOUR.test(debut)) || (fin && !JOUR.test(fin)) || (debut && fin && fin < debut)) throw new ErreurPromo('Période de validité invalide');
    const max = d.maxUtilisations === '' || d.maxUtilisations == null ? null : Number(d.maxUtilisations);
    if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100000)) throw new ErreurPromo('Nombre d\'utilisations : un entier positif (ou vide pour illimité)');
    const nuitsMin = Number(d.nuitsMin || 1);
    if (!Number.isInteger(nuitsMin) || nuitsMin < 1 || nuitsMin > 365) throw new ErreurPromo('Nuits minimum : un entier de 1 à 365');
    const residences = Array.isArray(d.residences) ? [...new Set(d.residences.map(Number).filter(Number.isInteger))].slice(0, 200) : [];
    return { code, type, valeur, debut, fin, maxUtilisations: max, nuitsMin, residences, actif: d.actif !== false };
  },

  /** Partenaire : ses codes. */
  async liste() {
    return (await this.codes.find({ entrepriseId: Tenant.courante() }).sort({ creeLe: -1 }).toArray()).map(vue);
  },

  async creer(donnees) {
    const v = this.valider(donnees);
    if (v.residences.length) {
      const miennes = await db.collection('residences').countDocuments({ id: { $in: v.residences }, ...Tenant.filtre() });
      if (miennes !== v.residences.length) throw new ErreurPromo('Résidence inconnue dans la liste');
    }
    const doc = { _id: crypto.randomUUID(), entrepriseId: Tenant.courante(), ...v, utilisations: 0, creeLe: new Date() };
    try {
      await this.codes.insertOne(doc);
    } catch (e) {
      if (e.code === 11000) throw new ErreurPromo('Ce code existe déjà', 409);
      throw e;
    }
    return vue(doc);
  },

  async modifier(id, donnees) {
    const actuel = await this.codes.findOne({ _id: { $eq: String(id) }, entrepriseId: Tenant.courante() });
    if (!actuel) throw new ErreurPromo('Code introuvable', 404);
    const v = this.valider({ ...vue(actuel), ...donnees, code: actuel.code }); // le code lui-même ne change pas
    await this.codes.updateOne({ _id: actuel._id }, { $set: v });
    return vue({ ...actuel, ...v });
  },

  async supprimer(id) {
    const r = await this.codes.deleteOne({ _id: { $eq: String(id) }, entrepriseId: Tenant.courante() });
    if (!r.deletedCount) throw new ErreurPromo('Code introuvable', 404);
  },

  /**
   * Applique un code au devis d'une résidence. Retourne { devis, promo } ;
   * lève ErreurPromo avec un message pour le voyageur si le code ne s'applique pas.
   */
  async appliquer(devis, codeSaisi, residence) {
    const code = normaliserCode(codeSaisi);
    if (!code) return { devis, promo: null };
    const p = CODE.test(code) ? await this.codes.findOne({ entrepriseId: residence.entrepriseId || Tenant.PRINCIPALE, code }) : null;
    const jour = aujourdhui();
    if (!p || p.actif === false) throw new ErreurPromo('Ce code promo n\'existe pas pour cette résidence');
    if (p.debut && jour < p.debut) throw new ErreurPromo('Ce code promo n\'est pas encore valable');
    if (p.fin && jour > p.fin) throw new ErreurPromo('Ce code promo a expiré');
    if (p.maxUtilisations && (p.utilisations || 0) >= p.maxUtilisations) throw new ErreurPromo('Ce code promo a atteint son nombre d\'utilisations');
    if (p.residences?.length && !p.residences.includes(Number(residence.id))) throw new ErreurPromo('Ce code promo ne s\'applique pas à cette résidence');
    if (devis.nuits < (p.nuitsMin || 1)) throw new ErreurPromo(`Ce code promo demande un séjour d'au moins ${p.nuitsMin} nuits`);
    const montant = p.type === 'pourcentage'
      ? Math.round((devis.total * p.valeur) / 100)
      : Math.min(p.valeur, devis.total - 1); // le séjour ne devient jamais gratuit
    const promo = { id: p._id, code: p.code, type: p.type, valeur: p.valeur, montant, libelle: `Code ${p.code}${p.type === 'pourcentage' ? ` (−${p.valeur} %)` : ''}` };
    return { devis: { ...devis, promo, total: devis.total - montant }, promo };
  },

  /** Compte l'utilisation à l'envoi de la réservation ; false si le code vient d'atteindre sa limite. */
  async utiliser(promo) {
    const r = await this.codes.updateOne(
      { _id: promo.id, actif: { $ne: false }, $or: [{ maxUtilisations: null }, { maxUtilisations: { $exists: false } }, { $expr: { $lt: ['$utilisations', '$maxUtilisations'] } }] },
      { $inc: { utilisations: 1 } }
    );
    return r.modifiedCount === 1;
  },
};

module.exports = PromoService;
