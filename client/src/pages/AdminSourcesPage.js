import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { FaCheckCircle, FaCopy, FaExclamationTriangle, FaShieldAlt } from 'react-icons/fa';
import { API_ENDPOINTS } from '../config/api';
import { useResidences } from '../context/ResidencesContext';
import { useCompte } from '../context/CompteContext';
import { fcfa } from './AdminFinancesPage';
import './AdminFinances.css';
import './AdminBoosters.css';

// Supports proposés pour les liens de campagne (utm_medium)
const SUPPORTS = {
  paid_social: 'Publicité réseaux sociaux (Facebook, Instagram, TikTok)',
  cpc: 'Publicité moteur de recherche (Google Ads)',
  social: 'Publication gratuite sur un réseau social',
  whatsapp: 'Statut, groupe ou chaîne WhatsApp',
  influenceur: 'Influenceur ou partenaire',
  email: 'Email ou newsletter',
  affiche: 'Affiche, flyer, QR code imprimé',
};
const PAGES = { '/': 'Accueil', '/residences': 'Toutes les résidences', '/devenir-partenaire': 'Devenir partenaire (recruter des propriétaires)' };
// Même adresse que le back-office (le site public et l'administration sont servis ensemble)
const SITE = window.location.origin;
const LIBELLES_SUPPORT = { ...SUPPORTS, organique: 'Recherche gratuite', lien: 'Lien depuis un autre site', ia: 'Assistant IA', '': '—' };

