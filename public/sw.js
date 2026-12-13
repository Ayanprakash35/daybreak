// Keeps the page itself on the phone so the last brief opens with no signal. Always tries the network first.
const C = 'daybreak-2';
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(['/', '/styles.css', '/theme.js', '/app.js', '/widgets.js', '/flight.js', '/track.js', '/remote.js', '/crypt.js', '/passkey.js', '/favicon.svg'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/sync/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
