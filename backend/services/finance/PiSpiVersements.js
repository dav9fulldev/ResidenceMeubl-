const PiSpi = require('../paiement/PiSpiClient');

/**
 * Reversements aux partenaires envoyés par PI-SPI, et vérification de leurs coordonnées.
 *
 * Un reversement APPROUVE peut partir par PI-SPI au lieu d'un virement fait à la main :
 *   1. préparer : POST /paiements-envoyes avec confirmation: true. PI-SPI vérifie le compte et renvoie le
 *      nom du titulaire (payeNom), sans envoyer l'argent (pispi.statut INITIE, valable 24 h) ;
 *   2. envoyer  : un administrateur lit ce nom et confirme (PUT …/confirmations). L'écriture au registre
 *      est passée dès que PI-SPI accepte l'envoi (EXECUTE) ;
 *   3. suivi    : IRREVOCABLE → CONFIRME (la preuve est l'identifiant PI-SPI) ; REJETE → ECHEC avec
 *      contre-passation ; fonds renvoyés plus tard (RETOUR_RECU) → ECHEC, coordonnées à revérifier.
 * Activation : PISPI_REVERSEMENTS=actif (en plus des clés PI-SPI).
 *
 * reversement.pispi.statut : PREPARATION → INITIE → ENVOI → ENVOYE → IRREVOCABLE,
 * ou REJETE / ANNULE / EXPIRE (on peut alors préparer à nouveau), ou RETOURNE.
 */
const ACTIFS = ['PREPARATION', 'INITIE', 'ENVOI', 'ENVOYE', 'IRREVOCABLE'];
const A_SUIVRE = ['PREPARATION', 'INITIE', 'ENVOI', 'ENVOYE'];
const DELAI_CONFIRMATION_MS = 24 * 3600 * 1000;
// Plafond d'un paiement d'une entreprise (BABI) : 10 M vers un particulier ou un commerçant, 100 M vers une entreprise
const PLAFOND_PARTICULIER = 10000000;
const PLAFOND_ENTREPRISE = 100000000;

const RAISONS = {
  AC01: 'Compte inexistant chez l\'établissement',
  AC03: 'Numéro de compte du bénéficiaire invalide',
  AC06: 'Compte du bénéficiaire bloqué',
  AC07: 'Compte du bénéficiaire clôturé',
  AB05: 'Délai de vérification du bénéficiaire dépassé',
  AB08: 'Établissement du bénéficiaire injoignable',
  AG01: 'Opération interdite sur ce type de compte',
  AG11: 'Établissement du bénéficiaire désactivé',
  AM02: 'Montant supérieur au maximum autorisé',
  AM04: 'Solde insuffisant sur le compte PI-SPI de BABI RESIDENCE',
  AM21: 'Montant supérieur aux limites du compte',
  BE23: 'Adresse de paiement inconnue',
  DU03: 'Identifiant d\'envoi déjà utilisé',
  FR01: 'Rejeté pour suspicion de fraude',
  RR04: 'Raison réglementaire',
  MD06: 'Renvoyé à la demande du bénéficiaire',
};
const raison = (code) => (code ? `${RAISONS[code] || 'Motif PI-SPI'} (${code})` : 'motif non précisé');

const Finance = () => require('./index');
const erreur = (message, status = 409) => new (Finance().ErreurFinance)(message, status);

// Comparaison souple de deux noms (accents, ponctuation, ordre des mots)
const mots = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(m => m.length >= 3);
const nomsConcordants = (a, b) => {
  const [x, y] = [mots(a), mots(b)];
  if (!x.length || !y.length) return false;
  const [court, long] = x.length <= y.length ? [x, y] : [y, x];
  return court.every(m => long.includes(m));
};

let participantsCache = { liste: null, le: 0, echecLe: 0 };

