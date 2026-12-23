import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FaCalendarAlt, FaTimes, FaList, FaMapMarkedAlt } from 'react-icons/fa';
import { API_ENDPOINTS } from '../config/api';
import { useResidences } from '../context/ResidencesContext';
import SmartSearch, { CriteresCompris } from '../components/SmartSearch';
import ResidenceCard from '../components/ResidenceCard';
import { pageALaDemande } from '../utils/chargerPage';

// Carte chargée seulement quand on l'ouvre (Leaflet)
const CarteResidences = pageALaDemande(() => import(/* webpackChunkName: "carte" */ '../components/CarteResidences'));
import { scoreIci } from '../utils/booster';
import './Residences.css';
import useSeo from '../hooks/useSeo';
import useLangue from '../i18n';

const Residences = () => {
  const { t, locale, pluriel } = useLangue();
  useSeo({ titre: t('Nos résidences meublées à Abidjan'), description: t('Appartements et villas meublés à Abidjan, vérifiés par notre équipe : comparez les prix, les quartiers et les avis, réservez en ligne.') });
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState({
    priceMin: '',
    priceMax: '',
    bedrooms: '',
    city: '',
    availability: ''
  });
  const [showFilters, setShowFilters] = useState(false);
  // Résultat de la recherche intelligente (null = liste classique)
  const [aiResult, setAiResult] = useState(null);
  const { residences, searchResidences } = useResidences();
  const [filteredResidences, setFilteredResidences] = useState(residences);

  // Critères venus de la recherche de l'accueil : dates, personnes, quartier
  const [params, setParams] = useSearchParams();
  const arrivee = params.get('arrivee') || '';
  const depart = params.get('depart') || '';
  const personnes = Number(params.get('personnes')) || 0;
  const quartier = params.get('quartier') || '';
  const vueCarte = params.get('vue') === 'carte';
  const changerVue = (carte) => setParams((p) => { const n = new URLSearchParams(p); if (carte) n.set('vue', 'carte'); else n.delete('vue'); return n; }, { replace: true });
  // Type de séjour (liens du pied de page) : court, long, standing
  const sejour = ['court', 'long', 'standing'].includes(params.get('sejour')) ? params.get('sejour') : '';
  const [libres, setLibres] = useState(null); // ids libres sur les dates (null = pas de dates)
  const [verifDates, setVerifDates] = useState(false);

  useEffect(() => {
    if (!arrivee || !depart) { setLibres(null); return undefined; }
    let actif = true;
    setVerifDates(true);
    fetch(`${API_ENDPOINTS.residences.available}?arrivee=${arrivee}&depart=${depart}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (actif) setLibres(j?.data?.ids ? new Set(j.data.ids.map(Number)) : null); })
      .catch(() => { if (actif) setLibres(null); })
      .finally(() => { if (actif) setVerifDates(false); });
    return () => { actif = false; };
  }, [arrivee, depart]);

  // Standing : le quart des résidences les plus chères du catalogue (aucun seuil écrit en dur)
  const prixTries = residences.map(r => Number(r.price)).filter(Boolean).sort((a, b) => a - b);
  const seuilStanding = prixTries.length ? prixTries[Math.floor(prixTries.length * 0.75)] : Infinity;
  const SEJOURS = {
    court: { libelle: 'Courte durée (dès 1 à 3 nuits)', ok: (r) => (r.availability?.minStay || 1) <= 3 },
    long: { libelle: 'Longue durée (un mois et plus)', ok: (r) => (r.availability?.maxStay || 30) >= 28 },
    standing: { libelle: 'Résidences de standing', ok: (r) => Number(r.price) >= seuilStanding },
  };
  const criteresSejour = (r) => !sejour || SEJOURS[sejour].ok(r);
  const criteres = (r) => (!libres || libres.has(Number(r.id)))
    && (!personnes || Number(r.maxGuests) >= personnes)
    && (!quartier || r.neighborhood === quartier)
    && criteresSejour(r);
  const effacerCriteres = () => setParams({}, { replace: true });
  const dateLisible = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
  const requete = new URLSearchParams(Object.entries({ arrivee, depart, personnes: personnes || '' }).filter(([, v]) => v)).toString();

  // Filtrage en direct pour un ou deux mots (« Cocody », « studio »).
  // Une phrase complète n'est pas filtrée mot à mot : elle part à l'IA avec Entrée.
  const motsSignificatifs = searchQuery.trim().split(/\s+/).filter(m => m.length > 2);
  const estUnePhrase = motsSignificatifs.length > 2;
  const rechercheDirecte = estUnePhrase ? '' : searchQuery;

  useEffect(() => {
    setFilteredResidences(searchResidences(rechercheDirecte, filters));
  }, [rechercheDirecte, filters, searchResidences, residences]);

  // Liste affichée : résultats IA (ou suggestions proches), auxquels s'appliquent aussi les filtres
  const idsFiltres = new Set(searchResidences('', filters).map(r => r.id));
  const displayed = aiResult
    ? (aiResult.resultats.length > 0 ? aiResult.resultats : aiResult.suggestions).filter(r => idsFiltres.has(r.id))
    : filteredResidences;
  // Recherche en cours : un booster ciblé (quartier / ville) ne s'applique qu'ici ; l'ordre de l'IA est conservé
  const contexte = { ville: filters.city, quartier, texte: rechercheDirecte };
  const filtrees = displayed.filter(criteres);
  const affichees = aiResult ? filtrees : [...filtrees].sort((a, b) => scoreIci(b, contexte) - scoreIci(a, contexte));
  const activeFilters = Object.values(filters).filter(v => v !== '' && v !== null && v !== undefined).length;

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const clearFilters = () => {
    setFilters({
      priceMin: '',
      priceMax: '',
      bedrooms: '',
      city: '',
      availability: ''
    });
    setSearchQuery('');
    setAiResult(null);
    setParams({}, { replace: true });
  };

  const cities = [...new Set(residences.map(r => r.city))];
  const bedroomOptions = [1, 2, 3, 4, 5];

  return (
    <div className="residences-page">
      <div className="container">
        {/* En-tête de la page */}
        <div className="page-header">
          <h1>{t('Nos résidences')}</h1>
          <p>{t("Découvrez notre sélection de résidences meublées d'exception")}</p>
        </div>

        {/* Barre de recherche unique : filtrage en direct + IA (Entrée, Trouver, micro) */}
        <SmartSearch
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onResult={setAiResult}
          active={Boolean(aiResult)}
          onToggleFilters={() => setShowFilters(v => !v)}
          filtersOpen={showFilters}
          activeFilters={activeFilters}
        />

        {/* Panneau de filtres */}
        {showFilters && (
          <div className="filters-panel">
            <div className="filters-grid">
              <div className="filter-group">
                <label>{t('Prix minimum (FCFA)')}</label>
                <input
                  type="number"
                  name="priceMin"
                  value={filters.priceMin}
                  onChange={handleFilterChange}
                  placeholder="0"
                  className="filter-input"
                />
              </div>

              <div className="filter-group">
                <label>{t('Prix maximum (FCFA)')}</label>
                <input
                  type="number"
                  name="priceMax"
                  value={filters.priceMax}
                  onChange={handleFilterChange}
                  placeholder="100000"
                  className="filter-input"
                />
              </div>

              <div className="filter-group">
                <label>{t('Nombre de chambres')}</label>
                <select
                  name="bedrooms"
                  value={filters.bedrooms}
                  onChange={handleFilterChange}
                  className="filter-select"
                >
                  <option value="">{t('Toutes')}</option>
                  {bedroomOptions.map(num => (
                    <option key={num} value={num}>{t('{n}+ chambres', { n: num })}</option>
                  ))}
                </select>
              </div>

              <div className="filter-group">
                <label>{t('Ville')}</label>
                <select
                  name="city"
                  value={filters.city}
                  onChange={handleFilterChange}
                  className="filter-select"
                >
                  <option value="">{t('Toutes les villes')}</option>
                  {cities.map(city => (
                    <option key={city} value={city}>{city}</option>
                  ))}
                </select>
              </div>

              <div className="filter-group">
                <label>{t('Disponibilité')}</label>
                <select
                  name="availability"
                  value={filters.availability}
                  onChange={handleFilterChange}
                  className="filter-select"
                >
                  <option value="">{t('Toutes les disponibilités')}</option>
                  <option value="disponible">{t('Disponible')}</option>
                  <option value="occupé">{t('Occupé')}</option>
                  <option value="réservé">{t('Réservé')}</option>
                  <option value="maintenance">{t('Maintenance')}</option>
                </select>
              </div>
            </div>

            <div className="filters-actions">
              <button className="btn btn-secondary" onClick={clearFilters}>
                {t('Effacer les filtres')}
              </button>
            </div>
          </div>
        )}

        {/* Résultats de recherche */}
        {aiResult ? (
          <CriteresCompris result={aiResult} count={displayed.length} />
        ) : (
        <div className="results-info">
          <p>
            {t(filteredResidences.length > 1 ? '{n} résidences trouvées' : '{n} résidence trouvée', { n: filteredResidences.length })}
            {rechercheDirecte && t(' pour "{texte}"', { texte: rechercheDirecte })}
            {estUnePhrase && t(' · appuyez sur Entrée pour lancer la recherche intelligente ✨')}
          </p>
        </div>
        )}

        {(arrivee || personnes || quartier || sejour) && (
          <div className="criteres-actifs" role="status">
            <FaCalendarAlt aria-hidden="true" />
            <p>
              {arrivee && depart ? <>{t('Libres du')} <b>{dateLisible(arrivee)}</b> {t('au')} <b>{dateLisible(depart)}</b></> : t('Toutes dates')}
              {personnes ? <> · <b>{pluriel(personnes, 'personne', 'personnes')}</b></> : null}
              {quartier ? <> · <b>{quartier}</b></> : null}
              {sejour ? <> · <b>{t(SEJOURS[sejour].libelle)}</b></> : null}
              {verifDates ? ` · ${t('vérification…')}` : ` · ${pluriel(affichees.length, 'résultat', 'résultats')}`}
            </p>
            <button type="button" className="criteres-effacer" onClick={effacerCriteres}><FaTimes aria-hidden="true" /> {t('Effacer')}</button>
          </div>
        )}

        {/* Liste ou carte */}
        <div className="vue-choix" role="group" aria-label={t('Affichage')}>
          <button type="button" className={!vueCarte ? 'actif' : ''} aria-pressed={!vueCarte} onClick={() => changerVue(false)}><FaList aria-hidden="true" /> {t('Liste')}</button>
          <button type="button" className={vueCarte ? 'actif' : ''} aria-pressed={vueCarte} onClick={() => changerVue(true)}><FaMapMarkedAlt aria-hidden="true" /> {t('Carte')}</button>
        </div>

        {vueCarte && affichees.length > 0 && (
          <Suspense fallback={<p className="carte-note">{t('Chargement de la carte…')}</p>}>
            <CarteResidences residences={affichees} requete={requete} />
          </Suspense>
        )}

        {/* Grille des résidences */}
        {vueCarte && affichees.length > 0 ? null : affichees.length > 0 ? (
          <div className="rc-grille">
            {affichees.map((residence, index) => (
              <ResidenceCard
                key={residence.id}
                residence={residence}
                contexte={contexte}
                eager={index < 3}
                requete={requete}
                libreAuxDates={Boolean(libres)}
                badge={aiResult?.mode === 'ia' && aiResult.resultats.length > 0
                  ? (residence.id === displayed[0].id
                    ? `✨ ${t('Meilleur choix')}`
                    : `✨ ${t('Correspondance {pct} %', { pct: Math.round(Math.max(0, residence.score) / displayed[0].score * 100) })}`)
                  : null}
              />
            ))}
          </div>
        ) : (
          <div className="no-results">
            <div className="no-results-content">
              <h3>{t('Aucune résidence trouvée')}</h3>
              <p>
                {searchQuery 
                  ? t('Aucune résidence ne correspond à votre recherche "{texte}"', { texte: searchQuery })
                  : t('Aucune résidence ne correspond à vos critères de filtrage')
                }
              </p>
              <button className="btn btn-primary" onClick={clearFilters}>
                {t('Effacer les filtres')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Residences;
