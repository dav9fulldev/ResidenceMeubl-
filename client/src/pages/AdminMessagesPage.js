import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FaArrowLeft, FaComments } from 'react-icons/fa';
import { API_ENDPOINTS } from '../config/api';
import { useResidences } from '../context/ResidencesContext';
import Conversation from '../components/Conversation';
import './AdminMessagesPage.css';

const RAFRAICHIR_MS = 30000;
const jour = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');
const quand = (d) => {
  const date = new Date(d);
  const memeJour = date.toDateString() === new Date().toDateString();
  return memeJour ? date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

/** Partenaire : conversations avec les voyageurs, une par réservation. */
const AdminMessagesPage = () => {
  const { adminRequest } = useResidences();
  const [params, setParams] = useSearchParams();
  const choisie = params.get('reservation');
  const [liste, setListe] = useState(null);
  const [erreur, setErreur] = useState('');
  const [entete, setEntete] = useState(null);

  const chargerListe = useCallback(async () => {
    try {
      setListe((await adminRequest(API_ENDPOINTS.admin.conversations)).data);
      setErreur('');
    } catch (e) {
      setErreur(e.message);
    }
  }, [adminRequest]);

  useEffect(() => {
    chargerListe();
    const minuterie = setInterval(() => { if (document.visibilityState === 'visible') chargerListe(); }, RAFRAICHIR_MS);
    return () => clearInterval(minuterie);
  }, [chargerListe]);

  const charger = useCallback(async () => {
    const d = (await adminRequest(API_ENDPOINTS.admin.messages(choisie))).data;
    setEntete({ ...d.reservation, voyageur: d.voyageur });
    return d;
  }, [adminRequest, choisie]);
  const envoyer = useCallback(async (texte) => {
    const m = (await adminRequest(API_ENDPOINTS.admin.messages(choisie), { method: 'POST', body: { texte } })).data;
    chargerListe();
    return m;
  }, [adminRequest, choisie, chargerListe]);
  // Après lecture : la liste et la pastille du menu se mettent à jour
  const dejaLu = useRef(null);
  const onLu = useCallback(() => {
    setListe(l => l?.map(c => (c.reservationId === choisie ? { ...c, nonLus: 0 } : c)));
    if (dejaLu.current !== choisie) { dejaLu.current = choisie; window.dispatchEvent(new Event('babi:messages-lus')); }
  }, [choisie]);

  useEffect(() => { setEntete(null); }, [choisie]);

  return (
    <div className="msg-page">
      <header className="admin-page-header">
        <div>
          <h1>Messages</h1>
          <p>Vos échanges avec les voyageurs, réservation par réservation. Ils sont prévenus par email de votre réponse.</p>
        </div>
      </header>
      {erreur && <p className="error-message" role="alert">{erreur}</p>}

      <div className={`msg-grille ${choisie ? 'fil-ouvert' : ''}`}>
        <nav className="adm-carte msg-liste" aria-label="Conversations">
          {liste === null && <p className="msg-vide">Chargement…</p>}
          {liste?.length === 0 && (
            <p className="msg-vide">Aucune conversation pour l'instant. Pour écrire à un voyageur, ouvrez sa réservation dans <Link to="/admin/reservations">Réservations</Link> et choisissez « Message ».</p>
          )}
          <ul>
            {liste?.map(c => (
              <li key={c.reservationId}>
                <button type="button" className={`msg-item ${c.reservationId === choisie ? 'actif' : ''} ${c.nonLus ? 'non-lu' : ''}`}
                  aria-current={c.reservationId === choisie ? 'true' : undefined}
                  onClick={() => setParams({ reservation: c.reservationId })}>
                  <span className="msg-item-haut">
                    <b>{c.voyageur || 'Voyageur'}</b>
                    <span className="msg-item-date">{c.dernier?.le ? quand(c.dernier.le) : ''}</span>
                  </span>
                  <span className="msg-item-residence">{c.residence} · {jour(c.arrivee)} → {jour(c.depart)}</span>
                  <span className="msg-item-extrait">
                    {c.dernier?.auteur === 'partenaire' ? 'Vous : ' : ''}{c.dernier?.texte}
                    {c.nonLus > 0 && <span className="admin-badge small" aria-label={`${c.nonLus} non lu(s)`}>{c.nonLus}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section className="adm-carte msg-fil" aria-label="Conversation">
          {choisie ? (
            <>
              <div className="msg-fil-entete">
                <button type="button" className="msg-retour" onClick={() => setParams({})} aria-label="Retour aux conversations"><FaArrowLeft /></button>
                <div>
                  <h2>{entete?.voyageur ? `${entete.voyageur.prenom || ''} ${entete.voyageur.nom || ''}`.trim() : 'Conversation'}</h2>
                  {entete && <p>{entete.residence} · du {jour(entete.arrivee)} au {jour(entete.depart)} · Réf. {entete.id}</p>}
                </div>
              </div>
              <Conversation key={choisie} charger={charger} envoyer={envoyer} moi="partenaire" interlocuteur="le voyageur" onLu={onLu} />
            </>
          ) : (
            <p className="msg-vide msg-choisir"><FaComments aria-hidden="true" /> Choisissez une conversation.</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default AdminMessagesPage;
