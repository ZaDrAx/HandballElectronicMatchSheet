// Service worker de la feuille de match : permet d'OUVRIR l'application sans réseau
// après une première visite en ligne. À placer dans le même dossier que la page, servi en HTTPS.
const CACHE = 'fdme-v5-130-0';
const STATIC_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // La page : réseau d'abord (toujours la dernière version), cache en secours hors ligne
    if (req.mode === 'navigate') {
        e.respondWith(
            fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((ca) => ca.put(req, c)); return r; })
                .catch(() => caches.match(req, { ignoreSearch: true }))
        );
        return;
    }

    // Fichiers de l'application (js/, css/) : cache d'abord, mise à jour en arrière-plan
    if (url.origin === self.location.origin) {
        e.respondWith(caches.open(CACHE).then(async (ca) => {
            const hit = await ca.match(req);
            const net = fetch(req).then((r) => { if (r && r.ok) ca.put(req, r.clone()); return r; }).catch(() => hit);
            return hit || net;
        }));
        return;
    }

    // Bibliothèques (Vue, Firebase, jsPDF, Bootstrap, polices) : cache d'abord, mise à jour en arrière-plan
    // Les appels Firestore (firestore.googleapis.com) ne passent JAMAIS par ce cache.
    if (STATIC_HOSTS.includes(url.hostname)) {
        e.respondWith(caches.open(CACHE).then(async (ca) => {
            const hit = await ca.match(req);
            const net = fetch(req).then((r) => { if (r && (r.ok || r.type === 'opaque')) ca.put(req, r.clone()); return r; }).catch(() => hit);
            return hit || net;
        }));
    }
});
