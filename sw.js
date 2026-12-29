// Service worker: l'app funziona anche offline dopo la prima apertura.
const VERSION = 'piano-spartiti-v38';
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/score.js',
  'js/audio.js',
  'js/keyboard.js',
  'js/hands.js',
  'img/mano.webp',
  'js/chords.js',
  'js/repeats.js',
  'js/transpose.js',
  'js/expression.js',
  'js/library.js',
  'js/harmony.js',
  'js/piano3d.js',
  'js/vendor/three.module.min.js',
  'js/vendor/GLTFLoader.js',
  'js/vendor/BufferGeometryUtils.js',
  'models/hand-left.glb',
  'models/hand-right.glb',
  'js/fingering.js',
  'js/input.js',
  'js/pdf.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'esempi/inno-alla-gioia.musicxml',
];
const CDN = [
  'https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.8.9/build/opensheetmusicdisplay.min.js',
  'https://cdn.jsdelivr.net/npm/tone@14.8.49/build/Tone.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL);
    await Promise.all(CDN.map((u) => c.add(u).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const cdn = /cdn\.jsdelivr\.net|tonejs\.github\.io/.test(url.host);
  if (!sameOrigin && !cdn) return;

  if (sameOrigin) {
    // rete prima (aggiornamenti), cache se offline
    e.respondWith((async () => {
      try {
        // 'no-cache': ricontrolla sempre col server, così gli aggiornamenti arrivano subito
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
        return res;
      } catch (err) {
        return (await caches.match(req, { ignoreSearch: true })) || (await caches.match('index.html'));
      }
    })());
  } else {
    // librerie e campioni di pianoforte: cache prima
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') (await caches.open(VERSION)).put(req, res.clone());
      return res;
    })());
  }
});
