const CACHE_NAME = 'sosyal-yardim-pwa-v12';

const PRECACHE_ASSETS = [
  '/login',
  '/manifest.json',
  '/favicon.ico',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS).catch(() => {});
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

function unwrapRedirectedResponse(response) {
  if (!response || !response.redirected) return response;
  const headers = new Headers(response.headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  if (
    url.pathname.startsWith('/api/') ||
    url.protocol === 'chrome-extension:' ||
    !url.protocol.startsWith('http') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(event.request.url, { credentials: 'same-origin', redirect: 'follow' }))
        .then((response) => unwrapRedirectedResponse(response))
        .catch(() => {
          return caches.match('/login').then((loginPage) => {
            if (loginPage) return unwrapRedirectedResponse(loginPage);
            return new Response(
              `<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bağlantı Yok</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100dvh;margin:0;background:#0f172a;color:#e2e8f0;text-align:center}.box{padding:2rem;max-width:360px}button{margin-top:1.5rem;background:#1d4ed8;color:#fff;border:none;padding:.75rem 2rem;border-radius:.75rem;font-weight:700;cursor:pointer}</style></head><body><div class="box"><h1>📡 İnternet Bağlantısı Bekleniyor</h1><p>Bağlantınız geldiğinde uygulama otomatik yenilenecektir.</p><button onclick="window.location.reload()">Yeniden Dene</button></div><script>window.addEventListener('online',function(){window.location.reload()});</script></body></html>`,
              { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
            );
          });
        })
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && !response.redirected) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return unwrapRedirectedResponse(response);
      })
      .catch(() => caches.match(event.request))
  );
});
