import React, { useCallback, useEffect, useState } from 'react';
import { FaPlus, FaTrash, FaCopy, FaCheck } from 'react-icons/fa';
import { API_ENDPOINTS } from '../config/api';
import { useResidences } from '../context/ResidencesContext';
import { useCompte } from '../context/CompteContext';
import './AdminFinances.css';
import './AdminPromosPage.css';

const VIDE = { code: '', type: 'pourcentage', valeur: 10, debut: '', fin: '', maxUtilisations: '', nuitsMin: 1, residences: [] };
const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`;
const jour = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const aujourdhui = () => new Date().toISOString().slice(0, 10);

const etat = (p) => {
  if (!p.actif) return ['Désactivé', 'gris'];
  if (p.fin && p.fin < aujourdhui()) return ['Expiré', 'gris'];
  if (p.maxUtilisations && p.utilisations >= p.maxUtilisations) return ['Épuisé', 'gris'];
  if (p.debut && p.debut > aujourdhui()) return ['Programmé', 'or'];
  return ['Actif', 'vert'];
};

/**
 * Partenaire : codes promo pour ses résidences (réduction à sa charge, commission calculée sur le prix réduit).
 * Administrateur de la plateforme : codes valables pour toutes les résidences, réduction à la charge de BABI RESIDENCE.
 */
const AdminPromosPage = () => {
  const { adminRequest, residences } = useResidences();
  const plateforme = Boolean(useCompte().compte?.superAdmin);
  const [liste, setListe] = useState(null);
  const [f, setF] = useState(VIDE);
  const [ouvert, setOuvert] = useState(false);
  const [message, setMessage] = useState({ texte: '', erreur: false });
  const [enCours, setEnCours] = useState(false);
  const [copie, setCopie] = useState('');

  const charger = useCallback(async () => {
    try { setListe((await adminRequest(API_ENDPOINTS.admin.promos())).data); } catch (e) { setMessage({ texte: e.message, erreur: true }); }
  }, [adminRequest]);
  useEffect(() => { charger(); }, [charger]);

  const agir = async (fn, ok) => {
    setEnCours(true); setMessage({ texte: '', erreur: false });
    try { await fn(); await charger(); if (ok) setMessage({ texte: ok, erreur: false }); return true; } catch (e) { setMessage({ texte: e.message, erreur: true }); return false; } finally { setEnCours(false); }
  };

  const creer = async (e) => {
    e.preventDefault();
    const ok = await agir(() => adminRequest(API_ENDPOINTS.admin.promos(), { method: 'POST', body: { ...f, valeur: Number(f.valeur), nuitsMin: Number(f.nuitsMin) || 1 } }),
      plateforme ? `Code ${f.code.toUpperCase().replace(/\s+/g, '')} créé : valable pour toutes les résidences, réduction payée par BABI RESIDENCE.` : `Code ${f.code.toUpperCase().replace(/\s+/g, '')} créé. Partagez-le avec vos clients : ils le saisissent au moment de réserver.`);
    if (ok) { setF(VIDE); setOuvert(false); }
  };

  const basculerResidence = (id) => setF(v => ({ ...v, residences: v.residences.includes(id) ? v.residences.filter(x => x !== id) : [...v.residences, id] }));
  const copier = async (code) => { try { await navigator.clipboard.writeText(code); setCopie(code); setTimeout(() => setCopie(''), 1500); } catch { /* copie impossible */ } };
  const nomResidence = (id) => residences.find(r => r.id === id)?.name || `#${id}`;

  return (
    <div className="finances-page">
      <header className="admin-page-header">
        <div>
          <h1>{plateforme ? 'Codes promo de la plateforme' : 'Codes promo'}</h1>
          {plateforme
            ? <p>Codes valables pour toutes les résidences des partenaires (campagnes, partenariats, premier séjour…). La réduction est payée par BABI RESIDENCE : chaque partenaire reçoit le prix normal moins la commission, la différence est comptée dans Finances.</p>
            : <p>Offrez une réduction à vos clients : fêtes, entreprises partenaires, premier séjour… Le code se saisit au moment de réserver ; la réduction est à votre charge et la commission est calculée sur le prix réduit. Les codes de BABI RESIDENCE, eux, sont payés par la plateforme : vous recevez le prix normal.</p>}
        </div>
        {!ouvert && <button type="button" className="adm-btn principal" onClick={() => setOuvert(true)}><FaPlus /> Nouveau code</button>}
      </header>

      {message.texte && <p className={message.erreur ? 'fin-alerte' : 'fin-ok'} role="status">{message.texte}</p>}

      {ouvert && (
        <form className="adm-carte promo-form" onSubmit={creer}>
          <div className="promo-grille">
            <label>Code<input required value={f.code} maxLength={20} placeholder="Ex. FETES2026" onChange={(e) => setF(v => ({ ...v, code: e.target.value.toUpperCase() }))} /></label>
            <label>Réduction
              <span className="promo-ligne">
                <input type="number" min="1" max={f.type === 'pourcentage' ? 90 : undefined} required value={f.valeur} onChange={(e) => setF(v => ({ ...v, valeur: e.target.value }))} />
                <select value={f.type} onChange={(e) => setF(v => ({ ...v, type: e.target.value }))}>
                  <option value="pourcentage">%</option>
                  <option value="montant">FCFA</option>
                </select>
              </span>
            </label>
            <label>Valable à partir du<input type="date" value={f.debut} onChange={(e) => setF(v => ({ ...v, debut: e.target.value }))} /></label>
            <label>Jusqu'au<input type="date" value={f.fin} onChange={(e) => setF(v => ({ ...v, fin: e.target.value }))} /></label>
            <label>Utilisations maximum<input type="number" min="1" placeholder="Illimité" value={f.maxUtilisations} onChange={(e) => setF(v => ({ ...v, maxUtilisations: e.target.value }))} /></label>
            <label>Séjour minimum (nuits)<input type="number" min="1" value={f.nuitsMin} onChange={(e) => setF(v => ({ ...v, nuitsMin: e.target.value }))} /></label>
          </div>
          {!plateforme && <fieldset className="promo-residences">
            <legend>Résidences concernées <small>(aucune cochée = toutes)</small></legend>
            {residences.map(r => (
              <label key={r.id}><input type="checkbox" checked={f.residences.includes(r.id)} onChange={() => basculerResidence(r.id)} /> {r.name}</label>
            ))}
          </fieldset>}
          <p className="verif-aide">Les dates portent sur le jour où le client réserve. Une réservation envoyée compte une utilisation, même si elle est ensuite refusée ou annulée.</p>
          <div className="promo-actions">
            <button type="submit" className="adm-btn principal" disabled={enCours}>Créer le code</button>
            <button type="button" className="adm-btn" onClick={() => { setOuvert(false); setF(VIDE); }}>Annuler</button>
          </div>
        </form>
      )}

      <div className="adm-carte fin-tableau">
        <table>
          <thead><tr><th>Code</th><th>Réduction</th><th>Conditions</th><th>Utilisations</th><th>État</th><th /></tr></thead>
          <tbody>
            {liste === null && <tr><td colSpan={6} className="ent-vide">Chargement…</td></tr>}
            {liste?.length === 0 && <tr><td colSpan={6} className="ent-vide">Aucun code promo pour l'instant.</td></tr>}
            {liste?.map(p => {
              const [libelle, couleur] = etat(p);
              return (
                <tr key={p.id}>
                  <td><code className="promo-code">{p.code}</code> <button type="button" className="promo-copier" onClick={() => copier(p.code)} aria-label={`Copier ${p.code}`}>{copie === p.code ? <FaCheck /> : <FaCopy />}</button></td>
                  <td>{p.type === 'pourcentage' ? `−${p.valeur} %` : `−${fcfa(p.valeur)}`}</td>
                  <td>
                    {[p.debut && `dès le ${jour(p.debut)}`, p.fin && `jusqu'au ${jour(p.fin)}`, p.nuitsMin > 1 && `${p.nuitsMin} nuits min.`].filter(Boolean).join(' · ') || 'Aucune'}
                    <small>{plateforme ? 'Toutes les résidences des partenaires' : p.residences.length ? p.residences.map(nomResidence).join(', ') : 'Toutes vos résidences'}</small>
                  </td>
                  <td>{p.utilisations}{p.maxUtilisations ? ` / ${p.maxUtilisations}` : ''}</td>
                  <td><span className={`promo-etat ${couleur}`}>{libelle}</span></td>
                  <td>
                    <div className="fin-actions">
                      <button type="button" className="adm-btn" disabled={enCours} onClick={() => agir(() => adminRequest(API_ENDPOINTS.admin.promos(`/${p.id}`), { method: 'PUT', body: { actif: !p.actif } }), p.actif ? 'Code désactivé.' : 'Code réactivé.')}>{p.actif ? 'Désactiver' : 'Réactiver'}</button>
                      <button type="button" className="adm-btn" disabled={enCours} aria-label={`Supprimer ${p.code}`} onClick={() => window.confirm(`Supprimer le code ${p.code} ? Les réservations déjà faites gardent leur réduction.`) && agir(() => adminRequest(API_ENDPOINTS.admin.promos(`/${p.id}`), { method: 'DELETE' }), 'Code supprimé.')}><FaTrash /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminPromosPage;
