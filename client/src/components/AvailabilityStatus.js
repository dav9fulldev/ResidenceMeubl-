import React from 'react';
import { FaCalendarAlt, FaClock, FaCheckCircle, FaExclamationTriangle, FaInfoCircle, FaUser } from 'react-icons/fa';
import useLangue from '../i18n';
import './AvailabilityStatus.css';

const AvailabilityStatus = ({ availability, onReserve }) => {
  const { t, locale, pluriel } = useLangue();
  const getStatusInfo = (status) => {
    switch (status) {
      case 'disponible':
        return {
          icon: <FaCheckCircle />,
          color: '#10b981',
          bgColor: '#ecfdf5',
          text: t('Disponible'),
          description: t('Résidence libre pour réservation')
        };
      case 'occupé':
        return {
          icon: <FaUser />,
          color: '#ef4444',
          bgColor: '#fef2f2',
          text: t('Occupé'),
          description: t('Actuellement occupée : vous pouvez réserver à partir de sa date de libération')
        };
      case 'réservé':
        return {
          icon: <FaClock />,
          color: '#f59e0b',
          bgColor: '#fffbeb',
          text: t('Réservé'),
          description: t('Déjà réservée sur certaines dates : les autres dates restent disponibles')
        };
      case 'maintenance':
        return {
          icon: <FaExclamationTriangle />,
          color: '#8b5cf6',
          bgColor: '#f3f4f6',
          text: t('Maintenance'),
          description: t('Résidence en cours de rénovation')
        };
      default:
        return {
          icon: <FaInfoCircle />,
          color: '#6b7280',
          bgColor: '#f9fafb',
          text: t('Indisponible'),
          description: t('Statut non défini')
        };
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return null;
    const date = new Date(dateString);
    return date.toLocaleDateString(locale(), {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  };

  const statusInfo = getStatusInfo(availability.status);

  return (
    <div className="availability-status">
      {/* Badge de statut principal */}
      <div 
        className="status-badge"
        style={{
          backgroundColor: statusInfo.bgColor,
          color: statusInfo.color,
          borderColor: statusInfo.color
        }}
      >
        {statusInfo.icon}
        <span className="status-text">{statusInfo.text}</span>
      </div>

      {/* Description du statut */}
      <p className="status-description">{statusInfo.description}</p>

      {/* Informations détaillées selon le statut */}
      {availability.status === 'occupé' && (
        <div className="occupancy-details">
          <div className="detail-item">
            <FaCalendarAlt className="detail-icon" />
            <span>{t('Libération :')} <strong>{formatDate(availability.nextAvailable)}</strong></span>
          </div>
          <div className="detail-item">
            <FaClock className="detail-icon" />
            <span>{t('Check-in :')} {formatDate(availability.checkIn)}</span>
          </div>
          <div className="detail-item">
            <FaClock className="detail-icon" />
            <span>{t('Check-out :')} {formatDate(availability.checkOut)}</span>
          </div>
        </div>
      )}

      {availability.status === 'réservé' && (
        <div className="reservation-details">
          <div className="detail-item">
            <FaCalendarAlt className="detail-icon" />
            <span>{t('Dates déjà prises : du')} <strong>{formatDate(availability.checkIn)}</strong> {t('au')} <strong>{formatDate(availability.checkOut)}</strong></span>
          </div>
        </div>
      )}

      {availability.status === 'disponible' && (
        <div className="availability-details">
          <div className="detail-item">
            <FaCalendarAlt className="detail-icon" />
            <span>{t('Séjour minimum :')} <strong>{pluriel(availability.minStay, 'nuit', 'nuits')}</strong></span>
          </div>
          <div className="detail-item">
            <FaCalendarAlt className="detail-icon" />
            <span>{t('Séjour maximum :')} <strong>{pluriel(availability.maxStay, 'nuit', 'nuits')}</strong></span>
          </div>
        </div>
      )}

      {/* Bouton d'action selon le statut */}
      <div className="availability-action">
        {availability.status === 'maintenance' ? (
          <button className="btn btn-secondary btn-availability" disabled>
            {t('En maintenance')}
          </button>
        ) : (
          <button className="btn btn-primary btn-availability" onClick={onReserve}>
            {availability.status === 'disponible' ? t('Réserver maintenant') : t("Réserver d'autres dates")}
          </button>
        )}
      </div>
    </div>
  );
};

export default AvailabilityStatus;
