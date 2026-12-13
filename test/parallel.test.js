import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { collectParallel, backfillParallel, parseDolarApi, parseBluelytics, pruneParallel } from '../src/collectors/parallel.js';
import { parallelView, parallelHistory } from '../src/services/views.js';
import { buildSiteData } from '../src/services/site.js';
import { createStaticApi } from '../public/static-api.js';
import { parallelByCode } from '../src/config/parallel.js';

const NOW = new Date('2026-12-13T16:00:00Z');
const AR = [
  { moneda: 'USD', casa: 'oficial', compra: 1605, venta: 1655, fechaActualizacion: '2026-12-11T18:55:00.000Z' },
  { moneda: 'USD', casa: 'blue', compra: 1660, venta: 1680, fechaActualizacion: '2026-12-13T15:01:00.000Z' },
  { moneda: 'USD', casa: 'bolsa', compra: 1650, venta: 1665, fechaActualizacion: '2026-12-13T15:01:00.000Z' },
];
const BO = [
  { moneda: 'USD', casa: 'oficial', compra: 11.91, venta: 11.91, fechaActualizacion: '2026-12-13T00:00:00.000Z' },
  { moneda: 'USD', casa: 'binance', compra: 11.9, venta: 11.94, fechaActualizacion: '2026-12-13T15:06:33.254Z' },
];
const byUrl = (map) => async (url) => { const v = map[url]; if (v instanceof Error) throw v; if (v === undefined) throw new Error('HTTP 404'); return v; };
const URLS = { ar: 'https://dolarapi.com/v1/dolares', bo: 'https://bo.dolarapi.com/v1/dolares', blue: 'https://api.bluelytics.com.ar/v2/latest', evo: 'https://api.bluelytics.com.ar/v2/evolution.json' };

test('coleta: salva oficial e paralelo da Argentina e da Bolívia e calcula a diferença sobre o oficial', async () => {
  const db = openDb(':memory:');
  const r = await collectParallel(db, NOW, byUrl({ [URLS.ar]: AR, [URLS.bo]: BO }));
  assert.deepEqual(r, { saved: 4, failed: [] });
  const v = parallelView(db, NOW);
  const ar = v.countries.find((c) => c.code === 'AR'), bo = v.countries.find((c) => c.code === 'BO');
  assert.equal(ar.paralelo.sell, 1680); assert.equal(ar.oficial.sell, 1655); assert.equal(ar.paralelo.label, 'Dólar blue (câmbio informal)');
  assert.ok(Math.abs(ar.gapPct - 1.5106) < 0.001, 'diferença = 1680/1655 - 1');
  assert.ok(Math.abs(bo.gapPct - 0.2516) < 0.001);
  assert.equal(bo.paralelo.label, 'Binance P2P (referência do paralelo)');
  assert.match(v.note, /Não use para fechar operação/);
  assert.equal(ar.oficial.stale, false);
});

test('Argentina cai para o Bluelytics quando a DolarAPI falha; outro país falhando não derruba o resto', async () => {
  const db = openDb(':memory:');
  const blue = { oficial: { value_sell: 1655, value_buy: 1605 }, blue: { value_sell: 1680, value_buy: 1660 }, last_update: '2026-12-11T19:55:12-03:00' };
  const r = await collectParallel(db, NOW, byUrl({ [URLS.ar]: new Error('HTTP 503'), [URLS.blue]: blue, [URLS.bo]: new Error('HTTP 500') }));
  assert.equal(r.saved, 2); assert.equal(r.failed.length, 1); assert.match(r.failed[0], /^BO/);
  const ar = parallelView(db, NOW).countries[0];
  assert.equal(ar.paralelo.source, 'Bluelytics (bluelytics.com.ar)');
  assert.equal(parallelView(db, NOW).countries[1].paralelo.available, false, 'Bolívia sem dados fica sem valor, não zerado');
});

test('todas as fontes falhando lança erro; preço de venda inválido (nulo ou zero) é ignorado', async () => {
  const db = openDb(':memory:');
  await assert.rejects(() => collectParallel(db, NOW, byUrl({})), /Nenhuma fonte do mercado paralelo respondeu/);
  const ruim = [{ casa: 'oficial', compra: 1, venta: 0 }, { casa: 'blue', compra: 1, venta: null }];
  assert.deepEqual(parseDolarApi(ruim, parallelByCode.AR, NOW), {});
  assert.deepEqual(parseDolarApi('lixo', parallelByCode.AR, NOW), {});
  assert.deepEqual(parseBluelytics({}, NOW), {});
});

test('data de atualização inválida ou no futuro usa o horário da coleta', () => {
  const lista = [{ casa: 'oficial', compra: 1, venta: 2, fechaActualizacion: 'ontem' }, { casa: 'blue', compra: 1, venta: 3, fechaActualizacion: '2030-01-01T00:00:00Z' }];
  const p = parseDolarApi(lista, parallelByCode.AR, NOW);
  assert.equal(p.oficial.ts, NOW.toISOString()); assert.equal(p.paralelo.ts, NOW.toISOString());
});

