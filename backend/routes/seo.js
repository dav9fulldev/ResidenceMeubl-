const express = require('express');
const ResidenceService = require('../services/ResidenceService');
const Settings = require('../services/SettingsService');

/**
 * Référencement du site public (servi par l'API, relayé par Vercel : voir client/vercel.json).
 *
 *  - GET /api/seo/robots.txt   → /robots.txt du site (adresse du plan du site incluse)
 *  - GET /api/seo/sitemap.xml  → /sitemap.xml : pages publiques et résidences publiées
 *  - GET /api/seo/apercu?chemin=/residence/3
 *        Page HTML minimale avec titre, description et image (Open Graph) pour les robots des
 *        réseaux sociaux et messageries (WhatsApp, Facebook, X, LinkedIn, Telegram…), qui
 *        n'exécutent pas le JavaScript du site. Vercel ne leur envoie que cette page.
 *
 * L'adresse du site vient de FRONTEND_URL (première adresse) ; nom et slogan des Paramètres.
 */
const router = express.Router();

const urlSite = () => (process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/$/, '');
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const court = (t, max) => {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : s;
};
const fcfa = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

// Pages publiques indexables (les autres : réservation, favoris, espace client… ne le sont pas)
const PAGES = {
  '/': { titre: null, priorite: '1.0', frequence: 'daily' },
  '/residences': { titre: 'Nos résidences meublées à Abidjan', priorite: '0.9', frequence: 'daily', description: 'Appartements et villas meublés à Abidjan, vérifiés par notre équipe : comparez, réservez en ligne et payez l\'acompte en toute sécurité.' },
  '/devenir-partenaire': { titre: 'Devenir partenaire', priorite: '0.6', frequence: 'monthly', description: 'Propriétaires, gestionnaires, agences : publiez vos résidences meublées, recevez des réservations et des paiements sécurisés.' },
  '/conditions': { titre: 'Conditions générales', priorite: '0.2', frequence: 'yearly' },
  '/confidentialite': { titre: 'Politique de confidentialité', priorite: '0.2', frequence: 'yearly' },
  '/mentions-legales': { titre: 'Mentions légales', priorite: '0.1', frequence: 'yearly' },
};

const descriptionSite = () => {
  const e = Settings.etablissement({ publique: true });
  return e.slogan || 'Résidences meublées à Abidjan : appartements et villas vérifiés, réservation et paiement en ligne.';
};

/** Titre, description et image d'une page du site. null si la page n'existe pas. */
async function apercu(chemin) {
  const nom = Settings.etablissement({ publique: true }).nom;
  const site = urlSite();
  const residence = /^\/residence\/(\d{1,9})\/?$/.exec(chemin);
  if (residence) {
    const r = await ResidenceService.getResidenceById(residence[1]);
    if (!r) return null;
    const lieu = [r.quartier, r.ville].filter(Boolean).join(', ');
    const details = [r.typeAppartement, r.nombreChambres ? `${r.nombreChambres} chambre${r.nombreChambres > 1 ? 's' : ''}` : '', r.capacite ? `${r.capacite} personnes` : ''].filter(Boolean).join(' · ');
    return {
      titre: `${r.nom}${lieu ? ` – ${lieu}` : ''} | ${nom}`,
      description: court(`${fcfa(r.prix)} la nuit${details ? ` · ${details}` : ''}. ${r.description || ''}`, 200),
      image: (r.photos || []).find(p => /^https:\/\//.test(p)) || null,
      url: `${site}/residence/${r.id}`,
      type: 'website',
    };
  }
  const page = PAGES[chemin.replace(/\/$/, '') || '/'];
  if (!page) return null;
  return {
    titre: page.titre ? `${page.titre} | ${nom}` : `${nom} – Résidences meublées à Abidjan`,
    description: page.description || descriptionSite(),
    image: site ? `${site}/images/hero-poster.jpg` : null,
    url: `${site}${chemin === '/' ? '' : chemin}` || null,
    type: 'website',
  };
}

router.get('/robots.txt', (req, res) => {
  const site = urlSite();
  res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send([
    'User-agent: *',
    '# Back-office, espace client et étapes de réservation : jamais indexés',
    'Disallow: /admin',
    'Disallow: /mes-reservations',
    'Disallow: /reservation',
    'Disallow: /favorites',
    ...(site ? ['', `Sitemap: ${site}/sitemap.xml`] : []),
    '',
  ].join('\n'));
});

router.get('/sitemap.xml', async (req, res) => {
  try {
    const site = urlSite();
    const residences = await ResidenceService.getAllResidences();
    const url = (chemin, { priorite, frequence }) => [
      '  <url>',
      `    <loc>${esc(`${site}${chemin}`)}</loc>`,
      `    <changefreq>${frequence}</changefreq>`,
      `    <priority>${priorite}</priority>`,
      '  </url>',
    ].join('\n');
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...Object.entries(PAGES).map(([chemin, p]) => url(chemin === '/' ? '/' : chemin, p)),
      ...residences.map(r => url(`/residence/${r.id}`, { priorite: '0.8', frequence: 'weekly' })),
      '</urlset>',
      '',
    ].join('\n');
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(xml);
  } catch (error) {
    console.error('Erreur plan du site :', error);
    res.status(500).type('text/plain').send('Erreur');
  }
});

router.get('/apercu', async (req, res) => {
  try {
    const chemin = String(req.query.chemin || '/').split('?')[0].slice(0, 200);
    const a = await apercu(chemin.startsWith('/') ? chemin : `/${chemin}`);
    const nom = Settings.etablissement({ publique: true }).nom;
    if (!a) {
      return res.status(404).type('html').send(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(nom)}</title></head><body><p>Page introuvable.</p></body></html>`);
    }
    const meta = [
      `<meta name="description" content="${esc(a.description)}">`,
      ...(a.url ? [`<link rel="canonical" href="${esc(a.url)}">`, `<meta property="og:url" content="${esc(a.url)}">`] : []),
      `<meta property="og:type" content="${a.type}">`,
      `<meta property="og:site_name" content="${esc(nom)}">`,
      '<meta property="og:locale" content="fr_FR">',
      `<meta property="og:title" content="${esc(a.titre)}">`,
      `<meta property="og:description" content="${esc(a.description)}">`,
      ...(a.image ? [`<meta property="og:image" content="${esc(a.image)}">`, `<meta name="twitter:image" content="${esc(a.image)}">`] : []),
      `<meta name="twitter:card" content="${a.image ? 'summary_large_image' : 'summary'}">`,
      `<meta name="twitter:title" content="${esc(a.titre)}">`,
      `<meta name="twitter:description" content="${esc(a.description)}">`,
    ];
    res.type('html').set('Cache-Control', 'public, max-age=600').send(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>${esc(a.titre)}</title>
${meta.join('\n')}
</head><body><h1>${esc(a.titre)}</h1><p>${esc(a.description)}</p>${a.url ? `<p><a href="${esc(a.url)}">Voir sur ${esc(nom)}</a></p>` : ''}</body></html>`);
  } catch (error) {
    console.error('Erreur aperçu :', error);
    res.status(500).type('text/plain').send('Erreur');
  }
});

module.exports = router;
module.exports.apercu = apercu;
