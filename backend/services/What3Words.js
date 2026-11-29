/**
 * what3words : adresses de trois mots (carrés de 3 m × 3 m), pour localiser précisément une résidence
 * lors de sa vérification (le partenaire saisit ///mot.mot.mot, la position GPS en est déduite).
 *
 * Variable : W3W_API_KEY (clé créée sur developer.what3words.com). Sans clé, la fonction est désactivée
 * (le partenaire saisit alors ses coordonnées GPS comme avant).
 * API : https://api.what3words.com/v3 (convert-to-coordinates, convert-to-3wa), 8 s au maximum.
 */
const BASE = 'https://api.what3words.com/v3';
// Trois mots séparés par des points (lettres de toutes langues), avec ou sans « /// » devant
const MOTS = /^(?:\/{3})?(\p{L}+)\.(\p{L}+)\.(\p{L}+)$/u;

class ErreurW3W extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const cle = () => (process.env.W3W_API_KEY || '').trim();

async function requete(chemin, params) {
  const url = `${BASE}/${chemin}?${new URLSearchParams({ ...params, key: cle() })}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
  let corps = null;
  try { corps = await r.json(); } catch { /* réponse vide */ }
  return { statut: r.status, corps };
}

const What3Words = {
  ErreurW3W,
  requete, // remplaçable dans les tests

  configure: () => Boolean(cle()),

  /** « ///Table.Lampe.Soleil » → « table.lampe.soleil » ; null si ce ne sont pas trois mots. */
  normaliser(saisie) {
    const m = MOTS.exec(String(saisie ?? '').trim().replace(/\s+/g, '').replace(/[。｡]/g, '.'));
    return m ? `${m[1]}.${m[2]}.${m[3]}`.toLowerCase() : null;
  },

  lien: (mots) => `https://what3words.com/${encodeURIComponent(mots).replace(/%2E/gi, '.')}`,

  /** Trois mots → { lat, lng, mots, pays, lieuProche }. */
  async versCoordonnees(saisie) {
    if (!this.configure()) throw new ErreurW3W('what3words n\'est pas configuré sur le serveur', 503);
    const mots = this.normaliser(saisie);
    if (!mots) throw new ErreurW3W('Saisissez trois mots séparés par des points, par exemple ///table.lampe.soleil');
    let r;
    try {
      r = await this.requete('convert-to-coordinates', { words: mots });
    } catch {
      throw new ErreurW3W('what3words ne répond pas : réessayez dans un instant', 503);
    }
    const erreur = r.corps?.error;
    if (erreur || r.statut !== 200 || !r.corps?.coordinates) {
      if (erreur?.code === 'BadWords' || r.statut === 400) throw new ErreurW3W('Ces trois mots ne correspondent à aucun emplacement what3words : vérifiez l\'orthographe');
      throw new ErreurW3W('Service what3words indisponible pour le moment', 503);
    }
    return {
      lat: Number(r.corps.coordinates.lat),
      lng: Number(r.corps.coordinates.lng),
      mots: r.corps.words || mots,
      pays: r.corps.country || null,
      lieuProche: r.corps.nearestPlace || null,
    };
  },

  /** Coordonnées → trois mots en français (null si indisponible : jamais bloquant). */
  async versMots(lat, lng) {
    if (!this.configure()) return null;
    try {
      const r = await this.requete('convert-to-3wa', { coordinates: `${lat},${lng}`, language: 'fr' });
      return r.statut === 200 && r.corps?.words ? { mots: r.corps.words, pays: r.corps.country || null, lieuProche: r.corps.nearestPlace || null } : null;
    } catch {
      return null;
    }
  },
};

module.exports = What3Words;
