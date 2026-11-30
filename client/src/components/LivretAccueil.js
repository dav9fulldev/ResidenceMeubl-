import React, { useEffect, useState } from 'react';
import { FaBookOpen, FaTimes, FaWifi, FaMapMarkerAlt, FaKey, FaDoorOpen, FaListUl, FaPhone, FaInfoCircle, FaRoute, FaCopy, FaCheck } from 'react-icons/fa';
import { API_ENDPOINTS, apiRequest } from '../config/api';
import useLangue from '../i18n';
import './LivretAccueil.css';

const RUBRIQUES = [
  { cle: 'adresse', titre: 'Adresse', icone: FaMapMarkerAlt },
  { cle: 'itineraire', titre: 'Comment venir', icone: FaRoute },
  { cle: 'arrivee', titre: 'Arrivée et clés', icone: FaKey },
  { cle: 'depart', titre: 'Départ', icone: FaDoorOpen },
  { cle: 'regles', titre: 'Règles de la maison', icone: FaListUl },
  { cle: 'contacts', titre: 'Contacts utiles', icone: FaPhone },
  { cle: 'infos', titre: 'Bon à savoir', icone: FaInfoCircle },
];

/** Voyageur : livret d'accueil de sa résidence (disponible 2 jours avant l'arrivée). */
const LivretAccueil = ({ reservation, token }) => {
  const { t, date } = useLangue();
  const [ouvert, setOuvert] = useState(false);
  const [d, setD] = useState(null);
  const [erreur, setErreur] = useState('');
  const [copie, setCopie] = useState(false);
  const etat = reservation.livret;

  useEffect(() => {
    if (!ouvert) return undefined;
    const touche = (e) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('keydown', touche);
    return () => document.removeEventListener('keydown', touche);
  }, [ouvert]);

  if (!etat) return null;
  if (!etat.disponible) {
    return <p className="livret-bientot"><FaBookOpen aria-hidden="true" /> {t('Votre livret d\'accueil (accès, clés, Wi-Fi) sera disponible ici à partir du {date}.', { date: date(etat.depuis, { day: 'numeric', month: 'long' }) })}</p>;
  }

  const ouvrir = async () => {
    setOuvert(true); setErreur('');
    if (d) return;
    try {
      setD((await apiRequest(API_ENDPOINTS.client.welcomeBook(reservation.id), { token })).data);
    } catch (e) {
      setErreur(e.message);
    }
  };

  const copierWifi = async () => {
    try { await navigator.clipboard.writeText(d.livret.wifiCode); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* copie impossible */ }
  };

  const l = d?.livret;
  const tel = (n) => String(n || '').replace(/[^\d+]/g, '');

  return (
    <>
      <button type="button" className="btn btn-primary btn-sm livret-bouton" onClick={ouvrir}>
        <FaBookOpen aria-hidden="true" /> {t('Livret d\'accueil')}
      </button>
      {ouvert && (
        <div className="livret-voile" onClick={(e) => { if (e.target === e.currentTarget) setOuvert(false); }}>
          <article className="livret" role="dialog" aria-modal="true" aria-label={t('Livret d\'accueil')}>
            <header className="livret-tete">
              <div>
                <p className="surtitre">{t('Livret d\'accueil')}</p>
                <h2>{d?.residence.nom || reservation.residence.nom}</h2>
                {d && <p>{t('Du {arrivee} au {depart}', { arrivee: date(d.sejour.arrivee, { day: 'numeric', month: 'long' }), depart: date(d.sejour.depart, { day: 'numeric', month: 'long' }) })}</p>}
              </div>
              <button type="button" className="livret-fermer" onClick={() => setOuvert(false)} aria-label={t('Fermer')}><FaTimes /></button>
            </header>
            {!d && !erreur && <p>{t('Chargement…')}</p>}
            {erreur && <p className="error-message" role="alert">{erreur}</p>}
            {l && (
              <>
                {(l.wifiNom || l.wifiCode) && (
                  <section className="livret-wifi">
                    <FaWifi aria-hidden="true" />
                    <div>
                      <h3>Wi-Fi</h3>
                      {l.wifiNom && <p>{t('Réseau')} : <b>{l.wifiNom}</b></p>}
                      {l.wifiCode && <p>{t('Mot de passe')} : <b className="livret-code">{l.wifiCode}</b>
                        <button type="button" className="livret-copier" onClick={copierWifi}>{copie ? <><FaCheck /> {t('Copié')}</> : <><FaCopy /> {t('Copier')}</>}</button></p>}
                    </div>
                  </section>
                )}
                {RUBRIQUES.filter(r => l[r.cle]).map(({ cle, titre, icone: Icone }) => (
                  <section key={cle} className="livret-rubrique">
                    <h3><Icone aria-hidden="true" /> {t(titre)}</h3>
                    <p>{l[cle]}</p>
                    {cle === 'adresse' && l.what3words && (
                      <a className="livret-carte livret-w3w" href={`https://what3words.com/${l.what3words}`} target="_blank" rel="noopener noreferrer">{'///'}{l.what3words} · {t('Ouvrir dans what3words')}</a>
                    )}
                    {cle === 'adresse' && (
                      <a className="livret-carte" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.adresse} ${d.residence.localisation}`)}`} target="_blank" rel="noopener noreferrer">{t('Ouvrir dans Google Maps')}</a>
                    )}
                  </section>
                ))}
                {(d.partenaire.telephone || d.partenaire.whatsapp) && (
                  <section className="livret-rubrique livret-contact">
                    <h3><FaPhone aria-hidden="true" /> {d.partenaire.nom}</h3>
                    <p>
                      {d.partenaire.telephone && <a href={`tel:${tel(d.partenaire.telephone)}`}>{d.partenaire.telephone}</a>}
                      {d.partenaire.whatsapp && <> · <a href={`https://wa.me/${tel(d.partenaire.whatsapp).replace('+', '')}`} target="_blank" rel="noopener noreferrer">WhatsApp</a></>}
                    </p>
                  </section>
                )}
                <p className="livret-note">{t('Gardez ces informations pour vous : elles sont réservées aux voyageurs de ce séjour.')}</p>
              </>
            )}
          </article>
        </div>
      )}
    </>
  );
};

export default LivretAccueil;