const PiSpiVersements = {
  ACTIFS,
  RAISONS,
  nomsConcordants,

  /** Les reversements par PI-SPI sont-ils possibles ? */
  etat() {
    if (process.env.PISPI_REVERSEMENTS !== 'actif') return { actif: false, raison: 'Reversements par PI-SPI désactivés (PISPI_REVERSEMENTS)' };
    const manque = PiSpi.problemesConfiguration();
    if (manque.length) return { actif: false, raison: `PI-SPI n'est pas configuré : ${manque.join(', ')}` };
    return { actif: true, raison: null };
  },

  // ---------- Vérification des coordonnées (B) ----------

  /** Établissements actifs raccordés à PI-SPI, mis en cache 6 h ; null si la liste est indisponible. */
  async participants() {
    const maintenant = Date.now();
    if (participantsCache.liste && maintenant - participantsCache.le < 6 * 3600 * 1000) return participantsCache.liste;
    if (!PiSpi.estConfigure() || maintenant - participantsCache.echecLe < 10 * 60 * 1000) return participantsCache.liste;
    try {
      const liste = (await PiSpi.listerParticipants())
        .filter(p => p?.codeMembre && p.statut === 'ENBL')
        .map(p => ({ code: String(p.codeMembre), nom: String(p.nomMembre || p.codeMembre), banque: Boolean(p.codeBanque) }))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      participantsCache = { liste, le: maintenant, echecLe: 0 };
    } catch (e) {
      console.error('⚠️ Liste des participants PI-SPI indisponible :', e.message);
      participantsCache.echecLe = maintenant;
    }
    return participantsCache.liste;
  },

  viderCache() { participantsCache = { liste: null, le: 0, echecLe: 0 }; },

  /** Établissement choisi par le partenaire, contrôlé dans la liste officielle (null si non choisi). */
  async participant(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!c) return null;
    const liste = await this.participants();
    if (!liste) return null; // liste indisponible : le reversement se fera à la main
    const p = liste.find(x => x.code === c);
    if (!p) throw erreur('Établissement inconnu de PI-SPI : choisissez-le dans la liste', 400);
    return p;
  },

  /**
   * Titulaire d'une adresse PI-SPI. Adresse inconnue : refusée tout de suite.
   * Vérification impossible (droit d'accès non accordé, panne) : { indisponible: true }, sans bloquer.
   */
  async controlerAlias(alias, nomDeclare) {
    if (!PiSpi.estConfigure()) return null;
    try {
      const r = await PiSpi.lireAlias(alias);
      if (!r?.client) throw erreur('Adresse PI-SPI inconnue : vérifiez-la dans l\'application de votre banque', 400);
      return {
        nom: String(r.client.nom || '').slice(0, 140), pays: r.client.pays || null, categorie: r.client.categorie || null,
        concordant: nomsConcordants(r.client.nom, nomDeclare), le: new Date(),
      };
    } catch (e) {
      if (e instanceof Finance().ErreurFinance) throw e;
      console.error('⚠️ Vérification de l\'adresse PI-SPI impossible :', e.message);
      return { indisponible: true, le: new Date() };
    }
  },

  // ---------- Envoi d'un reversement (A) ----------

  /** Champs du bénéficiaire pour POST /paiements-envoyes. */
  destination(b) {
    if (b.type === 'pispi') return { payeAlias: String(b.destination).toLowerCase() };
    const code = b.participant?.code;
    if (!code) throw erreur('Coordonnées sans établissement PI-SPI : le partenaire doit choisir sa banque ou son opérateur dans la liste, ou reversez à la main');
    if (code === String(process.env.PISPI_PARTICIPANT_CODE || '').trim()) {
      throw erreur('Le partenaire est dans le même établissement que BABI RESIDENCE : PI-SPI exige alors son adresse de paiement');
    }
    const compact = String(b.destination).replace(/[\s.-]/g, '').toUpperCase();
    if (b.type === 'virement') {
      return b.participant.banque && /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(compact) ? { payeIban: compact, payeParticipant: code } : { payeOther: compact, payeParticipant: code };
    }
    // Mobile Money : numéro ivoirien à 10 chiffres complété par l'indicatif
    return { payeOther: /^\d{10}$/.test(compact) ? `+225${compact}` : compact, payeParticipant: code };
  },

  plafond(b) {
    return ['B', 'G'].includes(b.controle?.categorie) ? PLAFOND_ENTREPRISE : PLAFOND_PARTICULIER;
  },

  async maj(p, set, autre = {}) {
    await Finance().reversements.updateOne({ _id: p._id }, { $set: set, ...autre });
  },

  /** Étape 1 : PI-SPI vérifie le bénéficiaire et renvoie son nom. Aucun argent ne part. */
  async preparer(id, par) {
    const etat = this.etat();
    if (!etat.actif) throw erreur(etat.raison);
    const F = Finance();
    const p = await F.reversement(id);
    if (p.statut !== 'APPROUVE') throw erreur('Approuvez d\'abord le reversement');
    if (ACTIFS.includes(p.pispi?.statut)) throw erreur('Un envoi PI-SPI est déjà en cours pour ce reversement');
    const destination = this.destination(p.beneficiaire);
    const plafond = this.plafond(p.beneficiaire);
    if (p.montant > plafond) throw erreur(`PI-SPI limite un paiement à ${plafond.toLocaleString('fr-FR')} FCFA vers ce bénéficiaire : rejetez ce reversement et faites-en plusieurs plus petits`);
    await F.verifierAllocations(p);

    const tentative = (p.pispiTentatives || 0) + 1;
    const txId = `${p.reference}-${tentative}`;
    const verrou = await F.reversements.updateOne(
      { _id: p._id, statut: 'APPROUVE', 'pispi.statut': { $nin: ACTIFS } },
      { $set: { pispi: { statut: 'PREPARATION', txId, prepareLe: new Date(), preparePar: par }, pispiTentatives: tentative } }
    );
    if (verrou.modifiedCount !== 1) throw erreur('Un envoi PI-SPI est déjà en cours pour ce reversement');

    let reponse;
    try {
      reponse = await PiSpi.preparerPaiement({ txId, destination, montant: p.montant, motif: `Reversement ${p.reference} BABI RESIDENCE` });
    } catch (e) {
      if (e.status) {
        await this.maj(p, { 'pispi.statut': 'REJETE', 'pispi.raison': e.message });
        throw erreur(`PI-SPI a refusé la préparation : ${e.message}`, 502);
      }
      throw erreur('PI-SPI ne répond pas : le statut sera relu automatiquement dans quelques minutes', 504);
    }
    await F.journaliser(par, 'REVERSEMENT_PISPI_PREPARE', { reversement: p.reference, txId });
    await this.appliquer(p._id, reponse);
    const maj = await F.reversement(id);
    if (maj.pispi?.statut === 'REJETE') throw erreur(`PI-SPI a refusé le bénéficiaire : ${maj.pispi.raison}`);
    return maj;
  },

  /** Étape 2 : l'administrateur a lu le nom du titulaire et confirme l'envoi de l'argent. */
  async envoyer(id, par) {
    const F = Finance();
    const p = await F.reversement(id);
    if (p.statut !== 'APPROUVE' || p.pispi?.statut !== 'INITIE') throw erreur('Aucun envoi PI-SPI à confirmer pour ce reversement');
    if (new Date(p.pispi.expireLe) < new Date()) {
      await this.maj(p, { 'pispi.statut': 'EXPIRE', 'pispi.raison': 'Non confirmé dans les 24 h' });
      throw erreur('La vérification a expiré (24 h) : préparez à nouveau l\'envoi');
    }
    if (p.montant >= Number(process.env.FINANCE_SEUIL_DOUBLE_VALIDATION || Infinity) && p.approuvePar === par) {
      throw erreur('Montant important : l\'envoi doit être confirmé par une autre personne que celle qui a approuvé');
    }
    await F.verifierAllocations(p);
    const verrou = await F.reversements.updateOne(
      { _id: p._id, statut: 'APPROUVE', 'pispi.statut': 'INITIE' },
      { $set: { 'pispi.statut': 'ENVOI', 'pispi.envoyePar': par, 'pispi.envoyeLe': new Date() } }
    );
    if (verrou.modifiedCount !== 1) throw erreur('Envoi déjà en cours');
    await F.journaliser(par, 'REVERSEMENT_PISPI_ENVOI', { reversement: p.reference, txId: p.pispi.txId, payeNom: p.pispi.payeNom || null });
    try {
      const reponse = await PiSpi.confirmerPaiement(p.pispi.txId, true);
      if (reponse?.statut) await this.appliquer(p._id, reponse);
      else await this.suivre(p._id);
    } catch (e) {
      // Réponse perdue ou refusée : on relit l'état réel chez PI-SPI (sinon le suivi périodique s'en charge)
      console.error('⚠️ Confirmation PI-SPI (%s) :', p.reference, e.message);
      await this.suivre(p._id).catch(() => {});
    }
    return F.reversement(id);
  },

  /** Abandon d'un envoi préparé (nom du titulaire inattendu, erreur de montant…). */
  async abandonner(id, par) {
    const F = Finance();
    const p = await F.reversement(id);
    if (p.pispi?.statut === 'PREPARATION') return this.suivre(p._id);
    if (p.pispi?.statut !== 'INITIE') throw erreur('Aucun envoi PI-SPI à abandonner');
    const reponse = await PiSpi.confirmerPaiement(p.pispi.txId, false).catch((e) => {
      if (e.status === 403) return null; // déjà confirmé : le suivi le dira
      throw erreur(`PI-SPI : ${e.message}`, 502);
    });
    if (reponse?.statut === 'ANNULE' || (!reponse && new Date(p.pispi.expireLe) < new Date())) {
      await this.maj(p, { 'pispi.statut': 'ANNULE', 'pispi.raison': 'Envoi abandonné' });
    } else {
      await this.suivre(p._id);
    }
    await F.journaliser(par, 'REVERSEMENT_PISPI_ABANDON', { reversement: p.reference, txId: p.pispi.txId });
    return F.reversement(id);
  },

  /** Applique un état lu chez PI-SPI (réponse d'API, notification, vérification périodique). */
  async appliquer(_id, distant) {
    const F = Finance();
    const p = await F.reversements.findOne({ _id });
    if (!p?.pispi || !distant?.statut) return p;
    const s = distant.statut;
    const local = p.pispi.statut;
    const infos = {
      'pispi.end2endId': distant.end2endId || p.pispi.end2endId || null,
      'pispi.payeNom': distant.payeNom || p.pispi.payeNom || null,
      'pispi.payePays': distant.payePays || p.pispi.payePays || null,
    };

    if (s === 'INITIE') {
      if (['PREPARATION', 'ENVOI'].includes(local)) {
        const debut = distant.dateDemande ? new Date(distant.dateDemande) : new Date(p.pispi.prepareLe || Date.now());
        await this.maj(p, { ...infos, 'pispi.statut': 'INITIE', 'pispi.expireLe': new Date(debut.getTime() + DELAI_CONFIRMATION_MS), 'pispi.concordant': nomsConcordants(infos['pispi.payeNom'], p.beneficiaire.beneficiaire) });
      }
      return p;
    }

    if (s === 'ENVOYE' || s === 'IRREVOCABLE') {
      // Une préparation non confirmée ne peut pas être envoyée : ENVOYE n'arrive qu'après « envoyer »
      if (p.statut === 'APPROUVE' && ['ENVOI', 'INITIE', 'PREPARATION'].includes(local)) {
        await F.comptabiliserExecution(p, {
          reference: infos['pispi.end2endId'] || p.pispi.txId, source: 'pispi', par: p.pispi.envoyePar || 'pispi',
          extra: { ...infos, 'pispi.statut': 'ENVOYE' },
        });
      }
      if (s === 'IRREVOCABLE') {
        const maintenant = new Date();
        const res = await F.reversements.updateOne(
          { _id, statut: 'EXECUTE', 'pispi.txId': p.pispi.txId },
          {
            $set: { ...infos, statut: 'CONFIRME', confirmeLe: maintenant, confirmePar: 'pispi', 'pispi.statut': 'IRREVOCABLE', 'pispi.irrevocableLe': distant.dateIrrevocabilite ? new Date(distant.dateIrrevocabilite) : maintenant },
            $push: { historique: { statut: 'CONFIRME', le: maintenant, par: 'pispi' } },
          }
        );
        if (res.modifiedCount === 1) await F.journaliser('pispi', 'REVERSEMENT_CONFIRME', { reversement: p.reference, end2endId: infos['pispi.end2endId'] });
      }
      return p;
    }

    if (s === 'REJETE' || s === 'ANNULE') {
      const motif = s === 'ANNULE' ? 'Envoi abandonné' : raison(distant.statutRaison);
      if (p.statut === 'EXECUTE') {
        await F.annulerExecution(p, { motif: `PI-SPI : ${motif}`, par: 'pispi', de: ['EXECUTE'], extra: { 'pispi.statut': s, 'pispi.raison': motif } });
        require('../ReservationService').emailService?.sendAlerteFinance?.(`Reversement ${p.reference} rejeté par PI-SPI`, `Le reversement de ${p.montant} FCFA a été rejeté : ${motif}. Les sommes sont de nouveau dues au partenaire.`).catch(() => {});
      } else if (p.statut === 'APPROUVE' && ['PREPARATION', 'INITIE', 'ENVOI'].includes(local)) {
        await this.maj(p, { ...infos, 'pispi.statut': s, 'pispi.raison': motif });
      }
    }
    return p;
  },

  /** Relit chez PI-SPI un envoi en cours. */
  async suivre(_id) {
    const F = Finance();
    const p = await F.reversements.findOne({ _id });
    if (!p?.pispi?.txId || !A_SUIVRE.includes(p.pispi.statut)) return p;
    if (p.pispi.statut === 'ENVOYE' && p.statut !== 'EXECUTE') return p;
    const distant = await PiSpi.lirePaiementEnvoye(p.pispi.txId);
    if (!distant) {
      // Jamais arrivé chez PI-SPI : on peut préparer à nouveau
      if (p.pispi.statut === 'PREPARATION' && Date.now() - new Date(p.pispi.prepareLe).getTime() > 2 * 60 * 1000) {
        await this.maj(p, { 'pispi.statut': 'ANNULE', 'pispi.raison': 'Préparation jamais reçue par PI-SPI' });
      }
      return p;
    }
    if (distant.statut === 'INITIE' && p.pispi.statut === 'INITIE' && new Date(p.pispi.expireLe) < new Date()) {
      await this.maj(p, { 'pispi.statut': 'EXPIRE', 'pispi.raison': 'Non confirmé dans les 24 h' });
      return p;
    }
    return this.appliquer(_id, distant);
  },

  async suivreEnCours() {
    const liste = await Finance().reversements.find({ 'pispi.statut': { $in: A_SUIVRE } }, { projection: { _id: 1 } }).toArray();
    for (const p of liste) await this.suivre(p._id).catch(e => console.error('⚠️ Suivi du reversement PI-SPI :', e.message));
  },

  /** Notification PAIEMENT_ENVOYE / PAIEMENT_REJETE : retrouve le reversement et relit son état. */
  async parEvenement(ev) {
    const filtres = [];
    if (ev?.txId) filtres.push({ 'pispi.txId': String(ev.txId) });
    if (ev?.end2endId) filtres.push({ 'pispi.end2endId': String(ev.end2endId) });
    if (!filtres.length) return false;
    const p = await Finance().reversements.findOne({ $or: filtres }, { projection: { _id: 1 } });
    if (!p) return false;
    await this.suivre(p._id);
    return true;
  },

  /**
   * Fonds d'un reversement renvoyés par la banque du partenaire (RETOUR_RECU) : contre-passation,
   * sommes de nouveau dues, coordonnées à revérifier. Retourne le reversement trouvé (ou null).
   */
  async retour({ end2endId, txId, motif }) {
    const F = Finance();
    const filtres = [];
    if (end2endId) filtres.push({ 'pispi.end2endId': String(end2endId) });
    if (txId) filtres.push({ 'pispi.txId': String(txId) });
    if (!filtres.length) return null;
    const p = await F.reversements.findOne({ $or: filtres });
    if (!p) return null;
    const texteMotif = `Fonds renvoyés par l'établissement du partenaire : ${raison(motif)}`;
    const fait = await F.annulerExecution(p, { motif: texteMotif, par: 'pispi', de: ['EXECUTE', 'CONFIRME'], extra: { 'pispi.statut': 'RETOURNE', 'pispi.raison': texteMotif } });
    if (fait) {
      await F.beneficiaires.updateOne({ _id: p.entrepriseId }, { $set: { statut: 'a_verifier', motif: texteMotif } });
    }
    return p;
  },
};

module.exports = PiSpiVersements;
