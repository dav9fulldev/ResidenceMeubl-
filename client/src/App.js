import React, { Suspense, useEffect } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { BrowserRouter as Router, Routes, Route, Outlet, Navigate, useLocation } from 'react-router-dom';
import './App.css';
import Header from './components/Header';
import Footer from './components/Footer';
import Home from './pages/Home';
import ProtectedRoute from './components/ProtectedRoute';
import ConnectionBanner from './components/ConnectionBanner';
import ErrorBoundary from './components/ErrorBoundary';
import NotFound from './pages/NotFound';
import { FavoritesProvider } from './context/FavoritesContext';
import { ResidencesProvider } from './context/ResidencesContext';
import { API_BASE_URL } from './config/api';
import { suivreArrivee } from './utils/campagne';
import { pageALaDemande } from './utils/chargerPage';

// Pages chargées à la demande : l'accueil s'affiche sans télécharger le back-office ni le paiement
// (après une mise en ligne, un onglet resté ouvert se recharge une fois au lieu d'afficher une erreur)
const Residences = pageALaDemande(() => import(/* webpackChunkName: "residences" */ './pages/Residences'));
const ResidenceDetail = pageALaDemande(() => import(/* webpackChunkName: "residencedetail" */ './pages/ResidenceDetail'));
const Reservation = pageALaDemande(() => import(/* webpackChunkName: "reservation" */ './pages/Reservation'));
const Favorites = pageALaDemande(() => import(/* webpackChunkName: "favorites" */ './pages/Favorites'));
const DevenirPartenaire = pageALaDemande(() => import(/* webpackChunkName: "devenirpartenaire" */ './pages/DevenirPartenaire'));
const ConditionsGenerales = pageALaDemande(() => import(/* webpackChunkName: "legal" */ './pages/Legal').then(m => ({ default: m.ConditionsGenerales })));
const Confidentialite = pageALaDemande(() => import(/* webpackChunkName: "legal" */ './pages/Legal').then(m => ({ default: m.Confidentialite })));
const MentionsLegales = pageALaDemande(() => import(/* webpackChunkName: "legal" */ './pages/Legal').then(m => ({ default: m.MentionsLegales })));
const MesReservations = pageALaDemande(() => import(/* webpackChunkName: "mesreservations" */ './pages/MesReservations'));
const AdminMotDePasse = pageALaDemande(() => import(/* webpackChunkName: "adminmotdepasse" */ './pages/AdminMotDePasse'));
const AdminLogin = pageALaDemande(() => import(/* webpackChunkName: "adminlogin" */ './pages/AdminLogin'));
const AdminInscription = pageALaDemande(() => import(/* webpackChunkName: "admininscription" */ './pages/AdminInscription'));
const AdminEntreprisesPage = pageALaDemande(() => import(/* webpackChunkName: "adminentreprises" */ './pages/AdminEntreprisesPage'));
const AdminAvisPage = pageALaDemande(() => import(/* webpackChunkName: "adminavis" */ './pages/AdminAvisPage'));
const AdminVisibilitePage = pageALaDemande(() => import(/* webpackChunkName: "adminvisibilite" */ './pages/AdminVisibilitePage'));
const AdminPromosPage = pageALaDemande(() => import(/* webpackChunkName: "adminpromos" */ './pages/AdminPromosPage'));
const AdminMessagesPage = pageALaDemande(() => import(/* webpackChunkName: "adminmessages" */ './pages/AdminMessagesPage'));
const AdminEquipePage = pageALaDemande(() => import(/* webpackChunkName: "adminequipe" */ './pages/AdminEquipePage'));
const AdminInvitation = pageALaDemande(() => import(/* webpackChunkName: "admininvitation" */ './pages/AdminInvitation'));
const AdminBoostersPage = pageALaDemande(() => import(/* webpackChunkName: "adminboosters" */ './pages/AdminBoostersPage'));
const AdminClientsPage = pageALaDemande(() => import(/* webpackChunkName: "adminclients" */ './pages/AdminClientsPage'));
const AdminUtilisateursPage = pageALaDemande(() => import(/* webpackChunkName: "adminutilisateurs" */ './pages/AdminUtilisateursPage'));
const AdminVerificationDossier = pageALaDemande(() => import(/* webpackChunkName: "adminverification" */ './pages/AdminVerificationDossier'));
const AdminSourcesPage = pageALaDemande(() => import(/* webpackChunkName: "adminsources" */ './pages/AdminSourcesPage'));
const AdminPlateformePage = pageALaDemande(() => import(/* webpackChunkName: "adminplateforme" */ './pages/AdminPlateformePage'));
const AdminFinancesPage = pageALaDemande(() => import(/* webpackChunkName: "adminfinances" */ './pages/AdminFinancesPage'));
const AdminRevenusPage = pageALaDemande(() => import(/* webpackChunkName: "adminrevenus" */ './pages/AdminRevenusPage'));
const AdminVerificationsPage = pageALaDemande(() => import(/* webpackChunkName: "adminverifications" */ './pages/AdminVerificationsPage'));
const AdminDashboard = pageALaDemande(() => import(/* webpackChunkName: "admindashboard" */ './pages/AdminDashboard'));
const AdminReservationsPage = pageALaDemande(() => import(/* webpackChunkName: "adminreservationspage" */ './pages/AdminReservationsPage'));
const AdminResidencesPage = pageALaDemande(() => import(/* webpackChunkName: "adminresidencespage" */ './pages/AdminResidencesPage'));
const AdminStatsPage = pageALaDemande(() => import(/* webpackChunkName: "adminstatspage" */ './pages/AdminStatsPage'));
const AdminSettingsPage = pageALaDemande(() => import(/* webpackChunkName: "adminsettingspage" */ './pages/AdminSettingsPage'));
const AdminCalendarPage = pageALaDemande(() => import(/* webpackChunkName: "admincalendarpage" */ './pages/AdminCalendarPage'));
const AdminLayout = pageALaDemande(() => import(/* webpackChunkName: "admin" */ './components/admin/AdminLayout'));

