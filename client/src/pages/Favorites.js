import React from 'react';
import { Link } from 'react-router-dom';

import { useFavorites } from '../context/FavoritesContext';
import { useResidences } from '../context/ResidencesContext';
import ResidenceCard from '../components/ResidenceCard';
import useEtablissement from '../hooks/useEtablissement';
import './Favorites.css';
import useSeo from '../hooks/useSeo';
import useLangue from '../i18n';

const Favorites = () => {
  const { t } = useLangue();
  useSeo({ titre: t('Mes favoris'), indexer: false });
  const { favorites, favoriteIds, surCompte } = useFavorites();
  const { loading } = useResidences();
  const { email: EMAIL } = useEtablissement();

  // Favoris enregistrés, catalogue pas encore chargé
  if (loading && favoriteIds.length > 0) {
    return <div className="favorites-page"><div className="container"><p className="page-chargement" role="status">{t('Chargement de vos favoris…')}</p></div></div>;
  }

  if (favorites.length === 0) {
    return (
      <div className="favorites-page">
        <div className="container">
          <div className="empty-favorites">
            <div className="empty-icon">💔</div>
            <h1>{t('Aucun favori pour le moment')}</h1>
            <p>
              {t('Vous n\'avez pas encore ajouté de résidences à vos favoris. Parcourez nos résidences et ajoutez celles qui vous plaisent !')}
            </p>
            <Link to="/residences" className="btn btn-primary btn-large">
              {t('Découvrir nos résidences')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="favorites-page">
      <div className="container">
        {/* En-tête */}
        <div className="page-header">
          <h1>{t('Mes favoris')}</h1>
          <p>
            {t(favorites.length > 1 ? '{n} résidences dans vos favoris' : '{n} résidence dans vos favoris', { n: favorites.length })}
          </p>
          <p className="favoris-sync">
            {surCompte
              ? t('Connecté à votre compte : vos favoris vous suivent sur tous vos appareils.')
              : t('Vos favoris sont gardés sur cet appareil. Connectez-vous à votre compte (lien reçu lors d’une réservation) pour les retrouver partout.')}
          </p>
        </div>

        {/* Grille des favoris */}
        <div className="rc-grille">
          {favorites.map((residence) => (
            <ResidenceCard key={residence.id} residence={residence} />
          ))}
        </div>

        {/* Actions supplémentaires */}
        <div className="favorites-actions">
          <div className="actions-content">
            <h3>{t('Besoin d\'aide pour choisir ?')}</h3>
            <p>
              {t('Comparez vos résidences favorites et contactez-nous pour des conseils personnalisés.')}
            </p>
            <div className="action-buttons">
              <Link to="/residences" className="btn btn-secondary">
                {t('Voir toutes les résidences')}
              </Link>
              {EMAIL && (
                <a href={`mailto:${EMAIL}`} className="btn btn-outline">
                  {t('Nous contacter')}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Favorites;
