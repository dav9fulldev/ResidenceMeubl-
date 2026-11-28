#!/usr/bin/env node
/**
 * Restaure une sauvegarde chiffrée (scripts/sauvegarde.js).
 *
 *   node scripts/restaurer.js <fichier.sauvegarde> --base <nom>                  # lecture seule : contenu du fichier
 *   node scripts/restaurer.js <fichier.sauvegarde> --base <nom> --appliquer      # dans une base vide
 *   node scripts/restaurer.js <fichier.sauvegarde> --base <nom> --appliquer --ecraser
 *
 * Variables : MONGODB_URI (serveur cible), SAUVEGARDE_CLE (phrase secrète utilisée pour la sauvegarde).
 *
 * Conseil : restaurer d'abord dans une base à part (ex. --base sankofart_restauration), vérifier,
 * puis seulement ensuite pointer MONGODB_DB dessus ou restaurer dans la base de production.
 * --ecraser vide chaque collection présente dans la sauvegarde avant de la remplir : sans cette
 * option, la restauration refuse d'écrire dans une collection qui contient déjà des documents.
 * Les index sont recréés au démarrage du serveur.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const zlib = require('zlib');
const { MongoClient } = require('mongodb');
const { EJSON } = require('mongodb').BSON;
const { dechiffrer } = require('./sauvegarde');

function lire(fichier, phrase) {
  const texte = zlib.gunzipSync(dechiffrer(fs.readFileSync(fichier), phrase)).toString('utf8');
  const parCollection = new Map();
  for (const ligne of texte.split('\n')) {
    if (!ligne) continue;
    const { c, d } = EJSON.parse(ligne, { relaxed: false });
    if (!parCollection.has(c)) parCollection.set(c, []);
    parCollection.get(c).push(d);
  }
  return parCollection;
}

async function main() {
  const args = process.argv.slice(2);
  const fichier = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--base');
  const iBase = args.indexOf('--base');
  const nomBase = iBase >= 0 ? args[iBase + 1] : null;
  const appliquer = args.includes('--appliquer');
  const ecraser = args.includes('--ecraser');
  if (!fichier || !nomBase) throw new Error('Usage : node scripts/restaurer.js <fichier.sauvegarde> --base <nom> [--appliquer] [--ecraser]');

  const contenu = lire(fichier, process.env.SAUVEGARDE_CLE);
  console.log(`📦 ${fichier} : ${[...contenu.values()].reduce((t, l) => t + l.length, 0)} documents`);
  for (const [nom, docs] of contenu) console.log(`   ${nom.padEnd(32)} ${docs.length}`);
  if (!appliquer) {
    console.log('\nLecture seule. Ajoutez --appliquer pour écrire dans la base « %s ».', nomBase);
    return;
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI manquant');

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  try {
    const base = client.db(nomBase);
    const occupees = [];
    for (const nom of contenu.keys()) {
      if (await base.collection(nom).estimatedDocumentCount() > 0) occupees.push(nom);
    }
    if (occupees.length && !ecraser) {
      throw new Error(`La base « ${nomBase} » contient déjà des données (${occupees.join(', ')}). Choisissez une base vide, ou ajoutez --ecraser.`);
    }
    for (const [nom, docs] of contenu) {
      const col = base.collection(nom);
      if (ecraser) await col.deleteMany({});
      for (let i = 0; i < docs.length; i += 500) await col.insertMany(docs.slice(i, i + 500), { ordered: false });
      console.log(`✅ ${nom} : ${docs.length}`);
    }
    console.log(`\nRestauration terminée dans « ${nomBase} ». Les index seront recréés au prochain démarrage du serveur.`);
  } finally {
    await client.close();
  }
}

main().catch((e) => { console.error(`❌ ${e.message}`); process.exit(1); });
