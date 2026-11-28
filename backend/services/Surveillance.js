const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');
const db = require('../db');

/**
 * Surveillance des erreurs en production : chaque erreur serveur (réponse 5xx, erreur non gérée)
 * est enregistrée dans la collection « incidents » et signalée par email à la plateforme.
 *
 *  - Même erreur (même route, même message) : un seul email par heure ; les suivantes sont comptées.
 *  - Au plus MAX_EMAILS_JOUR emails par jour, quoi qu'il arrive (pas d'avalanche en cas de panne).
 *  - Destinataire : ALERTES_EMAIL, sinon l'email des alertes de la plateforme (Paramètres > Emails).
 *  - Le message d'erreur vient du dernier console.error écrit pendant la requête (les routes
 *    interceptent leurs erreurs et répondent 500 elles-mêmes) ; jamais le corps de la requête.
 *
 * Collection incidents { _id: empreinte, route, message, pile, nombre, premiereFois, derniereFois, alerteLe }
 */
const UNE_HEURE = 3600 * 1000;
const MAX_EMAILS_JOUR = 20;
const contexte = new AsyncLocalStorage();

// Identifiants dans les adresses : /api/reservations/RES_123 → /api/reservations/:id
const normaliserRoute = (methode, url) => `${methode} ${String(url || '').split('?')[0]
  .replace(/\/(RES_[\w]+|[0-9a-f]{24}|[0-9a-f-]{36}|\d+|[A-Z]{2,}-[\w-]+)(?=\/|$)/g, '/:id')
  .slice(0, 160)}`;

// Données personnelles et secrets retirés du texte de l'erreur
const nettoyer = (texte, max = 600) => String(texte ?? '')
  .replace(/[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/gi, '[email]')
  .replace(/(Bearer\s+)[\w.-]+/gi, '$1[jeton]')
  .replace(/(mongodb(\+srv)?:\/\/)[^\s@]+@/gi, '$1[identifiants]@')
  .replace(/\+?\d[\d\s]{7,}\d/g, '[numéro]')
  .replace(/[\r\n]+/g, ' ')
  .slice(0, max);

const texteErreur = (args) => args.map(a => (a instanceof Error ? `${a.message}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ');
const pileErreur = (args) => args.find(a => a instanceof Error)?.stack;

let emailsDuJour = { jour: '', nombre: 0 };
let installe = false;

const Surveillance = {
  MAX_EMAILS_JOUR,
  normaliserRoute,
  nettoyer,

  get incidents() { return db.collection('incidents'); },

  /** Active la surveillance : console.error mémorisé par requête, erreurs non gérées du processus. */
  installer({ processus = true } = {}) {
    if (installe) return;
    installe = true;
    const erreurOrigine = console.error.bind(console);
    console.error = (...args) => {
      const store = contexte.getStore();
      if (store) store.derniere = { message: texteErreur(args), pile: pileErreur(args) };
      erreurOrigine(...args);
    };
    if (processus) {
      process.on('unhandledRejection', (raison) => {
        erreurOrigine('❌ Promesse rejetée non gérée :', raison);
        this.signaler({ route: 'processus (promesse non gérée)', message: raison?.message || String(raison), pile: raison?.stack }).catch(() => {});
      });
      process.on('uncaughtException', (error) => {
        erreurOrigine('❌ Exception non gérée :', error);
        // Signaler puis laisser l'hébergeur redémarrer le serveur (état incertain)
        const fin = setTimeout(() => process.exit(1), 5000);
        this.signaler({ route: 'processus (exception non gérée)', message: error?.message, pile: error?.stack })
          .catch(() => {}).finally(() => { clearTimeout(fin); process.exit(1); });
      });
    }
  },

  /** Middleware : suit chaque requête, signale les réponses 5xx. */
  middleware() {
    return (req, res, next) => {
      const store = { derniere: null };
      res.on('finish', () => {
        if (res.statusCode < 500) return;
        this.signaler({
          route: normaliserRoute(req.method, req.originalUrl),
          statut: res.statusCode,
          message: store.derniere?.message || `Réponse ${res.statusCode}`,
          pile: store.derniere?.pile,
        }).catch(() => {});
      });
      contexte.run(store, next);
    };
  },

  /** Erreur transmise au gestionnaire global d'Express. */
  noterErreur(error) {
    const store = contexte.getStore();
    if (store) store.derniere = { message: error?.message || String(error), pile: error?.stack };
  },

  /** Enregistre un incident et prévient la plateforme (au plus une fois par heure pour la même erreur). */
  async signaler({ route, statut = null, message, pile }, { emails = require('./ReservationService').emailService, maintenant = new Date() } = {}) {
    if (process.env.NODE_ENV === 'test' && !this.actifEnTest) return null;
    const msg = nettoyer(message) || 'Erreur inconnue';
    const empreinte = crypto.createHash('sha256').update(`${route}|${msg.replace(/\d+/g, 'N')}`).digest('hex').slice(0, 24);
    const incident = await this.incidents.findOneAndUpdate(
      { _id: empreinte },
      {
        $inc: { nombre: 1 },
        $set: { route, statut, message: msg, pile: nettoyer(pile, 2000) || null, derniereFois: maintenant },
        $setOnInsert: { premiereFois: maintenant },
      },
      { upsert: true, returnDocument: 'after' }
    );
    // Un email par heure pour la même erreur (réservé une seule fois, même avec plusieurs serveurs)
    const pris = await this.incidents.updateOne(
      { _id: empreinte, $or: [{ alerteLe: { $exists: false } }, { alerteLe: { $lt: new Date(maintenant.getTime() - UNE_HEURE) } }] },
      { $set: { alerteLe: maintenant } }
    );
    if (pris.modifiedCount !== 1) return { incident, alerte: false };

    const jour = maintenant.toISOString().slice(0, 10);
    if (emailsDuJour.jour !== jour) emailsDuJour = { jour, nombre: 0 };
    if (emailsDuJour.nombre >= MAX_EMAILS_JOUR || !emails?.sendIncident) return { incident, alerte: false };
    emailsDuJour.nombre += 1;
    try {
      await emails.sendIncident(incident);
      return { incident, alerte: true };
    } catch (e) {
      // Pas de console.error ici : il serait de nouveau capturé
      process.stderr.write(`⚠️ Alerte d'incident non envoyée : ${nettoyer(e?.message, 200)}\n`);
      return { incident, alerte: false };
    }
  },

  /** Incidents récents (plateforme). */
  async recents(limite = 50) {
    return this.incidents.find({}, { projection: { pile: 0 } }).sort({ derniereFois: -1 }).limit(limite).toArray();
  },

  _reinitialiser() { emailsDuJour = { jour: '', nombre: 0 }; },
};

module.exports = Surveillance;
