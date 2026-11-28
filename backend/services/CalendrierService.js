const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const https = require('https');
const db = require('../db');
const Tenant = require('./Tenant');

/**
 * Synchronisation des calendriers (iCal) avec Airbnb, Booking, Google Agenda…
 *
 *  - Import : le partenaire colle le lien iCal d'une autre plateforme ; les nuits qui y sont
 *    réservées deviennent indisponibles sur BABI (collection « indisponibilites »). Relu chaque
 *    heure, ou à la demande.
 *  - Export : chaque résidence a un lien secret …/api/calendrier/<jeton>.ics, à coller dans
 *    Airbnb ou Booking, qui y bloque les séjours réservés sur BABI (sans aucune donnée personnelle).
 *
 * Sécurité de l'import : https uniquement, adresses internes refusées (y compris après redirection),
 * 10 s et 2 Mo au maximum.
 *
 * Collections :
 *  calendriers_externes { _id, residenceId, entrepriseId, nom, url, creeLe, derniereSync?, erreur?, evenements?, conflits? }
 *  indisponibilites     { residenceId, source (id du calendrier), debut, fin, resume }   [debut, fin) en AAAA-MM-JJ
 */
const MAX_CALENDRIERS = 5;
const MAX_OCTETS = 2 * 1024 * 1024;
const DELAI_MS = 10000;
const MAX_EVENEMENTS = 1000;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

class ErreurCalendrier extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const plusJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/* ---------------- Lecture d'un fichier iCal ---------------- */

/** Date iCal (20261205 ou 20261205T140000Z) → AAAA-MM-JJ. */
function dateIcal(valeur) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(valeur || '').trim());
  if (!m) return null;
  const jour = `${m[1]}-${m[2]}-${m[3]}`;
  return Number.isNaN(Date.parse(jour)) ? null : jour;
}