const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10} %` : '—');
const nettoyerSaisie = (v) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

/**
 * Plateforme : d'où viennent les visiteurs, les réservations et les partenaires (liens UTM,
 * Google, Facebook…), et générateur de liens de campagne pour les publicités.
 */
const AdminSourcesPage = () => {
  const { adminRequest } = useResidences();
  const { compte } = useCompte();
  const [jours, setJours] = useState(30);
  const [d, setD] = useState(null);
  const [erreur, setErreur] = useState('');
  const [lien, setLien] = useState({ page: '/', source: 'facebook', support: 'paid_social', campagne: '' });
  const [copie, setCopie] = useState(false);

  const charger = useCallback(async () => {
    try {
      setErreur('');
      setD((await adminRequest(API_ENDPOINTS.admin.platformSources(jours))).data);
    } catch (e) { setErreur(e.message); }
  }, [adminRequest, jours]);
  useEffect(() => { charger(); }, [charger]);

  const url = useMemo(() => {
    const p = new URLSearchParams({ utm_source: nettoyerSaisie(lien.source) || 'source', utm_medium: lien.support });
    if (nettoyerSaisie(lien.campagne)) p.set('utm_campaign', nettoyerSaisie(lien.campagne));
    return `${SITE}${lien.page}?${p.toString()}`;
  }, [lien]);

  if (compte && !compte.superAdmin) return <Navigate to="/admin/dashboard" replace />;

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopie(true);
      setTimeout(() => setCopie(false), 2500);
    } catch { setErreur('Copie impossible : sélectionnez le lien et copiez-le à la main.'); }
  };

  const total = d?.total;
  return (
    <div className="finances-page boosters-page">
      <header className="admin-page-header">
        <div>
          <h1>Sources</h1>
          <p>D’où viennent les visiteurs, les réservations et les nouveaux partenaires. Pour chaque publicité, créez un lien de campagne ci-dessous : ses résultats apparaissent ici. Une visite est comptée une fois par session, sans donnée personnelle.</p>
        </div>
        <label className="sources-periode">Période
          <select value={jours} onChange={(e) => setJours(Number(e.target.value))}>
            {[7, 30, 90, 365].map(n => <option key={n} value={n}>{n} derniers jours</option>)}
          </select>
        </label>
      </header>
      {erreur && <p className="params-msg erreur" role="alert"><FaExclamationTriangle /> {erreur}</p>}

      {total && (
        <div className="fin-kpis">
          <div className="adm-carte fin-kpi"><p>Visites</p><strong>{total.visites}</strong><small>sessions sur le site</small></div>
          <div className="adm-carte fin-kpi or"><p>Réservations</p><strong>{total.reservations}</strong><small>{pct(total.reservations, total.visites)} des visites</small></div>
          <div className="adm-carte fin-kpi vert"><p>Confirmées</p><strong>{fcfa(total.montant)}</strong><small>{total.confirmees} réservation{total.confirmees > 1 ? 's' : ''}</small></div>
          <div className="adm-carte fin-kpi"><p>Partenaires inscrits</p><strong>{total.partenaires}</strong><small>nouveaux comptes</small></div>
        </div>
      )}

      <div className="adm-carte fin-tableau">
        <h2>Par source</h2>
        <table>
          <thead><tr><th>Source</th><th>Support</th><th>Campagne</th><th>Visites</th><th>Réservations</th><th>Taux</th><th>Confirmé</th><th>Partenaires</th></tr></thead>
          <tbody>
            {d?.lignes?.length ? d.lignes.map(l => (
              <tr key={`${l.source}|${l.support}|${l.campagne}`}>
                <td><b>{l.source === 'direct' ? 'Direct ou inconnu' : l.source}</b></td>
                <td>{LIBELLES_SUPPORT[l.support] || l.support}</td>
                <td>{l.campagne || '—'}</td>
                <td>{l.visites}</td>
                <td>{l.reservations}</td>
                <td>{pct(l.reservations, l.visites)}</td>
                <td>{l.confirmees ? <>{fcfa(l.montant)}<small>{l.confirmees} confirmée{l.confirmees > 1 ? 's' : ''}</small></> : '—'}</td>
                <td>{l.partenaires || '—'}</td>
              </tr>
            )) : <tr><td colSpan={8} className="ent-vide">{d ? 'Aucune visite enregistrée sur cette période.' : 'Chargement…'}</td></tr>}
          </tbody>
        </table>
        <p className="verif-aide">« Direct ou inconnu » : adresse tapée, favori, application (WhatsApp n’indique pas toujours d’où vient le visiteur), et réservations antérieures au suivi. Utilisez un lien de campagne pour chaque publication : c’est la seule manière de la mesurer à coup sûr.</p>
      </div>

      <div className="adm-carte fin-bloc">
        <h2>Créer un lien de campagne</h2>
        <div className="booster-champs">
          <label>Page d’arrivée
            <select value={lien.page} onChange={(e) => setLien(l => ({ ...l, page: e.target.value }))}>
              {Object.entries(PAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Source (où paraît la publicité)
            <input value={lien.source} maxLength={40} onChange={(e) => setLien(l => ({ ...l, source: e.target.value }))} placeholder="facebook, instagram, google, tiktok…" />
          </label>
          <label>Support
            <select value={lien.support} onChange={(e) => setLien(l => ({ ...l, support: e.target.value }))}>
              {Object.entries(SUPPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Nom de la campagne
            <input value={lien.campagne} maxLength={50} onChange={(e) => setLien(l => ({ ...l, campagne: e.target.value }))} placeholder="Ex. fetes-fin-annee, diaspora-paris" />
          </label>
        </div>
        <p className="sources-lien"><code>{url}</code></p>
        <button type="button" className="adm-btn principal" onClick={copier}>{copie ? <><FaCheckCircle /> Lien copié</> : <><FaCopy /> Copier le lien</>}</button>
        <p className="verif-aide">Collez ce lien dans la publicité (bouton « En savoir plus » de Facebook, annonce Google, bio Instagram…). Gardez un nom de campagne par publicité pour comparer leurs résultats.</p>
      </div>

      {d?.bouclier && (
        <div className="adm-carte fin-bloc">
          <h2><FaShieldAlt /> Robots d’attaque</h2>
          <p><b>{d.bouclier.bloques}</b> requête{d.bouclier.bloques > 1 ? 's' : ''} de scanners refusée{d.bouclier.bloques > 1 ? 's' : ''} et <b>{d.bouclier.bannis}</b> adresse{d.bouclier.bannis > 1 ? 's' : ''} IP bannie{d.bouclier.bannis > 1 ? 's' : ''} pour une heure, depuis le dernier redémarrage du serveur.</p>
        </div>
      )}
    </div>
  );
};

export default AdminSourcesPage;
