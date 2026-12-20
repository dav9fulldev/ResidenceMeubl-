const { MongoClient, GridFSBucket } = require('mongodb');

/**
 * Connexion MongoDB (Atlas en production).
 * Variables : MONGODB_URI (obligatoire), MONGODB_DB (optionnel, défaut « sankofart »).
 */
let client = null;
let db = null;

async function connect(uri = process.env.MONGODB_URI, dbName = process.env.MONGODB_DB || 'sankofart') {
  if (!uri) {
    throw new Error('MONGODB_URI manquant : ajoutez l\'URL de connexion MongoDB dans backend/.env');
  }

  client = new MongoClient(uri);
  await client.connect();
  db = client.db(dbName);

  await Promise.all([
    db.collection('residences').createIndex({ id: 1 }, { unique: true }),
    db.collection('reservations').createIndex({ id: 1 }, { unique: true }),
    db.collection('reservations').createIndex({ residenceId: 1, statut: 1 }),
    db.collection('reservations').createIndex({ entrepriseId: 1, dateCreation: -1 }),
    db.collection('residence_embeddings').createIndex({ residenceId: 1 }, { unique: true }),
    db.collection('utilisateurs').createIndex({ email: 1 }, { unique: true }),
    db.collection('clients').createIndex({ email: 1 }, { unique: true }),
    db.collection('avis').createIndex({ reservationId: 1 }, { unique: true }),
    db.collection('statistiques_residences').createIndex({ residenceId: 1, jour: 1 }),
    db.collection('avis').createIndex({ residenceId: 1, creeLe: -1 }),
    db.collection('avis').createIndex({ entrepriseId: 1, creeLe: -1 }),
    db.collection('incidents').createIndex({ derniereFois: -1 }),
    db.collection('messages').createIndex({ reservationId: 1, creeLe: 1 }),
    db.collection('indisponibilites').createIndex({ residenceId: 1, debut: 1, fin: 1 }),
    db.collection('indisponibilites').createIndex({ source: 1 }),
    db.collection('calendriers_externes').createIndex({ residenceId: 1 }),
    db.collection('abonnements_push').createIndex({ entrepriseId: 1 }),
    db.collection('codes_promo').createIndex({ entrepriseId: 1, code: 1 }, { unique: true }),
    db.collection('abonnements_push').createIndex({ utilisateurId: 1 }),
    db.collection('calendrier_exports').createIndex({ jeton: 1 }, { unique: true }),
    db.collection('calendrier_exports').createIndex({ residenceId: 1 }, { unique: true }),
    db.collection('conversations').createIndex({ entrepriseId: 1, 'dernier.le': -1 }),
    db.collection('reservations').createIndex({ 'client.email': 1 }),
    db.collection('utilisateurs').createIndex({ entrepriseId: 1 }),
    db.collection('verifications').createIndex({ statut: 1, soumiseLe: 1 }),
    db.collection('signalements').createIndex({ traite: 1, creeLe: -1 }),
    db.collection('alertes_disponibilite').createIndex({ residenceId: 1, email: 1, arrivee: 1, depart: 1 }, { unique: true }),
    db.collection('alertes_disponibilite').createIndex({ email: 1, arrivee: 1 }),
    db.collection('campagnes_visites').createIndex({ jour: 1, source: 1, support: 1, campagne: 1 }, { unique: true }),
  ]);

  await seedResidences();
  // Multi-entreprises : entreprise principale et rattachement des données existantes
  await require('./services/EntrepriseService').initialiser();
  await require('./services/VerificationService').initialiser();
  // Module financier : index, règle de commission initiale, reprise des paiements déjà encaissés
  await require('./services/finance').initialiser();
  // Une référence de résidence est unique au sein de chaque entreprise (plus sur toute la plateforme)
  const residences = db.collection('residences');
  if (await residences.indexExists('reference_1').catch(() => false)) await residences.dropIndex('reference_1');
  await residences.createIndex({ entrepriseId: 1, reference: 1 }, { unique: true });
  return db;
}

// Au premier démarrage, insérer le catalogue initial si la collection est vide
// Catalogue d'exemple : uniquement pour les tests automatisés. En vrai, les résidences
// (et leurs photos) viennent toutes de la base, ajoutées par les partenaires.
async function seedResidences() {
  if (process.env.NODE_ENV !== 'test') return;
  const catalogueInitial = require('./tests/fixtures/residences');
  const residences = db.collection('residences');
  if (await residences.estimatedDocumentCount() > 0) return;

  await residences.insertMany(catalogueInitial.map(r => structuredClone(r)));
  const maxId = Math.max(0, ...catalogueInitial.map(r => r.id));
  await db.collection('counters').updateOne(
    { _id: 'residences' },
    { $max: { seq: maxId } },
    { upsert: true }
  );
  console.log(`🌱 Catalogue de test inséré (${catalogueInitial.length} résidences)`);
}

// Prochain identifiant numérique (atomique)
async function nextId(name) {
  const result = await db.collection('counters').findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return result.seq;
}

function collection(name) {
  if (!db) throw new Error('Base de données non connectée');
  return db.collection(name);
}

/**
 * Exécute fn(session) dans une transaction multi-documents (tout ou rien).
 * Exige un replica set : c'est le cas de MongoDB Atlas (et des tests, MongoMemoryReplSet).
 */
async function transaction(fn) {
  if (!client) throw new Error('Base de données non connectée');
  const session = client.startSession();
  try {
    let resultat;
    await session.withTransaction(async () => { resultat = await fn(session); });
    return resultat;
  } finally {
    await session.endSession();
  }
}

// Stockage de fichiers dans MongoDB (GridFS) : « photos » (publiques), « justificatifs » (privés)
function bucket(name) {
  if (!db) throw new Error('Base de données non connectée');
  return new GridFSBucket(db, { bucketName: name });
}

/** Vérifie que la base répond (route /health). */
async function ping() {
  if (!db) throw new Error('Base de données non connectée');
  await db.command({ ping: 1 }, { timeoutMS: 3000 });
}

/** Base courante (sauvegarde : liste des collections). */
function base() {
  if (!db) throw new Error('Base de données non connectée');
  return db;
}

async function close() {
  if (client) await client.close();
  client = null;
  db = null;
}

module.exports = { connect, close, collection, bucket, nextId, transaction, ping, base };
