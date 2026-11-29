import { useEffect, useState } from 'react';
import { API_ENDPOINTS, apiRequest } from '../config/api';

/**
 * Prix exact d'un séjour (saisons, réductions longs séjours), calculé par l'API.
 * null tant que les dates ne sont pas choisies ou que la réponse n'est pas arrivée.
 * `code` : code promo à appliquer (devis.promo, ou devis.promoErreur s'il ne s'applique pas).
 */
export default function useDevis(residenceId, arrivee, depart, code = '') {
  const [devis, setDevis] = useState(null);
  const valide = Boolean(residenceId && arrivee && depart && depart > arrivee);
  useEffect(() => {
    setDevis(null);
    if (!valide) return undefined;
    let actif = true;
    const minuterie = setTimeout(() => {
      apiRequest(`${API_ENDPOINTS.residences.quote(residenceId, arrivee, depart)}${code ? `&code=${encodeURIComponent(code)}` : ''}`)
        // promoErreur : le code saisi ne s'applique pas (le devis est alors le prix normal)
        .then(r => { if (actif) setDevis({ ...r.data, promoErreur: r.promoErreur || null }); })
        .catch(() => {});
    }, 250);
    return () => { actif = false; clearTimeout(minuterie); };
  }, [residenceId, arrivee, depart, valide, code]);
  return devis;
}
