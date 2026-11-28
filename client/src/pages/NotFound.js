import React from 'react';
import { Link } from 'react-router-dom';
import useLangue from '../i18n';
import './NotFound.css';

/** Page affichée pour une adresse inconnue (ou une résidence introuvable). */
const NotFound = ({ titre = 'Page introuvable', message = 'Cette adresse ne correspond à aucune page du site. Le lien est peut-être incomplet ou la page a été déplacée.' }) => {
  const { t } = useLangue();
  return (
  <div className="not-found">
    <div className="not-found-carte">
      <p className="not-found-code" aria-hidden="true">404</p>
      <h1>{t(titre)}</h1>
      <p>{t(message)}</p>
      <div className="not-found-actions">
        <Link to="/residences" className="btn btn-primary">{t('Voir les résidences')}</Link>
        <Link to="/" className="btn btn-outline">{t('Accueil')}</Link>
      </div>
    </div>
  </div>
  );
};

export default NotFound;
