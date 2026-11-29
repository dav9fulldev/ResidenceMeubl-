import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { API_ENDPOINTS, apiRequest } from '../config/api';
import useLangue from '../i18n';
import './CarteResidences.css';

// Centre d'Abidjan : vue de départ quand aucune résidence n'est placée
const ABIDJAN = [5.345, -4.02];
let positionsEnCache = null;

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Carte des résidences affichées (filtres et recherche compris), fond OpenStreetMap.
 * Positions approximatives fournies par l'API : jamais l'adresse exacte d'un logement.
 */
const CarteResidences = ({ residences, requete = '' }) => {
  const { t, locale } = useLangue();
  const navigate = useNavigate();
  const conteneur = useRef(null);
  const carte = useRef(null);
  const calque = useRef(null);
  const [positions, setPositions] = useState(positionsEnCache);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    if (positionsEnCache) return;
    apiRequest(API_ENDPOINTS.residences.map)
      .then(r => { positionsEnCache = new Map(r.data.map(p => [String(p.id), p])); setPositions(positionsEnCache); })
      .catch(e => setErreur(e.message));
  }, []);

  // Création de la carte (une fois)
  useEffect(() => {
    const m = L.map(conteneur.current, { scrollWheelZoom: false, zoomControl: true }).setView(ABIDJAN, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    calque.current = L.layerGroup().addTo(m);
    carte.current = m;
    // Liens des fenêtres : navigation dans le site, sans recharger la page
    const clic = (e) => {
      const lien = e.target.closest?.('a[data-residence]');
      if (!lien) return;
      e.preventDefault();
      navigate(lien.getAttribute('href'));
    };
    conteneur.current.addEventListener('click', clic);
    const element = conteneur.current;
    return () => { element.removeEventListener('click', clic); m.remove(); };
  }, [navigate]);

  // Repères : prix de chaque résidence affichée
  useEffect(() => {
    if (!carte.current || !positions) return;
    calque.current.clearLayers();
    const points = [];
    for (const r of residences) {
      const p = positions.get(String(r.id));
      if (!p) continue;
      const prix = `${Math.round(Number(r.price) || 0).toLocaleString(locale())}`;
      const icone = L.divIcon({ className: 'carte-repere', html: `<span>${esc(prix)}</span>`, iconSize: null });
      const lien = `/residence/${encodeURIComponent(r.id)}${requete ? `?${requete}` : ''}`;
      const html = `<a class="carte-fiche" data-residence href="${esc(lien)}">
        ${r.images?.[0] ? `<img src="${esc(r.images[0])}" alt="" loading="lazy">` : ''}
        <b>${esc(r.name)}</b>
        <span>${esc(r.neighborhood || r.location || '')}</span>
        <strong>${esc(prix)} FCFA <small>/ ${esc(t('nuit'))}</small></strong>
        ${p.precision === 'quartier' ? `<em>${esc(t('Position du quartier'))}</em>` : `<em>${esc(t('Emplacement approximatif'))}</em>`}
      </a>`;
      L.marker([p.lat, p.lng], { icon: icone, title: r.name, keyboard: true }).bindPopup(html, { minWidth: 200, maxWidth: 240 }).addTo(calque.current);
      points.push([p.lat, p.lng]);
    }
    if (points.length) carte.current.fitBounds(points, { padding: [40, 40], maxZoom: 14 });
  }, [residences, positions, requete, t, locale]);

  const placees = positions ? residences.filter(r => positions.has(String(r.id))).length : 0;

  return (
    <div className="carte-residences">
      <div ref={conteneur} className="carte-fond" role="region" aria-label={t('Carte des résidences')} />
      <p className="carte-note">
        {erreur || (positions
          ? `${t('{n} résidence(s) sur la carte.', { n: placees })} ${t('Les emplacements sont approximatifs : l\'adresse exacte est communiquée après la réservation.')}`
          : t('Chargement de la carte…'))}
      </p>
    </div>
  );
};

export default CarteResidences;
