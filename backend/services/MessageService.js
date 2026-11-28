const crypto = require('crypto');
const db = require('../db');
const Tenant = require('./Tenant');

/**
 * Messagerie voyageur ↔ partenaire, une conversation par réservation.
 *
 *  - Le voyageur écrit depuis « Mes réservations », le partenaire depuis son espace (Messages).
 *  - L'autre partie est prévenue par email, au plus une fois tous les DELAI_NOTIF_MIN minutes
 *    par conversation (pas un email par message).
 *  - Ouverte de la demande jusqu'à JOURS_APRES_DEPART jours après le départ.
 *  - Un message qui contient un numéro, un email ou un moyen de paiement est marqué « alerte » :
 *    le site rappelle de ne jamais payer en dehors de BABI RESIDENCE (le message n'est pas bloqué).
 *
 * Collections :
 *  messages      { _id, reservationId, entrepriseId, auteur: 'voyageur'|'partenaire', auteurNom, texte, alerte, creeLe, luLe? }
 *  conversations { _id: reservationId, entrepriseId, residenceNom, voyageurNom, voyageurEmail, dernier: { texte, auteur, le },
 *                  nonLus: { voyageur, partenaire }, notifie: { voyageur?, partenaire? } }
 */
const MAX_TEXTE = 2000;
const JOURS_APRES_DEPART = 30;
const DELAI_NOTIF_MIN = 15;
const AUTEURS = ['voyageur', 'partenaire'];
const autre = (auteur) => (auteur === 'voyageur' ? 'partenaire' : 'voyageur');

// Coordonnées ou paiement hors plateforme
const ALERTE = [
  /(?:\+?\d[\s.-]?){8,}/, // numéro de téléphone
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /\b(whats\s?app|wa\.me|wave|orange\s?money|om\b|mtn\s?(?:money|momo)|momo|moov\s?(?:money)?|flooz|western\s?union|moneygram|ria\b|virement|d[ée]p[oô]t|transf[ée]r)/i,
];

class ErreurMessage extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const ajouterJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const vueMessage = (m) => ({ id: m._id, auteur: m.auteur, auteurNom: m.auteurNom, texte: m.texte, alerte: Boolean(m.alerte), creeLe: m.creeLe, lu: Boolean(m.luLe) });

