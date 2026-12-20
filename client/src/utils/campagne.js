/**
 * Suivi des campagnes publicitaires.
 *
 * À l'arrivée sur le site, on lit d'où vient le visiteur : paramètres UTM du lien
 * (utm_source, utm_medium, utm_campaign…), identifiant de clic publicitaire (gclid, fbclid,
 * ttclid) ou site précédent (Google, Facebook…). Cette source est gardée 30 jours dans le
 * navigateur (dernière source connue) et jointe à la réservation ou à l'inscription d'un
 * partenaire. Une visite par session est comptée côté serveur, sans donnée personnelle.
 */

const CLE = 'babi_source';
const CLE_SESSION = 'babi_visite';
const DUREE = 30 * 24 * 3600 * 1000;

// Site précédent → source connue
const REFERENTS = [
  [/(^|\.)google\./, 'google', 'organique'],
  [/(^|\.)bing\.com$/, 'bing', 'organique'],
  [/(^|\.)(duckduckgo|yahoo|ecosia|qwant)\./, 'recherche', 'organique'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook', 'social'],
  [/(^|\.)instagram\.com$/, 'instagram', 'social'],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, 'x', 'social'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin', 'social'],
  [/(^|\.)tiktok\.com$/, 'tiktok', 'social'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp', 'social'],
  [/(^|\.)(chatgpt\.com|openai\.com)$/, 'chatgpt', 'ia'],
  [/(^|\.)perplexity\.ai$/, 'perplexity', 'ia'],
];

const court = (v, max = 60) => (v ? String(v).trim().slice(0, max) : undefined);

/** Source décrite par l'adresse d'arrivée, ou null (visite directe ou navigation interne). */
export function detecterSource(url = window.location.href, referent = document.referrer) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const p = u.searchParams;
  const page = u.pathname.slice(0, 120);
  if (p.get('utm_source')) {
    return {
      source: court(p.get('utm_source')),
      support: court(p.get('utm_medium')),
      campagne: court(p.get('utm_campaign')),
      contenu: court(p.get('utm_content')),
      terme: court(p.get('utm_term')),
      page,
    };
  }
  if (p.get('gclid')) return { source: 'google', support: 'cpc', page };
  if (p.get('fbclid')) return { source: 'facebook', support: 'social', page };
  if (p.get('ttclid')) return { source: 'tiktok', support: 'cpc', page };
  if (referent) {
    try {
      const hote = new URL(referent).hostname.replace(/^www\./, '');
      if (hote && hote !== u.hostname.replace(/^www\./, '')) {
        const connu = REFERENTS.find(([motif]) => motif.test(hote));
        return connu
          ? { source: connu[1], support: connu[2], page }
          : { source: court(hote, 60), support: 'lien', referent: court(hote, 80), page };
      }
    } catch { /* référent illisible : ignoré */ }
  }
  return null;
}

/** Dernière source connue de ce navigateur (moins de 30 jours), ou null. */
export function lireSource() {
  try {
    const s = JSON.parse(localStorage.getItem(CLE) || 'null');
    if (!s?.source || Date.now() - new Date(s.le).getTime() > DUREE) return null;
    return s;
  } catch {
    return null;
  }
}

/**
 * À appeler au chargement du site : retient la source d'arrivée et compte la visite
 * (une fois par session, jamais pour le back-office ni pour un navigateur automatisé).
 */
export function suivreArrivee(apiBase) {
  try {
    const chemin = window.location.pathname;
    // Back-office exclu, sauf la page d'inscription des partenaires (cible des publicités partenaires)
    if ((chemin.startsWith('/admin') && !chemin.startsWith('/admin/inscription')) || navigator.webdriver) return;
    const nouvelle = detecterSource();
    if (nouvelle) localStorage.setItem(CLE, JSON.stringify({ ...nouvelle, le: new Date().toISOString() }));
    if (sessionStorage.getItem(CLE_SESSION)) return;
    sessionStorage.setItem(CLE_SESSION, '1');
    const source = lireSource() || { source: 'direct', page: window.location.pathname.slice(0, 120) };
    fetch(`${apiBase}/campagnes/visite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // stockage indisponible (navigation privée stricte) : pas de suivi
  }
}
