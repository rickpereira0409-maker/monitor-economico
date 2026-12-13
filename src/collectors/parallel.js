import { PARALLEL, ARGENTINA_FALLBACK } from '../config/parallel.js';
import { fetchRetry } from '../lib/http.js';
import { spDate, addDays } from '../lib/time.js';
import { tx } from '../db.js';

const num = (v) => (v == null || v === '' ? NaN : +v);
const ok = (v) => Number.isFinite(v) && v > 0;

function saveQuote(db, { country, kind, source, buy, sell, ts, now }) {
  db.prepare('INSERT OR IGNORE INTO parallel_quotes (country, kind, source, buy, sell, quote_ts, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(country, kind, source, buy, sell, ts, now.toISOString());
}

function upsertDaily(db, { country, kind, source, date, buy, sell, final, now }) {
  db.prepare(`INSERT INTO parallel_daily (country, kind, date, buy, sell, source, final, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (country, kind, date) DO UPDATE SET buy = excluded.buy, sell = excluded.sell, source = excluded.source, final = excluded.final, updated_at = excluded.updated_at
    WHERE parallel_daily.final = 0 OR excluded.final = 1`).run(country, kind, date, buy, sell, source, final ? 1 : 0, now.toISOString());
}

/** Extrai {oficial, paralelo} da lista da DolarAPI (campo `casa`). Ignora entradas sem preço de venda válido. */
export function parseDolarApi(list, cfg, now = new Date()) {
  const out = {};
  if (!Array.isArray(list)) return out;
  for (const kind of ['oficial', 'paralelo']) {
    const e = list.find((x) => x && x.casa === cfg[kind].casa);
    const sell = num(e?.venta), buy = num(e?.compra);
    if (!e || !ok(sell)) continue;
    const t = new Date(e.fechaActualizacion);
    out[kind] = { buy: ok(buy) ? buy : null, sell, ts: Number.isNaN(t.getTime()) || t > new Date(now.getTime() + 36 * 3600e3) ? now.toISOString() : t.toISOString() };
  }
  return out;
}

/** Plano B da Argentina: Bluelytics (oficial e blue). */
export function parseBluelytics(j, now = new Date()) {
  const out = {};
  const t = new Date(j?.last_update);
  const ts = Number.isNaN(t.getTime()) ? now.toISOString() : t.toISOString();
  for (const [kind, key] of [['oficial', 'oficial'], ['paralelo', 'blue']]) {
    const sell = num(j?.[key]?.value_sell), buy = num(j?.[key]?.value_buy);
    if (ok(sell)) out[kind] = { buy: ok(buy) ? buy : null, sell, ts };
  }
  return out;
}

/** Coleta o instantâneo atual do mercado paralelo. Um país que falha não derruba o outro; só lança erro se todos falharem. */
export async function collectParallel(db, now = new Date(), fetcher = fetchRetry) {
  let saved = 0; const failed = [];
  for (const cfg of PARALLEL) {
    let got = {}, source = cfg.sourceName, lastErr = null;
    try { got = parseDolarApi(await fetcher(cfg.api, { as: 'json' }), cfg, now); } catch (e) { lastErr = e; }
    if (cfg.code === 'AR' && !(got.oficial && got.paralelo)) {
      try { const fb = parseBluelytics(await fetcher(ARGENTINA_FALLBACK.latest, { as: 'json' }), now); if (fb.oficial && fb.paralelo) { got = fb; source = ARGENTINA_FALLBACK.sourceName; } } catch (e) { lastErr = lastErr || e; }
    }
    if (!got.oficial || !got.paralelo) { failed.push(`${cfg.code}${lastErr ? `: ${lastErr.message}` : ': a fonte não trouxe oficial e paralelo'}`); continue; }
    tx(db, () => {
      for (const kind of ['oficial', 'paralelo']) {
        const g = got[kind];
        saveQuote(db, { country: cfg.code, kind, source, buy: g.buy, sell: g.sell, ts: g.ts, now });
        upsertDaily(db, { country: cfg.code, kind, source, date: spDate(now), buy: g.buy, sell: g.sell, final: false, now });
        saved++;
      }
    });
  }
  if (failed.length === PARALLEL.length) throw new Error(`Nenhuma fonte do mercado paralelo respondeu (${failed.join('; ')})`);
  return { saved, failed };
}

/** Histórico diário da Argentina (Bluelytics). Dias anteriores a hoje ficam como fechados. */
export async function backfillParallel(db, days = 120, now = new Date(), fetcher = fetchRetry) {
  const arr = await fetcher(ARGENTINA_FALLBACK.evolution, { as: 'json' });
  if (!Array.isArray(arr)) throw new Error('resposta inesperada do histórico da Argentina');
  const today = spDate(now), from = addDays(today, -days);
  let rows = 0;
  tx(db, () => {
    for (const e of arr) {
      const kind = e?.source === 'Oficial' ? 'oficial' : e?.source === 'Blue' ? 'paralelo' : null;
      const sell = num(e?.value_sell), buy = num(e?.value_buy);
      if (!kind || !ok(sell) || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || e.date < from || e.date > today) continue;
      upsertDaily(db, { country: 'AR', kind, source: ARGENTINA_FALLBACK.sourceName, date: e.date, buy: ok(buy) ? buy : null, sell, final: e.date < today, now });
      rows++;
    }
  });
  return { rows };
}

export function pruneParallel(db, now = new Date(), keepDays = 90) {
  return db.prepare('DELETE FROM parallel_quotes WHERE quote_ts < ?').run(new Date(now.getTime() - keepDays * 86400e3).toISOString()).changes;
}
