/**
 * Conditions générales (CGU / conditions de réservation) et politique de confidentialité.
 *
 * Les textes sont des pages du site (/conditions, /confidentialite) ; les informations propres à
 * l'éditeur (raison sociale, RCCM, siège…) viennent des Paramètres. Ici : la version en vigueur et
 * la trace de l'acceptation, enregistrée avec chaque réservation et chaque inscription de partenaire.
 *
 * Changer VERSION quand le contenu des conditions change de façon importante (date de la nouvelle
 * version, identique à celle affichée en haut des pages du site : client/src/pages/Legal.js).
 */
const VERSION = '2026-11-28';

const MESSAGE = 'Veuillez accepter les conditions générales et la politique de confidentialité';

const Conditions = {
  VERSION,
  MESSAGE,

  /** Le formulaire a-t-il été envoyé avec la case cochée ? */
  acceptees(corps) {
    return corps?.accepteConditions === true;
  },

  /** Trace enregistrée en base. */
  trace(maintenant = new Date()) {
    return { version: VERSION, accepteesLe: maintenant };
  },
};

module.exports = Conditions;
