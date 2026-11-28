#!/usr/bin/env node
/**
 * Sauvegarde chiffrée de toute la base MongoDB (collections, photos et justificatifs GridFS compris).
 *
 *   node scripts/sauvegarde.js [--sortie <dossier>]
 *
 * Variables : MONGODB_URI, MONGODB_DB (défaut « sankofart »), SAUVEGARDE_CLE (phrase secrète, 20 caractères min.).
 * Produit <dossier>/babi-<base>-<AAAA-MM-JJTHH-MM>.sauvegarde : un document par ligne (EJSON, types MongoDB
 * conservés), compressé (gzip) puis chiffré (AES-256-GCM, clé dérivée de SAUVEGARDE_CLE par scrypt).
 *
 * Sans la phrase secrète, le fichier est illisible : la conserver dans un gestionnaire de mots de passe,
 * hors de GitHub et de Render. Restauration : scripts/restaurer.js.
 *
 * Format : « BABISAV1 » | sel (16 o) | iv (12 o) | données chiffrées | étiquette GCM (16 o)
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');
const { EJSON } = require('mongodb').BSON;

const ENTETE = Buffer.from('BABISAV1');
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function cleDepuis(phrase, sel) {
  if (!phrase || phrase.length < 20) throw new Error('SAUVEGARDE_CLE manquante ou trop courte (20 caractères minimum)');
  return crypto.scryptSync(phrase, sel, 32, SCRYPT);
}

function chiffrer(donnees, phrase) {
  const sel = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const chiffreur = crypto.createCipheriv('aes-256-gcm', cleDepuis(phrase, sel), iv);
  const corps = Buffer.concat([chiffreur.update(donnees), chiffreur.final()]);
  return Buffer.concat([ENTETE, sel, iv, corps, chiffreur.getAuthTag()]);
}

function dechiffrer(fichier, phrase) {
  if (!fichier.subarray(0, 8).equals(ENTETE)) throw new Error('Ce fichier n\'est pas une sauvegarde BABI RESIDENCE');
  const sel = fichier.subarray(8, 24);
  const iv = fichier.subarray(24, 36);
  const etiquette = fichier.subarray(fichier.length - 16);
  const dechiffreur = crypto.createDecipheriv('aes-256-gcm', cleDepuis(phrase, sel), iv);
  dechiffreur.setAuthTag(etiquette);
  try {
    return Buffer.concat([dechiffreur.update(fichier.subarray(36, fichier.length - 16)), dechiffreur.final()]);
  } catch {
    throw new Error('Phrase secrète incorrecte ou fichier abîmé');
  }
}

/** Toutes les collections de la base, en lignes EJSON : { c: collection, d: document }. */
async function exporter(base) {
  const collections = (await base.listCollections({ type: 'collection' }, { nameOnly: true }).toArray())
    .map(c => c.name).filter(n => !n.startsWith('system.')).sort();
  const lignes = [];
  const compte = {};
  for (const nom of collections) {
    compte[nom] = 0;
    for await (const doc of base.collection(nom).find({})) {
      lignes.push(EJSON.stringify({ c: nom, d: doc }, { relaxed: false }));
      compte[nom] += 1;
    }
  }
  return { texte: lignes.join('\n'), compte };
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--sortie');
  const dossier = path.resolve(i >= 0 ? args[i + 1] : 'sauvegardes');
  const nomBase = process.env.MONGODB_DB || 'sankofart';
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI manquant');
  cleDepuis(process.env.SAUVEGARDE_CLE, Buffer.alloc(16)); // vérifie la phrase avant de lire la base

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  try {
    const debut = Date.now();
    const { texte, compte } = await exporter(client.db(nomBase));
    const fichier = chiffrer(zlib.gzipSync(Buffer.from(texte, 'utf8'), { level: 9 }), process.env.SAUVEGARDE_CLE);
    fs.mkdirSync(dossier, { recursive: true });
    const horodatage = new Date().toISOString().slice(0, 16).replace(':', '-');
    const sortie = path.join(dossier, `babi-${nomBase}-${horodatage}.sauvegarde`);
    fs.writeFileSync(sortie, fichier, { mode: 0o600 });
    const total = Object.values(compte).reduce((a, b) => a + b, 0);
    console.log(`✅ Sauvegarde : ${total} documents, ${Object.keys(compte).length} collections, ${(fichier.length / 1024 / 1024).toFixed(1)} Mo, ${((Date.now() - debut) / 1000).toFixed(0)} s`);
    for (const [nom, n] of Object.entries(compte)) console.log(`   ${nom.padEnd(32)} ${n}`);
    console.log(`📦 ${sortie}`);
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(`❌ ${e.message}`); process.exit(1); });
}

module.exports = { chiffrer, dechiffrer, exporter, ENTETE };
