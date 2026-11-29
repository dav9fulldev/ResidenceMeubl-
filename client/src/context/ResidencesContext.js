import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { API_ENDPOINTS, apiRequest, getAdminToken, setAdminToken, getClientToken } from '../config/api';
import { compresserImage } from '../utils/fichiers';
import { fromApiResidence, toApiResidence } from '../config/mappers';
import { getLangue } from '../i18n';

const ResidencesContext = createContext();

export const useResidences = () => {
  const context = useContext(ResidencesContext);
  if (!context) {
    throw new Error('useResidences must be used within a ResidencesProvider');
  }
  return context;
};

export const ResidencesProvider = ({ children }) => {
  const [residences, setResidences] = useState([]);
  const [loading, setLoading] = useState(true);
  // true quand l'API est injoignable : on affiche le catalogue local, en lecture seule
  const [offline, setOffline] = useState(false);
  const [isAdmin, setIsAdmin] = useState(() => Boolean(getAdminToken()));
  // Espace affiché : back-office (résidences de l'entreprise connectée) ou site public (catalogue
  // de toutes les entreprises validées). Un gestionnaire connecté qui visite le site voit le catalogue public.
  const [espaceAdmin, setEspaceAdmin] = useState(() => typeof window !== 'undefined' && window.location.pathname.startsWith('/admin'));

  // Déconnecte l'admin si le serveur refuse le jeton (expiré ou invalide)
  const adminRequest = useCallback(async (url, options = {}) => {
    try {
      return await apiRequest(url, { ...options, auth: true });
    } catch (error) {
      if (error.status === 401) {
        setAdminToken(null);
        setIsAdmin(false);
      }
      throw error;
    }
  }, []);

  const loadResidences = useCallback(async () => {
    setLoading(true);
    try {
      const response = isAdmin && espaceAdmin
        ? await adminRequest(API_ENDPOINTS.admin.residences)
        : await apiRequest(API_ENDPOINTS.residences.getAll);
      setResidences(response.data.map(fromApiResidence));
      setOffline(false);
    } catch (error) {
      // Aucune donnée inventée : le bandeau de connexion invite à réessayer
      console.error('Chargement des résidences impossible :', error.message);
      setResidences([]);
      // 429 : la connexion du visiteur a dépassé la limite de requêtes (le serveur répond)
      setOffline(error.status === 429 ? 'limite' : true);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, espaceAdmin, adminRequest]);

  useEffect(() => {
    loadResidences();
  }, [loadResidences]);

  // ---------- Public ----------

  const getResidenceById = useCallback(
    (id) => residences.find(r => r.id === parseInt(id, 10)),
    [residences]
  );

  const searchResidences = useCallback((query, filters = {}) => {
    let results = residences.filter(r => r.active !== false);
    const has = (v) => v !== undefined && v !== null && v !== '';

    if (has(query) && query.trim()) {
      const term = query.trim().toLowerCase();
      results = results.filter(r =>
        [r.name, r.city, r.neighborhood, r.location, r.type].some(v => v && v.toLowerCase().includes(term))
      );
    }
    if (has(filters.priceMin)) results = results.filter(r => r.price >= parseInt(filters.priceMin, 10));
    if (has(filters.priceMax)) results = results.filter(r => r.price <= parseInt(filters.priceMax, 10));
    if (has(filters.bedrooms)) results = results.filter(r => r.bedrooms >= parseInt(filters.bedrooms, 10));
    if (has(filters.city)) results = results.filter(r => r.city === filters.city);
    if (has(filters.availability)) results = results.filter(r => r.availability.status === filters.availability);

    return results;
  }, [residences]);

  // Envoie une réservation. Retourne { reference, prixTotal, emailEnvoye }.
  const createReservation = useCallback(async (residenceId, data) => {
    const response = await apiRequest(API_ENDPOINTS.reservations.create, {
      method: 'POST',
      token: getClientToken() || undefined, // client connecté : la réservation va sur son compte
      body: {
        residenceId,
        nom: data.lastName,
        prenom: data.firstName,
        email: data.email,
        telephone: data.phone,
        dateArrivee: data.arrivalDate,
        dateDepart: data.departureDate,
        nombrePersonnes: Number(data.guests),
        notes: data.specialRequests || '',
        accepteConditions: data.accepteConditions === true,
        // Langue du site : les emails au voyageur seront envoyés dans cette langue
        langue: getLangue(),
        codePromo: data.codePromo || '',
        voyageur: data.pourAutrui
          ? { prenom: data.voyageurPrenom, nom: data.voyageurNom, telephone: data.voyageurTelephone }
          : undefined,
      },
    });
    return response.data;
  }, []);

  // Recherche en langage naturel : { mode, criteres, resultats, suggestions }
  const smartSearch = useCallback(async (question) => {
    const response = await apiRequest(API_ENDPOINTS.residences.smartSearch, {
      method: 'POST',
      body: { question },
    });
    const withScore = (r) => ({ ...fromApiResidence(r), score: r.score });
    return {
      ...response.data,
      resultats: response.data.resultats.map(withScore),
      suggestions: response.data.suggestions.map(withScore),
    };
  }, []);

  const getSimilarResidences = useCallback(async (id) => {
    const response = await apiRequest(API_ENDPOINTS.residences.similar(id));
    return response.data.map(fromApiResidence);
  }, []);

  // ---------- Administration ----------

  const loginAdmin = useCallback(async (username, password) => {
    try {
      const response = await apiRequest(API_ENDPOINTS.admin.login, {
        method: 'POST',
        body: { username, password },
      });
      setAdminToken(response.data.token);
      setIsAdmin(true);
      return { success: true };
    } catch (error) {
      // EMAIL_NON_VERIFIE : la page de connexion demande le code reçu par email
      return { success: false, message: error.message, code: error.code, email: error.corps?.email };
    }
  }, []);

  // Connexion directe après l'inscription d'une entreprise (jeton renvoyé par le serveur)
  const connectWithToken = useCallback((token) => {
    setAdminToken(token);
    setIsAdmin(true);
  }, []);

  const logoutAdmin = useCallback(() => {
    setAdminToken(null);
    setIsAdmin(false);
  }, []);

  // Remplace une résidence dans la liste après une modification côté serveur
  const replaceResidence = (updated) => {
    const mapped = fromApiResidence(updated);
    setResidences(prev => prev.map(r => (r.id === mapped.id ? mapped : r)));
  };

  const updateResidenceStatus = useCallback(async (residenceId, status, details = {}) => {
    const response = await adminRequest(API_ENDPOINTS.admin.residenceStatus(residenceId), {
      method: 'PUT',
      body: {
        statut: status,
        details: {
          occupant: details.currentOccupant || null,
          arrivee: details.checkIn || null,
          depart: details.checkOut || null,
          prochaineDisponibilite: details.nextAvailable || null,
        },
      },
    });
    replaceResidence(response.data);
  }, [adminRequest]);

  // Création, puis envoi des photos une par une (compressées dans le navigateur)
  const addResidence = useCallback(async ({ fichiers = [], ...residence }) => {
    const response = await adminRequest(API_ENDPOINTS.admin.residences, {
      method: 'POST',
      body: toApiResidence(residence),
    });
    let creee = response.data;
    const erreurs = [];
    for (const file of fichiers) {
      try {
        const r = await adminRequest(API_ENDPOINTS.admin.residencePhotos(creee.id), { method: 'POST', body: { contenu: await compresserImage(file) } });
        creee = r.data.residence || creee;
      } catch (e) {
        erreurs.push(`${file.name} : ${e.message}`);
      }
    }
    setResidences(prev => [...prev, fromApiResidence(creee)]);
    if (erreurs.length) throw new Error(`Résidence créée, mais ${erreurs.length} photo(s) non envoyée(s) — ${erreurs.join(' ; ')}`);
    return creee;
  }, [adminRequest]);

  // Photos d'une résidence existante
  const addResidencePhoto = useCallback(async (residenceId, file) => {
    const r = await adminRequest(API_ENDPOINTS.admin.residencePhotos(residenceId), { method: 'POST', body: { contenu: await compresserImage(file) } });
    if (r.data.residence) replaceResidence(r.data.residence);
    return r.data.residence;
  }, [adminRequest]);

  const removeResidencePhoto = useCallback(async (residenceId, url) => {
    const r = await adminRequest(API_ENDPOINTS.admin.residencePhotos(residenceId), { method: 'DELETE', body: { url } });
    if (r.data.residence) replaceResidence(r.data.residence);
    return r.data.residence;
  }, [adminRequest]);

  const updateResidence = useCallback(async (residenceId, residence) => {
    const response = await adminRequest(API_ENDPOINTS.admin.residence(residenceId), {
      method: 'PUT',
      body: toApiResidence(residence),
    });
    replaceResidence(response.data);
  }, [adminRequest]);

  const markRefunded = useCallback(async (reservationId, reference = '') => {
    const response = await adminRequest(API_ENDPOINTS.reservations.markRefunded(reservationId), {
      method: 'PUT',
      body: { reference },
    });
    return response.data;
  }, [adminRequest]);

  // Solde reçu sur place (espèces, Mobile Money…) / solde d'un séjour annulé rendu au client
  const markBalancePaid = useCallback(async (reservationId, moyen, reference = '') => (
    await adminRequest(API_ENDPOINTS.reservations.balance(reservationId), { method: 'PUT', body: { moyen, reference } })
  ).data, [adminRequest]);

  const markBalanceRefunded = useCallback(async (reservationId, reference = '') => (
    await adminRequest(API_ENDPOINTS.reservations.balanceRefund(reservationId), { method: 'PUT', body: { reference } })
  ).data, [adminRequest]);

  const retryRefund = useCallback(async (reservationId) => {
    const response = await adminRequest(API_ENDPOINTS.reservations.retryRefund(reservationId), { method: 'POST' });
    return response.data;
  }, [adminRequest]);

  // Durée de séjour autorisée (nuits) pour une résidence
  const updateStayLimits = useCallback(async (residenceId, minStay, maxStay) => {
    const response = await adminRequest(API_ENDPOINTS.admin.residence(residenceId), {
      method: 'PUT',
      body: { disponibilite: { sejourMin: Number(minStay), sejourMax: Number(maxStay) } },
    });
    replaceResidence(response.data);
  }, [adminRequest]);

  // Saisons et réductions longs séjours
  const updateRates = useCallback(async (residenceId, tarifs) => {
    const response = await adminRequest(API_ENDPOINTS.admin.residence(residenceId), { method: 'PUT', body: { tarifs } });
    replaceResidence(response.data);
  }, [adminRequest]);

  const deleteResidence = useCallback(async (residenceId) => {
    await adminRequest(API_ENDPOINTS.admin.residence(residenceId), { method: 'DELETE' });
    setResidences(prev => prev.filter(r => r.id !== residenceId));
  }, [adminRequest]);

  const getReservations = useCallback(async () => {
    const response = await adminRequest(API_ENDPOINTS.reservations.getAll);
    return response.data;
  }, [adminRequest]);

  const updateReservationStatus = useCallback(async (reservationId, statut) => {
    const response = await adminRequest(API_ENDPOINTS.reservations.updateStatus(reservationId), {
      method: 'PUT',
      body: { statut },
    });
    return response.data;
  }, [adminRequest]);

  const decideCancellation = useCallback(async (reservationId, decision, message = '') => {
    const response = await adminRequest(API_ENDPOINTS.reservations.decideCancellation(reservationId), {
      method: 'PUT',
      body: { decision, message },
    });
    return response.data;
  }, [adminRequest]);

  const getSettings = useCallback(async () => {
    const response = await adminRequest(API_ENDPOINTS.admin.settings);
    return response.data;
  }, [adminRequest]);

  const updateSettings = useCallback(async (valeurs) => {
    const response = await adminRequest(API_ENDPOINTS.admin.settings, { method: 'PUT', body: valeurs });
    return response.data;
  }, [adminRequest]);

  const getEstablishment = useCallback(async () => (await adminRequest(API_ENDPOINTS.admin.establishment)).data, [adminRequest]);

  const updateEstablishment = useCallback(async (valeurs) => (
    await adminRequest(API_ENDPOINTS.admin.establishment, { method: 'PUT', body: valeurs })
  ).data, [adminRequest]);

  const getPaymentConfig = useCallback(async () => (await adminRequest(API_ENDPOINTS.admin.paymentConfig)).data, [adminRequest]);

  const getPaymentMethods = useCallback(async () => (await adminRequest(API_ENDPOINTS.admin.paymentMethods)).data, [adminRequest]);

  const setPaymentMethodActive = useCallback(async (id, actif) => (
    await adminRequest(API_ENDPOINTS.admin.paymentMethod(id), { method: 'PUT', body: { actif } })
  ).data, [adminRequest]);

  const getStats = useCallback(async (annee) => {
    const response = await adminRequest(API_ENDPOINTS.admin.stats(annee));
    return response.data;
  }, [adminRequest]);

  // Télécharge l'export CSV (ouvrable dans Excel)
  const downloadReservationsCsv = useCallback(async (annee) => {
    const response = await fetch(API_ENDPOINTS.admin.exportCsv(annee), {
      headers: { Authorization: `Bearer ${getAdminToken()}` },
    });
    if (response.status === 401) {
      setAdminToken(null);
      setIsAdmin(false);
      throw new Error('Session expirée, reconnectez-vous.');
    }
    if (!response.ok) throw new Error(`Export impossible (${response.status})`);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = `reservations-babi${annee ? `-${annee}` : ''}.csv`;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const value = useMemo(() => ({
    residences,
    loading,
    offline,
    isAdmin,
    reloadResidences: loadResidences,
    getResidenceById,
    searchResidences,
    createReservation,
    smartSearch,
    getSimilarResidences,
    loginAdmin,
    connectWithToken,
    logoutAdmin,
    adminRequest, // requête authentifiée générique (pages du back-office)
    setEspaceAdmin,
    updateResidenceStatus,
    addResidence,
    addResidencePhoto,
    removeResidencePhoto,
    updateResidence,
    deleteResidence,
    getReservations,
    updateReservationStatus,
    decideCancellation,
    updateStayLimits,
    updateRates,
    markRefunded,
    retryRefund,
    markBalancePaid,
    markBalanceRefunded,
    getStats,
    getSettings,
    updateSettings,
    getEstablishment,
    updateEstablishment,
    getPaymentConfig,
    getPaymentMethods,
    setPaymentMethodActive,
    downloadReservationsCsv,
  }), [
    residences, loading, offline, isAdmin, loadResidences, getResidenceById, searchResidences,
    createReservation, smartSearch, getSimilarResidences, loginAdmin, connectWithToken, logoutAdmin, adminRequest, setEspaceAdmin, updateResidenceStatus, addResidence, addResidencePhoto, removeResidencePhoto,
    updateResidence, deleteResidence, getReservations, updateReservationStatus, decideCancellation, updateStayLimits, updateRates, markRefunded, retryRefund, markBalancePaid, markBalanceRefunded, getStats, getSettings, updateSettings, getEstablishment, updateEstablishment, getPaymentConfig, getPaymentMethods, setPaymentMethodActive, downloadReservationsCsv,
  ]);

  return (
    <ResidencesContext.Provider value={value}>
      {children}
    </ResidencesContext.Provider>
  );
};
