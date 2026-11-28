import React, { useCallback, useEffect, useState } from 'react';
import { FaSyncAlt, FaTrash, FaCopy, FaCheck, FaExclamationTriangle, FaPlus } from 'react-icons/fa';
import { API_ENDPOINTS } from '../../config/api';
import { useResidences } from '../../context/ResidencesContext';

const PLATEFORMES = ['Airbnb', 'Booking', 'Google Agenda', 'Autre'];
const quand = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'jamais');
const jour = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/**
 * Synchronisation d'une résidence avec Airbnb, Booking… (iCal) :
 * lien BABI à coller chez eux, liens de leurs calendriers à coller ici.
 */
const CalendriersSynchro = ({ residenceId, onChange }) => {
  const { adminRequest } = useResidences();
  const [etat, setEtat] = useState(null);
  const [form, setForm] = useState({ nom: 'Airbnb', url: '' });
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState({ texte: '', erreur: false });
  const [copie, setCopie] = useState(false);

  const charger = useCallback(async () => {
    try {
      setEtat((await adminRequest(API_ENDPOINTS.admin.calendars(residenceId))).data);
    } catch (e) {
      setMessage({ texte: e.message, erreur: true });
    }
  }, [adminRequest, residenceId]);
  useEffect(() => { setEtat(null); setMessage({ texte: '', erreur: false }); charger(); }, [charger]);

  const agir = async (fn, ok) => {
    setEnCours(true); setMessage({ texte: '', erreur: false });
    try {
      const d = (await fn()).data;
      setEtat(d.calendriers ? d : { ...etat, ...d });
      if (ok) setMessage({ texte: ok, erreur: false });
      onChange?.();
    } catch (e) {
      setMessage({ texte: e.message, erreur: true });
    } finally {
      setEnCours(false);
    }
  };

  const ajouter = (e) => {
    e.preventDefault();
    agir(async () => {
      const r = await adminRequest(API_ENDPOINTS.admin.calendars(residenceId), { method: 'POST', body: form });
      setForm(f => ({ ...f, url: '' }));
      return r;
    }, 'Calendrier ajouté : ses dates réservées sont maintenant bloquées sur BABI.');
  };

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(etat.exportUrl);
      setCopie(true);
      setTimeout(() => setCopie(false), 2000);
    } catch {
      setMessage({ texte: 'Copie impossible : sélectionnez le lien et copiez-le.', erreur: true });
    }
  };

  if (!etat) return <div className="cal-bloc"><h3>Synchroniser avec Airbnb, Booking…</h3><p>{message.texte || 'Chargement…'}</p></div>;

  return (
    <div className="cal-bloc cal-synchro">
      <h3>Synchroniser avec Airbnb, Booking…</h3>
      <p>Évitez les doubles réservations si la résidence est aussi proposée ailleurs.</p>

      <h4>1. Le calendrier BABI chez eux</h4>
      <p className="cal-aide">Collez ce lien dans Airbnb (Calendrier → Disponibilités → Associer des calendriers) ou Booking (Tarifs et disponibilités → Synchroniser les calendriers). Vos réservations BABI y seront bloquées.</p>
      <div className="cal-lien">
        <input readOnly value={etat.exportUrl} aria-label="Lien du calendrier BABI" onFocus={(e) => e.target.select()} />
        <button type="button" className="adm-btn" onClick={copier}>{copie ? <><FaCheck /> Copié</> : <><FaCopy /> Copier</>}</button>
      </div>
      <button type="button" className="btn-lien-discret" disabled={enCours}
        onClick={() => window.confirm('Créer un nouveau lien ? L\'ancien cessera de fonctionner : il faudra coller le nouveau sur chaque plateforme.') && agir(() => adminRequest(API_ENDPOINTS.admin.calendars(residenceId, '/lien'), { method: 'POST' }), 'Nouveau lien créé.')}>
        Lien partagé par erreur ? En créer un nouveau
      </button>

      <h4>2. Leurs calendriers chez BABI</h4>
      {etat.calendriers.length === 0 && <p className="cal-aide">Aucun calendrier externe. Copiez le lien iCal « Exporter le calendrier » de l'autre plateforme et collez-le ci-dessous.</p>}
      <ul className="cal-externes">
        {etat.calendriers.map(c => (
          <li key={c.id}>
            <div>
              <b>{c.nom}</b>
              <small>
                {c.erreur
                  ? <span className="cal-erreur"><FaExclamationTriangle aria-hidden="true" /> {c.erreur}</span>
                  : <>{c.evenements ?? 0} période(s) bloquée(s) · lu {quand(c.derniereSync)}</>}
              </small>
              {c.conflits?.length > 0 && (
                <small className="cal-erreur"><FaExclamationTriangle aria-hidden="true" /> Double réservation : {c.conflits.map(x => `${x.reservationId} (${jour(x.arrivee)} → ${jour(x.depart)})`).join(', ')}</small>
              )}
            </div>
            <span className="cal-externes-actions">
              <button type="button" className="adm-btn" disabled={enCours} aria-label={`Relire ${c.nom}`}
                onClick={() => agir(() => adminRequest(API_ENDPOINTS.admin.calendars(residenceId, `/${c.id}/synchroniser`), { method: 'POST' }), 'Calendrier relu.')}><FaSyncAlt /></button>
              <button type="button" className="adm-btn" disabled={enCours} aria-label={`Retirer ${c.nom}`}
                onClick={() => window.confirm(`Retirer le calendrier ${c.nom} ? Ses dates redeviendront réservables sur BABI.`) && agir(() => adminRequest(API_ENDPOINTS.admin.calendars(residenceId, `/${c.id}`), { method: 'DELETE' }), 'Calendrier retiré.')}><FaTrash /></button>
            </span>
          </li>
        ))}
      </ul>
      <form className="cal-ajout" onSubmit={ajouter}>
        <select value={form.nom} onChange={(e) => setForm(f => ({ ...f, nom: e.target.value }))} aria-label="Plateforme">
          {PLATEFORMES.map(p => <option key={p}>{p}</option>)}
        </select>
        <input type="url" required placeholder="https://…/calendar.ics" value={form.url} onChange={(e) => setForm(f => ({ ...f, url: e.target.value }))} aria-label="Lien iCal de l'autre plateforme" />
        <button type="submit" className="adm-btn principal" disabled={enCours || !form.url.trim()}><FaPlus /> Ajouter</button>
      </form>
      <p className="cal-aide">Les calendriers sont relus automatiquement chaque heure.</p>
      {message.texte && <p className={message.erreur ? 'cal-erreur' : 'cal-message'} role="status">{message.texte}</p>}
    </div>
  );
};

export default CalendriersSynchro;
