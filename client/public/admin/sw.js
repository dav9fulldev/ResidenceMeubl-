/* Service worker du back-office BABI RESIDENCE (portée /admin/).
 * Rend l'application installable et affiche une page claire hors connexion.
 * Aucune donnée n'est mise en cache : le back-office affiche toujours l'état réel.
 * Version 2 : couleurs de la nouvelle identité (bleu nuit et or), icônes ?v=2.
 * Version 3 : notifications (nouvelle réservation, message, acompte, annulation). */
const PAGE_HORS_LIGNE = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Hors connexion</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:-apple-system,system-ui,sans-serif;background:#12284C;color:#F7F5F0;text-align:center;padding:24px}
h1{color:#E0A526;font-size:22px}button{margin-top:16px;padding:12px 22px;border:0;border-radius:10px;
background:#E0A526;color:#12284C;font-weight:700;font-size:16px}</style></head>
<body><div><h1>Pas de connexion internet</h1><p>Le back-office BABI RESIDENCE a besoin d'internet pour afficher les réservations à jour.</p>
<button onclick="location.reload()">Réessayer</button></div></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return; // le reste passe directement au réseau
  event.respondWith(
    fetch(event.request).catch(() => new Response(PAGE_HORS_LIGNE, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }))
  );
});

// Notification envoyée par le serveur (voir backend/services/PushService.js)
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { titre: 'BABI RESIDENCE', corps: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.titre || 'BABI RESIDENCE', {
    body: d.corps || '',
    icon: '/icons/icon-192.png?v=2',
    badge: '/icons/icon-192.png?v=2',
    tag: d.tag || undefined,
    renotify: Boolean(d.tag),
    data: { url: d.url && d.url.startsWith('/admin') ? d.url : '/admin/dashboard' },
  }));
});

// Toucher la notification : ouvre la bonne page (dans l'application déjà ouverte si possible)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url || '/admin/dashboard', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
    const ouverte = fenetres.find(f => f.url.startsWith(self.location.origin + '/admin'));
    if (ouverte) return ouverte.focus().then(f => (f && 'navigate' in f ? f.navigate(url) : null));
    return self.clients.openWindow(url);
  }));
});
