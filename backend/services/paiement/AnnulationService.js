const db = require('../../db');
const Tenant = require('../Tenant');
const PiSpi = require('./PiSpiClient');

/**
 * Demandes d'annulation reçues et fonds renvoyés à BABI RESIDENCE (API Business PI-SPI v1.5.0).
 *
 * ANNULATION_DEMANDE : pendant 90 jours, la banque d'un voyageur peut demander l'annulation d'un
 *   paiement reçu (service non rendu, doublon, fraude…). BABI a 7 jours pour répondre
 *   (PUT /paiements/{end2endId}/annulations/reponses). Accepter fait partir automatiquement un retour
 *   de fonds de la TOTALITÉ du paiement : c'est donc un administrateur qui décide, jamais le serveur.
 *   Collection pispi_annulations { _id: end2endId, statut: a_traiter | acceptee | refusee | reponse_rejetee, … }
 *
 * RETOUR_RECU : un paiement envoyé par BABI (remboursement partiel, reversement à un partenaire) est
 *   revenu : compte bloqué ou clôturé, ou renvoyé par le bénéficiaire. L'argent est de nouveau chez
 *   PI-SPI mais reste dû à la personne qui devait le recevoir.
 *   Collection pispi_retours_recus { _id: end2endId, lien: { type, … }, … }
 */
const MOTIFS = {
  AC03: 'Erreur sur le destinataire',
  AM09: 'Erreur sur le montant',
  SVNR: 'Service non rendu',
  DUPL: 'Paiement en double',
  FRAD: 'Origine frauduleuse',
};
const MOTIFS_RETOUR = {
  AC06: 'compte bloqué', AC07: 'compte clôturé', MD06: 'renvoyé par le bénéficiaire', CUST: 'à la suite d\'une demande d\'annulation',
  FR01: 'fraude', RR04: 'raison réglementaire',
};
const DELAI_REPONSE_MS = 7 * 24 * 3600 * 1000;
const RAPPEL_AVANT_MS = 48 * 3600 * 1000;

class ErreurAnnulation extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const finance = () => require('../finance');
const alerter = (sujet, message) => require('../ReservationService').emailService?.sendAlerteFinance?.(sujet, message)
  .catch(e => console.error('⚠️ Alerte finance non envoyée :', e.message));
