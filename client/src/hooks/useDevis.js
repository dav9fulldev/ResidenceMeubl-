import { useEffect, useState } from 'react';
import { API_ENDPOINTS, apiRequest } from '../config/api';

/**
 * Prix exact d'un séjour (saisons, réductions longs séjours), calculé par l'API.
 * null tant que les dates ne sont pas choisies ou que la réponse n'est pas arrivée.
 */
export default function useDevis(residenceId, arrivee, depart) {
  const [devis, setDevis] = useState(null);
  const valide = Boolean(residenceId && arrivee && depart && depart > arrivee);
  useEffect(() => {
    setDevis(null);
    if (!valide) return undefined;
    let actif = true;
    const minuterie = setTimeout(() => {
      apiRequest(API_ENDPOINTS.residences.quote(residenceId, arrivee, depart))
        .then(r => { if (actif) setDevis(r.data); })
        .catch(() => {});
    }, 250);
    return () => { actif = false; clearTimeout(minuterie); };
  }, [residenceId, arrivee, depart, valide]);
  return devis;
}
