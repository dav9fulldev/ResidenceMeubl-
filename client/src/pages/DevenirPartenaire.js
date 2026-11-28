import React from 'react';
import useSeo from '../hooks/useSeo';
import { Link } from 'react-router-dom';
import { FaUserPlus, FaShieldAlt, FaCalendarCheck, FaMoneyBillWave, FaSignInAlt } from 'react-icons/fa';
import './DevenirPartenaire.css';

const ETAPES = [
  [FaUserPlus, 'Inscrivez votre entreprise', 'Gratuit, en quelques minutes. Notre équipe vérifie votre entreprise et vous accueille comme partenaire.'],
  [FaShieldAlt, 'Ajoutez et faites vérifier vos résidences', 'Photos, localisation et justificatifs : chaque annonce est vérifiée avant d\'être publiée.'],
  [FaCalendarCheck, 'Recevez des réservations', 'Vous confirmez les demandes, suivez votre calendrier et vos clients depuis votre espace.'],
  [FaMoneyBillWave, 'Soyez payé', 'Les clients paient en ligne sur BABI RESIDENCE ; votre part vous est reversée 24 h après leur arrivée.'],
];

/** Page des partenaires BABI (gestionnaires de résidences) : inscription ou connexion à leur espace. */
const DevenirPartenaire = () => {
  useSeo({ titre: 'Devenir partenaire', description: 'Propriétaires, gestionnaires, agences : publiez vos résidences meublées à Abidjan, recevez des réservations et des paiements sécurisés.' });
  return (
    <div className="hote-page">
      <section className="hote-hero">
        <p className="surtitre">Partenaires BABI RESIDENCE</p>
        <h1>Devenez partenaire BABI RESIDENCE</h1>
        <p>Propriétaires, gestionnaires, agences : confiez-nous la visibilité de vos résidences meublées. Une vitrine vérifiée, des paiements sécurisés et un espace partenaire pour gérer vos réservations à Abidjan.</p>
        <div className="hote-actions">
          <Link to="/admin/inscription" className="btn btn-primary"><FaUserPlus aria-hidden="true" /> Devenir partenaire</Link>
          <Link to="/admin/login" className="btn btn-outline"><FaSignInAlt aria-hidden="true" /> Accéder à mon espace partenaire</Link>
        </div>
      </section>
      <ol className="hote-etapes">
        {ETAPES.map(([Icone, titre, texte], i) => (
          <li key={titre}>
            <span className="hote-icone"><Icone aria-hidden="true" /></span>
            <span className="hote-num">{i + 1}</span>
            <h2>{titre}</h2>
            <p>{texte}</p>
          </li>
        ))}
      </ol>
      <p className="hote-note">Une commission est prélevée sur chaque paiement reçu ; elle vous est indiquée dans votre espace avant toute réservation.</p>
    </div>
  );
};

export default DevenirPartenaire;