/** Événements d'un fichier iCal : [{ debut, fin, resume, uid }] (nuits [debut, fin)). */
function lireIcal(texte) {
  // Lignes repliées (RFC 5545) : une ligne qui commence par un espace continue la précédente
  const lignes = String(texte || '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  if (!lignes.some(l => l.trim() === 'BEGIN:VCALENDAR')) throw new ErreurCalendrier('Ce lien ne renvoie pas un calendrier iCal (.ics)');
  const evenements = [];
  let courant = null;
  for (const ligne of lignes) {
    if (ligne === 'BEGIN:VEVENT') { courant = {}; continue; }
    if (ligne === 'END:VEVENT') {
      if (courant?.debut) {
        const fin = courant.fin && courant.fin > courant.debut ? courant.fin : plusJours(courant.debut, 1);
        evenements.push({ debut: courant.debut, fin, resume: (courant.resume || '').slice(0, 120), uid: (courant.uid || '').slice(0, 200) });
      }
      courant = null;
      continue;
    }
    if (!courant) continue;
    const i = ligne.indexOf(':');
    if (i < 0) continue;
    const nom = ligne.slice(0, i).split(';')[0].toUpperCase();
    const valeur = ligne.slice(i + 1);
    if (nom === 'DTSTART') courant.debut = dateIcal(valeur);
    else if (nom === 'DTEND') courant.fin = dateIcal(valeur);
    else if (nom === 'SUMMARY') courant.resume = valeur.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ');
    else if (nom === 'UID') courant.uid = valeur;
  }
  return evenements;
}

/** Fichier iCal des séjours (une ligne par séjour, nuits [arrivee, depart)). */
function ecrireIcal(nom, sejours, maintenant = new Date()) {
  const horodatage = maintenant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const echapper = (t) => String(t).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const lignes = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BABI RESIDENCE//Calendrier//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${echapper(nom)}`,
  ];
  for (const s of sejours) {
    lignes.push(
      'BEGIN:VEVENT',
      `UID:${s.uid}`,
      `DTSTAMP:${horodatage}`,
      `DTSTART;VALUE=DATE:${s.debut.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${s.fin.replace(/-/g, '')}`,
      `SUMMARY:${echapper(s.resume)}`,
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }
  lignes.push('END:VCALENDAR', '');
  return lignes.join('\r\n');
}

/* ---------------- Téléchargement sûr (pas d'adresse interne) ---------------- */

function adresseInterne(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return adresseInterne(v6.slice(7));
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9')
    || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff');
}

async function verifierUrl(brute) {
  let url;
  try { url = new URL(String(brute || '').trim()); } catch { throw new ErreurCalendrier('Lien invalide'); }
  if (url.protocol !== 'https:') throw new ErreurCalendrier('Le lien doit commencer par https://');
  if (url.username || url.password) throw new ErreurCalendrier('Lien invalide');
  const hote = url.hostname.replace(/^\[|\]$/g, '');
  const adresses = net.isIP(hote) ? [{ address: hote }] : await dns.lookup(hote, { all: true }).catch(() => []);
  if (!adresses.length) throw new ErreurCalendrier('Adresse introuvable : vérifiez le lien');
  if (adresses.some(a => adresseInterne(a.address))) throw new ErreurCalendrier('Ce lien n\'est pas autorisé');
  return url;
}

/**
 * Résolution DNS contrôlée au moment même de la connexion : une adresse interne est refusée
 * même si le nom change de réponse entre la vérification et la requête (« DNS rebinding »).
 */
function lookupSur(hote, options, rappel) {
  dns.lookup(hote, { ...options, all: true }).then((adresses) => {
    const publiques = adresses.filter(a => !adresseInterne(a.address));
    if (!adresses.length || publiques.length !== adresses.length) {
      const e = new ErreurCalendrier('Ce lien n\'est pas autorisé');
      e.code = 'EADRESSEINTERNE';
      return rappel(e);
    }
    return options?.all ? rappel(null, publiques) : rappel(null, publiques[0].address, publiques[0].family);
  }, rappel);
}

/** Une requête GET https vers une adresse publique, sans suivre les redirections. */
function requeteHttps(url) {
  return new Promise((resoudre, rejeter) => {
    const hote = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(hote) && adresseInterne(hote)) return rejeter(new ErreurCalendrier('Ce lien n\'est pas autorisé'));
    const req = https.request({
      protocol: 'https:',
      hostname: hote,
      port: url.port || 443,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      lookup: lookupSur,
      headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5', 'User-Agent': 'BABI-RESIDENCE-Calendrier/1.0' },
      timeout: DELAI_MS,
    }, (reponse) => {
      const statut = reponse.statusCode;
      if ([301, 302, 303, 307, 308].includes(statut)) {
        reponse.resume();
        return resoudre({ redirection: reponse.headers.location || null });
      }
      if (statut < 200 || statut >= 300) {
        reponse.resume();
        return rejeter(new ErreurCalendrier(`La plateforme a répondu ${statut} : vérifiez le lien`));
      }
      const morceaux = [];
      let taille = 0;
      reponse.on('data', (morceau) => {
        taille += morceau.length;
        if (taille > MAX_OCTETS) { reponse.destroy(); rejeter(new ErreurCalendrier('Calendrier trop volumineux')); return; }
        morceaux.push(morceau);
      });
      reponse.on('end', () => resoudre({ texte: Buffer.concat(morceaux).toString('utf8') }));
      reponse.on('error', rejeter);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Délai dépassé'), { name: 'TimeoutError' })));
    req.on('error', (e) => rejeter(e instanceof ErreurCalendrier ? e : (e.code === 'EADRESSEINTERNE' ? new ErreurCalendrier('Ce lien n\'est pas autorisé') : e)));
    req.end();
  });
}

async function telechargerSur(brute) {
  let url = await verifierUrl(brute);
  for (let sauts = 0; sauts <= 3; sauts += 1) {
    const { redirection, texte } = await requeteHttps(url);
    if (texte !== undefined) return texte;
    if (!redirection) break;
    url = await verifierUrl(new URL(redirection, url).toString());
  }
  throw new ErreurCalendrier('Trop de redirections');
}

/* ---------------- Service ---------------- */

const vue = (c) => ({
  id: c._id, nom: c.nom, url: c.url, derniereSync: c.derniereSync || null, erreur: c.erreur || null,
  evenements: c.evenements ?? null, conflits: c.conflits || [],
});

const CalendrierService = {
  ErreurCalendrier,
  MAX_CALENDRIERS,
  lireIcal,
  ecrireIcal,
  adresseInterne,
  verifierUrl,
  telecharger: telechargerSur, // remplaçable dans les tests
  _requete: requeteHttps, // requête seule, sans la vérification préalable (tests)

  get calendriers() { return db.collection('calendriers_externes'); },
  get indisponibilites() { return db.collection('indisponibilites'); },

  /** Résidence de l'entreprise connectée (back-office). */
  async residencePartenaire(id) {
    const r = await db.collection('residences').findOne({ id: Number(id), ...Tenant.filtre() }, { projection: { _id: 0, id: 1, nom: 1, entrepriseId: 1 } });
    if (!r) throw new ErreurCalendrier('Résidence introuvable', 404);
    return r;
  },

  /**
   * Jeton du lien d'export (créé au premier besoin ; `nouveau` : l'ancien lien cesse de fonctionner).
   * Rangé à part (collection calendrier_exports) : la fiche de la résidence est réécrite à chaque modification.
   */
  async jeton(residence, { nouveau = false } = {}) {
    const exports = db.collection('calendrier_exports');
    const actuel = await exports.findOne({ residenceId: residence.id });
    if (actuel && !nouveau) return actuel.jeton;
    const jeton = crypto.randomBytes(24).toString('base64url');
    await exports.updateOne({ residenceId: residence.id }, { $set: { jeton, creeLe: new Date() } }, { upsert: true });
    return jeton;
  },

  /** Calendriers d'une résidence et nuits bloquées à venir. */
  async etat(residence) {
    const [liste, bloquees] = await Promise.all([
      this.calendriers.find({ residenceId: residence.id }).sort({ creeLe: 1 }).toArray(),
      this.indisponibilites.find({ residenceId: residence.id, fin: { $gt: aujourdhui() } }, { projection: { _id: 0, source: 1, debut: 1, fin: 1 } }).sort({ debut: 1 }).limit(200).toArray(),
    ]);
    return { calendriers: liste.map(vue), indisponibilites: bloquees, jeton: await this.jeton(residence) };
  },

  async ajouter(residence, { nom, url } = {}) {
    const libelle = String(nom || '').trim().slice(0, 40) || 'Autre plateforme';
    const lien = String(url || '').trim().slice(0, 1000);
    await this.verifierUrl(lien);
    if (await this.calendriers.countDocuments({ residenceId: residence.id }) >= MAX_CALENDRIERS) {
      throw new ErreurCalendrier(`${MAX_CALENDRIERS} calendriers au maximum par résidence`);
    }
    if (await this.calendriers.findOne({ residenceId: residence.id, url: lien })) throw new ErreurCalendrier('Ce calendrier est déjà ajouté', 409);
    const doc = { _id: crypto.randomUUID(), residenceId: residence.id, entrepriseId: residence.entrepriseId, nom: libelle, url: lien, creeLe: new Date() };
    await this.calendriers.insertOne(doc);
    return this.synchroniser(doc);
  },

  async supprimer(residence, id) {
    const r = await this.calendriers.deleteOne({ _id: String(id), residenceId: residence.id });
    if (!r.deletedCount) throw new ErreurCalendrier('Calendrier introuvable', 404);
    await this.indisponibilites.deleteMany({ source: String(id) });
  },

  async trouver(residence, id) {
    const c = await this.calendriers.findOne({ _id: String(id), residenceId: residence.id });
    if (!c) throw new ErreurCalendrier('Calendrier introuvable', 404);
    return c;
  },

  /**
   * Relit un calendrier et remplace ses nuits bloquées. Une erreur est notée (le dernier état
   * connu reste appliqué). Conflits : séjours BABI qui chevauchent une nuit réservée ailleurs.
   */
  async synchroniser(calendrier) {
    const maintenant = new Date();
    try {
      const evenements = lireIcal(await this.telecharger(calendrier.url))
        .filter(e => JOUR.test(e.debut) && JOUR.test(e.fin) && e.fin > aujourdhui())
        .slice(0, MAX_EVENEMENTS);
      await this.indisponibilites.deleteMany({ source: calendrier._id });
      if (evenements.length) {
        await this.indisponibilites.insertMany(evenements.map(e => ({ residenceId: calendrier.residenceId, source: calendrier._id, debut: e.debut, fin: e.fin, resume: e.resume })));
      }
      const conflits = [];
      for (const e of evenements) {
        const r = await db.collection('reservations').findOne(
          { residenceId: calendrier.residenceId, statut: { $ne: 'annulee' }, 'dates.arrivee': { $lt: e.fin }, 'dates.depart': { $gt: e.debut } },
          { projection: { _id: 0, id: 1, dates: 1 } }
        );
        if (r && !conflits.some(c => c.reservationId === r.id)) conflits.push({ reservationId: r.id, arrivee: r.dates.arrivee, depart: r.dates.depart });
      }
      await this.calendriers.updateOne({ _id: calendrier._id }, { $set: { derniereSync: maintenant, evenements: evenements.length, conflits: conflits.slice(0, 20) }, $unset: { erreur: '' } });
    } catch (e) {
      const message = e instanceof ErreurCalendrier ? e.message : (e.name === 'TimeoutError' ? 'La plateforme ne répond pas' : 'Lecture impossible : vérifiez le lien');
      await this.calendriers.updateOne({ _id: calendrier._id }, { $set: { derniereSync: maintenant, erreur: message } });
    }
    return vue(await this.calendriers.findOne({ _id: calendrier._id }));
  },

  /** Tous les calendriers (tâche horaire). */
  async synchroniserTout() {
    const liste = await this.calendriers.find({}).toArray();
    for (const c of liste) await this.synchroniser(c);
    return liste.length;
  },

  /** Nuits bloquées par un autre calendrier sur la période ? */
  async bloquee(residenceId, arrivee, depart) {
    return Boolean(await this.indisponibilites.findOne({ residenceId: Number(residenceId), debut: { $lt: String(depart) }, fin: { $gt: String(arrivee) } }, { projection: { _id: 1 } }));
  },

  /** Résidences bloquées par un autre calendrier sur la période. */
  async residencesBloquees(arrivee, depart) {
    return (await this.indisponibilites.distinct('residenceId', { debut: { $lt: String(depart) }, fin: { $gt: String(arrivee) } })).map(Number);
  },

  /** Nuits bloquées par les calendriers externes (calendrier du back-office). */
  async periodesEntreprise(debut, fin) {
    const ids = (await db.collection('residences').find(Tenant.filtre(), { projection: { _id: 0, id: 1 } }).toArray()).map(r => r.id);
    const [periodes, calendriers] = await Promise.all([
      this.indisponibilites.find({ residenceId: { $in: ids }, debut: { $lt: fin }, fin: { $gt: debut } }, { projection: { _id: 0 } }).toArray(),
      this.calendriers.find({ residenceId: { $in: ids } }, { projection: { _id: 1, nom: 1 } }).toArray(),
    ]);
    const noms = new Map(calendriers.map(c => [c._id, c.nom]));
    return periodes.map(p => ({ residenceId: p.residenceId, debut: p.debut, fin: p.fin, source: noms.get(p.source) || 'Autre calendrier' }));
  },

  /** Export : séjours BABI (confirmés et demandes en attente) d'une résidence, par son jeton. */
  async exporter(jeton) {
    if (!/^[\w-]{20,64}$/.test(String(jeton))) return null;
    const lien = await db.collection('calendrier_exports').findOne({ jeton: { $eq: String(jeton) } });
    const residence = lien && await db.collection('residences').findOne({ id: lien.residenceId }, { projection: { _id: 0, id: 1, nom: 1 } });
    if (!residence) return null;
    const depuis = plusJours(aujourdhui(), -30);
    const sejours = await db.collection('reservations').find(
      { residenceId: residence.id, statut: { $in: ['confirmee', 'en_attente'] }, 'dates.depart': { $gt: depuis } },
      { projection: { _id: 0, id: 1, dates: 1, statut: 1 } }
    ).sort({ 'dates.arrivee': 1 }).limit(1000).toArray();
    return ecrireIcal(`${residence.nom} · BABI RESIDENCE`, sejours.map(s => ({
      uid: `${s.id}@babi-residence`,
      debut: s.dates.arrivee,
      fin: s.dates.depart,
      resume: s.statut === 'confirmee' ? 'Réservé (BABI RESIDENCE)' : 'Demande en cours (BABI RESIDENCE)',
    })));
  },
};

module.exports = CalendrierService;