const MessageService = {
  ErreurMessage,
  MAX_TEXTE,
  DELAI_NOTIF_MIN,

  get messages() { return db.collection('messages'); },
  get conversations() { return db.collection('conversations'); },

  contientAlerte(texte) {
    return ALERTE.some(r => r.test(texte));
  },

  /** Réservation du voyageur (même contrôle que la demande d'annulation). */
  async reservationVoyageur(id, { email, ref }) {
    if (ref && ref !== String(id)) throw new ErreurMessage('Accès non autorisé à cette réservation', 403);
    const r = await db.collection('reservations').findOne({ id: { $eq: String(id) }, 'client.email': { $eq: String(email) } }, { projection: { _id: 0 } });
    if (!r) throw new ErreurMessage('Réservation introuvable', 404);
    return r;
  },

  /** Réservation de l'entreprise connectée (back-office). */
  async reservationPartenaire(id) {
    const r = await db.collection('reservations').findOne({ id: { $eq: String(id) }, ...Tenant.filtre() }, { projection: { _id: 0 } });
    if (!r) throw new ErreurMessage('Réservation introuvable', 404);
    return r;
  },

  ouverte(r) {
    return r.dates.depart >= ajouterJours(aujourdhui(), -JOURS_APRES_DEPART);
  },

  /** Fil d'une réservation ; les messages reçus par `lecteur` sont marqués lus. */
  async fil(r, lecteur) {
    const maintenant = new Date();
    const recus = await this.messages.updateMany(
      { reservationId: r.id, auteur: autre(lecteur), luLe: { $exists: false } },
      { $set: { luLe: maintenant } }
    );
    if (recus.modifiedCount) await this.conversations.updateOne({ _id: r.id }, { $set: { [`nonLus.${lecteur}`]: 0 } });
    const liste = await this.messages.find({ reservationId: r.id }).sort({ creeLe: 1 }).limit(500).toArray();
    return {
      reservation: { id: r.id, residence: r.residenceInfo?.nom || '', arrivee: r.dates.arrivee, depart: r.dates.depart, statut: r.statut },
      ouverte: this.ouverte(r),
      messages: liste.map(vueMessage),
    };
  },

  /** Ajoute un message et prévient l'autre partie (email limité dans le temps). */
  async ecrire(r, auteur, auteurNom, texteBrut, { emails = require('./ReservationService').emailService, maintenant = new Date() } = {}) {
    if (!AUTEURS.includes(auteur)) throw new ErreurMessage('Auteur invalide');
    const texte = String(texteBrut ?? '').replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
    if (!texte) throw new ErreurMessage('Écrivez votre message');
    if (texte.length > MAX_TEXTE) throw new ErreurMessage(`Message trop long (${MAX_TEXTE} caractères au maximum)`);
    if (!this.ouverte(r)) throw new ErreurMessage('Cette conversation est fermée : le séjour est terminé depuis plus d\'un mois.', 409);

    const message = {
      _id: crypto.randomUUID(),
      reservationId: r.id,
      entrepriseId: r.entrepriseId || Tenant.PRINCIPALE,
      auteur,
      auteurNom: String(auteurNom || '').slice(0, 120),
      texte,
      alerte: this.contientAlerte(texte),
      creeLe: maintenant,
    };
    await this.messages.insertOne(message);
    const voyageur = r.voyageur && r.voyageur.prenom ? r.voyageur : r.client;
    await this.conversations.updateOne(
      { _id: r.id },
      {
        $set: {
          entrepriseId: message.entrepriseId,
          residenceNom: r.residenceInfo?.nom || '',
          voyageurNom: [voyageur?.prenom, voyageur?.nom].filter(Boolean).join(' '),
          voyageurEmail: r.client.email,
          arrivee: r.dates.arrivee,
          depart: r.dates.depart,
          dernier: { texte: texte.slice(0, 160), auteur, le: maintenant },
          [`nonLus.${auteur}`]: 0,
        },
        $inc: { [`nonLus.${autre(auteur)}`]: 1 },
      },
      { upsert: true }
    );

    // Notification immédiate sur les appareils du partenaire
    if (auteur === 'voyageur') require('./PushService').pourReservation(r, 'message', texte.length > 100 ? `${texte.slice(0, 100)}…` : texte);

    // Email à l'autre partie : une fois par période (réservé une seule fois, même avec plusieurs serveurs)
    const destinataire = autre(auteur);
    const limite = new Date(maintenant.getTime() - DELAI_NOTIF_MIN * 60000);
    const pris = await this.conversations.updateOne(
      { _id: r.id, $or: [{ [`notifie.${destinataire}`]: { $exists: false } }, { [`notifie.${destinataire}`]: { $lt: limite } }] },
      { $set: { [`notifie.${destinataire}`]: maintenant } }
    );
    let emailEnvoye = false;
    if (pris.modifiedCount === 1 && emails?.sendNouveauMessage) {
      try {
        await Tenant.pour(r, () => emails.sendNouveauMessage(r, message, destinataire));
        emailEnvoye = true;
      } catch (e) {
        console.error('⚠️ Email de nouveau message non envoyé :', String(e?.message).replace(/\n|\r/g, ''));
        await this.conversations.updateOne({ _id: r.id }, { $unset: { [`notifie.${destinataire}`]: '' } });
      }
    }
    return { message: vueMessage(message), emailEnvoye };
  },

  /** Partenaire : ses conversations, les plus récentes d'abord. */
  async conversationsPartenaire() {
    // Même périmètre que les réservations du back-office (l'entreprise du compte)
    const liste = await this.conversations.find(Tenant.filtre()).sort({ 'dernier.le': -1 }).limit(200).toArray();
    return liste.map(c => ({
      reservationId: c._id, residence: c.residenceNom, voyageur: c.voyageurNom, arrivee: c.arrivee, depart: c.depart,
      dernier: c.dernier, nonLus: c.nonLus?.partenaire || 0,
    }));
  },

  /** Partenaire : nombre de messages non lus (pastille du menu). */
  async nonLusPartenaire() {
    const [r] = await this.conversations.aggregate([
      { $match: { ...Tenant.filtre(), 'nonLus.partenaire': { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: '$nonLus.partenaire' } } },
    ]).toArray();
    return r?.total || 0;
  },

  /** Voyageur : non lus par réservation { id: nombre }. */
  async nonLusVoyageur(ids) {
    if (!ids.length) return {};
    const liste = await this.conversations.find({ _id: { $in: ids.map(String) }, 'nonLus.voyageur': { $gt: 0 } }, { projection: { 'nonLus.voyageur': 1 } }).toArray();
    return Object.fromEntries(liste.map(c => [c._id, c.nonLus.voyageur]));
  },
};

module.exports = MessageService;
