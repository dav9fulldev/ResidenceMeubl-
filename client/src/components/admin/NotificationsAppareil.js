import React, { useCallback, useEffect, useState } from 'react';
import { FaBell, FaBellSlash, FaPaperPlane } from 'react-icons/fa';
import { API_ENDPOINTS } from '../../config/api';
import { useResidences } from '../../context/ResidencesContext';

// Clé publique VAPID (base64 url) → tableau d'octets attendu par le navigateur
const octets = (base64) => {
  const b = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b), c => c.charCodeAt(0));
};
const pris = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ios = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
// Notifications bloquées pour ce site (refus précédent, ou navigation privée : Chrome refuse sans demander)
const AIDE_REFUS = 'Les notifications sont bloquées pour ce site. Cliquez sur l\'icône à gauche de l\'adresse (cadenas ou réglages), mettez « Notifications » sur « Autoriser », puis rechargez la page. En navigation privée, Chrome les refuse toujours : ouvrez l\'espace partenaire dans une fenêtre normale ou dans l\'application installée.';
const installee = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);

/** Activer les notifications (nouvelle réservation, message, acompte, annulation) sur cet appareil. */
const NotificationsAppareil = () => {
  const { adminRequest } = useResidences();
  const [etat, setEtat] = useState({ actif: false, appareils: 0, cle: null, charge: false });
  const [message, setMessage] = useState({ texte: '', erreur: false });
  const [enCours, setEnCours] = useState(false);

  const enregistrement = () => navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).then(() => navigator.serviceWorker.ready);

  const charger = useCallback(async () => {
    try {
      const d = (await adminRequest(API_ENDPOINTS.admin.notifications())).data;
      let actif = false;
      if (pris && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker.getRegistration('/admin/');
        actif = Boolean(await reg?.pushManager.getSubscription());
      }
      setEtat({ actif, appareils: d.appareils, cle: d.clePublique, charge: true });
    } catch (e) {
      setMessage({ texte: e.message, erreur: true });
    }
  }, [adminRequest]);
  useEffect(() => { charger(); }, [charger]);

  const activer = async () => {
    setEnCours(true); setMessage({ texte: '', erreur: false });
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error(AIDE_REFUS);
      const reg = await enregistrement();
      const abonnement = (await reg.pushManager.getSubscription())
        || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(etat.cle) });
      await adminRequest(API_ENDPOINTS.admin.notifications(), { method: 'POST', body: { abonnement: abonnement.toJSON() } });
      await adminRequest(API_ENDPOINTS.admin.notifications('/test'), { method: 'POST' });
      setMessage({ texte: 'Notifications activées sur cet appareil. Une notification d\'essai vient d\'être envoyée.', erreur: false });
      await charger();
    } catch (e) {
      setMessage({ texte: e.message, erreur: true });
    } finally {
      setEnCours(false);
    }
  };

  const desactiver = async () => {
    setEnCours(true); setMessage({ texte: '', erreur: false });
    try {
      const reg = await navigator.serviceWorker.getRegistration('/admin/');
      const abonnement = await reg?.pushManager.getSubscription();
      if (abonnement) {
        await adminRequest(API_ENDPOINTS.admin.notifications(), { method: 'DELETE', body: { endpoint: abonnement.endpoint } });
        await abonnement.unsubscribe();
      }
      setMessage({ texte: 'Notifications désactivées sur cet appareil.', erreur: false });
      await charger();
    } catch (e) {
      setMessage({ texte: e.message, erreur: true });
    } finally {
      setEnCours(false);
    }
  };

  const essai = async () => {
    setEnCours(true);
    try {
      const n = (await adminRequest(API_ENDPOINTS.admin.notifications('/test'), { method: 'POST' })).data.envoyes;
      setMessage({ texte: n ? 'Notification d\'essai envoyée.' : 'Aucun appareil n\'a reçu la notification : réactivez-les.', erreur: !n });
    } catch (e) {
      setMessage({ texte: e.message, erreur: true });
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="params-form">
      <p className="params-note">Soyez prévenu immédiatement sur ce téléphone ou cet ordinateur : nouvelle demande de réservation, message d'un voyageur, acompte reçu, demande d'annulation. Les emails continuent d'arriver.</p>
      {!pris && <p className="params-note">{ios && !installee
        ? 'Sur iPhone : ouvrez ce site dans Safari, touchez Partager puis « Sur l\'écran d\'accueil », ouvrez l\'application BABI depuis l\'écran d\'accueil, puis revenez ici.'
        : 'Ce navigateur ne permet pas les notifications. Essayez Chrome, Edge, Firefox ou Safari récent, ou installez l\'application.'}</p>}
      {pris && etat.charge && (
        <>
          {!etat.actif && Notification.permission === 'denied' && <p className="params-erreur" role="note">{AIDE_REFUS}</p>}
          <p><b>{etat.actif ? 'Activées sur cet appareil.' : 'Désactivées sur cet appareil.'}</b> {etat.appareils > 0 && `${etat.appareils} appareil${etat.appareils > 1 ? 's' : ''} reçoivent vos notifications.`}</p>
          <div className="params-actions-ligne">
            {etat.actif
              ? <>
                <button type="button" className="adm-btn" onClick={essai} disabled={enCours}><FaPaperPlane /> Envoyer un essai</button>
                <button type="button" className="adm-btn" onClick={desactiver} disabled={enCours}><FaBellSlash /> Désactiver sur cet appareil</button>
              </>
              : <button type="button" className="adm-btn principal" onClick={activer} disabled={enCours || !etat.cle || Notification.permission === 'denied'}><FaBell /> Activer les notifications</button>}
          </div>
        </>
      )}
      {message.texte && message.texte !== AIDE_REFUS && <p className={message.erreur ? 'params-erreur' : 'params-note'} role="status">{message.texte}</p>}
    </div>
  );
};

export default NotificationsAppareil;
