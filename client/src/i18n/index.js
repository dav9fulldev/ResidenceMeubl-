import { useSyncExternalStore } from 'react';
import commun from './en/commun';
import accueil from './en/accueil';
import residences from './en/residences';
import reservation from './en/reservation';
import client from './en/client';

/**
 * Langue du site public : français (par défaut) ou anglais.
 *
 * La clé d'une traduction est le texte français lui-même : t('Nos résidences') renvoie
 * « Our residences » en anglais, et le texte français tel quel s'il n'est pas (encore) traduit.
 * Variables : t('Merci {prenom} !', { prenom }) ; les dictionnaires sont dans ./en/*.js.
 *
 * Le choix est gardé sur l'appareil (localStorage « babi-langue ») ; à la première visite,
 * la langue du navigateur décide. L'espace partenaire reste en français.
 */
export const LANGUES = ['fr', 'en'];
const CLE = 'babi-langue';
const EN = { ...commun, ...accueil, ...residences, ...reservation, ...client };

const initiale = () => {
  try {
    const memo = localStorage.getItem(CLE);
    if (LANGUES.includes(memo)) return memo;
  } catch {
    // stockage indisponible
  }
  return typeof navigator !== 'undefined' && /^en\b/i.test(navigator.language || '') ? 'en' : 'fr';
};

let langue = initiale();
const abonnes = new Set();
const appliquer = () => { if (typeof document !== 'undefined') document.documentElement.lang = langue; };
appliquer();

export const getLangue = () => langue;

export const setLangue = (l) => {
  if (!LANGUES.includes(l) || l === langue) return;
  langue = l;
  try { localStorage.setItem(CLE, l); } catch { /* stockage indisponible */ }
  appliquer();
  abonnes.forEach(f => f());
};

const remplir = (texte, variables) => (variables
  ? String(texte).replace(/\{(\w+)\}/g, (m, k) => (variables[k] !== undefined && variables[k] !== null ? String(variables[k]) : m))
  : texte);

// L'espace partenaire reste en français, même si ce navigateur a choisi l'anglais sur le site public
// (composants partagés : avis, messagerie, facture…)
const anglais = () => langue === 'en' && !(typeof window !== 'undefined' && window.location.pathname.startsWith('/admin'));

/** Traduction du texte français dans la langue courante. */
export const t = (fr, variables) => remplir(anglais() && EN[fr] !== undefined ? EN[fr] : fr, variables);

/** Locale des dates et nombres. */
export const locale = () => (anglais() ? 'en-GB' : 'fr-FR');

/** Montant en francs CFA dans la langue courante. */
export const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString(locale())} FCFA`;

/** Date lisible (AAAA-MM-JJ ou Date) ; options de toLocaleDateString. */
export const date = (d, options = { day: 'numeric', month: 'long', year: 'numeric' }) => {
  if (!d) return '—';
  const valeur = typeof d === 'string' && d.length === 10 ? new Date(`${d}T00:00:00`) : new Date(d);
  return Number.isNaN(valeur.getTime()) ? '—' : valeur.toLocaleDateString(locale(), options);
};

/** Pluriel simple : pluriel(n, 'nuit', 'nuits'). Les deux formes passent par t(). */
export const pluriel = (n, un, plusieurs) => `${n} ${t(Number(n) > 1 ? plusieurs : un)}`;

const abonner = (f) => { abonnes.add(f); return () => abonnes.delete(f); };

/** Composant : se met à jour quand la langue change. */
export default function useLangue() {
  const l = useSyncExternalStore(abonner, getLangue, getLangue);
  return { langue: l, setLangue, t, locale, fcfa, date, pluriel };
}