test('dado com mais de 72 h é marcado como desatualizado', async () => {
  const db = openDb(':memory:');
  await collectParallel(db, new Date('2026-12-08T12:00:00Z'), byUrl({ [URLS.ar]: [{ ...AR[0], fechaActualizacion: '2026-12-08T12:00:00Z' }, { ...AR[1], fechaActualizacion: '2026-12-08T12:00:00Z' }], [URLS.bo]: BO.map((x) => ({ ...x, fechaActualizacion: '2026-12-08T12:00:00Z' })) }));
  const ar = parallelView(db, NOW).countries[0];
  assert.equal(ar.oficial.stale, true); assert.equal(ar.paralelo.stale, true);
});

test('histórico: carga da Argentina marca dias passados como fechados; diferença só onde há os dois lados', async () => {
  const db = openDb(':memory:');
  const evo = [
    { date: '2026-12-11', source: 'Oficial', value_sell: 1655, value_buy: 1605 }, { date: '2026-12-11', source: 'Blue', value_sell: 1680, value_buy: 1660 },
    { date: '2026-12-10', source: 'Oficial', value_sell: 1650, value_buy: 1600 }, { date: '2026-12-10', source: 'Blue', value_sell: 1670, value_buy: 1650 },
    { date: '2026-12-09', source: 'Blue', value_sell: 1665, value_buy: 1645 },
    { date: '2025-01-01', source: 'Blue', value_sell: 1, value_buy: 1 }, { date: '2026-12-12', source: 'Euro', value_sell: 9, value_buy: 9 }, { date: 'x', source: 'Blue', value_sell: 5 },
  ];
  const r = await backfillParallel(db, 120, NOW, byUrl({ [URLS.evo]: evo }));
  assert.equal(r.rows, 5, 'ignora data antiga, fonte desconhecida e data inválida');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM parallel_daily WHERE final = 1").get().n, 5);
  const b = parallelHistory(db, 'AR', 'brecha', '30d', NOW);
  assert.deepEqual(b.points.map((p) => p.t), ['2026-12-10', '2026-12-11'], 'dia 09 tem só o blue, então não há diferença');
  assert.ok(Math.abs(b.points[1].v - 1.5106) < 0.001);
  const p = parallelHistory(db, 'AR', 'paralelo', '7d', NOW);
  assert.equal(p.points.length, 3); assert.equal(p.stats.min, 1665); assert.equal(p.stats.max, 1680);
  assert.equal(parallelHistory(db, 'XX', 'paralelo', '7d', NOW), null);
  assert.equal(parallelHistory(db, 'AR', 'euro', '7d', NOW), null);
  await assert.rejects(() => backfillParallel(db, 120, NOW, byUrl({ [URLS.evo]: { erro: 1 } })), /inesperada/);
});

test('o dia corrente fica aberto e é atualizado a cada coleta; dia fechado não é sobrescrito', async () => {
  const db = openDb(':memory:');
  await collectParallel(db, NOW, byUrl({ [URLS.ar]: AR, [URLS.bo]: BO }));
  const mais = AR.map((x) => (x.casa === 'blue' ? { ...x, venta: 1700, fechaActualizacion: '2026-12-13T16:10:00.000Z' } : x));
  await collectParallel(db, new Date('2026-12-13T16:15:00Z'), byUrl({ [URLS.ar]: mais, [URLS.bo]: BO }));
  const hoje = db.prepare("SELECT sell, final FROM parallel_daily WHERE country = 'AR' AND kind = 'paralelo' AND date = '2026-12-13'").get();
  assert.equal(hoje.sell, 1700); assert.equal(hoje.final, 0);
  db.prepare("UPDATE parallel_daily SET final = 1, sell = 1111 WHERE country = 'AR' AND kind = 'paralelo'").run();
  await collectParallel(db, new Date('2026-12-13T16:30:00Z'), byUrl({ [URLS.ar]: mais, [URLS.bo]: BO }));
  assert.equal(db.prepare("SELECT sell FROM parallel_daily WHERE country = 'AR' AND kind = 'paralelo'").get().sell, 1111, 'fechado não é sobrescrito por coleta aberta');
  const n = db.prepare('SELECT COUNT(*) n FROM parallel_quotes').get().n;
  assert.ok(n > 0);
  assert.equal(pruneParallel(db, new Date('2027-06-01T00:00:00Z'), 90), n, 'instantâneos antigos são limpos');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM parallel_quotes').get().n, 0);
});

test('site estático: gera parallel.json e os históricos; a API estática lê os mesmos arquivos', async () => {
  const db = openDb(':memory:');
  await collectParallel(db, NOW, byUrl({ [URLS.ar]: AR, [URLS.bo]: BO }));
  const dir = mkdtempSync(join(tmpdir(), 'par-'));
  buildSiteData(db, dir, { jobs: [], channels: {}, now: NOW });
  const j = JSON.parse(readFileSync(join(dir, 'parallel.json'), 'utf8'));
  assert.equal(j.countries.length, 2);
  for (const c of ['AR', 'BO']) for (const k of ['oficial', 'paralelo', 'brecha']) for (const r of ['7d', '30d', '90d']) assert.ok(existsSync(join(dir, `parallel-history/${c}-${k}-${r}.json`)), `${c}-${k}-${r}`);
  const api = createStaticApi({ fetchJson: async (p) => JSON.parse(readFileSync(join(dir, p.replace(/^data\//, '')), 'utf8')), storage: { getItem: () => null, setItem() {} } });
  assert.equal((await api('/parallel')).countries[0].code, 'AR');
  const h = await api('/parallel/ar/history?kind=brecha&range=7d');
  assert.equal(h.kind, 'brecha'); assert.equal(h.country, 'AR');
});
