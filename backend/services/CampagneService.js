const db = require('../db');

/**
 * Suivi des campagnes publicitaires (liens UTM).
 *
 * Le site lit les paramètres du lien d'arrivée (utm_source, utm_medium, utm_campaign…, ou
 * gclid / fbclid), les garde 30 jours dans le navigateur et les joint à la réservation ou à
 * l'inscription d'un partenaire. Les visites sont comptées par jour et par source, sans IP ni
 * identifiant du visiteur : aucune donnée personnelle.
 */

const CHAMPS = ['source', 'support', 'campagne', 'contenu', 'terme', 'referent', 'page'];
const LONGUEUR = { page: 120, referent: 80 };

// Texte court, sans caractères de contrôle ni balises
const nettoyerTexte = (valeur, max = 60) => [...String(valeur ?? '')]
  .filter(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && !'<>"\'`\\'.includes(c))
  .join('')
  .trim()
  .slice(0, max);

/** Ne garde que les champs connus, raccourcis ; null si rien d'utile. */
function nettoyer(brut) {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null;
  const source = {};
  for (const champ of CHAMPS) {
    const v = nettoyerTexte(brut[champ], LONGUEUR[champ] || 60);
    if (v) source[champ] = champ === 'page' ? v : v.toLowerCase();
  }
  if (!source.source) return null;
  const le = new Date(brut.le);
  source.le = Number.isNaN(le.getTime()) || le > new Date() ? new Date() : le;
  return source;
}

const jour = (d = new Date()) => d.toISOString().slice(0, 10);

class CampagneService {
  get visites() {
    return db.collection('campagnes_visites');
  }

  /** Une visite (une par session de navigation) : compteur du jour pour cette source. */
  async enregistrerVisite(brut) {
    const s = nettoyer(brut);
    if (!s) return false;
    await this.visites.updateOne(
      { jour: jour(), source: s.source, support: s.support || '', campagne: s.campagne || '' },
      { $inc: { visites: 1 } },
      { upsert: true },
    );
    return true;
  }

  /**
   * Tableau par source / support / campagne sur une période : visites, réservations
   * (dont confirmées et montant), partenaires inscrits.
   */
  async statistiques({ jours = 30 } = {}) {
    const n = Math.min(Math.max(Number(jours) || 30, 1), 366);
    const debut = new Date(Date.now() - n * 24 * 3600 * 1000);
    const cle = { source: { $ifNull: ['$source.source', 'direct'] }, support: { $ifNull: ['$source.support', ''] }, campagne: { $ifNull: ['$source.campagne', ''] } };

    const [visites, reservations, partenaires] = await Promise.all([
      this.visites.aggregate([
        { $match: { jour: { $gte: jour(debut) } } },
        { $group: { _id: { source: '$source', support: '$support', campagne: '$campagne' }, visites: { $sum: '$visites' } } },
      ]).toArray(),
      db.collection('reservations').aggregate([
        { $match: { dateCreation: { $gte: debut } } },
        { $group: {
          _id: cle,
          reservations: { $sum: 1 },
          confirmees: { $sum: { $cond: [{ $eq: ['$statut', 'confirmee'] }, 1, 0] } },
          montant: { $sum: { $cond: [{ $eq: ['$statut', 'confirmee'] }, { $ifNull: ['$prixTotal', 0] }, 0] } },
        } },
      ]).toArray(),
      db.collection('entreprises').aggregate([
        { $match: { creeLe: { $gte: debut }, interne: { $ne: true } } },
        { $group: { _id: cle, partenaires: { $sum: 1 } } },
      ]).toArray(),
    ]);

    const lignes = new Map();
    const ligne = (id) => {
      const k = `${id.source}|${id.support}|${id.campagne}`;
      if (!lignes.has(k)) lignes.set(k, { source: id.source, support: id.support, campagne: id.campagne, visites: 0, reservations: 0, confirmees: 0, montant: 0, partenaires: 0 });
      return lignes.get(k);
    };
    for (const v of visites) ligne(v._id).visites += v.visites;
    for (const r of reservations) Object.assign(ligne(r._id), { reservations: r.reservations, confirmees: r.confirmees, montant: r.montant });
    for (const p of partenaires) ligne(p._id).partenaires = p.partenaires;

    const liste = [...lignes.values()].sort((a, b) => b.reservations - a.reservations || b.visites - a.visites);
    const total = liste.reduce((t, l) => {
      for (const c of ['visites', 'reservations', 'confirmees', 'montant', 'partenaires']) t[c] += l[c];
      return t;
    }, { visites: 0, reservations: 0, confirmees: 0, montant: 0, partenaires: 0 });
    return { jours: n, lignes: liste, total };
  }
}

module.exports = new CampagneService();
module.exports.nettoyer = nettoyer;
