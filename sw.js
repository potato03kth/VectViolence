// sw.js — 서비스 워커: 첫 접속 때 앱 파일 전부를 기기에 받아 두고, 그 뒤로는 기기에서 꺼내 쓴다.
// 서버(라즈베리파이)는 재방문 때 이 파일(sw.js) 하나의 변경 여부만 확인한다.
// 파일을 고치면 `npm run stamp`로 VERSION을 바꾼다. VERSION이 바뀌면 브라우저가 새 파일을 한 번에 다시 받는다.
const VERSION = 'b93fcf10bc28';
const CACHE = `vv-${VERSION}`;
const FILES = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'worker.js',
  'physics.js',
  'presets.js',
  'fieldlines.js',
  'contour.js',
  'charge.js',
  'qr.svg',
  'vendor/three.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // HTTP 캐시를 거치지 않고 서버에서 새로 받는다 (옛 파일이 섞이지 않게)
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    return fetch(req);
  })());
});
