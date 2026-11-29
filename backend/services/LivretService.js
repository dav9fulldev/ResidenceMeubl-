const db = require('../db');
const Tenant = require('./Tenant');

/**
 * Livret d'accueil numérique d'une résidence : informations pratiques remises au voyageur
 * avant son arrivée (adresse précise, itinéraire, clés, Wi-Fi, règles, contacts…).
 *
 *  - Saisi par le partenaire, une fois par résidence (collection « livrets », _id = id de la résidence).
 *    Rangé à part : ce sont des informations privées, jamais affichées sur la fiche publique.
 *  - Visible par le voyageur d'un séjour confirmé, de JOURS_AVANT jours avant l'arrivée
 *    jusqu'au lendemain du départ, dans « Mes réservations » (rappelé dans l'email de la veille).
 */
const JOURS_AVANT = 2;
const CHAMPS = {
  adresse: 400, what3words: 80, itineraire: 1500, arrivee: 1500, depart: 800,
  wifiNom: 100, wifiCode: 100, regles: 2000, contacts: 800, infos: 2000,
};

class ErreurLivret extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const plusJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nettoyer = (donnees = {}) => {
  const l = Object.fromEntries(Object.entries(CHAMPS).map(([k, max]) => [k, String(donnees[k] ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max)]));
  // what3words : trois mots seulement (sinon vide)
  l.what3words = l.what3words ? (require('./What3Words').normaliser(l.what3words) || '') : '';
  return l;
};
const vide = (l) => !l || Object.keys(CHAMPS).every(k => !l[k]);

const LivretService = {
  ErreurLivret,
  CHAMPS,
  JOURS_AVANT,

  get livrets() { return db.collection('livrets'); },

  /** Partenaire : livret d'une de ses résidences. */
  async lirePartenaire(residenceId) {
    const r = await db.collection('residences').findOne({ id: Number(residenceId), ...Tenant.filtre() }, { projection: { _id: 0, id: 1, entrepriseId: 1 } });
    if (!r) throw new ErreurLivret('Résidence introuvable', 404);
    const l = await this.livrets.findOne({ _id: r.id });
    return { residence: r, livret: { ...nettoyer(l || {}), majLe: l?.majLe || null } };
  },

  async enregistrer(residenceId, donnees) {
    const { residence } = await this.lirePartenaire(residenceId);
    const livret = nettoyer(donnees);
    await this.livrets.updateOne({ _id: residence.id }, { $set: { ...livret, entrepriseId: residence.entrepriseId, majLe: new Date() } }, { upsert: true });
    return { ...livret, majLe: new Date() };
  },

  /** À partir de quand le voyageur voit le livret (null : pas pour cette réservation). */
  ouverture(r) {
    if (r.statut !== 'confirmee') return null;
    return plusJours(r.dates.arrivee, -JOURS_AVANT);
  },

  disponiblePour(r, jour = aujourdhui()) {
    const debut = this.ouverture(r);
    return Boolean(debut && jour >= debut && jour <= plusJours(r.dates.depart, 1));
  },

  /** Résumé pour « Mes réservations » : { existe, disponible, depuis } (null si sans objet). */
  async etatPourReservations(reservations) {
    const ids = [...new Set(reservations.filter(r => r.statut === 'confirmee').map(r => Number(r.residenceId)))];
    if (!ids.length) return new Map();
    const docs = await this.livrets.find({ _id: { $in: ids } }).toArray();
    const existe = new Set(docs.filter(d => !vide(d)).map(d => d._id));
    return new Map(reservations.filter(r => existe.has(Number(r.residenceId)) && this.ouverture(r) && r.dates.depart >= plusJours(aujourdhui(), -1))
      .map(r => [r.id, { disponible: this.disponiblePour(r), depuis: this.ouverture(r) }]));
  },

  /** Voyageur : livret de sa réservation (contrôlée par l'appelant), dans la période d'accès. */
  async pourVoyageur(r) {
    if (r.statut !== 'confirmee') throw new ErreurLivret('Le livret d\'accueil est disponible une fois le séjour confirmé.', 409);
    if (!this.disponiblePour(r)) {
      const depuis = this.ouverture(r);
      const jour = new Date(`${depuis}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
      throw new ErreurLivret(aujourdhui() < depuis ? `Le livret d'accueil sera disponible à partir du ${jour}.` : 'Ce séjour est terminé.', 409);
    }
    const l = await this.livrets.findOne({ _id: Number(r.residenceId) });
    if (vide(l)) throw new ErreurLivret('Le partenaire n\'a pas encore préparé le livret d\'accueil de cette résidence.', 404);
    // what3words : celui du livret, sinon celui relevé lors de la vérification de la résidence
    const livret = nettoyer(l);
    if (!livret.what3words) livret.what3words = (await db.collection('verifications').findOne({ _id: Number(r.residenceId) }, { projection: { w3w: 1 } }))?.w3w?.mots || '';
    const etab = Tenant.pour(r, () => require('./SettingsService').etablissement({ publique: true }));
    return {
      residence: { nom: r.residenceInfo?.nom || '', localisation: [r.residenceInfo?.localisation, r.residenceInfo?.quartier, r.residenceInfo?.ville].filter(Boolean).join(', ') },
      sejour: { arrivee: r.dates.arrivee, depart: r.dates.depart },
      livret,
      partenaire: { nom: etab.nom, telephone: etab.telephone || '', whatsapp: etab.whatsapp || '', email: etab.email || '' },
      majLe: l.majLe || null,
    };
  },
};

module.exports = LivretService;
