import React, { useState } from 'react';
import { FaFileInvoice } from 'react-icons/fa';
import { API_ENDPOINTS, apiRequest } from '../config/api';
import DocumentSejour from './DocumentSejour';
import useLangue from '../i18n';

/**
 * Voyageur : facture / reçu d'un séjour payé. Avant la première émission, il peut indiquer
 * l'entreprise à facturer (mission, ONG…) ; ensuite le document est figé.
 */
const FactureReservation = ({ reservation, token }) => {
  const { t } = useLangue();
  const [doc, setDoc] = useState(null);
  const [formulaire, setFormulaire] = useState(false);
  const [f, setF] = useState({ societe: reservation.facturation?.societe || '', adresse: reservation.facturation?.adresse || '', ncc: reservation.facturation?.ncc || '' });
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState('');
  const emise = Boolean(reservation.facture?.numero);

  const afficher = async (e) => {
    e?.preventDefault();
    setEnCours(true); setErreur('');
    try {
      if (!emise && formulaire) await apiRequest(API_ENDPOINTS.client.billing(reservation.id), { method: 'PUT', token, body: f });
      setDoc((await apiRequest(API_ENDPOINTS.client.invoice(reservation.id), { token })).data);
      setFormulaire(false);
    } catch (err) {
      setErreur(err.message);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="client-facture">
      {!formulaire && (
        <div className="client-facture-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => afficher()} disabled={enCours}>
            <FaFileInvoice aria-hidden="true" /> {reservation.facture?.type === 'facture' ? t('Ma facture') : t('Mon reçu / ma facture')}
          </button>
          {!emise && <button type="button" className="btn-lien-discret" onClick={() => setFormulaire(true)}>{t('Au nom d\'une entreprise ?')}</button>}
        </div>
      )}
      {formulaire && (
        <form className="client-facture-form" onSubmit={afficher}>
          <p className="acces-hint">{t('Ces informations figureront sur le document. Elles ne pourront plus être modifiées ensuite.')}</p>
          <label>{t('Entreprise ou organisation')}<input value={f.societe} maxLength={120} onChange={(e) => setF(v => ({ ...v, societe: e.target.value }))} required /></label>
          <label>{t('Adresse')}<input value={f.adresse} maxLength={200} onChange={(e) => setF(v => ({ ...v, adresse: e.target.value }))} /></label>
          <label>{t('N° de compte contribuable (facultatif)')}<input value={f.ncc} maxLength={40} onChange={(e) => setF(v => ({ ...v, ncc: e.target.value }))} /></label>
          <div className="client-facture-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={enCours}>{t('Afficher le document')}</button>
            <button type="button" className="btn-lien-discret" onClick={() => setFormulaire(false)}>{t('Annuler')}</button>
          </div>
        </form>
      )}
      {erreur && <p className="error-message" role="alert">{erreur}</p>}
      {doc && <DocumentSejour doc={doc} onFermer={() => setDoc(null)} />}
    </div>
  );
};

export default FactureReservation;