const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`;
const texte = (v, max) => String(v ?? '').trim().slice(0, max);
const dateEv = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : new Date());

let derniereVerification = 0;

const AnnulationService = {
  MOTIFS,
  ErreurAnnulation,

  get annulations() { return db.collection('pispi_annulations'); },
  get retours() { return db.collection('pispi_retours_recus'); },
  get reservations() { return db.collection('reservations'); },

  async initialiser() {
    await Promise.all([
      this.annulations.createIndex({ statut: 1, echeance: 1 }),
      this.retours.createIndex({ recuLe: -1 }),
    ]);
  },

  /** Paiement reçu par BABI correspondant à un end2endId : réservation et objet (acompte, solde, doublon). */
  async trouverPaiement(end2endId) {
    const e = String(end2endId);
    const r = await this.reservations.findOne({ $or: [{ 'paiements.end2endId': e }, { 'acompte.end2endId': e }, { 'solde.reference': e }] }, { projection: { _id: 0 } });
    if (!r) return null;
    const p = (r.paiements || []).find(x => x.end2endId === e);
    let objet;
    if (p?.statut === 'doublon') objet = 'doublon';
    else if (r.acompte?.end2endId === e) objet = 'acompte';
    else if (r.solde?.reference === e) objet = 'solde';
    else objet = p?.objet || 'acompte';
    const montant = p?.montant ?? (objet === 'solde' ? r.solde?.montant : r.acompte?.montant);
    return { r, objet, txId: p?.txId || null, montant: Number(montant) || 0 };
  },

  /** Paiement déjà remboursé (ou en cours) : accepter l'annulation le rembourserait deux fois. */
  dejaRembourse({ r, objet }) {
    if (objet === 'doublon') return false;
    const statut = (objet === 'solde' ? r.solde : r.acompte)?.remboursement?.statut;
    return ['rembourse', 'en_cours'].includes(statut);
  },

  // ---------- Notifications ----------

  async recevoirAnnulation(ev) {
    if (!ev?.end2endId) return;
    const end2endId = String(ev.end2endId);
    const lien = await this.trouverPaiement(end2endId);
    const recueLe = dateEv(ev.evDate);
    const doc = {
      _id: end2endId, txId: ev.txId ? String(ev.txId) : (lien?.txId || null),
      montant: Number(ev.montant) || lien?.montant || 0, motif: texte(ev.motif, 10) || null, client: texte(ev.client, 140) || null,
      recueLe, echeance: new Date(recueLe.getTime() + DELAI_REPONSE_MS), statut: 'a_traiter',
      reservationId: lien?.r.id || null, entrepriseId: lien?.r.entrepriseId || null, objet: lien?.objet || null,
      historique: [{ statut: 'a_traiter', le: new Date(), par: 'pispi' }],
    };
    const res = await this.annulations.updateOne({ _id: end2endId }, { $setOnInsert: doc }, { upsert: true });
    if (!res.upsertedCount) return; // notification rejouée
    await finance().journaliser('pispi', 'ANNULATION_PISPI_RECUE', { end2endId, reservationId: doc.reservationId, motif: doc.motif, montant: doc.montant });
    const motif = MOTIFS[doc.motif] || doc.motif || 'motif non précisé';
    alerter(
      `Demande d'annulation PI-SPI à traiter avant le ${doc.echeance.toLocaleDateString('fr-FR')}`,
      `La banque de ${doc.client || 'un payeur'} demande l'annulation d'un paiement de ${fcfa(doc.montant)} (${motif})${doc.reservationId ? `, réservation ${doc.reservationId}` : ', paiement non rattaché à une réservation'}. `
      + 'Répondez dans les 7 jours depuis Finances > Annulations PI-SPI : accepter rend automatiquement la totalité du paiement.'
    );
  },

  /** ANNULATION_REPONSE_REJETE : notre réponse n'a pas été prise en compte, il faut répondre à nouveau. */
  async reponseRejetee(ev) {
    if (!ev?.end2endId) return;
    const res = await this.annulations.updateOne(
      { _id: String(ev.end2endId), statut: { $in: ['acceptee', 'refusee'] } },
      { $set: { statut: 'reponse_rejetee', raison: texte(ev.motif, 10) || null }, $push: { historique: { statut: 'reponse_rejetee', le: new Date(), par: 'pispi' } } }
    );
    if (res.modifiedCount) alerter('Réponse à une demande d\'annulation PI-SPI rejetée', `Votre réponse à la demande d'annulation du paiement ${ev.end2endId} a été rejetée par PI-SPI. Répondez à nouveau depuis Finances > Annulations PI-SPI.`);
  },

  /**
   * RETOUR_RECU : fonds revenus. Rattachés à un reversement (contre-passé, coordonnées à revérifier)
   * ou à un remboursement envoyé au voyageur (de nouveau à rembourser), sinon simplement signalés.
   */
  async recevoirRetour(ev) {
    if (!ev?.end2endId) return;
    const end2endId = String(ev.end2endId);
    const txId = ev.txId ? String(ev.txId) : null;
    const montant = Number(ev.montant) || 0;
    const motif = texte(ev.motif, 10) || null;
    const existe = await this.retours.findOne({ _id: end2endId }, { projection: { _id: 1 } });
    if (existe) return; // notification rejouée
    const libelleMotif = MOTIFS_RETOUR[motif] || motif || 'motif non précisé';

    let lien = null;
    const reversement = await finance().PiSpiVersements.retour({ end2endId, txId, motif });
    if (reversement) {
      lien = { type: 'reversement', reference: reversement.reference, entrepriseId: reversement.entrepriseId };
    } else {
      const filtres = [{ 'acompte.remboursement.reference': end2endId }];
      if (txId) filtres.push({ 'acompte.remboursement.txId': txId });
      const r = await this.reservations.findOne({ $or: filtres, 'acompte.remboursement.methode': 'paiement' }, { projection: { _id: 0 } });
      if (r) {
        lien = { type: 'remboursement', reservationId: r.id };
        const raison = `Remboursement renvoyé par la banque du voyageur (${libelleMotif}) : à refaire avec d'autres coordonnées`;
        await db.transaction(async (session) => {
          await this.reservations.updateOne({ id: r.id }, {
            $set: {
              'acompte.remboursement.statut': 'a_rembourser', 'acompte.remboursement.raison': raison,
              'acompte.remboursement.fondsRetournes': { end2endId, montant: montant || r.acompte.remboursement.montant, motif, le: new Date() },
            },
          }, { session });
          await finance().fondsRevenus({
            cle: `RETOUR_RECU:${end2endId}`, libelle: `Remboursement ${r.id} renvoyé par la banque du voyageur`,
            montant: montant || r.acompte.remboursement.montant, reservationId: r.id, entrepriseId: r.entrepriseId, meta: { end2endId, motif },
          }, session);
        });
      }
    }

    await this.retours.insertOne({ _id: end2endId, txId, montant, motif, client: texte(ev.client, 140) || null, recuLe: dateEv(ev.evDate), lien }).catch((e) => {
      if (e.code !== 11000) throw e;
    });
    await finance().journaliser('pispi', 'FONDS_RETOURNES_PISPI', { end2endId, montant, motif, lien: lien ? lien.reference || lien.reservationId : null });
    const objet = lien?.type === 'reversement' ? `le reversement ${lien.reference} : les sommes sont de nouveau dues au partenaire et ses coordonnées sont à revérifier`
      : lien?.type === 'remboursement' ? `le remboursement de la réservation ${lien.reservationId} : le voyageur est à rembourser à nouveau`
        : 'un paiement non rattaché : vérifiez-le sur le relevé PI-SPI';
    alerter(`Fonds renvoyés à BABI RESIDENCE : ${fcfa(montant)}`, `PI-SPI signale le retour de ${fcfa(montant)} (${libelleMotif}) pour ${objet}.`);
  },

  // ---------- Administration ----------

  async lister() {
    const [annulations, retours] = await Promise.all([
      this.annulations.find({}).sort({ recueLe: -1 }).limit(200).toArray(),
      this.retours.find({}).sort({ recuLe: -1 }).limit(100).toArray(),
    ]);
    const EntrepriseService = require('../EntrepriseService');
    const dettes = new Map((await finance().dettes.find({ _id: { $in: annulations.map(a => a.reservationId).filter(Boolean) } }).toArray()).map(d => [d._id, d]));
    return {
      annulations: annulations.map(a => ({
        id: a._id, end2endId: a._id, montant: a.montant, motif: a.motif, motifLibelle: MOTIFS[a.motif] || a.motif, client: a.client,
        recueLe: a.recueLe, echeance: a.echeance, statut: a.statut, raison: a.raison || null, objet: a.objet,
        reservationId: a.reservationId, entreprise: a.entrepriseId ? EntrepriseService.nom(a.entrepriseId) : null,
        dejaVerseAuPartenaire: a.reservationId ? (dettes.get(a.reservationId)?.verse || 0) : 0,
        reponduLe: a.reponduLe || null, reponduPar: a.reponduPar || null, retour: a.retour || null,
      })),
      retours: retours.map(r => ({ id: r._id, end2endId: r._id, montant: r.montant, motif: r.motif, motifLibelle: MOTIFS_RETOUR[r.motif] || r.motif, client: r.client, recuLe: r.recuLe, lien: r.lien })),
    };
  },

  /** Réponse d'un administrateur. decision true = la totalité du paiement est rendue au payeur. */
  async repondre(id, decision, par) {
    const a = await this.annulations.findOne({ _id: { $eq: String(id) } });
    if (!a) throw new ErreurAnnulation('Demande d\'annulation introuvable', 404);
    if (!['a_traiter', 'reponse_rejetee'].includes(a.statut)) throw new ErreurAnnulation('Cette demande a déjà reçu une réponse', 409);
    const lien = a.reservationId ? await this.trouverPaiement(a._id) : null;
    if (decision && lien && this.dejaRembourse(lien)) {
      throw new ErreurAnnulation('Ce paiement est déjà remboursé (ou en cours de remboursement) : accepter le rembourserait deux fois. Refusez la demande.', 409);
    }
    const executer = () => PiSpi.repondreAnnulation(a._id, decision);
    let reponse;
    try {
      reponse = lien ? await Tenant.pour(lien.r, executer) : await executer();
    } catch (e) {
      // Jamais de 401 renvoyé au navigateur (il déconnecterait l'administrateur)
      throw new ErreurAnnulation(`PI-SPI : ${e.message}`, e.status === 403 ? 409 : 502);
    }
    const maintenant = new Date();
    const statut = decision ? 'acceptee' : 'refusee';
    await this.annulations.updateOne({ _id: a._id }, {
      $set: { statut, reponduLe: maintenant, reponduPar: par, raison: null, retour: decision ? { statut: reponse?.retourStatut || 'INITIE', raison: reponse?.retourStatutRaison || null } : null },
      $push: { historique: { statut, le: maintenant, par } },
    });
    await finance().journaliser(par, decision ? 'ANNULATION_PISPI_ACCEPTEE' : 'ANNULATION_PISPI_REFUSEE', { end2endId: a._id, reservationId: a.reservationId, montant: a.montant });

    if (decision && lien) {
      // Le retour de fonds est suivi comme un remboursement de la réservation
      const champ = lien.objet === 'solde' ? 'solde' : 'acompte';
      if (lien.objet === 'doublon') {
        await this.reservations.updateOne({ id: lien.r.id, 'paiements.end2endId': a._id }, { $set: { 'paiements.$.retour': { statut: 'en_cours', depuis: maintenant, origine: 'annulation_pispi' } } });
      } else {
        await this.reservations.updateOne({ id: lien.r.id }, {
          $set: {
            [`${champ}.remboursement`]: {
              statut: 'en_cours', methode: 'retour', montant: lien.montant, pourcentage: 100, origine: 'annulation_pispi',
              motifAnnulation: a.motif, depuis: maintenant, tentatives: 1, derniereTentative: maintenant,
            },
          },
        });
      }
      if (reponse?.retourStatut) await this.appliquerRetour(a._id, reponse);
    }
    return (await this.lister()).annulations.find(x => x.id === a._id);
  },

  /** État du retour de fonds d'une annulation acceptée (réponse d'API, notification ou suivi). */
  async appliquerRetour(end2endId, paiement) {
    const a = await this.annulations.findOne({ _id: String(end2endId) });
    if (a?.statut !== 'acceptee' || !paiement?.retourStatut) return;
    const s = paiement.retourStatut;
    if (!['IRREVOCABLE', 'REJETE'].includes(s)) return;
    await this.annulations.updateOne({ _id: a._id }, { $set: { retour: { statut: s, raison: paiement.retourStatutRaison || null } } });
    const lien = a.reservationId ? await this.trouverPaiement(a._id) : null;
    if (!lien) return;

    if (lien.objet === 'acompte') {
      // Même traitement qu'un remboursement d'acompte (registre, email au voyageur)
      const RefundService = require('./RefundService');
      if (lien.r.acompte?.remboursement?.statut === 'en_cours') await RefundService.appliquerStatut(lien.r.id, paiement);
      return;
    }
    if (lien.objet === 'solde') {
      if (lien.r.solde?.remboursement?.statut !== 'en_cours') return;
      if (s === 'REJETE') {
        await this.reservations.updateOne({ id: lien.r.id }, { $set: { 'solde.remboursement.statut': 'echec', 'solde.remboursement.raison': `Retour de fonds rejeté (${paiement.retourStatutRaison || 'motif inconnu'})` } });
        return;
      }
      await db.transaction(async (session) => {
        const res = await this.reservations.updateOne(
          { id: lien.r.id, 'solde.remboursement.statut': 'en_cours' },
          { $set: { 'solde.remboursement.statut': 'rembourse', 'solde.remboursement.le': new Date(), 'solde.remboursement.reference': a._id, 'solde.remboursement.automatique': true } },
          { session }
        );
        if (res.modifiedCount !== 1) return;
        const maj = await this.reservations.findOne({ id: lien.r.id }, { projection: { _id: 0 }, session });
        await finance().remboursementEffectue(maj, 'solde', maj.solde.remboursement.montant ?? maj.solde.montant, { enLigne: true, fournisseur: 'pispi' }, session);
      });
      return;
    }
    if (lien.objet === 'doublon') {
      if (s === 'REJETE') {
        await this.reservations.updateOne({ id: lien.r.id, 'paiements.end2endId': a._id }, { $set: { 'paiements.$.retour.statut': 'echec' } });
        return;
      }
      await db.transaction(async (session) => {
        const res = await this.reservations.updateOne(
          { id: lien.r.id, paiements: { $elemMatch: { end2endId: a._id, 'retour.statut': 'en_cours' } } },
          { $set: { 'paiements.$.retour.statut': 'rembourse', 'paiements.$.retour.le': new Date() } },
          { session }
        );
        if (res.modifiedCount === 1) await finance().restituer(lien.r, { end2endId: a._id, montant: lien.montant }, session);
      });
    }
  },

  /** Retour de fonds d'une annulation acceptée : relu chez PI-SPI (après RETOUR_ENVOYE / RETOUR_REJETE). */
  async suivreRetour(end2endId) {
    const a = await this.annulations.findOne({ _id: String(end2endId), statut: 'acceptee' });
    if (!a || ['IRREVOCABLE', 'REJETE'].includes(a.retour?.statut)) return;
    const paiement = await PiSpi.lirePaiement(a._id);
    if (paiement) await this.appliquerRetour(a._id, paiement);
  },

  /** Vérification périodique (au plus toutes les 10 min) : rappels d'échéance, retours en cours. */
  async verifierEnCours({ forcer = false } = {}) {
    if (!forcer && Date.now() - derniereVerification < 10 * 60 * 1000) return;
    derniereVerification = Date.now();
    const maintenant = new Date();
    const proches = await this.annulations.find({ statut: { $in: ['a_traiter', 'reponse_rejetee'] }, echeance: { $lte: new Date(maintenant.getTime() + RAPPEL_AVANT_MS) }, rappelLe: { $exists: false } }).toArray();
    for (const a of proches) {
      await this.annulations.updateOne({ _id: a._id }, { $set: { rappelLe: maintenant } });
      alerter('Rappel : demande d\'annulation PI-SPI sans réponse', `La demande d'annulation du paiement de ${fcfa(a.montant)}${a.reservationId ? ` (réservation ${a.reservationId})` : ''} doit recevoir une réponse avant le ${new Date(a.echeance).toLocaleString('fr-FR')}.`);
    }
    const enCours = await this.annulations.find({ statut: 'acceptee', 'retour.statut': { $nin: ['IRREVOCABLE', 'REJETE'] } }, { projection: { _id: 1 } }).toArray();
    for (const a of enCours) await this.suivreRetour(a._id).catch(e => console.error('⚠️ Suivi du retour d\'annulation :', e.message));
    await finance().PiSpiVersements.suivreEnCours();
  },
};

module.exports = AnnulationService;
