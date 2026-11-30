const crypto = require('crypto');
const webpush = require('web-push');
const db = require('../db');

/**
 * Notifications sur le téléphone ou l'ordinateur des partenaires (Web Push), via l'application
 * installée du back-office : nouvelle réservation, nouveau message, acompte reçu, demande d'annulation.
 *
 *  - Clés VAPID : VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY si définies, sinon créées une fois et gardées
 *    en base (collection parametres, document « vapid »).
 *  - Un abonnement par appareil et par compte (collection abonnements_push) ; supprimé quand le
 *    navigateur le déclare expiré (404 / 410).
 *  - Le contenu reste court et sans donnée sensible (prénom du voyageur, résidence, dates).
 *    iPhone : l'application doit être installée sur l'écran d'accueil (iOS 16.4 ou plus récent).
 */
let cles = null;

const PushService = {
  // Envoi d'une notification (remplaçable dans les tests : les fonctions de web-push 4, module ESM, ne le sont pas)
  envoyerA: (abonnement, charge, options) => webpush.sendNotification(abonnement, charge, options),

  get abonnements() { return db.collection('abonnements_push'); },

  /** Clés VAPID (variables d'environnement, sinon générées une fois et conservées en base). */
  async cles() {
    if (cles) return cles;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      cles = { publicKey: process.env.VAPID_PUBLIC_KEY.trim(), privateKey: process.env.VAPID_PRIVATE_KEY.trim() };
      return cles;
    }
    const parametres = db.collection('parametres');
    let doc = await parametres.findOne({ _id: 'vapid' });
    if (!doc) {
      const nouvelles = webpush.generateVAPIDKeys();
      await parametres.updateOne({ _id: 'vapid' }, { $setOnInsert: { ...nouvelles, creeLe: new Date() } }, { upsert: true });
      doc = await parametres.findOne({ _id: 'vapid' }); // une seule paire, même avec plusieurs serveurs
    }
    cles = { publicKey: doc.publicKey, privateKey: doc.privateKey };
    return cles;
  },

  async clePublique() {
    return (await this.cles()).publicKey;
  },

  /** Enregistre l'abonnement d'un appareil pour un compte partenaire. */
  async abonner({ utilisateurId, entrepriseId }, abonnement, agent = '') {
    const endpoint = String(abonnement?.endpoint || '');
    const p256dh = String(abonnement?.keys?.p256dh || '');
    const auth = String(abonnement?.keys?.auth || '');
    if (!/^https:\/\/[^\s]{10,800}$/.test(endpoint) || !/^[\w-]{20,200}$/.test(p256dh) || !/^[\w-]{8,100}$/.test(auth)) {
      const e = new Error('Abonnement invalide'); e.status = 400; throw e;
    }
    const _id = crypto.createHash('sha256').update(endpoint).digest('hex');
    await this.abonnements.updateOne(
      { _id: { $eq: _id } },
      { $set: { utilisateurId: String(utilisateurId), entrepriseId: String(entrepriseId), abonnement: { endpoint, keys: { p256dh, auth } }, agent: String(agent).slice(0, 200), majLe: new Date() }, $setOnInsert: { creeLe: new Date() } },
      { upsert: true }
    );
    return _id;
  },

  async desabonner(utilisateurId, endpoint) {
    const _id = crypto.createHash('sha256').update(String(endpoint || '')).digest('hex');
    await this.abonnements.deleteOne({ _id: { $eq: _id }, utilisateurId: { $eq: String(utilisateurId) } });
  },

  async nombre(utilisateurId) {
    return this.abonnements.countDocuments({ utilisateurId: { $eq: String(utilisateurId) } });
  },

  /** Appareils d'un compte. */
  async appareils(utilisateurId) {
    return this.abonnements.find({ utilisateurId: { $eq: String(utilisateurId) } }).toArray();
  },

  /** Envoie une notification à des abonnements. Retourne le nombre d'envois réussis. */
  async envoyer(liste, { titre, corps, url = '/admin/dashboard', tag }) {
    if (!liste.length) return 0;
    const { publicKey, privateKey } = await this.cles();
    const sujet = process.env.VAPID_SUBJECT || `mailto:${process.env.EMAIL_FROM || process.env.EMAIL_USER || 'contact@babi-residence.com'}`;
    const charge = JSON.stringify({ titre: String(titre).slice(0, 80), corps: String(corps || '').slice(0, 200), url, tag });
    let ok = 0;
    await Promise.all(liste.map(async (a) => {
      try {
        await this.envoyerA(a.abonnement, charge, { TTL: 86400, urgency: 'high', vapidDetails: { subject: sujet, publicKey, privateKey } });
        ok += 1;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await this.abonnements.deleteOne({ _id: a._id });
        else process.stderr.write(`⚠️ Notification non envoyée (${e.statusCode || e.message})\n`);
      }
    }));
    return ok;
  },

  /** Tous les appareils des comptes actifs d'une entreprise. Ne lève jamais d'erreur. */
  async notifierEntreprise(entrepriseId, message) {
    try {
      if (process.env.NODE_ENV === 'test' && !this.actifEnTest) return 0;
      const liste = await this.abonnements.find({ entrepriseId: { $eq: String(entrepriseId) } }).toArray();
      return await this.envoyer(liste, message);
    } catch (e) {
      process.stderr.write(`⚠️ Notifications : ${e.message}\n`);
      return 0;
    }
  },

  /** Sans attendre (après une action du voyageur). */
  enFond(entrepriseId, message) {
    this.notifierEntreprise(entrepriseId, message).catch(() => {});
  },

  /** Notifications prêtes à l'emploi pour une réservation. */
  pourReservation(r, evenement, extra = '') {
    const jour = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const qui = r.client?.prenom || 'Un voyageur';
    const sejour = `${r.residenceInfo?.nom || 'Résidence'} · ${jour(r.dates.arrivee)} → ${jour(r.dates.depart)}`;
    const messages = {
      reservation: { titre: 'Nouvelle demande de réservation', corps: `${qui} · ${sejour}`, url: `/admin/reservations?id=${encodeURIComponent(r.id)}` },
      message: { titre: `Message de ${qui}`, corps: extra || sejour, url: `/admin/messages?reservation=${encodeURIComponent(r.id)}` },
      acompte: { titre: 'Acompte reçu', corps: `${extra} · ${sejour}`, url: `/admin/reservations?id=${encodeURIComponent(r.id)}` },
      annulation: { titre: 'Demande d\'annulation', corps: `${qui} · ${sejour}`, url: `/admin/reservations?id=${encodeURIComponent(r.id)}` },
    };
    this.enFond(r.entrepriseId || 'babi', { ...messages[evenement], tag: `${evenement}-${r.id}` });
  },

  _reinitialiser() { cles = null; },
};

module.exports = PushService;
