import React, { useEffect, useRef, useState } from 'react';
import { FaQrcode, FaMobileAlt, FaCheckCircle, FaTimes, FaCamera, FaImage, FaPaste, FaArrowLeft, FaLock } from 'react-icons/fa';
import { API_ENDPOINTS, apiRequest } from '../config/api';
import { aliasDepuisQr, lireQrDepuisFichier, lireQrDepuisVideo, cameraDisponible } from '../utils/pispiQr';

// Adresse de paiement mémorisée sur cet appareil (choix du client)
const CLE_ALIAS = 'pispiAlias';
const lireAliasMemorise = () => { try { return localStorage.getItem(CLE_ALIAS) || ''; } catch { return ''; } };
const memoriserAlias = (v) => { try { if (v) localStorage.setItem(CLE_ALIAS, v); else localStorage.removeItem(CLE_ALIAS); } catch { /* indisponible */ } };
import './PaiementAcompte.css';
import useLangue, { locale } from '../i18n';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Nettoie une adresse de paiement saisie ou collée : espaces, tirets typographiques (iOS),
// majuscules ; accepte aussi 32 caractères sans tirets.
const normaliserAlias = (valeur) => {
  const brut = String(valeur || '').toLowerCase().replace(/[‐-―−﹘﹣－]/g, '-').replace(/[^0-9a-f-]/g, '');
  const hex = brut.replace(/-/g, '');
  return hex.length === 32 ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : brut;
};

const fcfa = (n) => `${Number(n || 0).toLocaleString(locale())} FCFA`;

/**
 * Paiement de l'acompte par PI-SPI : QR Code dynamique ou demande vers l'adresse de paiement.
 * Le statut est suivi jusqu'à confirmation (IRREVOCABLE côté serveur).
 */
/**
 * Paiement en un geste sur téléphone : si l'adresse est mémorisée et qu'une application de paiement
 * est configurée, on ouvre l'onglet tout de suite (pendant le geste, sinon le navigateur bloque),
 * puis on envoie la demande et on y charge l'application.
 */
export const preparerPaiementDirect = (reservation, objet = 'acompte') => {
  const alias = lireAliasMemorise();
  const mobile = window.matchMedia?.('(max-width: 768px)').matches;
  const cible = reservation[objet];
  const moyens = cible?.moyens || ['pispi'];
  // Un seul geste seulement si PI-SPI est le seul moyen proposé (sinon le client choisit)
  if (moyens.length !== 1 || moyens[0] !== 'pispi') return null;
  if (!mobile || !UUID_V4.test(alias) || !cible?.appUrl) return null;
  const fenetre = window.open('', '_blank');
  return { alias, fenetre };
};

