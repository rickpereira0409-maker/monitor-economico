import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** Carrega public/sw.js num ambiente simulado (self, caches, fetch) e devolve os manipuladores de evento. */
function carregar({ rede = () => { throw new Error('offline'); }, guardado = {} } = {}) {
  const handlers = {};
  const store = new Map(Object.entries(guardado).map(([u, r]) => [u, r]));
  const cache = {
    put: async (req, res) => { store.set(typeof req === 'string' ? req : req.url, res); },
    keys: async () => [...store.keys()].map((url) => ({ url })),
    delete: async (k) => store.delete(k.url ?? k),
  };
  const caches = {
    open: async () => cache,
    match: async (req, opts = {}) => {
      const url = typeof req === 'string' ? req : req.url;
      if (store.has(url)) return store.get(url).clone?.() ?? store.get(url);
      if (opts.ignoreSearch) { const sem = url.split('?')[0]; for (const [k, v] of store) if (k.split('?')[0] === sem) return v; }
      if (url === 'index.html') for (const [k, v] of store) if (k.endsWith('/index.html')) return v;
      return undefined;
    },
    keys: async () => ['monitor-v5', 'monitor-v6'], delete: async () => true,
  };
  const self = { location: { origin: 'https://x.github.io' }, addEventListener: (t, fn) => { handlers[t] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  const ctx = vm.createContext({ self, caches, fetch: async (...a) => rede(...a), Response, Headers, URL, Promise, Math, console });
  vm.runInContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), ctx);
  const chamar = async (req) => { let p; handlers.fetch({ request: req, respondWith: (x) => { p = x; } }); return p; };
  return { handlers, store, chamar, caches };
}
const REQ = (url, extra = {}) => ({ method: 'GET', url: `https://x.github.io/monitor-economico/${url}`, mode: 'cors', ...extra });
const json = (obj, extra = {}) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json', date: 'Sat, 13 Dec 2026 15:00:00 GMT', ...extra } });

test('sw: online devolve a resposta da rede e a guarda; busca ignora o cache HTTP', async () => {
  let opcoes;
  const sw = carregar({ rede: async (r, o) => { opcoes = o; return json({ a: 1 }); } });
  const r = await sw.chamar(REQ('data/currencies.json'));
  assert.equal((await r.json()).a, 1); assert.equal(opcoes.cache, 'no-cache');
  await new Promise((ok) => setTimeout(ok, 5));
  assert.ok(sw.store.has('https://x.github.io/monitor-economico/data/currencies.json'));
});

test('sw: offline, JSON guardado volta marcado como offline com a data em que foi guardado', async () => {
  const url = 'https://x.github.io/monitor-economico/data/currencies.json';
  const sw = carregar({ guardado: { [url]: json({ valor: 5.5 }) } });
  const r = await sw.chamar(REQ('data/currencies.json'));
  assert.equal(r.status, 200); assert.equal(r.headers.get('x-rp-offline'), '1'); assert.match(r.headers.get('x-rp-cached-at'), /13 Dec 2026/); assert.equal((await r.json()).valor, 5.5);
});

test('sw: offline sem cópia de JSON, JS ou módulo PDF devolve 503, nunca o index.html', async () => {
  const idx = 'https://x.github.io/monitor-economico/index.html';
  const sw = carregar({ guardado: { [idx]: new Response('<html>app</html>', { headers: { 'content-type': 'text/html' } }) } });
  for (const u of ['data/news.json', 'app.js', 'vendor/pdfjs/pdf.min.mjs']) {
    const r = await sw.chamar(REQ(u));
    assert.equal(r.status, 503, u); assert.equal(await r.text(), '', `${u} não pode virar HTML`);
  }
});

test('sw: offline, só a NAVEGAÇÃO recebe o index.html', async () => {
  const idx = 'https://x.github.io/monitor-economico/index.html';
  const sw = carregar({ guardado: { [idx]: new Response('<html>app</html>', { headers: { 'content-type': 'text/html' } }) } });
  const r = await sw.chamar(REQ('', { mode: 'navigate' }));
  assert.equal(r.status, 200); assert.match(await r.text(), /app/); assert.equal(r.headers.get('x-rp-offline'), '1');
  const sem = carregar();
  assert.equal((await sem.chamar(REQ('', { mode: 'navigate' }))).status, 503);
});

test('sw: não guarda resposta grande demais, exceto o leitor de PDF; não intercepta POST nem outra origem', async () => {
  const grande = (u) => new Response('x', { status: 200, headers: { 'content-length': String(5 * 1024 * 1024) } });
  const sw = carregar({ rede: async () => grande() });
  await sw.chamar(REQ('data/enorme.json'));
  await sw.chamar(REQ('vendor/pdfjs/pdf.worker.min.mjs'));
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(sw.store.has('https://x.github.io/monitor-economico/data/enorme.json'), false);
  assert.equal(sw.store.has('https://x.github.io/monitor-economico/vendor/pdfjs/pdf.worker.min.mjs'), true);
  let chamado = false;
  sw.handlers.fetch({ request: { method: 'POST', url: 'https://x.github.io/a', mode: 'cors' }, respondWith: () => { chamado = true; } });
  sw.handlers.fetch({ request: { method: 'GET', url: 'https://economia.awesomeapi.com.br/json/last/USD-BRL', mode: 'cors' }, respondWith: () => { chamado = true; } });
  assert.equal(chamado, false);
});

test('sw: a lista do shell inclui os módulos novos e a versão do cache mudou', () => {
  const src = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const m of ['freshness.js', 'calendario.js', 'operacoes.js', 'comparador.js', 'simulador.js', 'gestao.js', 'inicio.js', 'compromissos.js', 'dinheiro.js']) assert.ok(src.includes(`'${m}'`), m);
  assert.match(src, /monitor-v7/);
});
