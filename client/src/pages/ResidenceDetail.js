import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import useSeo from '../hooks/useSeo';
import useDevis from '../hooks/useDevis';
import {
  FaStar, FaBed, FaBath, FaUsers, FaMapMarkerAlt, FaArrowLeft, FaCheck, FaHeart, FaRegHeart,
  FaChevronLeft, FaChevronRight, FaWifi, FaSnowflake, FaUtensils, FaShieldAlt, FaParking, FaLeaf,
  FaSwimmingPool, FaArrowsAltV, FaTv, FaFan, FaConciergeBell, FaDumbbell, FaPaintBrush, FaMountain,
  FaChair, FaTimes, FaImages, FaShower,
} from 'react-icons/fa';
import { useResidences } from '../context/ResidencesContext';
import { useFavorites } from '../context/FavoritesContext';
import AvailabilityStatus from '../components/AvailabilityStatus';
import SimilarResidences from '../components/SimilarResidences';
import SignalerAnnonce from '../components/SignalerAnnonce';
import { AvisResidence } from '../components/Avis';
import { compterVisite } from '../utils/statistiques';
import NotFound from './NotFound';
import AlerteDisponibilite from '../components/AlerteDisponibilite';
import useLangue from '../i18n';
import './ResidenceDetail.css';

// Icône d'un équipement d'après son nom
const ICONES_EQUIPEMENTS = [
  [/wifi|internet/i, FaWifi], [/clim/i, FaSnowflake], [/cuisine/i, FaUtensils], [/s[ée]curit|gardien/i, FaShieldAlt],
  [/parking|garage/i, FaParking], [/jardin/i, FaLeaf], [/piscine/i, FaSwimmingPool], [/ascenseur/i, FaArrowsAltV],
  [/tv|t[ée]l[ée]/i, FaTv], [/ventil/i, FaFan], [/concierg|service/i, FaConciergeBell], [/sport|gym/i, FaDumbbell],
  [/d[ée]co/i, FaPaintBrush], [/vue/i, FaMountain], [/terrasse|balcon/i, FaChair], [/douche|bain/i, FaShower],
];
const iconeEquipement = (nom) => (ICONES_EQUIPEMENTS.find(([re]) => re.test(nom))?.[1]) || FaCheck;

