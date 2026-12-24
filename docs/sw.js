// Guarda o leitor no aparelho, para abrir sem internet. Livros e anotações não passam por aqui.
const COFRE = 'leitor-e40fdcf425da';
const ARQUIVOS = ['./', 'manifest.webmanifest', 'icone-192.png', 'icone-512.png', 'icone-cheio-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(COFRE).then((c) => c.addAll(ARQUIVOS.map((a) => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('leitor-') && k !== COFRE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('/privacidade.html')) return;
  e.respondWith(caches.open(COFRE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
