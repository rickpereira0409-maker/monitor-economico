// Modo estático (GitHub Pages): o painel lê arquivos JSON gerados pelo coletor em vez de chamar uma API.
// Tudo aqui é lógica pura (sem DOM) para poder ser testada em Node.
const TZ = 'America/Sao_Paulo';
const READ_ONLY = 'Somente leitura nesta versão: edite config/settings.json no GitHub e aguarde a próxima coleta (até ~15 min).';
const safeId = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '-');

export function pctChange(cur, prev) {
  if (cur == null || prev == null || !Number.isFinite(+cur) || !Number.isFinite(+prev) || +prev === 0) return null;
  return ((cur - prev) / prev) * 100;
}

import { marketStatus as marketStatusShared, freshness } from './freshness.js';

/** Mercado cambial interbancário (9h–17h em dias úteis, horário de Brasília; feriados nacionais usuais incluídos). */
export const marketStatusClient = (now = new Date()) => marketStatusShared(now);

export function filterNews(items, q, favSet) {
  let out = items;
  if (q.level) out = out.filter((n) => n.level === q.level);
  if (q.direction) out = out.filter((n) => n.direction === q.direction);
  if (q.topic) out = out.filter((n) => n.topics.includes(q.topic));
  if (q.official === '1') out = out.filter((n) => n.official);
  if (q.q) { const t = q.q.toLowerCase(); out = out.filter((n) => `${n.title} ${n.summary || ''}`.toLowerCase().includes(t)); }
  if (q.favorites === '1') out = out.filter((n) => favSet.has(`news:${n.id}`));
  return out.slice(0, 200);
}

function matchList(list, wanted, all) {
  if (!wanted) return 'sim';
  if (!list || !list.length || list.includes('indeterminado')) return 'indeterminado';
  return list.some((x) => all.includes(x) || x === wanted) ? 'sim' : 'nao';
}

export function filterLegis(items, q, favSet) {
  const out = [];
  for (const it of items) {
    const a = [matchList(it.regimes, q.regime, ['todos']), matchList(it.setores, q.setor, ['todos']), matchList(it.ufs, q.uf, ['todas'])];
    const applies = a.includes('nao') ? 'nao' : a.includes('indeterminado') ? 'indeterminado' : 'sim';
    if (applies === 'nao') continue;
    if (applies === 'indeterminado' && q.hideUndetermined === '1') continue;
    if (q.stage && it.stage !== q.stage) continue;
    if (q.onlyCurated === '1' && !it.curated) continue;
    if (q.favorites === '1' && !favSet.has(`legis:${it.id}`)) continue;
    out.push({ ...it, applies, favorite: favSet.has(`legis:${it.id}`) });
  }
  return out;
}

/** Recalcula idade e atualidade de cada cotação pelo HORÁRIO DA COTAÇÃO (nunca pela hora da consulta). */
export function refreshFreshness(data, nowMs = Date.now()) {
  const now = new Date(nowMs);
  for (const c of data.currencies || []) {
    if (!c.active) continue;
    for (const t of c.types || []) {
      if (!t.available) continue;
      const f = freshness(t.quoteTs, t.type, now);
      t.stale = f.stale; t.staleNote = f.note; t.ageMin = f.ageMin; t.estado = f.state;
    }
  }
}

/**
 * Aplica cotações consultadas pelo navegador (AwesomeAPI) sobre os dados gerados pelo coletor.
 * Só aceita preço estritamente mais novo que o guardado, com valor positivo e horário válido e não futuro.
 * Compra (bid) e venda (ask) são trocadas JUNTAS: nunca se mistura ponta nova com ponta antiga.
 * Sempre recalcula a atualidade pelo horário da cotação: resposta HTTP bem-sucedida não torna a cotação recente.
 * Retorna quantas cotações foram atualizadas. Detalhes da consulta ficam em data.consulta.
 */
export function applyLive(data, live, nowMs = Date.now()) {
  let n = 0;
  const rejeitadas = [], antigas = [];
  for (const c of data.currencies) {
    if (!c.active) continue;
    for (const t of c.types || []) {
      if (!t.available || t.type === 'ptax') continue;
      const key = `${c.code}BRL${t.type === 'turismo' ? 'T' : ''}`;
      const q = live?.[key];
      if (!q) continue;
      const bid = +q.bid, ask = +q.ask, ts = +q.timestamp * 1000;
      const value = t.type === 'turismo' ? ask : bid;
      if (!Number.isFinite(value) || !(value > 0) || !Number.isFinite(ts) || !(ts > 0) || ts > nowMs + 5 * 60000) { rejeitadas.push(key); continue; }
      if (!(ts > new Date(t.quoteTs).getTime())) { antigas.push(key); continue; }
      t.value = value;
      t.ask = Number.isFinite(ask) && ask > 0 ? ask : null; // se a venda nova for inválida, não deixa a venda antiga ao lado da compra nova
      t.quoteTs = new Date(ts).toISOString(); t.live = true; t.via = 'navegador';
      t.changePct = pctChange(value, t.prevClose); t.changeAbs = t.prevClose != null ? value - t.prevClose : null;
      n++;
    }
  }
  data.consulta = { em: new Date(nowMs).toISOString(), atualizadas: n, rejeitadas, semNovidade: antigas };
  refreshFreshness(data, nowMs);
  return n;
}

