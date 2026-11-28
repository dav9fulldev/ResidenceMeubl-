const { AsyncLocalStorage } = require('async_hooks');
const EN = require('./i18n/en');

/**
 * Langue des emails envoyés au voyageur : celle qu'il utilisait sur le site au moment de réserver
 * (reservations.langue, « fr » ou « en »). Les emails aux partenaires restent en français.
 *
 * Même principe que le site : la clé est le texte français, t() renvoie l'anglais s'il existe.
 *   Langue.avec(r.langue, () => emails…)  puis, dans les gabarits : t('Bonjour {prenom},', { prenom })
 */
const als = new AsyncLocalStorage();
const LANGUES = ['fr', 'en'];

const Langue = {
  LANGUES,
  normaliser: (l) => (LANGUES.includes(l) ? l : 'fr'),
  courante: () => als.getStore() || 'fr',
  /** Exécute fn (synchrone ou async) dans la langue donnée. */
  avec(l, fn) {
    return als.run(Langue.normaliser(l), fn);
  },
  locale: () => (Langue.courante() === 'en' ? 'en-GB' : 'fr-FR'),
  t(fr, variables) {
    const texte = Langue.courante() === 'en' && EN[fr] !== undefined ? EN[fr] : fr;
    return variables
      ? String(texte).replace(/\{(\w+)\}/g, (m, k) => (variables[k] !== undefined && variables[k] !== null ? String(variables[k]) : m))
      : texte;
  },
};

module.exports = Langue;
