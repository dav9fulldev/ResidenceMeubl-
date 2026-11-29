const db = require('../db');
const Tenant = require('./Tenant');
const Settings = require('./SettingsService');

/**
 * Facture (ou reçu) d'un séjour, à imprimer ou enregistrer en PDF depuis le site.
 *
 *  - Disponible dès qu'un paiement est enregistré (acompte ou solde).
 *  - Émise par l'entreprise qui propose la résidence ; l'encaissement en ligne passe par la plateforme.
 *  - « Facture » quand l'entreprise a renseigné sa raison sociale et son n° de compte contribuable
 *    (Paramètres → Informations légales) ; sinon « Reçu de paiement ».
 *  - Numéro unique et chronologique par entreprise et par année (BR-AAAA-00001), attribué à la
 *    première émission puis figé, comme le type et l'entreprise cliente (« facturer à »).
 *
 * reservations.facture    { numero, type, emiseLe }
 * reservations.facturation { societe, adresse, ncc } : coordonnées de facturation saisies par le client
 */
class ErreurFacture extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const MOYENS = {
  qr: 'PI-SPI (QR code)', pispi: 'PI-SPI', alias: 'PI-SPI', mobile_money: 'Mobile Money', momo: 'Mobile Money',
  wave: 'Wave', orange_money: 'Orange Money', mtn_money: 'MTN Mobile Money', moov_money: 'Moov Money',
  carte: 'Carte bancaire', card: 'Carte bancaire', especes: 'Espèces', virement: 'Virement', cheque: 'Chèque',
};
const moyen = (p) => MOYENS[String(p?.methode || p?.moyen || '').toLowerCase()] || (p?.enLigne === false ? 'Réglé sur place' : 'Paiement en ligne');
const texte = (v, max) => String(v ?? '').trim().slice(0, max);

