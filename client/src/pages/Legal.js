import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import useEtablissement from '../hooks/useEtablissement';
import useSeo from '../hooks/useSeo';
import useLangue from '../i18n';
import './Legal.css';

/**
 * Pages légales : conditions générales, politique de confidentialité, mentions légales.
 * Les informations de l'éditeur (raison sociale, RCCM, siège…) et les règles d'acompte viennent
 * des Paramètres ; une information non renseignée n'est pas affichée.
 *
 * VERSION : date de la version en vigueur, identique à backend/services/Conditions.js
 * (l'acceptation enregistrée avec chaque réservation et inscription porte ce numéro).
 */
export const VERSION_CONDITIONS = '2026-11-28';
const dateVersion = new Date(`${VERSION_CONDITIONS}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Éditeur : raison sociale si renseignée, sinon le nom du site. */
const editeur = (e) => e.raisonSociale || e.nom;
const contactDonnees = (e) => e.emailDonnees || e.email;

const Mail = ({ adresse }) => (adresse ? <a href={`mailto:${adresse}`}>{adresse}</a> : null);

/** Ligne « Libellé : valeur », masquée si la valeur est vide. */
const Ligne = ({ libelle, children }) => (children ? <div><dt>{libelle}</dt><dd>{children}</dd></div> : null);

const PageLegale = ({ titre, intro, children }) => {
  const { langue } = useLangue();
  useSeo({ titre });
  useEffect(() => { window.scrollTo(0, 0); }, [titre]);
  return (
    <div className="legal-page">
      <div className="container legal-contenu" lang="fr">
        <p className="surtitre">Informations légales</p>
        <h1>{titre}</h1>
        <p className="legal-version">Version du {dateVersion}</p>
        {langue === 'en' && (
          <p className="legal-anglais" lang="en">This page is only available in French, which is the legally binding version. Questions? Contact us using the details at the bottom of the page.</p>
        )}
        {intro && <p className="legal-intro">{intro}</p>}
        {children}
        <nav className="legal-autres" aria-label="Autres pages légales">
          <Link to="/conditions">Conditions générales</Link>
          <Link to="/confidentialite">Confidentialité</Link>
          <Link to="/mentions-legales">Mentions légales</Link>
        </nav>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */

export const ConditionsGenerales = () => {
  const e = useEtablissement();
  const a = e.acompte || {};
  return (
    <PageLegale
      titre="Conditions générales"
      intro={<>Ces conditions s'appliquent à toute utilisation du site {e.nom}, édité par {editeur(e)}. En envoyant une demande de réservation ou en inscrivant votre entreprise, vous les acceptez, ainsi que la <Link to="/confidentialite">politique de confidentialité</Link>.</>}
    >
      <section>
        <h2>1. Le service</h2>
        <p>{e.nom} est une plateforme de réservation de résidences meublées en Côte d'Ivoire. Elle met en relation des <b>voyageurs</b> et des <b>partenaires</b> : entreprises de gestion, agences ou propriétaires qui proposent leurs résidences sur le site.</p>
        <p>Chaque partenaire est vérifié par notre équipe avant d'être publié, et chaque résidence avant d'apparaître sur le site. Le partenaire qui propose une résidence (indiqué sur sa fiche, « Proposé par ») est responsable du logement et de l'accueil. {editeur(e)} est l'intermédiaire de la réservation et du paiement en ligne.</p>
      </section>

      <section>
        <h2>2. Réserver</h2>
        <ol>
          <li><b>Demande.</b> Vous choisissez vos dates et envoyez une demande. Elle est gratuite et ne vous engage à aucun paiement.</li>
          <li><b>Confirmation.</b> Le partenaire vérifie la disponibilité et confirme ou refuse la demande. Vous êtes prévenu par email.</li>
          <li><b>Acompte.</b> Une fois le séjour confirmé, vous réglez un acompte en ligne depuis « Mes réservations ». Le montant est indiqué avant l'envoi de la demande{a.pourcentage ? ` (${a.pourcentage} % du séjour par défaut ; chaque partenaire peut fixer le sien)` : ''}.</li>
          <li><b>Solde.</b> Le reste du séjour est réglé selon les modalités indiquées à la confirmation.</li>
        </ol>
        <p>Le prix affiché est le prix total du séjour pour les dates choisies. Les informations que vous donnez (identité, coordonnées, nombre de personnes) doivent être exactes ; si vous réservez pour une autre personne, vous vous engagez à lui faire connaître ces conditions.</p>
      </section>

      <section>
        <h2>3. Payer uniquement sur le site</h2>
        <p>Les paiements se font exclusivement sur {e.nom}, par les moyens proposés au moment du paiement (Mobile Money, carte bancaire, PI-SPI…), auprès de prestataires de paiement agréés. Nous n'enregistrons jamais vos données de carte bancaire.</p>
        <p className="legal-alerte"><b>Ne versez jamais d'argent</b> demandé par WhatsApp, SMS, téléphone ou en dehors du site : un paiement fait en dehors de {e.nom} n'est ni suivi, ni remboursable par notre intermédiaire.</p>
      </section>

      <section>
        <h2>4. Annulation et remboursement de l'acompte</h2>
        <p>Les règles de remboursement sont celles du partenaire qui propose la résidence. Elles sont rappelées avant l'envoi de la demande et dans « Mes réservations ».{a.integralJours !== undefined && <> Par défaut :</>}</p>
        {a.integralJours !== undefined && (
          <ul>
            <li>remboursement <b>intégral</b> en cas d'annulation dans les {a.integralJours} jours qui suivent le paiement de l'acompte ;</li>
            {Number(a.remboursementPourcentage) > 0 && <li>remboursement de <b>{a.remboursementPourcentage} %</b> de l'acompte au-delà de ce délai ;</li>}
            <li><b>aucun remboursement</b> à moins de {a.avantArriveeJours} jours de la date d'arrivée.</li>
          </ul>
        )}
        <p>La demande d'annulation se fait depuis « Mes réservations » ; le remboursement dû est versé automatiquement sur le moyen de paiement utilisé. Un séjour confirmé ne peut pas être annulé par le partenaire de sa propre initiative. Si la résidence ne peut exceptionnellement pas vous accueillir ou ne correspond manifestement pas à son annonce, contactez-nous : l'acompte vous est remboursé en totalité.</p>
      </section>

      <section>
        <h2>5. Pendant le séjour</h2>
        <p>Vous vous engagez à respecter la résidence, son règlement intérieur, le nombre de personnes réservé et le voisinage. Les dégradations restent à la charge du voyageur. Après le séjour, vous pouvez laisser un avis.</p>
      </section>

      <section>
        <h2>6. Avis</h2>
        <p>Seul un voyageur qui a séjourné dans la résidence peut la noter, une fois par séjour. Les avis doivent être sincères et courtois : nous pouvons masquer un avis injurieux, diffamatoire ou sans rapport avec le séjour. Le partenaire peut y répondre publiquement.</p>
      </section>

      <section>
        <h2>7. Conditions propres aux partenaires</h2>
        <ul>
          <li><b>Inscription et vérification.</b> L'inscription est gratuite. Le partenaire fournit des informations exactes et les justificatifs demandés (identité, droit de proposer chaque résidence). Nous pouvons refuser ou suspendre un partenaire ou une annonce qui ne respecte pas ces conditions.</li>
          <li><b>Annonces.</b> Le partenaire est responsable de l'exactitude de ses annonces (photos, description, équipements, prix, disponibilités) et de la conformité de son activité à la réglementation applicable (déclarations, taxes, assurances).</li>
          <li><b>Réservations.</b> Il répond aux demandes dans les meilleurs délais et honore les séjours confirmés.</li>
          <li><b>Paiements et commission.</b> Les voyageurs paient sur le site. Une commission est prélevée sur chaque paiement reçu ; son taux est indiqué dans l'espace partenaire avant toute réservation et ne change jamais pour une réservation déjà enregistrée. La part du partenaire lui est reversée sur le compte qu'il a déclaré, après l'arrivée du voyageur.</li>
          <li><b>Interdiction de contourner la plateforme.</b> Le partenaire ne demande jamais à un voyageur rencontré sur {e.nom} de payer en dehors du site.</li>
          <li><b>Options payantes.</b> Les boosters de visibilité sont facturés au prix affiché avant leur activation ; un reçu est disponible dans l'espace partenaire.</li>
          <li><b>Équipe.</b> Le partenaire est responsable des accès qu'il donne aux membres de son équipe.</li>
        </ul>
      </section>

      <section>
        <h2>8. Responsabilité</h2>
        <p>{editeur(e)} met tout en œuvre pour que le site soit disponible et que les annonces soient fiables, sans pouvoir garantir l'absence d'interruption. Sa responsabilité ne peut être engagée pour un manquement du partenaire dans l'exécution du séjour, ni pour un dommage causé par un voyageur, sous réserve des dispositions légales applicables.</p>
      </section>

      <section>
        <h2>9. Données personnelles</h2>
        <p>Les données que vous nous confiez sont traitées conformément à la loi ivoirienne n° 2013-450 du 19 juin 2013 relative à la protection des données à caractère personnel. Voir la <Link to="/confidentialite">politique de confidentialité</Link>.</p>
      </section>

      <section>
        <h2>10. Modification des conditions</h2>
        <p>Ces conditions peuvent évoluer. La version applicable à une réservation est celle acceptée lors de son envoi ; la date de la version en vigueur figure en haut de cette page.</p>
      </section>

      <section>
        <h2>11. Litiges</h2>
        <p>Ces conditions sont soumises au droit ivoirien. En cas de difficulté, contactez-nous d'abord{e.email ? <> à <Mail adresse={e.email} /></> : ''} : nous recherchons une solution amiable. À défaut, le litige sera porté devant les juridictions compétentes d'Abidjan.</p>
      </section>
    </PageLegale>
  );
};

/* ------------------------------------------------------------------ */

export const Confidentialite = () => {
  const e = useEtablissement();
  const contact = contactDonnees(e);
  return (
    <PageLegale
      titre="Politique de confidentialité"
      intro={<>Cette page explique quelles données {editeur(e)} collecte sur {e.nom}, pourquoi, avec qui elles sont partagées et comment exercer vos droits, conformément à la loi n° 2013-450 du 19 juin 2013 relative à la protection des données à caractère personnel.</>}
    >
      <section>
        <h2>Responsable du traitement</h2>
        <dl className="legal-fiche">
          <Ligne libelle="Responsable">{editeur(e)}</Ligne>
          <Ligne libelle="Adresse">{e.siegeSocial || e.adresse}</Ligne>
          <Ligne libelle="Contact">{contact && <Mail adresse={contact} />}</Ligne>
          <Ligne libelle="Déclaration ARTCI">{e.declarationDonnees}</Ligne>
        </dl>
        <p>Pour une réservation, le partenaire qui propose la résidence reçoit les données nécessaires au séjour et en est responsable pour sa propre gestion (accueil, facturation).</p>
      </section>

      <section>
        <h2>Les données que nous traitons</h2>
        <div className="legal-tableau" role="region" aria-label="Données traitées" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Qui</th><th scope="col">Données</th><th scope="col">Pourquoi</th></tr></thead>
            <tbody>
              <tr><th scope="row">Voyageurs</th><td>Nom, prénom, email, téléphone ; personne qui séjourne si vous réservez pour un tiers ; dates, nombre de personnes, demandes particulières ; paiements (montant, référence, moyen utilisé) ; avis, favoris, alertes de disponibilité.</td><td>Traiter la réservation et le paiement, vous tenir informé de votre séjour (confirmation, rappels), gérer votre espace client et vos demandes d'annulation.</td></tr>
              <tr><th scope="row">Partenaires</th><td>Identité et coordonnées des gestionnaires et de leur équipe ; informations de l'entreprise ; justificatifs de vérification (pièce d'identité, documents relatifs aux résidences) ; compte de reversement.</td><td>Vérifier les partenaires et les annonces, reverser les paiements, tenir la comptabilité, prévenir la fraude.</td></tr>
              <tr><th scope="row">Tous les visiteurs</th><td>Adresse IP, pages consultées, recherches saisies.</td><td>Sécurité du site (limitation des abus), mesure de fréquentation anonyme, amélioration de la recherche.</td></tr>
            </tbody>
          </table>
        </div>
        <p>Nous n'enregistrons jamais vos données de carte bancaire : elles sont saisies directement chez le prestataire de paiement. Nous ne vendons aucune donnée et n'utilisons pas de publicité ciblée.</p>
      </section>

      <section>
        <h2>Avec qui elles sont partagées</h2>
        <ul>
          <li><b>Le partenaire</b> qui propose la résidence réservée : vos coordonnées et les informations du séjour.</li>
          <li><b>Les prestataires de paiement</b> (GeniusPay, PI-SPI de la BCEAO) : les informations nécessaires au paiement et aux remboursements.</li>
          <li><b>Nos prestataires techniques</b>, qui n'agissent que sur nos instructions : hébergement du site (Vercel) et du serveur (Render), base de données (MongoDB Atlas), envoi des emails (Brevo), recherche intelligente (Voyage AI, via MongoDB), mesure d'audience anonyme (Vercel Analytics).</li>
          <li><b>Les autorités</b>, uniquement lorsque la loi l'exige.</li>
        </ul>
        <p>Certains de ces prestataires hébergent les données hors de Côte d'Ivoire. Ces transferts sont limités à ce qui est nécessaire au service et encadrés par les garanties prévues par la loi.</p>
      </section>

      <section>
        <h2>Combien de temps</h2>
        <ul>
          <li><b>Réservations et paiements</b> : le temps de la relation, puis aussi longtemps que l'exigent les obligations comptables et fiscales (jusqu'à 10 ans pour les pièces comptables).</li>
          <li><b>Compte client</b> : jusqu'à sa suppression à votre demande.</li>
          <li><b>Justificatifs des partenaires</b> : pendant la durée du partenariat, puis le temps nécessaire à la gestion d'éventuels litiges.</li>
          <li><b>Alertes de disponibilité</b> : supprimées après l'envoi ou à la date d'arrivée demandée.</li>
          <li><b>Journaux techniques</b> (adresses IP) : quelques semaines.</li>
        </ul>
      </section>

      <section>
        <h2>Sur votre appareil</h2>
        <p>Le site n'utilise pas de cookies publicitaires. Il enregistre dans votre navigateur (stockage local) uniquement ce qui sert au service : vos favoris, vos coordonnées pour pré-remplir la prochaine réservation, votre session de connexion et, pendant 30 jours, la provenance de votre visite (lien publicitaire, moteur de recherche ou réseau social), jointe à votre réservation pour mesurer l'efficacité de nos publicités. Les visites sont comptées de façon anonyme, sans adresse IP. Vous pouvez les effacer à tout moment depuis les réglages de votre navigateur.</p>
      </section>

      <section>
        <h2>Sécurité</h2>
        <p>Les échanges sont chiffrés (HTTPS), les mots de passe ne sont jamais conservés en clair, l'accès aux données est limité aux personnes qui en ont besoin et chaque partenaire ne voit que ses propres réservations. Les sauvegardes de la base sont chiffrées.</p>
      </section>

      <section>
        <h2>Vos droits</h2>
        <p>Vous pouvez demander l'accès à vos données, leur rectification, leur suppression ou vous opposer à leur traitement, sous réserve des données que la loi nous oblige à conserver{contact ? <>, en écrivant à <Mail adresse={contact} /></> : ''}. Nous répondons dans un délai d'un mois. Vous pouvez aussi saisir l'Autorité de Régulation des Télécommunications/TIC de Côte d'Ivoire (ARTCI), autorité de protection des données personnelles.</p>
      </section>
    </PageLegale>
  );
};

/* ------------------------------------------------------------------ */

export const MentionsLegales = () => {
  const e = useEtablissement();
  return (
    <PageLegale titre="Mentions légales">
      <section>
        <h2>Éditeur du site</h2>
        <dl className="legal-fiche">
          <Ligne libelle="Site">{e.nom}</Ligne>
          <Ligne libelle="Éditeur">{editeur(e)}</Ligne>
          <Ligne libelle="Forme juridique">{e.formeJuridique}</Ligne>
          <Ligne libelle="Capital social">{e.capitalSocial}</Ligne>
          <Ligne libelle="RCCM">{e.rccm}</Ligne>
          <Ligne libelle="Compte contribuable">{e.compteContribuable}</Ligne>
          <Ligne libelle="Siège social">{e.siegeSocial || e.adresse}</Ligne>
          <Ligne libelle="Téléphone">{e.telephone}</Ligne>
          <Ligne libelle="Email">{e.email && <Mail adresse={e.email} />}</Ligne>
          <Ligne libelle="Directeur de la publication">{e.directeurPublication}</Ligne>
          <Ligne libelle="Déclaration ARTCI">{e.declarationDonnees}</Ligne>
        </dl>
      </section>

      <section>
        <h2>Hébergement</h2>
        <dl className="legal-fiche">
          <Ligne libelle="Site">Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis</Ligne>
          <Ligne libelle="Serveur">Render Services, Inc., 525 Brannan Street, Suite 300, San Francisco, CA 94107, États-Unis</Ligne>
          <Ligne libelle="Base de données">MongoDB, Inc. (MongoDB Atlas), 1633 Broadway, 38th Floor, New York, NY 10019, États-Unis</Ligne>
        </dl>
      </section>

      <section>
        <h2>Propriété intellectuelle</h2>
        <p>Le nom {e.nom}, son logo et le contenu du site sont la propriété de {editeur(e)}. Les photos et descriptions des résidences sont fournies par les partenaires, qui garantissent en détenir les droits. Toute reproduction sans autorisation est interdite.</p>
      </section>

      <section>
        <h2>Conditions et données personnelles</h2>
        <p>L'utilisation du site est régie par les <Link to="/conditions">conditions générales</Link>. Le traitement des données personnelles est décrit dans la <Link to="/confidentialite">politique de confidentialité</Link>.</p>
      </section>
    </PageLegale>
  );
};
