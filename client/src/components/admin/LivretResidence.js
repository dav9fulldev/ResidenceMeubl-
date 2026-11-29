import React, { useEffect, useState } from 'react';
import { FaBookOpen } from 'react-icons/fa';
import { API_ENDPOINTS } from '../../config/api';
import { useResidences } from '../../context/ResidencesContext';

const CHAMPS = [
  { cle: 'adresse', label: 'Adresse précise', aide: 'Rue, numéro, bâtiment, étage, porte', max: 400, lignes: 2 },
  { cle: 'what3words', label: 'what3words (facultatif)', aide: '///trois.mots.ici : le portail exact, pratique pour les taxis', max: 80 },
  { cle: 'itineraire', label: 'Comment venir', aide: 'Repères, accès en taxi, parking', max: 1500, lignes: 3 },
  { cle: 'arrivee', label: 'Arrivée et remise des clés', aide: 'Heure, qui accueille, boîte à clés, code du portail…', max: 1500, lignes: 3 },
  { cle: 'depart', label: 'Départ', aide: 'Heure, où laisser les clés', max: 800, lignes: 2 },
  { cle: 'wifiNom', label: 'Wi-Fi : nom du réseau', max: 100 },
  { cle: 'wifiCode', label: 'Wi-Fi : mot de passe', max: 100 },
  { cle: 'regles', label: 'Règles de la maison', aide: 'Bruit, fêtes, animaux, tabac, visiteurs…', max: 2000, lignes: 3 },
  { cle: 'contacts', label: 'Contacts utiles', aide: 'Gardien, urgences, pharmacie, restaurants…', max: 800, lignes: 2 },
  { cle: 'infos', label: 'Autres informations', aide: 'Climatisation, eau chaude, poubelles, groupe électrogène…', max: 2000, lignes: 3 },
];

/** Livret d'accueil d'une résidence, remis au voyageur 2 jours avant son arrivée. */
const LivretResidence = ({ residenceId }) => {
  const { adminRequest } = useResidences();
  const [l, setL] = useState(null);
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState({ texte: '', erreur: false });

  useEffect(() => {
    setL(null); setOuvert(false); setMessage({ texte: '', erreur: false });
    adminRequest(API_ENDPOINTS.admin.welcomeBook(residenceId)).then(r => setL(r.data)).catch(e => setMessage({ texte: e.message, erreur: true }));
  }, [adminRequest, residenceId]);

  const enregistrer = async (e) => {
    e.preventDefault();
    setEnCours(true); setMessage({ texte: '', erreur: false });
    try {
      setL((await adminRequest(API_ENDPOINTS.admin.welcomeBook(residenceId), { method: 'PUT', body: l })).data);
      setMessage({ texte: 'Livret enregistré : vos voyageurs confirmés le reçoivent 2 jours avant leur arrivée.', erreur: false });
    } catch (err) {
      setMessage({ texte: err.message, erreur: true });
    } finally {
      setEnCours(false);
    }
  };

  const rempli = l && CHAMPS.some(c => l[c.cle]);

  return (
    <div className="cal-bloc">
      <h3><FaBookOpen aria-hidden="true" /> Livret d'accueil</h3>
      <p>Adresse précise, clés, Wi-Fi, règles : remis au voyageur dans « Mes réservations » 2 jours avant l'arrivée, et rappelé dans l'email de la veille. Jamais affiché sur la fiche publique.</p>
      {!l && !message.texte && <p>Chargement…</p>}
      {l && !ouvert && (
        <button type="button" className={`adm-btn ${rempli ? '' : 'principal'}`} onClick={() => setOuvert(true)}>
          {rempli ? 'Modifier le livret' : 'Préparer le livret'}
        </button>
      )}
      {l && ouvert && (
        <form className="cal-livret" onSubmit={enregistrer}>
          {CHAMPS.map(c => (
            <label key={c.cle}>
              <span>{c.label}</span>
              {c.lignes
                ? <textarea rows={c.lignes} maxLength={c.max} value={l[c.cle]} placeholder={c.aide} onChange={(e) => setL(v => ({ ...v, [c.cle]: e.target.value }))} />
                : <input maxLength={c.max} value={l[c.cle]} placeholder={c.aide || ''} onChange={(e) => setL(v => ({ ...v, [c.cle]: e.target.value }))} />}
            </label>
          ))}
          <div className="cal-livret-actions">
            <button type="submit" className="adm-btn principal" disabled={enCours}>Enregistrer le livret</button>
            <button type="button" className="adm-btn" onClick={() => setOuvert(false)}>Fermer</button>
          </div>
        </form>
      )}
      {message.texte && <p className={message.erreur ? 'cal-erreur' : 'cal-message'} role="status">{message.texte}</p>}
    </div>
  );
};

export default LivretResidence;