const PaiementAcompte = ({ reservation, token, onPaye, onFermer, direct = null, objet = 'acompte' }) => {
  const { t } = useLangue();
  const solde = objet === 'solde';
  // Ce qu'on paie : l'acompte ou le solde du séjour (même circuit de paiement)
  const a = solde ? reservation.solde : reservation.acompte;
  const acompteRegle = Number(reservation.acompte?.montant) || 0;
  const moyens = a.moyens?.length ? a.moyens : ['pispi'];
  // Moyen choisi : direct s'il n'y en a qu'un, sinon le client choisit
  const [fournisseur, setFournisseur] = useState(direct ? 'pispi' : (moyens.length === 1 ? moyens[0] : null));
  const geniusEnCours = a.enCours?.methode === 'geniuspay' && a.enCours.checkoutUrl ? a.enCours : null;
  const mobile = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches;
  const [methode, setMethode] = useState(mobile ? 'demande' : 'qr');
  const [alias, setAlias] = useState(lireAliasMemorise);
  const [aliasMemorise, setAliasMemorise] = useState(lireAliasMemorise);
  const [memoriser, setMemoriser] = useState(true);
  const [scan, setScan] = useState(false);
  const [lecture, setLecture] = useState(false);
  const videoRef = useRef(null);
  const fichierRef = useRef(null);
  const peutColler = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText);
  const [paiement, setPaiement] = useState(null); // réponse du démarrage
  const [statut, setStatut] = useState(null);     // en_attente | paye | refuse | expire
  const [message, setMessage] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const minuterie = useRef(null);

  const base = API_ENDPOINTS.client.reservations;
  const urlAcompte = `${base}/${reservation.id}/acompte`;

  // Suivi du paiement toutes les 4 secondes
  useEffect(() => {
    if (!paiement || statut === 'paye') return undefined;
    const suivre = async () => {
      try {
        const r = await apiRequest(`${urlAcompte}/${paiement.txId}`, { token });
        setStatut(r.data.statut);
        if (r.data.statut === 'paye' || (!solde && r.data.acompte?.paye)) {
          setStatut('paye');
          onPaye?.(r.data[objet]);
        } else if (['refuse', 'expire'].includes(r.data.statut)) {
          setMessage(r.data.raison || t('Le paiement n\'a pas abouti.'));
        }
      } catch {
        // erreur réseau passagère : on réessaie au prochain passage
      }
    };
    minuterie.current = setInterval(suivre, 4000);
    // Retour depuis l'application bancaire : vérifier tout de suite
    const auRetour = () => { if (document.visibilityState === 'visible') suivre(); };
    document.addEventListener('visibilitychange', auRetour);
    return () => {
      clearInterval(minuterie.current);
      document.removeEventListener('visibilitychange', auRetour);
    };
    // objet, solde et t ne changent pas pendant un paiement : ne pas relancer le suivi pour eux
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paiement, statut, urlAcompte, token, onPaye]);

  // Paiement en un geste : envoi immédiat puis ouverture de l'application de paiement
  useEffect(() => {
    if (!direct) return;
    (async () => {
      const ok = await demarrer(direct.alias);
      if (direct.fenetre && !direct.fenetre.closed) {
        if (ok) direct.fenetre.location.href = a.appUrl;
        else direct.fenetre.close();
      }
      if (ok && !direct.fenetre) window.location.href = a.appUrl;
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Adresse trouvée (QR scanné, image importée ou collée)
  const utiliserTexte = (texte) => {
    const trouve = aliasDepuisQr(texte);
    if (trouve) {
      setAlias(trouve);
      setErreur('');
      return true;
    }
    setErreur(t('Aucune adresse de paiement PI-SPI trouvée. Utilisez le QR « Recevoir / Mon QR » de votre application bancaire.'));
    return false;
  };

  const importer = async (e) => {
    const fichier = e.target.files?.[0];
    e.target.value = '';
    if (!fichier) return;
    setLecture(true);
    try {
      utiliserTexte(await lireQrDepuisFichier(fichier));
    } catch {
      setErreur(t('Image illisible. Réessayez avec une capture d\'écran nette de votre QR.'));
    } finally {
      setLecture(false);
    }
  };

  const coller = async () => {
    try {
      const texte = await navigator.clipboard.readText();
      if (!utiliserTexte(texte)) setAlias(texte);
    } catch {
      setErreur(t('Collage refusé par le navigateur : appuyez longuement dans le champ puis « Coller ».'));
    }
  };

  // Scan caméra : lecture d'une image toutes les 300 ms jusqu'à trouver un QR PI-SPI
  useEffect(() => {
    if (!scan) return undefined;
    let flux = null;
    let actif = true;
    (async () => {
      try {
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!actif) return;
        const video = videoRef.current;
        video.srcObject = flux;
        await video.play();
        while (actif) {
          const texte = await lireQrDepuisVideo(video).catch(() => null);
          if (texte && aliasDepuisQr(texte)) {
            utiliserTexte(texte);
            setScan(false);
            break;
          }
          await new Promise(r => setTimeout(r, 300));
        }
      } catch {
        setErreur(t('Caméra indisponible. Importez plutôt une capture d\'écran de votre QR.'));
        setScan(false);
      }
    })();
    return () => {
      actif = false;
      flux?.getTracks().forEach(piste => piste.stop());
    };
  }, [scan]); // eslint-disable-line react-hooks/exhaustive-deps

  const demarrer = async (aliasForce) => {
    setErreur('');
    setMessage('');
    const aliasPropre = normaliserAlias(aliasForce ?? alias);
    if ((aliasForce || methode === 'demande') && !UUID_V4.test(aliasPropre)) {
      const n = aliasPropre.replace(/-/g, '').length;
      setErreur(t('Adresse de paiement incomplète ou incorrecte ({n} caractères sur 32). Le plus simple : copiez-la depuis l\'application de votre banque et collez-la ici.', { n }));
      return false;
    }
    setEnvoi(true);
    try {
      const r = await apiRequest(urlAcompte, {
        method: 'POST', token,
        body: (aliasForce || methode === 'demande') ? { methode: 'demande', payeurAlias: aliasPropre, objet } : { methode, objet },
      });
      setPaiement(r.data);
      setStatut('en_attente');
      if (aliasForce || methode === 'demande') memoriserAlias(memoriser ? aliasPropre : '');
      return true;
    } catch (err) {
      setErreur(err.message);
      return false;
    } finally {
      setEnvoi(false);
    }
  };

  // GeniusPay : création de la page de paiement puis redirection (retour sur « Mes réservations »)
  const payerGeniusPay = async () => {
    setErreur('');
    setEnvoi(true);
    try {
      const r = await apiRequest(urlAcompte, { method: 'POST', token, body: { methode: 'geniuspay', objet } });
      if (!r.data?.checkoutUrl) throw new Error(t('La page de paiement n\'a pas pu être ouverte. Réessayez.'));
      window.location.assign(r.data.checkoutUrl);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  const simuler = async () => {
    try {
      const r = await apiRequest(`${urlAcompte}/${paiement.txId}/simuler`, { method: 'POST', token });
      setStatut('paye');
      onPaye?.(r.data[objet]);
    } catch (err) {
      setErreur(err.message);
    }
  };

  const recommencer = () => {
    setPaiement(null);
    setStatut(null);
    setMessage('');
  };

  return (
    <div className="acompte-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="acompte-titre" onClick={onFermer}>
      <div className="acompte-modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="acompte-fermer" onClick={onFermer} aria-label={t('Fermer')}><FaTimes /></button>
        <h2 id="acompte-titre">{solde ? t('Payer le solde du séjour') : t('Payer l\'acompte')}</h2>
        {solde ? (
          <dl className="acompte-montants">
            <div><dt>{t('Séjour à {residence}', { residence: reservation.residence.nom })}</dt><dd>{fcfa(reservation.prixTotal)}</dd></div>
            <div className="solde"><dt>{t('Acompte déjà réglé')}</dt><dd>− {fcfa(acompteRegle)}</dd></div>
            <div className="acompte-ligne"><dt>{t('Solde à payer maintenant')}</dt><dd>{fcfa(a.montant)}</dd></div>
          </dl>
        ) : (
          <dl className="acompte-montants">
            <div><dt>{t('Séjour à {residence}', { residence: reservation.residence.nom })}</dt><dd>{fcfa(reservation.prixTotal)}</dd></div>
            <div className="acompte-ligne"><dt>{t('Acompte à payer maintenant ({pct} %)', { pct: a.pourcentage })}</dt><dd>{fcfa(a.montant)}</dd></div>
            <div className="solde"><dt>{t('Solde restant')}</dt><dd>{fcfa(Number(reservation.prixTotal) - Number(a.montant))}</dd></div>
          </dl>
        )}

        {statut === 'paye' ? (
          <div className="acompte-succes" role="status">
            <FaCheckCircle />
            <h3>{solde ? t('Séjour entièrement réglé') : t('Acompte reçu, votre séjour est garanti')}</h3>
            <p>{t('{montant} ont bien été payés{moyen}.', { montant: fcfa(a.montant), moyen: a.methode === 'geniuspay' ? t(' via GeniusPay') : a.methode ? t(' par PI-SPI') : '' })} {solde ? `${t('Rien ne vous sera demandé à l\'arrivée.')} ` : ''}{t('Un reçu vous a été envoyé par email.')}</p>
            <ul className="acompte-recap-succes">
              <li><span>{t('Résidence')}</span><b>{reservation.residence.nom}</b></li>
              <li><span>{t('Dates')}</span><b>{new Date(reservation.dates.arrivee).toLocaleDateString(locale())} → {new Date(reservation.dates.depart).toLocaleDateString(locale())}</b></li>
              {solde
                ? <li><span>{t('Total réglé')}</span><b>{fcfa(reservation.prixTotal)}</b></li>
                : <li><span>{t('Solde restant')}</span><b>{fcfa(Number(reservation.prixTotal) - Number(a.montant))}</b></li>}
            </ul>
            <button type="button" className="btn btn-primary" onClick={onFermer}>{t('Fermer')}</button>
          </div>
        ) : !paiement && fournisseur === null ? (
          <div className="acompte-choix">
            <p className="acompte-choix-titre">{t('Comment souhaitez-vous payer ?')}</p>
            {moyens.includes('geniuspay') && (
              <button type="button" className="acompte-moyen" onClick={() => setFournisseur('geniuspay')}>
                <span className="acompte-moyen-logo"><img src="/images/paiement/geniuspay.png" alt="GeniusPay" /></span>
                <span><b>{t('Mobile Money ou carte')}</b><small>{t('Wave, Orange Money, MTN, Moov, carte bancaire · via GeniusPay')}</small></span>
              </button>
            )}
            {moyens.includes('pispi') && (
              <button type="button" className="acompte-moyen" onClick={() => setFournisseur('pispi')}>
                <span className="acompte-moyen-logo"><img src="/images/paiement/pispi.png" alt="PI-SPI" /></span>
                <span><b>{t('Application bancaire (PI-SPI)')}</b><small>{t('QR code ou demande de paiement, paiement instantané BCEAO')}</small></span>
              </button>
            )}
            {erreur && <p className="error-message" role="alert">{erreur}</p>}
          </div>
        ) : !paiement && fournisseur === 'geniuspay' ? (
          <div className="acompte-genius">
            {moyens.length > 1 && <button type="button" className="acompte-retour-choix" onClick={() => setFournisseur(null)}><FaArrowLeft /> {t('Autre moyen de paiement')}</button>}
            <ul className="acompte-genius-modes" aria-label={t('Moyens acceptés')}>
              {['Wave', 'Orange Money', 'MTN MoMo', 'Moov Money', 'Carte bancaire'].map(m => <li key={m}>{t(m)}</li>)}
            </ul>
            <p className="acompte-aide">{t('Vous allez être redirigé vers la page de paiement sécurisée GeniusPay pour choisir votre moyen de paiement. Une fois le paiement validé, vous revenez automatiquement ici.')}</p>
            {geniusEnCours ? (
              <>
                <a className="btn btn-primary acompte-valider" href={geniusEnCours.checkoutUrl}>{t('Reprendre mon paiement de {montant}', { montant: fcfa(a.montant) })}</a>
                <p className="acompte-astuce">{t('Un paiement est déjà ouvert : il reste valable jusqu\'au {date}.', { date: new Date(geniusEnCours.expireLe).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })}</p>
              </>
            ) : (
              <button type="button" className="btn btn-primary acompte-valider" onClick={payerGeniusPay} disabled={envoi}>
                <FaLock aria-hidden="true" /> {envoi ? t('Ouverture du paiement…') : t('Payer {montant}', { montant: fcfa(a.montant) })}
              </button>
            )}
            {erreur && <p className="error-message" role="alert">{erreur}</p>}
            {!solde && a.conditions && <p className="acompte-conditions">{a.conditions}</p>}
          </div>
        ) : !paiement ? (
          <>
            {moyens.length > 1 && <button type="button" className="acompte-retour-choix" onClick={() => setFournisseur(null)}><FaArrowLeft /> {t('Autre moyen de paiement')}</button>}
            {aliasMemorise && UUID_V4.test(aliasMemorise) && (
              <div className="acompte-rapide">
                <button type="button" className="btn btn-primary acompte-valider" onClick={() => demarrer(aliasMemorise)} disabled={envoi}>
                  {envoi ? t('Envoi…') : t('Payer {montant} avec mon adresse enregistrée', { montant: fcfa(a.montant) })}
                </button>
                <p className="acompte-astuce">{t('Adresse : …{fin}', { fin: aliasMemorise.slice(-6) })} · <button type="button" className="lien" onClick={() => { memoriserAlias(''); setAliasMemorise(''); setAlias(''); }}>{t('en utiliser une autre')}</button></p>
                <div className="acompte-separateur"><span>{t('ou')}</span></div>
              </div>
            )}
            <div className="acompte-methodes" role="tablist">
              {mobile ? (<><button type="button" role="tab" aria-selected={methode === 'demande'} className={methode === 'demande' ? 'active' : ''} onClick={() => setMethode('demande')}>
                <FaMobileAlt /> {mobile ? t('Sur ce téléphone') : t('Demande dans mon appli')}
              </button>
              <button type="button" role="tab" aria-selected={methode === 'qr'} className={methode === 'qr' ? 'active' : ''} onClick={() => setMethode('qr')}>
                <FaQrcode /> {mobile ? t('QR (autre appareil)') : t('QR Code')}
              </button></>) : (<><button type="button" role="tab" aria-selected={methode === 'qr'} className={methode === 'qr' ? 'active' : ''} onClick={() => setMethode('qr')}>
                <FaQrcode /> {mobile ? t('QR (autre appareil)') : t('QR Code')}
              </button>
              <button type="button" role="tab" aria-selected={methode === 'demande'} className={methode === 'demande' ? 'active' : ''} onClick={() => setMethode('demande')}>
                <FaMobileAlt /> {mobile ? t('Sur ce téléphone') : t('Demande dans mon appli')}
              </button></>)}
            </div>

            {methode === 'qr' ? (
              <p className="acompte-aide">
                {t('Un QR Code va s\'afficher : scannez-le avec l\'application de votre banque.')}
                {mobile && ` ${t('Pratique si vous payez depuis un autre appareil (ordinateur, tablette).')}`}
              </p>
            ) : (
              <>
                <p className="acompte-aide acompte-etapes">
                  <b>1.</b> {t('Indiquez votre adresse de paiement PI-SPI')} · <b>2.</b> {t('validez la demande dans l\'application de votre banque.')}
                </p>
                <div className="acompte-sources">
                  <button type="button" onClick={() => fichierRef.current?.click()} disabled={lecture}>
                    <FaImage /> {lecture ? t('Lecture…') : t('Importer mon QR')}
                  </button>
                  {cameraDisponible() && (
                    <button type="button" onClick={() => { setErreur(''); setScan(true); }}>
                      <FaCamera /> {t('Scanner mon QR')}
                    </button>
                  )}
                  {peutColler && (
                    <button type="button" onClick={coller}><FaPaste /> {t('Coller')}</button>
                  )}
                </div>
                <input ref={fichierRef} type="file" accept="image/*" hidden onChange={importer} />
                <p className="acompte-astuce">
                  {t('Astuce : dans l\'application de votre banque, ouvrez « Recevoir / Mon QR PI-SPI », faites une capture d\'écran, puis « Importer mon QR ».')}
                </p>
                {scan && (
                  <div className="acompte-camera">
                    <video ref={videoRef} playsInline muted />
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setScan(false)}>{t('Arrêter')}</button>
                  </div>
                )}
                <label htmlFor="acompte-alias">{t('Votre adresse de paiement PI-SPI')}</label>
                <input id="acompte-alias" value={alias} onChange={(e) => setAlias(e.target.value)}
                  placeholder={t('Collez votre adresse de paiement')} autoComplete="off" autoCorrect="off"
                  autoCapitalize="off" spellCheck="false" inputMode="text" />
                {alias && (
                  <p className={`acompte-alias-etat ${UUID_V4.test(normaliserAlias(alias)) ? 'ok' : ''}`}>
                    {UUID_V4.test(normaliserAlias(alias)) ? t('✓ Adresse au bon format') : t('{n} / 32 caractères', { n: normaliserAlias(alias).replace(/-/g, '').length })}
                  </p>
                )}
                <label className="acompte-memoriser">
                  <input type="checkbox" checked={memoriser} onChange={(e) => setMemoriser(e.target.checked)} />
                  {t('Mémoriser sur cet appareil pour mes prochains paiements')}
                </label>
              </>
            )}

            {erreur && <div className="error-message" role="alert">{erreur}</div>}
            <button type="button" className="btn btn-primary acompte-valider" onClick={() => demarrer()} disabled={envoi}>
              {envoi ? t('Patientez…') : methode === 'qr' ? t('Afficher le QR Code') : t('Envoyer la demande')}
            </button>
          </>
        ) : (
          <>
            {paiement.methode === 'qr' ? (
              <div className="acompte-qr">
                {/* SVG produit par le SDK officiel PI-SPI côté serveur, affiché comme image */}
                <div className="acompte-qr-image">
                  <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(paiement.qrSvg)}`} alt={t('QR Code de paiement PI-SPI')} />
                </div>
                <p>{t('Scannez ce QR Code avec l\'application de votre banque, puis validez le paiement de')} <strong>{fcfa(paiement.montant)}</strong>.</p>
              </div>
            ) : (
              <>
              <div className="acompte-envoyee">
                <FaMobileAlt />
                <p>
                  {paiement.dejaEnvoyee ? t('Une demande vous a déjà été envoyée.') : t('Demande envoyée !')}
                  <br />
                  <strong>{t('Ouvrez l\'application de votre banque')}</strong>, {t('puis validez le paiement de')} <strong>{fcfa(paiement.montant)}</strong>.
                  {' '}{t('Revenez ensuite sur cette page : elle se met à jour toute seule.')}
                </p>
              </div>
              {a.appUrl && (
                <a className="btn btn-primary acompte-ouvrir-app" href={a.appUrl} target="_blank" rel="noopener noreferrer">
                  {t('Ouvrir l\'application PI-SPI pour payer')}
                </a>
              )}
              </>
            )}

            {statut === 'en_attente' && (
              <p className="acompte-attente" role="status"><span className="acompte-spinner" aria-hidden="true" /> {t('En attente de votre validation…')}</p>
            )}
            {message && <div className="error-message" role="alert">{message}</div>}
            {erreur && <div className="error-message" role="alert">{erreur}</div>}

            <div className="acompte-actions">
              {['refuse', 'expire'].includes(statut) && (
                <button type="button" className="btn btn-primary" onClick={recommencer}>{t('Réessayer')}</button>
              )}
              {a.mode === 'simulation' && statut === 'en_attente' && (
                <button type="button" className="btn btn-outline" onClick={simuler}>{t('Simuler le paiement (démo)')}</button>
              )}
              {statut === 'en_attente' && (
                <button type="button" className="btn btn-outline" onClick={recommencer}>{t('Changer de méthode')}</button>
              )}
            </div>
          </>
        )}
        {!solde && a.conditions && statut !== 'paye' && <p className="acompte-conditions">ℹ️ {a.conditions}</p>}
        {solde && statut !== 'paye' && <p className="acompte-conditions">ℹ️ {t('Vous pouvez aussi régler ce solde à votre arrivée, sur place.')}</p>}
        <p className="acompte-pied">
          {fournisseur && <img className="acompte-pied-logo" src={`/images/paiement/${fournisseur === 'geniuspay' ? 'geniuspay' : 'pispi'}.png`} alt="" />}
          {fournisseur === 'geniuspay' ? t('Paiement sécurisé GeniusPay') : fournisseur === 'pispi' ? t('Paiement instantané sécurisé PI-SPI (BCEAO)') : t('Paiement sécurisé · aucune donnée bancaire n\'est conservée sur notre site')}
        </p>
      </div>
    </div>
  );
};

export default PaiementAcompte;
