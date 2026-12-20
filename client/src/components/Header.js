import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useFavorites } from '../context/FavoritesContext';
import { FaHeart, FaBars, FaTimes, FaSearch, FaMoon, FaSun } from 'react-icons/fa';
import useTheme from '../hooks/useTheme';
import LogoBabi from './LogoBabi';
import { getClientToken } from '../config/api';
import useLangue from '../i18n';
import './Header.css';


/**
 * Drapeau de la langue proposée (dessiné en SVG : les émojis drapeaux ne s'affichent pas sous Windows).
 * Décoratif : le bouton porte déjà son nom (aria-label).
 */
const Drapeau = ({ langue }) => (langue === 'en' ? (
  <svg className="drapeau" viewBox="0 0 60 30" aria-hidden="true" focusable="false">
    <clipPath id="drapeau-uk-cadre"><path d="M0,0 v30 h60 v-30 z" /></clipPath>
    <clipPath id="drapeau-uk-diag"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" /></clipPath>
    <g clipPath="url(#drapeau-uk-cadre)">
      <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" clipPath="url(#drapeau-uk-diag)" stroke="#C8102E" strokeWidth="4" />
      <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
      <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
    </g>
  </svg>
) : (
  <svg className="drapeau" viewBox="0 0 3 2" aria-hidden="true" focusable="false">
    <rect width="1" height="2" x="0" fill="#0055A4" />
    <rect width="1" height="2" x="1" fill="#fff" />
    <rect width="1" height="2" x="2" fill="#EF4135" />
  </svg>
));

const Header = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { favorites } = useFavorites();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { t, langue, setLangue } = useLangue();
  // « Mes réservations » n'est pas proposé au public : seulement au client qui a une session sur
  // cet appareil (après une réservation, une connexion ou le lien d'un email). Relu à chaque page.
  const clientConnu = Boolean(getClientToken()) || location.pathname === '/mes-reservations';

  // Fermer le menu à chaque changement de page, et bloquer le défilement derrière le menu ouvert
  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [isMenuOpen]);

  const toggleMenu = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  const toggleSearch = () => {
    setIsSearchOpen(!isSearchOpen);
  };

  const closeMenu = () => {
    setIsMenuOpen(false);
  };

  const isActive = (path) => {
    return location.pathname === path;
  };

  return (
    <header className="header">
      <div className="header-container">
        <div className="logo">
          <Link to="/" onClick={closeMenu} aria-label={t('BABI RESIDENCE, accueil')}>
            <LogoBabi className="logo-image" />
            <span className="logo-texte">
              <b>BABI</b>
              <small>RESIDENCE</small>
            </span>
          </Link>
        </div>

        <nav className={`nav-menu ${isMenuOpen ? 'active' : ''}`}>
          <ul className="nav-list">
            <li className="nav-item">
              <Link 
                to="/" 
                className={`nav-link ${isActive('/') ? 'active' : ''}`}
                onClick={closeMenu}
              >
                {t('Accueil')}
              </Link>
            </li>
            <li className="nav-item">
              <Link 
                to="/residences" 
                className={`nav-link ${isActive('/residences') ? 'active' : ''}`}
                onClick={closeMenu}
              >
                {t('Résidences')}
              </Link>
            </li>
            <li className="nav-item">
              <Link 
                to="/favorites" 
                className={`nav-link ${isActive('/favorites') ? 'active' : ''}`}
                onClick={closeMenu}
              >
                <FaHeart className="favorites-icon" />
                {t('Favoris')}
                {favorites.length > 0 && (
                  <span className="favorites-count">{favorites.length}</span>
                )}
              </Link>
            </li>
            {clientConnu && (
              <li className="nav-item">
                <Link
                  to="/mes-reservations"
                  className={`nav-link ${isActive('/mes-reservations') ? 'active' : ''}`}
                  onClick={closeMenu}
                >
                  {t('Mes réservations')}
                </Link>
              </li>
            )}
            <li className="nav-item nav-item-hote">
              <Link to="/devenir-partenaire" className={`nav-link ${isActive('/devenir-partenaire') ? 'active' : ''}`} onClick={closeMenu}>
                {t('Devenir partenaire')}
              </Link>
            </li>
          </ul>
        </nav>

        <div className="header-actions">
          {/* Espace des partenaires (gestionnaires de résidences) */}
          <Link to="/devenir-partenaire" className="header-hote" onClick={closeMenu}>{t('Devenir partenaire')}</Link>
          <button
            type="button"
            className="langue-toggle"
            onClick={() => setLangue(langue === 'fr' ? 'en' : 'fr')}
            aria-label={langue === 'fr' ? 'View the site in English' : 'Voir le site en français'}
            title={langue === 'fr' ? 'English' : 'Français'}
            lang={langue === 'fr' ? 'en' : 'fr'}
          >
            <Drapeau langue={langue === 'fr' ? 'en' : 'fr'} />
          </button>
          <button
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t('Passer en mode clair') : t('Passer en mode sombre')}
            title={theme === 'dark' ? t('Mode clair') : t('Mode sombre')}
          >
            {theme === 'dark' ? <FaSun /> : <FaMoon />}
          </button>

          <button 
            className="search-toggle"
            onClick={toggleSearch}
            aria-label={t('Rechercher')}
          >
            <FaSearch />
          </button>
          
          <button 
            className="mobile-menu-toggle"
            onClick={toggleMenu}
            aria-label={isMenuOpen ? t('Fermer le menu') : t('Ouvrir le menu')}
            aria-expanded={isMenuOpen}
          >
            {isMenuOpen ? <FaTimes /> : <FaBars />}
          </button>
        </div>
      </div>

      {/* Barre de recherche */}
      {isSearchOpen && (
        <div className="search-bar">
          <div className="search-container">
            <input
              type="text"
              placeholder={t('Rechercher une résidence, ville ou quartier...')}
              className="search-input"
            />
            <button className="search-button">
              <FaSearch />
            </button>
          </div>
        </div>
      )}
    </header>
  );
};

export default Header;
