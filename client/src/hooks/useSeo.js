import { useEffect } from 'react';
import useLangue, { t } from '../i18n';

const NOM = 'BABI RESIDENCE';
const DESCRIPTION_DEFAUT = "Résidences meublées à Abidjan : appartements et villas vérifiés, réservation en ligne et paiement de l'acompte sécurisé (Mobile Money, carte, PI-SPI).";

const balise = (selecteur, creer) => {
  let el = document.head.querySelector(selecteur);
  if (!el) { el = creer(); document.head.appendChild(el); }
  return el;
};

/**
 * Titre, description, adresse canonique et données structurées (JSON-LD) de la page, pour Google.
 * Les aperçus WhatsApp / Facebook, eux, sont servis par l'API (backend/routes/seo.js).
 *   useSeo({ titre: 'Nos résidences', description: '…', donnees: { '@type': … } })
 */
export default function useSeo({ titre, description, donnees = null, indexer = true } = {}) {
  const { langue } = useLangue();
  const json = donnees ? JSON.stringify(donnees) : '';
  useEffect(() => {
    document.title = titre ? `${titre} · ${NOM}` : `${NOM} – ${t('Résidences meublées à Abidjan')}`;
    balise('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' }))
      .setAttribute('content', description || t(DESCRIPTION_DEFAUT));
    balise('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }))
      .setAttribute('href', `${window.location.origin}${window.location.pathname}`);
    const robots = balise('meta[name="robots"]', () => Object.assign(document.createElement('meta'), { name: 'robots' }));
    robots.setAttribute('content', indexer ? 'index, follow' : 'noindex, follow');

    let script = null;
    if (json) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.seo = '1';
      script.textContent = json.replace(/</g, '\\u003c');
      document.head.appendChild(script);
    }
    return () => { if (script) script.remove(); };
  }, [titre, description, json, indexer, langue]);
}
