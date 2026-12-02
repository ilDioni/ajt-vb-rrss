// Red primero, caché como respaldo: siempre se carga la última versión
// publicada y, sin conexión, la última que se vio. (Con "caché primero" los
// móviles se quedaban con versiones antiguas tras cada actualización.)
// Subir el número fuerza que todos los usuarios se actualicen: el SW nuevo se
// activa y recarga las pestañas abiertas.
const CACHE_NAME = 'stories-ajt-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      const hadOld = keys.some((k) => k !== CACHE_NAME);
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
      // actualización (no primera visita): recarga las pestañas abiertas para
      // que dejen de usar archivos viejos que el navegador tenía guardados
      if (hadOld) {
        const open = await self.clients.matchAll({ type: 'window' });
        open.forEach((c) => { try { c.navigate(c.url); } catch { /* sin permiso: se actualiza al recargar */ } });
      }
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    // cache:'no-cache' = preguntar siempre al servidor si hay versión nueva (si no
    // cambió responde 304 y es casi gratis); así no se usa la caché HTTP de 10 min
    // que GitHub Pages pone a todos los archivos.
    fetch(request, { cache: 'no-cache' }).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    }).catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