const ResidenceDetail = () => {
  const { t, locale, fcfa, pluriel } = useLangue();
  const { id } = useParams();
  const navigate = useNavigate();
  const { getResidenceById, loading } = useResidences();
  const [activeImage, setActiveImage] = useState(0);
  const [visionneuse, setVisionneuse] = useState(false);
  const [params] = useSearchParams();
  const aujourdHui = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const [dates, setDates] = useState({ arrivee: params.get('arrivee') || '', depart: params.get('depart') || '', personnes: params.get('personnes') || '' });
  const { addToFavorites, removeFromFavorites, isFavorite } = useFavorites();

  const residence = loading ? null : getResidenceById(id);
  const devis = useDevis(residence?.id, dates.arrivee, dates.depart);
  // Visite de la fiche (résultats des boosters)
  useEffect(() => { if (residence?.id) compterVisite(residence.id); }, [residence?.id]);

  useEffect(() => {
    setActiveImage(0);
    window.scrollTo(0, 0);
  }, [id]);

  // Visionneuse plein écran : flèches du clavier et Échap
  useEffect(() => {
    if (!visionneuse) return undefined;
    const n = residence?.images?.length || 1;
    const touche = (e) => {
      if (e.key === 'Escape') setVisionneuse(false);
      if (e.key === 'ArrowRight') setActiveImage(i => (i + 1) % n);
      if (e.key === 'ArrowLeft') setActiveImage(i => (i - 1 + n) % n);
    };
    document.addEventListener('keydown', touche);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', touche); document.body.style.overflow = ''; };
  }, [visionneuse, residence]);

  // Référencement : titre, description et fiche « hébergement » pour Google (note issue des avis)
  useSeo(residence ? {
    titre: `${residence.name}${residence.neighborhood ? ` – ${residence.neighborhood}` : ''}`,
    description: `${fcfa(residence.price)} ${t('la nuit')} · ${pluriel(residence.bedrooms, 'chambre', 'chambres')} · ${pluriel(residence.maxGuests, 'personne', 'personnes')}. ${residence.description || ''}`.slice(0, 200),
    donnees: {
      '@context': 'https://schema.org',
      '@type': 'Accommodation',
      name: residence.name,
      description: residence.description || undefined,
      url: `${window.location.origin}/residence/${residence.id}`,
      image: (residence.images || []).slice(0, 6),
      numberOfRooms: residence.bedrooms || undefined,
      numberOfBathroomsTotal: residence.bathrooms || undefined,
      occupancy: residence.maxGuests ? { '@type': 'QuantitativeValue', maxValue: residence.maxGuests } : undefined,
      address: { '@type': 'PostalAddress', addressLocality: residence.location || undefined, streetAddress: residence.neighborhood || undefined, addressCountry: 'CI' },
      amenityFeature: (residence.amenities || []).slice(0, 20).map(a => ({ '@type': 'LocationFeatureSpecification', name: String(a), value: true })),
      ...(residence.rating && residence.reviews ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(residence.rating), reviewCount: Number(residence.reviews), bestRating: 5, worstRating: 1 } } : {}),
      offers: { '@type': 'Offer', price: Number(residence.price), priceCurrency: 'XOF', availability: residence.availability?.status === 'maintenance' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock' },
    },
  } : { titre: t('Résidence') });

  if (loading) {
    return (
      <div className="residence-detail-page" aria-busy="true">
        <div className="container">
          <div className="rd-squelette rd-squelette-titre" />
          <div className="rd-squelette rd-squelette-photo" />
          <p className="rd-chargement">{t('Chargement de la résidence…')}</p>
        </div>
      </div>
    );
  }

  if (!residence) {
    return <NotFound titre={t('Résidence introuvable')} message={t("Cette résidence n'existe pas ou n'est plus proposée. Découvrez nos autres résidences disponibles.")} />;
  }

  const favori = isFavorite(residence.id);
  const images = residence.images?.length ? residence.images : [];
  const enMaintenance = residence.availability?.status === 'maintenance';
  const minStay = residence.availability?.minStay || 1;
  const nuits = dates.arrivee && dates.depart && dates.depart > dates.arrivee
    ? Math.round((Date.parse(`${dates.depart}T00:00:00Z`) - Date.parse(`${dates.arrivee}T00:00:00Z`)) / 86400000) : 0;
  const reserver = () => {
    const q = new URLSearchParams({ residence: residence.id });
    if (dates.arrivee && dates.depart && dates.depart > dates.arrivee) { q.set('arrivee', dates.arrivee); q.set('depart', dates.depart); }
    if (dates.personnes) q.set('personnes', dates.personnes);
    navigate(`/reservation?${q.toString()}`);
  };
  const departMin = (() => {
    if (!dates.arrivee) return aujourdHui;
    const d = new Date(`${dates.arrivee}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + minStay);
    return d.toISOString().slice(0, 10);
  })();
  const ouvrir = (i) => { setActiveImage(i); setVisionneuse(true); };
  const basculerFavori = () => (favori ? removeFromFavorites(residence.id) : addToFavorites(residence));
  const changerImage = (pas) => setActiveImage(i => (i + pas + images.length) % images.length);
  const prix = `${Number(residence.price).toLocaleString(locale())} ${residence.currency || 'FCFA'}`;

  return (
    <div className="residence-detail-page">
      <div className="container">
        <Link to="/residences" className="rd-retour">
          <FaArrowLeft aria-hidden="true" /> {t('Toutes les résidences')}
        </Link>

        {/* En-tête */}
        <header className="rd-entete">
          <div>
            <h1>{residence.name}</h1>
            <p className="rd-sous-titre">
              {residence.rating ? (
                <a className="rd-note" href="#avis"><FaStar aria-hidden="true" /> {Number(residence.rating).toLocaleString(locale())}{residence.reviews ? ` · ${(Number(residence.reviews) === 1 ? t('1 avis') : t('{n} avis', { n: residence.reviews }))}` : ''}</a>
              ) : null}
              <span><FaMapMarkerAlt aria-hidden="true" /> {residence.location}{residence.neighborhood ? `, ${residence.neighborhood}` : ''}</span>
              {residence.reference && <span className="rd-ref">{t('Réf.')} {residence.reference}</span>}
            </p>
            <p className="rd-proprietaire">
              <span className="rd-verifiee"><FaShieldAlt aria-hidden="true" /> {t('Résidence vérifiée')}</span>
              {residence.company?.nom && <>{t('Proposé par')} <b>{residence.company.nom}</b></>}
              {residence.company?.note ? <span className="rd-partenaire-note"><FaStar aria-hidden="true" /> {t(Number(residence.company.nombreAvis) === 1 ? "{note} sur l'ensemble de ses résidences (1 avis)" : "{note} sur l'ensemble de ses résidences ({n} avis)", { note: Number(residence.company.note).toLocaleString(locale()), n: residence.company.nombreAvis })}</span> : null}
              {residence.company?.recommande && <span className="rc-recommande">{t('Partenaire recommandé')}</span>}
              {residence.sponsored && <span className="rd-sponsorise">{t('Sponsorisé')}</span>}
            </p>
          </div>
          <button
            type="button"
            className={`rd-favori ${favori ? 'actif' : ''}`}
            onClick={basculerFavori}
            aria-pressed={favori}
          >
            {favori ? <FaHeart aria-hidden="true" /> : <FaRegHeart aria-hidden="true" />}
            <span>{favori ? t('Dans vos favoris') : t('Ajouter aux favoris')}</span>
          </button>
        </header>

        {/* Galerie en mosaïque */}
        {images.length > 0 && (
          <div className={`rd-mosaique n${Math.min(images.length, 5)}`}>
            {images.slice(0, 5).map((image, i) => (
              <button type="button" key={i} className={`rd-tuile t${i}`} onClick={() => ouvrir(i)} aria-label={t('Agrandir la photo {i} sur {n}', { i: i + 1, n: images.length })}>
                <img src={image} alt={i === 0 ? residence.name : ''} loading={i === 0 ? 'eager' : 'lazy'} />
                {i === 4 && images.length > 5 && <span className="rd-plus">+{images.length - 5}</span>}
              </button>
            ))}
            <button type="button" className="rd-toutes" onClick={() => ouvrir(0)}><FaImages aria-hidden="true" /> {pluriel(images.length, 'photo', 'photos')}</button>
          </div>
        )}

        {/* Visionneuse plein écran */}
        {visionneuse && images.length > 0 && (
          <div className="rd-visionneuse" role="dialog" aria-modal="true" aria-label={t('Photos de {nom}', { nom: residence.name })} onClick={() => setVisionneuse(false)}>
            <button type="button" className="rd-v-fermer" onClick={() => setVisionneuse(false)} aria-label={t('Fermer')}><FaTimes /></button>
            <img src={images[activeImage]} alt={t('{nom}, photo {i} sur {n}', { nom: residence.name, i: activeImage + 1, n: images.length })} onClick={(e) => e.stopPropagation()} />
            {images.length > 1 && (
              <>
                <button type="button" className="rd-fleche gauche" onClick={(e) => { e.stopPropagation(); changerImage(-1); }} aria-label={t('Photo précédente')}><FaChevronLeft /></button>
                <button type="button" className="rd-fleche droite" onClick={(e) => { e.stopPropagation(); changerImage(1); }} aria-label={t('Photo suivante')}><FaChevronRight /></button>
              </>
            )}
            <span className="rd-v-compteur">{activeImage + 1} / {images.length}</span>
          </div>
        )}

        <div className="rd-colonnes">
          <div className="rd-principal">
            {/* Caractéristiques */}
            <ul className="rd-specs">
              <li><FaBed aria-hidden="true" /><strong>{residence.bedrooms}</strong> {t(residence.bedrooms > 1 ? 'chambres' : 'chambre')}</li>
              <li><FaBath aria-hidden="true" /><strong>{residence.bathrooms}</strong> {t(residence.bathrooms > 1 ? 'salles de bain' : 'salle de bain')}</li>
              <li><FaUsers aria-hidden="true" /><strong>{residence.maxGuests}</strong> {t(residence.maxGuests > 1 ? 'personnes max' : 'personne max')}</li>
              {residence.area && <li><span className="rd-m2" aria-hidden="true">m²</span><strong>{residence.area}</strong> m²</li>}
            </ul>

            <section className="rd-section">
              <h2>{t('Description')}</h2>
              <p>{residence.description}</p>
            </section>

            {residence.amenities?.length > 0 && (
              <section className="rd-section">
                <h2>{t('Équipements et services')}</h2>
                <ul className="rd-equipements">
                  {residence.amenities.map((amenity, index) => {
                    const Icone = iconeEquipement(amenity);
                    return <li key={index}><span className="rd-eq-icone"><Icone aria-hidden="true" /></span>{amenity}</li>;
                  })}
                </ul>
              </section>
            )}

            <section className="rd-section">
              <h2>{t('Emplacement')}</h2>
              <p className="rd-lieu"><FaMapMarkerAlt aria-hidden="true" /> {residence.location}<br />
                <span>{[residence.neighborhood, residence.city].filter(Boolean).join(', ')}</span>
              </p>
            </section>

            <AvisResidence residenceId={residence.id} />
          </div>

          {/* Réservation (colonne qui reste visible sur ordinateur) */}
          <aside className="rd-reservation" aria-label={t('Réservation')}>
            <p className="rd-prix"><strong>{prix}</strong> / {t(residence.period || 'nuit')}</p>
            <p className="rd-prix-note">{residence.rates?.saisons?.length ? t('Prix de base par nuit (varie selon la saison)') : t('Prix par nuit')}, {t('taxes incluses · séjour de {min} à {max} nuits', { min: minStay, max: residence.availability?.maxStay || 30 })}</p>
            {!enMaintenance && (
              <div className="rd-choix">
                <label><span>{t('Arrivée')}</span><input type="date" min={aujourdHui} value={dates.arrivee}
                  onChange={(e) => setDates(d => ({ ...d, arrivee: e.target.value, depart: d.depart && d.depart <= e.target.value ? '' : d.depart }))} /></label>
                <label><span>{t('Départ')}</span><input type="date" min={departMin} value={dates.depart} onChange={(e) => setDates(d => ({ ...d, depart: e.target.value }))} /></label>
                <label className="large"><span>{t('Personnes')}</span>
                  <select value={dates.personnes} onChange={(e) => setDates(d => ({ ...d, personnes: e.target.value }))}>
                    <option value="">{t('Choisir')}</option>
                    {Array.from({ length: residence.maxGuests || 4 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{pluriel(n, 'personne', 'personnes')}</option>)}
                  </select>
                </label>
              </div>
            )}
            {nuits > 0 && (
              <>
                <p className="rd-total"><span>{devis?.reduction ? <s>{fcfa(devis.sousTotal)}</s> : pluriel(nuits, 'nuit', 'nuits')}</span><b>{fcfa(devis?.total ?? nuits * Number(residence.price))}</b></p>
                {devis?.reduction && <p className="rd-reduction">{devis.reduction.libelle}</p>}
                {devis?.lignes?.some(l => l.libelle !== 'Tarif normal') && <p className="rd-prix-note">{t('Inclut un tarif de saison ({saisons}).', { saisons: devis.lignes.filter(l => l.libelle !== 'Tarif normal').map(l => l.libelle).join(', ') })}</p>}
              </>
            )}
            {(residence.rates?.reductionSemaine > 0 || residence.rates?.reductionMois > 0) && (
              <ul className="rd-remises">
                {residence.rates.reductionSemaine > 0 && <li>{t('−{pct} % dès 7 nuits', { pct: residence.rates.reductionSemaine })}</li>}
                {residence.rates.reductionMois > 0 && <li>{t('−{pct} % dès 28 nuits', { pct: residence.rates.reductionMois })}</li>}
              </ul>
            )}
            {!enMaintenance && <AlerteDisponibilite residenceId={residence.id} arrivee={dates.arrivee} depart={dates.depart} />}
            <AvailabilityStatus availability={residence.availability} onReserve={reserver} />
            {!enMaintenance && <p className="rd-rassurance">{t('Aucun paiement avant notre confirmation')}</p>}
            <p className="rd-hors-plateforme">{t("Payez uniquement sur BABI RESIDENCE. Si l'on vous demande un dépôt par WhatsApp, Wave ou virement direct, ne payez pas et signalez l'annonce.")}</p>
            <SignalerAnnonce residenceId={residence.id} />
          </aside>
        </div>

        <SimilarResidences residenceId={residence.id} />
      </div>

      {/* Téléphone : barre de réservation fixe */}
      <div className="rd-barre">
        <p><strong>{prix}</strong><span> / {t(residence.period || 'nuit')}</span></p>
        <button type="button" className="btn btn-primary" onClick={reserver} disabled={enMaintenance}>
          {enMaintenance ? t('En maintenance') : t('Réserver')}
        </button>
      </div>
    </div>
  );
};

export default ResidenceDetail;
