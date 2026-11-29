const crypto = require('crypto');
const db = require('../db');

/**
 * Positions des résidences pour la carte du site public.
 *
 *  - Résidence dont la position GPS a été vérifiée : position décalée de 150 à 300 m (stable),
 *    l'adresse exacte d'un logement n'est jamais publiée.
 *  - Sinon : centre de son quartier, trouvé une fois avec OpenStreetMap (Nominatim) et gardé en
 *    base (collection « geocodage »), puis légèrement réparti pour que les résidences d'un même
 *    quartier ne se superposent pas.
 *
 * Nominatim : au plus une requête par seconde, résultats mis en cache (échecs : nouvel essai après 1 jour).
 */
const UN_JOUR = 86400000;
const MAX_GEOCODAGES_PAR_APPEL = 5;
let derniereRequete = 0;

const cle = (quartier, ville) => `${String(quartier || '').trim().toLowerCase()}|${String(ville || '').trim().toLowerCase()}`;

/** Décalage stable (même résidence = même décalage) de `min` à `max` mètres. */
function decaler(lat, lng, graine, min, max) {
  const h = crypto.createHash('sha256').update(String(graine)).digest();
  const angle = (h.readUInt16BE(0) / 65535) * 2 * Math.PI;
  const distance = min + (h.readUInt16BE(2) / 65535) * (max - min);
  const dLat = (distance * Math.cos(angle)) / 111320;
  const dLng = (distance * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return { lat: Number((lat + dLat).toFixed(5)), lng: Number((lng + dLng).toFixed(5)) };
}

async function nominatim(quartier, ville) {
  const attente = derniereRequete + 1100 - Date.now();
  if (attente > 0) await new Promise(r => setTimeout(r, attente));
  derniereRequete = Date.now();
  const site = (process.env.FRONTEND_URL || '').split(',')[0].trim();
  const q = new URLSearchParams({ q: `${quartier}, ${ville}, Côte d'Ivoire`, format: 'jsonv2', limit: '1', countrycodes: 'ci' });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, {
    headers: { 'User-Agent': `BABI-RESIDENCE/1.0${site ? ` (+${site})` : ''}`, 'Accept-Language': 'fr' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Nominatim ${r.status}`);
  const [premier] = await r.json();
  return premier ? { lat: Number(premier.lat), lng: Number(premier.lon) } : null;
}

const CarteService = {
  geocoder: nominatim, // remplaçable dans les tests
  decaler,

  get cache() { return db.collection('geocodage'); },

  /** Centre d'un quartier (cache, sinon Nominatim). null si inconnu pour l'instant. */
  async centreQuartier(quartier, ville, budget) {
    const _id = cle(quartier, ville);
    const memo = await this.cache.findOne({ _id });
    if (memo?.lat != null) return { lat: memo.lat, lng: memo.lng };
    if (memo && Date.now() - new Date(memo.essaiLe).getTime() < UN_JOUR) return null;
    if (budget.restant <= 0) return null;
    budget.restant -= 1;
    try {
      const p = await this.geocoder(quartier, ville);
      await this.cache.updateOne({ _id }, { $set: { quartier, ville, lat: p?.lat ?? null, lng: p?.lng ?? null, essaiLe: new Date() } }, { upsert: true });
      return p;
    } catch (e) {
      await this.cache.updateOne({ _id }, { $set: { quartier, ville, lat: null, lng: null, essaiLe: new Date(), erreur: String(e.message).slice(0, 100) } }, { upsert: true });
      return null;
    }
  },

  /** Positions publiques des résidences visibles : [{ id, lat, lng, precision: 'approx' | 'quartier' }]. */
  async positions() {
    const residences = await require('./ResidenceService').getAllResidences();
    const ids = residences.map(r => Number(r.id));
    const dossiers = await db.collection('verifications').find({ _id: { $in: ids }, gps: { $ne: null } }, { projection: { gps: 1 } }).toArray();
    const gps = new Map(dossiers.filter(d => Number.isFinite(d.gps?.lat) && Number.isFinite(d.gps?.lng)).map(d => [d._id, d.gps]));
    const budget = { restant: MAX_GEOCODAGES_PAR_APPEL };
    const resultat = [];
    for (const r of residences) {
      const exact = gps.get(Number(r.id));
      if (exact) {
        resultat.push({ id: r.id, ...decaler(exact.lat, exact.lng, `babi:${r.id}`, 150, 300), precision: 'approx' });
        continue;
      }
      if (!r.quartier || !r.ville) continue;
      const centre = await this.centreQuartier(r.quartier, r.ville, budget);
      if (centre) resultat.push({ id: r.id, ...decaler(centre.lat, centre.lng, `quartier:${r.id}`, 80, 450), precision: 'quartier' });
    }
    return resultat;
  },
};

module.exports = CarteService;
