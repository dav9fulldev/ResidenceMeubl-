/**
 * Tarifs d'une résidence : prix de base par nuit, saisons (prix différent sur une période,
 * éventuellement chaque année) et réductions pour les longs séjours.
 *
 * tarifs = {
 *   reductionSemaine: 0-90 (% à partir de 7 nuits),
 *   reductionMois: 0-90 (% à partir de 28 nuits ; remplace celle de la semaine),
 *   saisons: [{ nom, debut: 'AAAA-MM-JJ', fin: 'AAAA-MM-JJ' (dernière nuit comprise), prix, annuel }]
 * }
 *
 * Une nuit « du D au lendemain » prend le prix de la saison qui contient D (sinon le prix de base).
 * Saison annuelle : seuls le jour et le mois comptent (ex. fêtes du 20/12 au 05/01, chaque année).
 * Le devis est la seule source du prix : la page de réservation le demande à l'API.
 */
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const JOUR_MS = 86400000;
const MAX_SAISONS = 12;
const NUITS_SEMAINE = 7;
const NUITS_MOIS = 28;

const TARIFS_VIDES = { reductionSemaine: 0, reductionMois: 0, saisons: [] };

const dateValide = (d) => JOUR.test(String(d)) && !Number.isNaN(Date.parse(d));
const pourcent = (v) => {
  const n = Number(v ?? 0);
  return Number.isInteger(n) && n >= 0 && n <= 90 ? n : null;
};

/** Vérifie et nettoie les tarifs saisis. Retourne { tarifs, erreurs }. */
function normaliser(t) {
  if (t === undefined || t === null) return { tarifs: { ...TARIFS_VIDES }, erreurs: [] };
  const erreurs = [];
  const reductionSemaine = pourcent(t.reductionSemaine);
  const reductionMois = pourcent(t.reductionMois);
  if (reductionSemaine === null) erreurs.push('Réduction à la semaine : un pourcentage entier entre 0 et 90');
  if (reductionMois === null) erreurs.push('Réduction au mois : un pourcentage entier entre 0 et 90');
  const brutes = Array.isArray(t.saisons) ? t.saisons : [];
  if (brutes.length > MAX_SAISONS) erreurs.push(`${MAX_SAISONS} saisons au maximum`);
  const saisons = brutes.slice(0, MAX_SAISONS).map((s, i) => {
    const nom = String(s?.nom ?? '').trim().slice(0, 40) || `Saison ${i + 1}`;
    const prix = Number(s?.prix);
    const annuel = Boolean(s?.annuel);
    if (!dateValide(s?.debut) || !dateValide(s?.fin)) erreurs.push(`${nom} : dates invalides`);
    else if (!annuel && s.fin < s.debut) erreurs.push(`${nom} : la fin doit suivre le début`);
    if (!Number.isFinite(prix) || prix <= 0 || prix > 100000000) erreurs.push(`${nom} : prix par nuit invalide`);
    return { nom, debut: String(s?.debut), fin: String(s?.fin), prix: Math.round(prix), annuel };
  });
  return { tarifs: { reductionSemaine: reductionSemaine ?? 0, reductionMois: reductionMois ?? 0, saisons }, erreurs };
}

/** La nuit du jour `j` (AAAA-MM-JJ) tombe-t-elle dans la saison ? */
function dansSaison(s, j) {
  if (!s.annuel) return j >= s.debut && j <= s.fin;
  const md = j.slice(5);
  const [a, b] = [s.debut.slice(5), s.fin.slice(5)];
  return a <= b ? md >= a && md <= b : md >= a || md <= b; // période à cheval sur deux années
}

/**
 * Prix d'un séjour [arrivee, depart).
 * { nuits, lignes: [{ libelle, prix, nuits, montant }], sousTotal, reduction: { libelle, pourcentage, montant } | null, total }
 */
function devis(residence, arrivee, depart) {
  if (!dateValide(arrivee) || !dateValide(depart) || depart <= arrivee) return null;
  const base = Number(residence.prix) || 0;
  const t = residence.tarifs || TARIFS_VIDES;
  const saisons = t.saisons || [];
  const lignes = new Map(); // libellé + prix → nombre de nuits
  let nuits = 0;
  for (let ms = Date.parse(`${arrivee}T00:00:00Z`); ms < Date.parse(`${depart}T00:00:00Z`); ms += JOUR_MS) {
    const j = new Date(ms).toISOString().slice(0, 10);
    const saison = saisons.find(s => dansSaison(s, j));
    const prix = saison ? saison.prix : base;
    const libelle = saison ? saison.nom : 'Tarif normal';
    const cle = `${libelle}|${prix}`;
    lignes.set(cle, { libelle, prix, nuits: (lignes.get(cle)?.nuits || 0) + 1 });
    nuits += 1;
    if (nuits > 366) return null;
  }
  const detail = [...lignes.values()].map(l => ({ ...l, montant: l.prix * l.nuits }));
  const sousTotal = detail.reduce((s, l) => s + l.montant, 0);
  let reduction = null;
  if (nuits >= NUITS_MOIS && t.reductionMois > 0) reduction = { libelle: `Séjour d'un mois ou plus (−${t.reductionMois} %)`, pourcentage: t.reductionMois };
  else if (nuits >= NUITS_SEMAINE && t.reductionSemaine > 0) reduction = { libelle: `Séjour d'une semaine ou plus (−${t.reductionSemaine} %)`, pourcentage: t.reductionSemaine };
  if (reduction) reduction.montant = Math.round((sousTotal * reduction.pourcentage) / 100);
  return { nuits, lignes: detail, sousTotal, reduction, total: sousTotal - (reduction?.montant || 0) };
}

module.exports = { normaliser, devis, dansSaison, TARIFS_VIDES, NUITS_SEMAINE, NUITS_MOIS, MAX_SAISONS };
