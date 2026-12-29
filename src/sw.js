// Keeps the app on the device. The build fills in the version and the file list.
const CACHE = 'solo-practice-__VERSION__';
const MUSIC = 'music-1';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', ...FILES])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('solo-practice-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const saved = () => caches.match(e.request, { ignoreSearch: true, ignoreVary: true });
  const fresh = (to) => fetch(e.request).then((r) => {
    if (r.status === 200) { const copy = r.clone(); e.waitUntil(caches.open(to).then((c) => c.put(e.request, copy))); }
    return r;
  });
  if (url.pathname.endsWith('.mp3')) e.respondWith(saved().then((hit) => hit ?? fresh(MUSIC)));
  else if (url.pathname.endsWith('/feed.json')) e.respondWith(fresh(MUSIC).catch(() => saved().then((hit) => hit ?? Response.error())));
  else e.respondWith(saved().then((hit) => hit ?? fetch(e.request)));
});
