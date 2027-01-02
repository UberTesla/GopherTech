const CACHE_NAME = 'gophertech-v__CACHE_VERSION__';
const AUDIO_CACHE_NAME = 'gophertech-audio-v1';
const AUDIO_CACHE_MAX_ENTRIES = 60;
const CORE_ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

function isPaAudioRequest(url) {
  return url.pathname.includes('/assets/pa/') && url.pathname.endsWith('.mp3');
}

async function trimAudioCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - AUDIO_CACHE_MAX_ENTRIES;
  if (excess > 0) {
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== AUDIO_CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (isPaAudioRequest(url)) {
    event.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        try {
          const response = await fetch(request);
          if (response.ok && response.type === 'basic') {
            await cache.put(request, response.clone());
            await trimAudioCache(cache);
          }
          return response;
        } catch {
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      }),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) {
          return cached;
        }
        if (request.mode === 'navigate') {
          return (await caches.match('./index.html')) ?? (await caches.match('./'));
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }),
  );
});
