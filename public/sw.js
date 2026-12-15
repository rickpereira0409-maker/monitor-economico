// Service worker: permite instalar o app e abri-lo sem rede, com os últimos dados válidos em cache.
// - Rede primeiro, ignorando o cache HTTP do navegador, para os dados nunca parecerem mais novos do que são.
// - Se a rede falhar: navegação recebe o index.html; os demais recursos (JSON, JS, módulos PDF) recebem a cópia guardada
//   do PRÓPRIO recurso, marcada com X-RP-Offline e a data em que foi guardada, ou erro 503. Nunca devolvemos HTML no lugar de JSON.
// - O cache tem limite de entradas e não guarda respostas grandes demais (exceto o leitor de PDF, usado offline).
const CACHE = 'monitor-v7';
const SHELL = ['./', 'index.html', 'app.js', 'simulador.js', 'lib.js', 'static-api.js', 'calc.js', 'invoice.js', 'pdf-text.js', 'tributos.js', 'freshness.js', 'calendario.js', 'operacoes.js', 'comparador.js', 'alertas-taxa.js', 'dinheiro.js', 'calc-extra.js', 'compromissos.js', 'resumo.js', 'ui.js', 'gestao.js', 'inicio.js', 'styles.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'mode.json'];
const MAX_ENTRADAS = 400;
const MAX_BYTES = 3 * 1024 * 1024;
const PERMITIDOS_GRANDES = /\/vendor\/pdfjs\//; // ~1,7 MB: só entram no cache quando o usuário usa o leitor de PDF

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => fetch(u, { cache: 'reload' }).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function limitar(cache) {
  const ks = await cache.keys();
  for (const k of ks.slice(0, Math.max(0, ks.length - MAX_ENTRADAS))) await cache.delete(k);
}

/** Resposta guardada, reenviada com aviso de que veio do cache e de quando foi guardada. */
function comoOffline(res) {
  const h = new Headers(res.headers);
  h.set('X-RP-Offline', '1');
  h.set('X-RP-Cached-At', res.headers.get('date') || '');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return; // cotações ao vivo vão direto à rede
  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) {
        const tam = +res.headers.get('content-length') || 0;
        if (tam <= MAX_BYTES || PERMITIDOS_GRANDES.test(req.url)) {
          const copy = res.clone();
          caches.open(CACHE).then(async (c) => { await c.put(req, copy); await limitar(c); }).catch(() => {});
        }
      }
      return res;
    } catch {
      const guardada = await caches.match(req, { ignoreSearch: false }) || (req.mode !== 'navigate' ? await caches.match(req, { ignoreSearch: true }) : null);
      if (guardada) return comoOffline(guardada);
      if (req.mode === 'navigate') { const idx = await caches.match('index.html'); if (idx) return comoOffline(idx); }
      return new Response('', { status: 503, statusText: 'Sem conexão e sem cópia guardada' });
    }
  })());
});
