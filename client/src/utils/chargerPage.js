import { lazy } from 'react';

/**
 * Pages chargées à la demande, qui survivent à une mise en ligne.
 *
 * Après une mise en ligne, un onglet resté ouvert demande les fichiers de l'ancienne version,
 * qui n'existent plus : la page ne peut pas se charger. Dans ce cas, on recharge une fois
 * pour récupérer la nouvelle version. Si le fichier manque encore après le rechargement
 * (vraie panne), l'erreur remonte et l'écran « Un problème est survenu » s'affiche :
 * jamais de boucle de rechargements.
 *
 * Garde : au plus un rechargement par page toutes les 30 s (chemin et heure gardés dans
 * sessionStorage). Elle n'est jamais effacée quand une autre page se charge bien : dans le
 * back-office, la mise en page se charge avant la page demandée, et l'effacer ici relançait
 * les rechargements sans fin.
 */
const CLE = 'babi-rechargement-version';
const DELAI_MS = 30000;

export function estErreurDeChargement(erreur) {
  if (!erreur) return false;
  return erreur.name === 'ChunkLoadError'
    || erreur.code === 'CSS_CHUNK_LOAD_FAILED'
    || /Loading (CSS )?chunk .+ failed/i.test(String(erreur.message || ''));
}

export function avecRechargement(importer) {
  return importer().catch((erreur) => {
    if (!estErreurDeChargement(erreur)) throw erreur;
    let recharger = false; // sans stockage, pas de garde contre une boucle : on ne recharge pas
    try {
      const chemin = window.location.pathname;
      const garde = JSON.parse(sessionStorage.getItem(CLE) || 'null');
      recharger = !garde || garde.chemin !== chemin || Date.now() - garde.t > DELAI_MS;
      if (recharger) sessionStorage.setItem(CLE, JSON.stringify({ chemin, t: Date.now() }));
    } catch { recharger = false; }
    if (!recharger) throw erreur;
    window.location.reload();
    return new Promise(() => {}); // la page se recharge : rien à afficher d'ici là
  });
}

export const pageALaDemande = (importer) => lazy(() => avecRechargement(importer));
