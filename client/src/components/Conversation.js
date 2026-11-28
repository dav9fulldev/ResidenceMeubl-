import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FaPaperPlane, FaExclamationTriangle, FaCheck, FaCheckDouble } from 'react-icons/fa';
import './Conversation.css';
import useLangue, { locale } from '../i18n';

const MAX = 2000;
const RAFRAICHIR_MS = 20000;
const heure = (d) => new Date(d).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Fil de discussion d'une réservation (voyageur ou partenaire).
 *  charger()      → { messages, ouverte }
 *  envoyer(texte) → message créé
 *  moi            'voyageur' | 'partenaire'
 * Rafraîchi toutes les 20 s tant qu'il est affiché et que l'onglet est visible.
 */
const Conversation = ({ charger, envoyer, moi, interlocuteur, onLu }) => {
  const { t } = useLangue();
  const [fil, setFil] = useState(null);
  const [texte, setTexte] = useState('');
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const bas = useRef(null);
  const nombre = useRef(0);

  const lire = useCallback(async () => {
    try {
      const d = await charger();
      setFil(d);
      setErreur('');
      if (onLu) onLu();
    } catch (e) {
      setErreur(e.message);
    }
  }, [charger, onLu]);

  useEffect(() => {
    lire();
    const minuterie = setInterval(() => { if (document.visibilityState === 'visible') lire(); }, RAFRAICHIR_MS);
    return () => clearInterval(minuterie);
  }, [lire]);

  // Défiler vers le dernier message quand il en arrive un
  useEffect(() => {
    const n = fil?.messages?.length || 0;
    if (n > nombre.current) bas.current?.scrollIntoView({ block: 'nearest' });
    nombre.current = n;
  }, [fil]);

  const soumettre = async (e) => {
    e.preventDefault();
    const contenu = texte.trim();
    if (!contenu || enCours) return;
    setEnCours(true);
    try {
      const m = await envoyer(contenu);
      setFil(f => ({ ...f, messages: [...(f?.messages || []), m] }));
      setTexte('');
      setErreur('');
    } catch (err) {
      setErreur(err.message);
    } finally {
      setEnCours(false);
    }
  };

  const touche = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) soumettre(e);
  };

  if (!fil) return <div className="conv"><p className="conv-vide">{erreur || t('Chargement des messages…')}</p></div>;

  return (
    <div className="conv">
      <p className="conv-securite"><FaExclamationTriangle aria-hidden="true" /> {t('Les paiements se font uniquement sur BABI RESIDENCE. Ne versez jamais d\'argent demandé par message, WhatsApp ou téléphone.')}</p>
      <ol className="conv-fil" aria-live="polite" aria-label={t('Messages avec {nom}', { nom: interlocuteur || t('votre interlocuteur') })}>
        {fil.messages.length === 0 && <li className="conv-vide">{t('Aucun message pour l\'instant.')} {moi === 'voyageur' ? t('Posez votre question au partenaire qui propose la résidence.') : t('Écrivez au voyageur.')}</li>}
        {fil.messages.map(m => {
          const mien = m.auteur === moi;
          return (
            <li key={m.id} className={`conv-msg ${mien ? 'mien' : 'recu'}`}>
              {!mien && m.auteurNom && <span className="conv-auteur">{m.auteurNom}</span>}
              <p className="conv-bulle">{m.texte}</p>
              {!mien && m.alerte && moi === 'voyageur' && (
                <p className="conv-alerte" role="note"><FaExclamationTriangle aria-hidden="true" /> {t('Ce message contient des coordonnées ou un moyen de paiement. Ne payez jamais en dehors du site : vous ne seriez pas protégé.')}</p>
              )}
              <span className="conv-meta">
                {heure(m.creeLe)}
                {mien && (m.lu ? <><FaCheckDouble aria-hidden="true" /> <span className="sr-only">{t('lu')}</span></> : <><FaCheck aria-hidden="true" /> <span className="sr-only">{t('envoyé')}</span></>)}
              </span>
            </li>
          );
        })}
        <li ref={bas} aria-hidden="true" />
      </ol>
      {fil.ouverte ? (
        <form className="conv-saisie" onSubmit={soumettre}>
          <label htmlFor={`conv-${moi}`} className="sr-only">{t('Votre message')}</label>
          <textarea id={`conv-${moi}`} value={texte} onChange={(e) => setTexte(e.target.value)} onKeyDown={touche}
            maxLength={MAX} rows={2} placeholder={t('Votre message…')} />
          <button type="submit" className="conv-envoyer" disabled={!texte.trim() || enCours} aria-label={t('Envoyer')}>
            <FaPaperPlane aria-hidden="true" />
          </button>
        </form>
      ) : <p className="conv-vide">{t('Conversation fermée : le séjour est terminé depuis plus d\'un mois.')}</p>}
      {erreur && <p className="error-message" role="alert">{erreur}</p>}
    </div>
  );
};

export default Conversation;