const FactureService = {
  ErreurFacture,

  disponible(r) {
    return Boolean(r?.acompte?.paye || r?.solde?.paye);
  },

  /** Coordonnées de facturation du client (avant la première émission seulement). */
  async definirFacturation(r, donnees = {}) {
    if (r.facture?.numero) throw new ErreurFacture('Le document est déjà émis : ses coordonnées ne peuvent plus changer.', 409);
    const facturation = { societe: texte(donnees.societe, 120), adresse: texte(donnees.adresse, 200), ncc: texte(donnees.ncc, 40) };
    await db.collection('reservations').updateOne({ id: r.id }, { $set: { facturation } });
    return facturation;
  },

  /** Attribue le numéro au premier affichage (une seule fois, même avec plusieurs serveurs). */
  async numeroter(r, type) {
    if (r.facture?.numero) return r.facture;
    const annee = new Date().getUTCFullYear();
    const entreprise = r.entrepriseId || Tenant.PRINCIPALE;
    const seq = await db.nextId(`facture:${entreprise}:${annee}`);
    const facture = { numero: `BR-${annee}-${String(seq).padStart(5, '0')}`, type, emiseLe: new Date() };
    const res = await db.collection('reservations').findOneAndUpdate(
      { id: r.id, 'facture.numero': { $exists: false } },
      { $set: { facture } },
      { returnDocument: 'after', projection: { facture: 1 } }
    );
    // Émise entre-temps par une autre requête : on garde la première (le numéro réservé reste inutilisé)
    return res?.facture || (await db.collection('reservations').findOne({ id: r.id }, { projection: { facture: 1 } })).facture;
  },

  /** Contenu complet du document pour une réservation (vérifiée par l'appelant). */
  async document(r) {
    if (!this.disponible(r)) throw new ErreurFacture('Le document sera disponible après le premier paiement (acompte).', 409);
    const plateforme = Tenant.run(Tenant.PRINCIPALE, () => Settings.etablissement({ publique: true }));
    return Tenant.pour(r, async () => {
      const e = Settings.etablissement({ publique: true });
      const type = r.facture?.type || (e.raisonSociale && e.compteContribuable ? 'facture' : 'recu');
      const facture = await this.numeroter(r, type);
      const nuits = Math.round((Date.parse(`${r.dates.depart}T00:00:00Z`) - Date.parse(`${r.dates.arrivee}T00:00:00Z`)) / 86400000);
      const t = r.tarification;
      const lignes = t?.lignes?.length
        ? t.lignes.map(l => ({ libelle: `${r.residenceInfo?.nom || 'Séjour'}${l.libelle && l.libelle !== 'Tarif normal' ? ` · ${l.libelle}` : ''}`, quantite: l.nuits, prixUnitaire: l.prix, montant: l.montant }))
        : [{ libelle: r.residenceInfo?.nom || 'Séjour', quantite: nuits, prixUnitaire: Math.round(r.prixTotal / Math.max(1, nuits)), montant: r.prixTotal }];

      const paiements = [];
      if (r.acompte?.paye) paiements.push({ libelle: 'Acompte', date: r.acompte.payeLe, moyen: moyen(r.acompte), montant: r.acompte.montant, reference: r.acompte.end2endId || r.acompte.txId || null });
      if (r.solde?.paye) paiements.push({ libelle: 'Solde', date: r.solde.payeLe, moyen: moyen(r.solde), montant: r.solde.montant, reference: r.solde.reference || null });
      const remboursements = [];
      if (r.acompte?.remboursement?.statut === 'rembourse') remboursements.push({ libelle: 'Remboursement de l\'acompte', date: r.acompte.remboursement.le, montant: r.acompte.remboursement.montant ?? r.acompte.montant });
      if (r.solde?.remboursement?.statut === 'rembourse') remboursements.push({ libelle: 'Remboursement du solde', date: r.solde.remboursement.le, montant: r.solde.remboursement.montant ?? r.solde.montant });
      const paye = paiements.reduce((s, p) => s + (Number(p.montant) || 0), 0) - remboursements.reduce((s, p) => s + (Number(p.montant) || 0), 0);
      const annulee = r.statut === 'annulee';

      return {
        type: facture.type,
        titre: facture.type === 'facture' ? 'Facture' : 'Reçu de paiement',
        numero: facture.numero,
        emiseLe: facture.emiseLe,
        emetteur: {
          nom: e.raisonSociale || e.nom,
          nomCommercial: e.nom,
          formeJuridique: e.formeJuridique || '', capitalSocial: e.capitalSocial || '', rccm: e.rccm || '', ncc: e.compteContribuable || '',
          adresse: e.siegeSocial || e.adresse || '', telephone: e.telephone || '', email: e.email || '',
        },
        plateforme: { nom: plateforme.nom, raisonSociale: plateforme.raisonSociale || '' },
        client: {
          nom: `${r.client.prenom} ${r.client.nom}`.trim(), email: r.client.email, telephone: r.client.telephone,
          societe: r.facturation?.societe || '', adresse: r.facturation?.adresse || '', ncc: r.facturation?.ncc || '',
        },
        sejour: {
          reference: r.id, residence: r.residenceInfo?.nom || '', lieu: [r.residenceInfo?.quartier, r.residenceInfo?.ville].filter(Boolean).join(', '),
          arrivee: r.dates.arrivee, depart: r.dates.depart, nuits, personnes: r.details?.nombrePersonnes || null,
          voyageur: r.voyageur?.prenom ? `${r.voyageur.prenom} ${r.voyageur.nom}`.trim() : null,
        },
        lignes,
        sousTotal: t?.sousTotal ?? r.prixTotal,
        reduction: t?.reduction || null,
        promo: t?.promo ? { libelle: t.promo.libelle, montant: t.promo.montant } : null,
        total: r.prixTotal,
        paiements,
        remboursements,
        paye,
        reste: annulee ? 0 : Math.max(0, r.prixTotal - paye),
        statut: annulee ? 'Séjour annulé' : (paye >= r.prixTotal ? 'Acquittée' : 'Partiellement réglée'),
        modifiable: false,
      };
    });
  },
};

module.exports = FactureService;
