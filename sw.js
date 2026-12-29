// Keeps the app on the device. The build fills in the version and the file list.
const CACHE = 'solo-practice-3c4a4c928cef';
const MUSIC = 'music-1';
const FILES = ["assets/alphaTab-BxYl8qHy.js","assets/classic-5m4LtA4Y.css","assets/classic-WvcFh7JW.js","assets/familjen-grotesk-latin-500-normal-BeGxCfyd.woff2","assets/familjen-grotesk-latin-600-normal-F_jyc9Gx.woff2","assets/familjen-grotesk-latin-700-normal-De9bGeDv.woff2","assets/index-BF-VR68V.css","assets/index-DbGbyFK-.js","assets/libre-caslon-condensed-latin-600-normal-Db600FXv.woff2","assets/sync-Benlrtnv.js","assets/sync-BjKTTaT8.css","classic.html","font/Bravura.woff2","icon.png","index.html","packs/call-and-fall/index.json","packs/high-cry/index.json","packs/long-bend-down/index.json","packs/low-answer/index.json","packs/packs.json","packs/push-and-hold/index.json","packs/sweet-side/index.json","packs/up-top/index.json","videos.json"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', ...FILES].map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('solo-practice-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((all) => Promise.all(all.map(refresh))),
  );
});
/** A page from before this version may ask for files that are gone. Pages that can look after themselves answer; the rest are reloaded. */
const refresh = (page) => new Promise((done) => {
  const line = new MessageChannel(), t = setTimeout(() => { page.navigate(page.url).catch(() => {}); done(); }, 1500); // not awaited: the new page waits for this worker
  line.port1.onmessage = () => { clearTimeout(t); done(); };
  page.postMessage('updated', [line.port2]);
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // The page itself comes from the network when there is one, so an update shows the first time it is opened.
  if (e.request.mode === 'navigate') {
    const kept = () => caches.match(e.request, { ignoreSearch: true, ignoreVary: true });
    const net = fetch(e.request.url, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r; });
    const slow = new Promise((ok) => { setTimeout(ok, 3000); }).then(kept).then((hit) => hit ?? net);
    e.respondWith(Promise.race([net, slow]).catch(() => kept().then((hit) => hit ?? Response.error())));
    return;
  }
  const saved = () => caches.match(e.request, { ignoreSearch: true, ignoreVary: true });
  const fresh = (to) => fetch(e.request).then((r) => {
    if (r.status === 200) { const copy = r.clone(); e.waitUntil(caches.open(to).then((c) => c.put(e.request, copy))); }
    return r;
  });
  if (url.pathname.endsWith('.mp3')) e.respondWith(saved().then((hit) => hit ?? fresh(MUSIC)));
  else if (url.pathname.endsWith('/feed.json')) e.respondWith(fresh(MUSIC).catch(() => saved().then((hit) => hit ?? Response.error())));
  else e.respondWith(saved().then((hit) => hit ?? fetch(e.request)));
});