export function livePairs(data) {
  const out = [];
  for (const c of data.currencies) if (c.active) { out.push(`${c.code}-BRL`); if (c.hasTourism) out.push(`${c.code}-BRLT`); }
  return out;
}

/** Cria a "API" local. fetchJson(url) devolve o JSON ou lança erro; storage tem getItem/setItem. */
export function createStaticApi({ fetchJson, storage }) {
  const read = (k, d) => { try { const v = storage.getItem(`monitor.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const write = (k, v) => { try { storage.setItem(`monitor.${k}`, JSON.stringify(v)); } catch { /* armazenamento indisponível: segue sem persistir */ } };
  const favSet = () => new Set(read('favs', []));
  const file = (name) => fetchJson(`data/${name}`);

  return async function api(path, { method = 'GET', body } = {}) {
    const [p, qs] = path.split('?');
    const q = Object.fromEntries(new URLSearchParams(qs || ''));

    if (method === 'POST' && p === '/favorites') {
      const set = favSet(), key = `${body.kind}:${body.ref}`;
      if (body.on) set.add(key); else set.delete(key);
      write('favs', [...set]); return { ok: true };
    }
    if (method === 'POST' && p === '/alerts/read-all') { const a = await file('alerts.json'); write('read', a.alerts.map((x) => x.id)); return { ok: true }; }
    const rm = /^\/alerts\/(\d+)\/read$/.exec(p);
    if (method === 'POST' && rm) { const s = new Set(read('read', [])); s.add(+rm[1]); write('read', [...s]); return { ok: true }; }
    if (method !== 'GET') throw new Error(READ_ONLY);

    const favs = favSet();
    switch (p) {
      case '/meta': return file('meta.json');
      case '/prefs': return file('prefs.json');
      case '/rules': return file('rules.json');
      case '/agenda': return file('agenda.json');
      case '/favorites': return [...favs].map((k) => ({ kind: k.slice(0, k.indexOf(':')), ref: k.slice(k.indexOf(':') + 1) }));
      case '/status': {
        const s = await file('status.json'), a = await file('alerts.json'), r = new Set(read('read', []));
        return { ...s, now: new Date().toISOString(), market: marketStatusClient(), unreadAlerts: a.alerts.filter((x) => !r.has(x.id)).length };
      }
      case '/alerts': {
        const a = await file('alerts.json'), r = new Set(read('read', []));
        let list = a.alerts.map((x) => ({ ...x, read: r.has(x.id) }));
        const unread = list.filter((x) => !x.read).length;
        if (q.kind) list = list.filter((x) => x.kind === q.kind);
        if (q.unread === '1') list = list.filter((x) => !x.read);
        return { unread, alerts: list };
      }
      case '/currencies': {
        const d = await file('currencies.json');
        for (const c of d.currencies) c.favorite = favs.has(`currency:${c.code}`);
        d.market = marketStatusClient();
        return d;
      }
      case '/parallel': return file('parallel.json');
      case '/news': { const n = await file('news.json'); return filterNews(n.map((x) => ({ ...x, favorite: favs.has(`news:${x.id}`) })), q, favs); }
      case '/legislation': return filterLegis(await file('legislation.json'), q, favs);
      default: {
        let m = /^\/currencies\/([A-Za-z]{3})\/history$/.exec(p);
        if (m) return file(`history/${m[1].toUpperCase()}-${safeId(q.type || 'comercial')}-${safeId(q.range || '30d')}.json`);
        m = /^\/parallel\/([A-Za-z]{2})\/history$/.exec(p);
        if (m) return file(`parallel-history/${m[1].toUpperCase()}-${safeId(q.kind || 'paralelo')}-${safeId(q.range || '30d')}.json`);
        m = /^\/legislation\/(.+)\/events$/.exec(p);
        if (m) return file(`legis-events/${safeId(decodeURIComponent(m[1]))}.json`);
        throw new Error('Rota não encontrada');
      }
    }
  };
}