// Indicateur affiché pendant le chargement d'une page
const Chargement = () => (
  <div className="page-chargement" role="status" aria-live="polite"><span className="page-chargement-rond" aria-hidden="true" />Chargement…</div>
);

// Statistiques de visite (Vercel Analytics) : jamais le back-office, jamais les paramètres d'adresse
// (les liens « Mes réservations » contiennent la clé d'accès personnelle du client)
const filtrerVisite = (event) => {
  try {
    const url = new URL(event.url);
    if (url.pathname.startsWith('/admin')) return null;
    return { ...event, url: `${url.origin}${url.pathname}` };
  } catch {
    return null;
  }
};

// Site public : en-tête, bandeau de connexion et pied de page
function PublicLayout() {
  const { pathname } = useLocation();
  return (
    <div className="App">
      <a href="#contenu" className="lien-evitement">Aller au contenu</a>
      <Header />
      <ConnectionBanner />
      <main id="contenu" tabIndex={-1}>
        <ErrorBoundary cle={pathname}>
          <Suspense fallback={<Chargement />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      <Footer />
    </div>
  );
}

// Filet de sécurité pour tout le site, back-office compris (pages hors de PublicLayout) :
// une erreur d'affichage montre un message au lieu d'une page blanche
function FiletRacine({ children }) {
  const { pathname } = useLocation();
  return <ErrorBoundary cle={pathname}>{children}</ErrorBoundary>;
}

function App() {
  // Source de la visite (lien de campagne, Google, Facebook…) : voir utils/campagne.js
  useEffect(() => { suivreArrivee(API_BASE_URL); }, []);
  return (
    <ResidencesProvider>
      <FavoritesProvider>
        <Router>
          <FiletRacine>
          <Suspense fallback={<Chargement />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="/" element={<Home />} />
              <Route path="/residences" element={<Residences />} />
              <Route path="/residence/:id" element={<ResidenceDetail />} />
              <Route path="/reservation" element={<Reservation />} />
              <Route path="/favorites" element={<Favorites />} />
              <Route path="/mes-reservations" element={<MesReservations />} />
              <Route path="/devenir-partenaire" element={<DevenirPartenaire />} />
              <Route path="/devenir-hote" element={<Navigate to="/devenir-partenaire" replace />} />
              <Route path="/conditions" element={<ConditionsGenerales />} />
              <Route path="/confidentialite" element={<Confidentialite />} />
              <Route path="/mentions-legales" element={<MentionsLegales />} />
              <Route path="*" element={<NotFound />} />
            </Route>

            {/* Back-office : application à part, sans les onglets du site public */}
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/mot-de-passe" element={<AdminMotDePasse />} />
            <Route path="/admin/invitation" element={<AdminInvitation />} />
            <Route path="/admin/inscription" element={<AdminInscription />} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="dashboard" replace />} />
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="reservations" element={<AdminReservationsPage />} />
              <Route path="messages" element={<AdminMessagesPage />} />
              <Route path="promos" element={<AdminPromosPage />} />
              <Route path="calendrier" element={<AdminCalendarPage />} />
              <Route path="residences" element={<AdminResidencesPage />} />
              <Route path="statistiques" element={<AdminStatsPage />} />
              <Route path="parametres" element={<AdminSettingsPage />} />
              <Route path="entreprises" element={<AdminEntreprisesPage />} />
              <Route path="utilisateurs" element={<AdminUtilisateursPage />} />
              <Route path="clients" element={<AdminClientsPage />} />
              <Route path="avis" element={<AdminAvisPage />} />
              <Route path="visibilite" element={<AdminVisibilitePage />} />
              <Route path="boosters" element={<AdminBoostersPage />} />
              <Route path="equipe" element={<AdminEquipePage />} />
              <Route path="verifications" element={<AdminVerificationsPage />} />
              <Route path="finances" element={<AdminFinancesPage />} />
              <Route path="plateforme" element={<AdminPlateformePage />} />
              <Route path="sources" element={<AdminSourcesPage />} />
              <Route path="revenus" element={<AdminRevenusPage />} />
              <Route path="residences/:id/verification" element={<AdminVerificationDossier />} />
              <Route path="*" element={<Navigate to="dashboard" replace />} />
            </Route>
          </Routes>
          </Suspense>
          </FiletRacine>
        </Router>
        <Analytics beforeSend={filtrerVisite} />
      </FavoritesProvider>
    </ResidencesProvider>
  );
}

export default App;
