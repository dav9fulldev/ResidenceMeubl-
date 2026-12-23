import { lazy } from 'react';

/**
 * Pages chargées à la demande, qui survivent à une mise en ligne.
 *
 * Après une mise en ligne, un onglet resté ouvert demande les fichiers de l'ancienne version,
 * qui n'existent plus : la page ne peut pas se charger. Dans ce cas, on recharge une fois
 * pour récupérer la nouvelle version. Si le fichier manque encore après le rechargement
 * (vraie panne), l'erreur remonte et l'écran « Un problème est survenu » s'affiche :
 * jamais de boucle de rechargements.
 */
const CLE = 'babi-rechargement-version';

export function estErreurDeChargement(erreur) {
  if (!erreur) return false;
  return erreur.name === 'ChunkLoadError'
    || erreur.code === 'CSS_CHUNK_LOAD_FAILED'
    || /Loading (CSS )?chunk .+ failed/i.test(String(erreur.message || ''));
}

export function avecRechargement(importer) {
  return importer().then(
    (module) => {
      try { sessionStorage.removeItem(CLE); } catch { /* stockage indisponible */ }
      return module;
    },
    (erreur) => {
      if (!estErreurDeChargement(erreur)) throw erreur;
      let dejaRecharge = true; // sans stockage, on ne recharge pas (pas de garde contre une boucle)
      try {
        dejaRecharge = sessionStorage.getItem(CLE) === window.location.pathname;
        sessionStorage.setItem(CLE, window.location.pathname);
      } catch { /* stockage indisponible */ }
      if (dejaRecharge) throw erreur;
      window.location.reload();
      return new Promise(() => {}); // la page se recharge : rien à afficher d'ici là
    },
  );
}

export const pageALaDemande = (importer) => lazy(() => avecRechargement(importer));
