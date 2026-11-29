import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import {
  FaCalendarAlt, FaUser, FaEnvelope, FaPhone, FaCheck, FaArrowLeft, FaArrowRight, FaShieldAlt, FaUsers, FaMapMarkerAlt,
} from 'react-icons/fa';
import { useResidences } from '../context/ResidencesContext';
import useEtablissement from '../hooks/useEtablissement';
import useDevis from '../hooks/useDevis';
import { API_ENDPOINTS, apiRequest, getClientToken, setClientToken } from '../config/api';
import './Reservation.css';
import useSeo from '../hooks/useSeo';
import useLangue, { locale } from '../i18n';

const ETAPES = ['Votre séjour', 'Vos coordonnées', 'Vérification'];
const CHAMPS_ETAPE = [['arrivalDate', 'departureDate', 'guests'], ['firstName', 'lastName', 'email', 'phone'], []];
const CHAMPS_VOYAGEUR = ['voyageurPrenom', 'voyageurNom', 'voyageurTelephone'];
const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString(locale())} FCFA`;
const dateLongue = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '—');

const Reservation = () => {
  const { t, pluriel } = useLangue();
  useSeo({ titre: t('Réserver'), indexer: false });
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { getResidenceById, createReservation, offline, loading } = useResidences();
  const etab = useEtablissement();
  const [residence, setResidence] = useState(null);
  const [etape, setEtape] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [submitError, setSubmitError] = useState('');

  // Date du jour au format AAAA-MM-JJ (heure locale)
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  const { register, handleSubmit, formState: { errors }, setValue, watch, trigger, getValues } = useForm({ mode: 'onTouched' });

  // Conditions de l'entreprise qui propose la résidence (acompte, moyens de paiement)
  const [conditions, setConditions] = useState(null);
  useEffect(() => {
    if (!residence?.id) return undefined;
    let actif = true;
    apiRequest(API_ENDPOINTS.residences.getById(residence.id))
      .then(r => { if (actif) setConditions(r.data.entreprise || null); })
      .catch(() => {});
    return () => { actif = false; };
  }, [residence?.id]);
  const regles = conditions?.acompte || etab.acompte;
  const moyensTexte = (() => {
    const ids = (conditions?.moyensPaiement || etab.moyensPaiement || []).map(m => m.id);
    if (ids.includes('geniuspay') && ids.includes('pispi')) return t('Mobile Money, carte bancaire ou PI-SPI');
    if (ids.includes('geniuspay')) return t('Mobile Money ou carte bancaire');
    if (ids.includes('pispi')) return 'PI-SPI';
    return null;
  })();

  // Résidence et critères venus de l'URL (dates et personnes choisies sur l'accueil)
  useEffect(() => {
    const residenceId = searchParams.get('residence');
    if (residenceId) {
      const trouvee = getResidenceById(residenceId);
      if (trouvee) setResidence(trouvee);
    }
    const a = searchParams.get('arrivee');
    const d = searchParams.get('depart');
    const p = searchParams.get('personnes');
    if (a && a >= today) setValue('arrivalDate', a);
    if (d && (!a || d > a)) setValue('departureDate', d);
    if (p) setValue('guests', p);
  }, [searchParams, setValue, getResidenceById, today]);

  // Client connecté (Service client) : ses coordonnées sont reprises, il peut réserver pour un autre
  const [compte, setCompte] = useState(null);
  useEffect(() => {
    const token = getClientToken();
    if (!token) return undefined;
    let actif = true;
    apiRequest(API_ENDPOINTS.client.me, { token })
      .then((r) => {
        if (!actif || !r.data) return;
        setCompte(r.data);
        setValue('firstName', r.data.prenom); setValue('lastName', r.data.nom);
        setValue('email', r.data.email); setValue('phone', r.data.telephone);
      })
      .catch(() => {}); // session expirée : formulaire normal
    return () => { actif = false; };
  }, [setValue]);
  const seDeconnecter = () => {
    setClientToken(null);
    setCompte(null);
    for (const k of ['firstName', 'lastName', 'email', 'phone']) setValue(k, '');
  };
  const pourAutrui = watch('pourAutrui');

  // Coordonnées mémorisées sur cet appareil pour la prochaine réservation
  useEffect(() => {
    try {
      const memo = JSON.parse(localStorage.getItem('coordonneesClient') || 'null');
      if (memo) for (const k of ['firstName', 'lastName', 'email', 'phone']) if (memo[k]) setValue(k, memo[k]);
    } catch {
      // stockage indisponible : rien à pré-remplir
    }
  }, [setValue]);

  const onSubmit = async (data) => {
    if (!residence) return;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const result = await createReservation(residence.id, { ...data, codePromo: devis?.promo ? codePromo : '' });
      // Sans compte connecté : accès immédiat à cette réservation dans « Mes réservations »
      if (!compte && result.acces) setClientToken(result.acces);
      try {
        const { firstName, lastName, email, phone } = data;
        localStorage.setItem('coordonneesClient', JSON.stringify({ firstName, lastName, email, phone }));
      } catch {
        // stockage indisponible : sans conséquence
      }
      setConfirmation({ ...result, email: data.email, ...data });
      window.scrollTo(0, 0);
    } catch (error) {
      setSubmitError(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const suivant = async () => {
    if (await trigger(etape === 1 && pourAutrui ? [...CHAMPS_ETAPE[1], ...CHAMPS_VOYAGEUR] : CHAMPS_ETAPE[etape])) {
      setEtape(e => Math.min(2, e + 1));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const precedent = () => setEtape(e => Math.max(0, e - 1));

  const arrivee = watch('arrivalDate');
  const depart = watch('departureDate');
  const personnes = watch('guests');
  const nuits = arrivee && depart && depart > arrivee
    ? Math.round((Date.parse(`${depart}T00:00:00Z`) - Date.parse(`${arrivee}T00:00:00Z`)) / 86400000)
    : 0;
  // Prix exact du séjour (saisons, réductions) calculé par l'API ; estimation au prix de base en attendant
  // Code promo du partenaire : saisi dans le récapitulatif, appliqué au devis puis à la réservation
  const [codeSaisi, setCodeSaisi] = useState(searchParams.get('code') || '');
  const [codePromo, setCodePromo] = useState(searchParams.get('code') || '');
  const devis = useDevis(residence?.id, arrivee, depart, codePromo);
  const total = devis?.total ?? (residence && nuits > 0 ? nuits * Number(residence.price) : 0);
  const pctAcompte = Number(regles?.pourcentage) || 30;
  const acompte = Math.ceil(total * pctAcompte / 100);
  const minStay = residence?.availability?.minStay || 1;
  const maxStay = residence?.availability?.maxStay || 365;

  // ---------- Écran de confirmation ----------
  if (confirmation) {
    return (
      <div className="reservation-page">
        <div className="container">
          <div className="resa-merci">
            <span className="resa-merci-icone"><FaCheck /></span>
            <p className="surtitre">{t('Demande envoyée')}</p>
            <h1>{t('Merci {prenom}, c\'est bien reçu !', { prenom: confirmation.firstName })}</h1>
            <p className="resa-merci-texte">
              {t('Votre demande pour')} <b>{residence?.name}</b> {t('du {debut} au {fin} est enregistrée.', { debut: dateLongue(confirmation.arrivalDate), fin: dateLongue(confirmation.departureDate) })}
              {' '}{confirmation.emailEnvoye ? t('Un récapitulatif vient d\'être envoyé à {email}.', { email: confirmation.email }) : t('Conservez bien votre référence ci-dessous.')}
            </p>

            <div className="resa-merci-ref">
              <span>{t('Référence')}</span>
              <b>{confirmation.reference}</b>
            </div>

            <ol className="resa-suite">
              <li className="fait"><span><FaCheck /></span><div><b>{t('Demande envoyée')}</b><p>{t('Aucun paiement n\'a été effectué.')}</p></div></li>
              <li><span>2</span><div><b>{t('Confirmation par notre équipe')}</b><p>{t('Nous vérifions la disponibilité et vous répondons par email.')}</p></div></li>
              <li><span>3</span><div><b>{t('Acompte de {montant}', { montant: fcfa(Math.ceil(Number(confirmation.prixTotal) * pctAcompte / 100)) })}</b><p>{moyensTexte ? t('À régler en ligne ({moyens}) depuis « Mes réservations », une fois le séjour confirmé.', { moyens: moyensTexte }) : t('Modalités communiquées à la confirmation du séjour.')}</p></div></li>
              <li><span>4</span><div><b>{t('Votre séjour')}</b><p>{t('Le solde de {montant} est réglé selon les modalités indiquées à la confirmation.', { montant: fcfa(Number(confirmation.prixTotal) - Math.ceil(Number(confirmation.prixTotal) * pctAcompte / 100)) })}</p></div></li>
            </ol>

            {!compte && (
              <p className="resa-merci-compte">
                {t('Votre espace client est créé avec l\'adresse')} <b>{confirmation.email}</b>.{' '}
                {t('Pour retrouver toutes vos réservations, ouvrez l\'email reçu et cliquez sur « Suivre ma réservation » : vous choisirez simplement votre mot de passe.')}
              </p>
            )}

            <div className="resa-merci-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('/mes-reservations', { state: { email: confirmation.email, reference: confirmation.reference } })}>
                {t('Suivre ma réservation')}
              </button>
              <Link to="/residences" className="btn btn-outline">{t('Voir d\'autres résidences')}</Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Formulaire en 3 étapes ----------
  return (
    <div className="reservation-page">
      <div className="container">
        <button type="button" className="resa-retour" onClick={() => (residence ? navigate(`/residence/${residence.id}`) : navigate('/residences'))}>
          <FaArrowLeft aria-hidden="true" /> {residence ? t('Retour à la résidence') : t('Retour aux résidences')}
        </button>
        <h1 className="resa-titre">{t('Réserver votre séjour')}</h1>

        <ol className="resa-stepper" aria-label={t('Étapes de la réservation')}>
          {ETAPES.map((nom, i) => (
            <li key={nom} className={i < etape ? 'fait' : i === etape ? 'actif' : ''} aria-current={i === etape ? 'step' : undefined}>
              <span className="resa-stepper-pastille">{i < etape ? <FaCheck /> : i + 1}</span>
              <span className="resa-stepper-nom">{t(nom)}</span>
            </li>
          ))}
        </ol>

        {!residence && !loading && (
          <div className="error-message" role="alert">
            {t('Aucune résidence sélectionnée.')} <Link to="/residences">{t('Choisissez une résidence')}</Link> {t('pour la réserver.')}
          </div>
        )}

        <div className="resa-cadre">
          <form onSubmit={handleSubmit(onSubmit)} className="resa-form" noValidate>
            {/* Étape 1 : séjour */}
            <fieldset hidden={etape !== 0}>
              <legend>{t('Votre séjour')}</legend>
              {residence?.availability && (
                <p className="resa-aide">{t('Séjour de {min} minimum et {max} maximum.', { min: pluriel(minStay, 'nuit', 'nuits'), max: pluriel(maxStay, 'nuit', 'nuits') })}</p>
              )}
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="arrivalDate"><FaCalendarAlt aria-hidden="true" /> {t('Arrivée')}</label>
                  <input type="date" id="arrivalDate" min={today} aria-invalid={Boolean(errors.arrivalDate)}
                    {...register('arrivalDate', {
                      required: t('Choisissez votre date d\'arrivée'),
                      validate: v => v >= today || t('La date d\'arrivée ne peut pas être dans le passé'),
                    })}
                    className={errors.arrivalDate ? 'error' : ''} />
                  {errors.arrivalDate && <span className="error-message" role="alert">{errors.arrivalDate.message}</span>}
                </div>
                <div className="form-group">
                  <label htmlFor="departureDate"><FaCalendarAlt aria-hidden="true" /> {t('Départ')}</label>
                  <input type="date" id="departureDate" aria-invalid={Boolean(errors.departureDate)}
                    min={(() => {
                      if (!arrivee) return today;
                      const d = new Date(`${arrivee}T00:00:00Z`);
                      d.setUTCDate(d.getUTCDate() + minStay);
                      return d.toISOString().slice(0, 10);
                    })()}
                    {...register('departureDate', {
                      required: t('Choisissez votre date de départ'),
                      validate: value => {
                        const a = getValues('arrivalDate');
                        if (!a) return true;
                        const n = Math.round((Date.parse(`${value}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
                        if (n <= 0) return t('Le départ doit être après l\'arrivée');
                        if (n < minStay) return t('Séjour minimum : {duree} pour cette résidence', { duree: pluriel(minStay, 'nuit', 'nuits') });
                        if (n > maxStay) return t('Séjour maximum : {duree} pour cette résidence', { duree: pluriel(maxStay, 'nuit', 'nuits') });
                        return true;
                      },
                    })}
                    className={errors.departureDate ? 'error' : ''} />
                  {errors.departureDate && <span className="error-message" role="alert">{errors.departureDate.message}</span>}
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="guests"><FaUsers aria-hidden="true" /> {t('Nombre de personnes')}</label>
                <select id="guests" aria-invalid={Boolean(errors.guests)}
                  {...register('guests', { required: t('Indiquez le nombre de personnes'), min: { value: 1, message: t('Au moins 1 personne') } })}
                  className={errors.guests ? 'error' : ''}>
                  <option value="">{t('Choisir')}</option>
                  {Array.from({ length: residence?.maxGuests || 8 }, (_, i) => i + 1).map(n => (
                    <option key={n} value={n}>{pluriel(n, 'personne', 'personnes')}</option>
                  ))}
                </select>
                {errors.guests && <span className="error-message" role="alert">{errors.guests.message}</span>}
              </div>
            </fieldset>

            {/* Étape 2 : coordonnées */}
            <fieldset hidden={etape !== 1}>
              <legend>{t('Vos coordonnées')}</legend>
              {compte && (
                <div className="resa-compte">
                  <p>{t('Vous réservez en tant que')} <b>{compte.prenom} {compte.nom}</b><br /><span>{compte.email} · {compte.telephone}</span></p>
                  <button type="button" className="btn-lien" onClick={seDeconnecter}>{t('Ce n\'est pas moi')}</button>
                </div>
              )}
              <div className="form-row" hidden={Boolean(compte)}>
                <div className="form-group">
                  <label htmlFor="firstName"><FaUser aria-hidden="true" /> {t('Prénom')}</label>
                  <input type="text" id="firstName" autoComplete="given-name" aria-invalid={Boolean(errors.firstName)}
                    {...register('firstName', { required: t('Le prénom est obligatoire'), minLength: { value: 2, message: t('Au moins 2 caractères') } })}
                    className={errors.firstName ? 'error' : ''} />
                  {errors.firstName && <span className="error-message" role="alert">{errors.firstName.message}</span>}
                </div>
                <div className="form-group">
                  <label htmlFor="lastName"><FaUser aria-hidden="true" /> {t('Nom')}</label>
                  <input type="text" id="lastName" autoComplete="family-name" aria-invalid={Boolean(errors.lastName)}
                    {...register('lastName', { required: t('Le nom est obligatoire'), minLength: { value: 2, message: t('Au moins 2 caractères') } })}
                    className={errors.lastName ? 'error' : ''} />
                  {errors.lastName && <span className="error-message" role="alert">{errors.lastName.message}</span>}
                </div>
              </div>
              <div className="form-row" hidden={Boolean(compte)}>
                <div className="form-group">
                  <label htmlFor="email"><FaEnvelope aria-hidden="true" /> Email</label>
                  <input type="email" id="email" autoComplete="email" inputMode="email" aria-describedby="email-aide" aria-invalid={Boolean(errors.email)}
                    {...register('email', { required: t('L\'email est obligatoire'), pattern: { value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i, message: t('Veuillez entrer un email valide') } })}
                    className={errors.email ? 'error' : ''} />
                  <span id="email-aide" className="champ-aide">{t('La confirmation et le suivi arrivent à cette adresse.')}</span>
                  {errors.email && <span className="error-message" role="alert">{errors.email.message}</span>}
                </div>
                <div className="form-group">
                  <label htmlFor="phone"><FaPhone aria-hidden="true" /> {t('Téléphone')}</label>
                  <input type="tel" id="phone" autoComplete="tel" inputMode="tel" placeholder="07 00 00 00 00" aria-invalid={Boolean(errors.phone)}
                    {...register('phone', { required: t('Le téléphone est obligatoire'), pattern: { value: /^[+]?[0-9\s\-()]{8,}$/, message: t('Veuillez entrer un numéro valide') } })}
                    className={errors.phone ? 'error' : ''} />
                  {errors.phone && <span className="error-message" role="alert">{errors.phone.message}</span>}
                </div>
              </div>
              <label className="resa-autrui">
                <input type="checkbox" {...register('pourAutrui')} />
                {t('Je réserve pour une autre personne')}
              </label>
              {pourAutrui && (
                <div className="resa-voyageur">
                  <p className="champ-aide">{t('La réservation reste dans votre espace ; indiquez la personne qui séjourne.')}</p>
                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="voyageurPrenom"><FaUser aria-hidden="true" /> {t('Prénom du voyageur')}</label>
                      <input type="text" id="voyageurPrenom" aria-invalid={Boolean(errors.voyageurPrenom)}
                        {...register('voyageurPrenom', { required: pourAutrui && t('Le prénom du voyageur est obligatoire'), minLength: { value: 2, message: t('Au moins 2 caractères') } })}
                        className={errors.voyageurPrenom ? 'error' : ''} />
                      {errors.voyageurPrenom && <span className="error-message" role="alert">{errors.voyageurPrenom.message}</span>}
                    </div>
                    <div className="form-group">
                      <label htmlFor="voyageurNom"><FaUser aria-hidden="true" /> {t('Nom du voyageur')}</label>
                      <input type="text" id="voyageurNom" aria-invalid={Boolean(errors.voyageurNom)}
                        {...register('voyageurNom', { required: pourAutrui && t('Le nom du voyageur est obligatoire'), minLength: { value: 2, message: t('Au moins 2 caractères') } })}
                        className={errors.voyageurNom ? 'error' : ''} />
                      {errors.voyageurNom && <span className="error-message" role="alert">{errors.voyageurNom.message}</span>}
                    </div>
                  </div>
                  <div className="form-group">
                    <label htmlFor="voyageurTelephone"><FaPhone aria-hidden="true" /> {t('Téléphone du voyageur')}</label>
                    <input type="tel" id="voyageurTelephone" inputMode="tel" placeholder="07 00 00 00 00" aria-invalid={Boolean(errors.voyageurTelephone)}
                      {...register('voyageurTelephone', { required: pourAutrui && t('Le téléphone du voyageur est obligatoire'), pattern: { value: /^[+]?[0-9\s\-()]{8,}$/, message: t('Veuillez entrer un numéro valide') } })}
                      className={errors.voyageurTelephone ? 'error' : ''} />
                    {errors.voyageurTelephone && <span className="error-message" role="alert">{errors.voyageurTelephone.message}</span>}
                  </div>
                </div>
              )}
              <div className="form-group">
                <label htmlFor="specialRequests">{t('Demandes particulières')} <span className="facultatif">{t('(facultatif)')}</span></label>
                <textarea id="specialRequests" rows="3" placeholder={t('Heure d\'arrivée, lit bébé, préférences…')} {...register('specialRequests')} />
              </div>
            </fieldset>

            {/* Étape 3 : vérification */}
            {etape === 2 && (
              <fieldset>
                <legend>{t('Vérifiez votre demande')}</legend>
                <dl className="resa-verif">
                  <div><dt>{t('Séjour')}</dt><dd>{dateLongue(arrivee)} → {dateLongue(depart)}<button type="button" onClick={() => setEtape(0)}>{t('Modifier')}</button></dd></div>
                  <div><dt>{t('Personnes')}</dt><dd>{personnes}<button type="button" onClick={() => setEtape(0)}>{t('Modifier')}</button></dd></div>
                  <div><dt>{pourAutrui ? t('Réservé par') : t('Contact')}</dt><dd>{getValues('firstName')} {getValues('lastName')} · {getValues('email')} · {getValues('phone')}<button type="button" onClick={() => setEtape(1)}>{t('Modifier')}</button></dd></div>
                  {pourAutrui && <div><dt>{t('Voyageur')}</dt><dd>{getValues('voyageurPrenom')} {getValues('voyageurNom')} · {getValues('voyageurTelephone')}<button type="button" onClick={() => setEtape(1)}>{t('Modifier')}</button></dd></div>}
                  {getValues('specialRequests') && <div><dt>{t('Demandes')}</dt><dd>{t('« {texte} »', { texte: getValues('specialRequests') })}</dd></div>}
                </dl>
                <div className="resa-garanties">
                  <p><FaShieldAlt aria-hidden="true" /> <b>{t('Aucun paiement maintenant.')}</b> {t('Nous confirmons d\'abord la disponibilité.')}</p>
                  <p><b>{t('Payez uniquement sur BABI RESIDENCE')}</b>, {t('depuis « Mes réservations ». Ne versez jamais d\'argent demandé par WhatsApp, SMS ou téléphone : vous ne seriez pas protégé.')}</p>
                  <p>{moyensTexte
                    ? t('Après confirmation, vous réglez un acompte de {pct} % en ligne ({moyens}). En cas d\'annulation, il est remboursé en entier dans les {jours} jours suivant le paiement{ensuite}, et plus du tout à moins de {avant} jours de l\'arrivée.', {
                      pct: pctAcompte,
                      moyens: moyensTexte,
                      jours: regles?.integralJours ?? 5,
                      ensuite: Number(regles?.remboursementPourcentage) > 0 ? t(', puis à {pct} %', { pct: regles.remboursementPourcentage }) : '',
                      avant: regles?.avantArriveeJours ?? 3,
                    })
                    : t('Après confirmation, les modalités de paiement vous sont communiquées par {nom}.', { nom: conditions?.nom || t('l\'établissement') })}</p>
                </div>
                <label className="case-conditions">
                  <input type="checkbox" aria-invalid={Boolean(errors.accepteConditions)}
                    {...register('accepteConditions', { required: t('Veuillez accepter les conditions pour envoyer votre demande') })} />
                  <span>{t('J\'accepte les')} <Link to="/conditions" target="_blank" rel="noopener noreferrer">{t('conditions générales')}</Link> {t('et la')} <Link to="/confidentialite" target="_blank" rel="noopener noreferrer">{t('politique de confidentialité')}</Link>.</span>
                </label>
                {errors.accepteConditions && <span className="error-message" role="alert">{errors.accepteConditions.message}</span>}
              </fieldset>
            )}

            {submitError && <div className="error-message" role="alert">{submitError}</div>}
            {offline && <div className="error-message" role="alert">{t('Le service de réservation est momentanément indisponible. Réessayez dans quelques instants.')}</div>}

            <div className="resa-navigation">
              {etape > 0 ? (
                <button type="button" className="btn btn-outline" onClick={precedent}><FaArrowLeft aria-hidden="true" /> {t('Retour')}</button>
              ) : <span />}
              {etape < 2 ? (
                <button type="button" className="btn btn-primary" onClick={suivant} disabled={!residence}>
                  {t('Continuer')} <FaArrowRight aria-hidden="true" />
                </button>
              ) : (
                <button type="submit" className="btn btn-primary" disabled={isSubmitting || !residence || offline}>
                  {isSubmitting ? t('Envoi en cours…') : t('Envoyer ma demande')}
                </button>
              )}
            </div>
          </form>

          {/* Récapitulatif */}
          {residence && (
            <aside className="resa-recap" aria-label={t('Récapitulatif')}>
              {residence.images?.[0] && <img src={residence.images[0]} alt="" />}
              <div className="resa-recap-corps">
                <p className="resa-recap-nom">{residence.name}</p>
                <p className="resa-recap-lieu"><FaMapMarkerAlt aria-hidden="true" /> {residence.location}</p>
                <dl className="resa-recap-lignes">
                  <div><dt>{t('Arrivée')}</dt><dd>{arrivee ? dateLongue(arrivee) : '—'}</dd></div>
                  <div><dt>{t('Départ')}</dt><dd>{depart ? dateLongue(depart) : '—'}</dd></div>
                  <div><dt>{t('Personnes')}</dt><dd>{personnes || '—'}</dd></div>
                </dl>
                <div className="resa-recap-prix" aria-live="polite">
                  {nuits > 0 ? (
                    <>
                      {devis ? devis.lignes.map(l => (
                        <p key={`${l.libelle}-${l.prix}`}><span>{l.libelle !== 'Tarif normal' ? `${l.libelle} : ` : ''}{fcfa(l.prix)} × {pluriel(l.nuits, 'nuit', 'nuits')}</span><span>{fcfa(l.montant)}</span></p>
                      )) : <p><span>{fcfa(residence.price)} × {pluriel(nuits, 'nuit', 'nuits')}</span><span>{fcfa(total)}</span></p>}
                      {devis?.reduction && <p className="reduction"><span>{devis.reduction.libelle}</span><span>−{fcfa(devis.reduction.montant)}</span></p>}
                      {devis?.promo && <p className="reduction"><span>{t('Code {code}', { code: devis.promo.code })}{devis.promo.type === 'pourcentage' ? ` (−${devis.promo.valeur} %)` : ''}</span><span>−{fcfa(devis.promo.montant)}</span></p>}
                      <p className="total"><span>{t('Total du séjour')}</span><span>{fcfa(total)}</span></p>
                      <p className="acompte"><span>{t('Acompte ({pct} %), après confirmation', { pct: pctAcompte })}</span><span>{fcfa(acompte)}</span></p>
                      <p className="maintenant"><span>{t('À payer maintenant')}</span><span>0 FCFA</span></p>
                    </>
                  ) : (
                    <p className="resa-recap-vide">{t('{prix} / nuit · choisissez vos dates pour voir le total.', { prix: fcfa(residence.price) })}</p>
                  )}
                </div>
                {nuits > 0 && (
                  <div className="resa-promo">
                    <label htmlFor="code-promo">{t('Code promo')}</label>
                    <div>
                      <input id="code-promo" value={codeSaisi} maxLength={20} autoComplete="off" onChange={(e) => setCodeSaisi(e.target.value.toUpperCase())}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setCodePromo(codeSaisi.trim()); } }} />
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setCodePromo(codeSaisi.trim())} disabled={!codeSaisi.trim()}>{t('Appliquer')}</button>
                    </div>
                    {devis?.promo && <p className="resa-promo-ok">{t('Code appliqué : −{montant}', { montant: fcfa(devis.promo.montant) })}</p>}
                    {devis?.promoErreur && codePromo && <p className="error-message" role="alert">{t(devis.promoErreur)}</p>}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
};

export default Reservation;
