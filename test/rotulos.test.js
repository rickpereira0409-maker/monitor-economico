import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { rateLabel, byCode, NOTA_BCB_TABELA, RATE_TYPES } from '../src/config/currencies.js';
import { currenciesView, historyView } from '../src/services/views.js';
import { typeLabel } from '../src/lib/format.js';
import { GLOSSARY } from '../src/config/glossary.js';
import { readFileSync } from 'node:fs';

test('rótulos coerentes com a moeda: "Dólar comercial" só para o dólar; PTAX não muda', () => {
  assert.equal(rateLabel('USD', 'comercial'), 'Dólar comercial (mercado)');
  assert.equal(rateLabel('EUR', 'comercial'), 'Euro comercial (mercado)');
  assert.equal(rateLabel('CNY', 'comercial'), 'Yuan chinês comercial (mercado)');
  assert.equal(rateLabel('GBP', 'turismo'), 'Libra esterlina: turismo (venda ao viajante)');
  assert.equal(rateLabel('USD', 'turismo'), RATE_TYPES.turismo.label);
  assert.equal(rateLabel('EUR', 'ptax'), RATE_TYPES.ptax.label);
  assert.equal(rateLabel('XXX', 'comercial'), RATE_TYPES.comercial.label, 'moeda desconhecida cai no rótulo padrão');
  assert.equal(typeLabel('comercial', 'ARS'), 'Peso argentino comercial (mercado)'); assert.equal(typeLabel('comercial'), RATE_TYPES.comercial.label);
  assert.ok(GLOSSARY['Cotação comercial'] && GLOSSARY['Cotação turismo']);
});

test('cartões de cada moeda usam o rótulo da própria moeda', () => {
  const db = openDb(':memory:');
  const ins = db.prepare('INSERT INTO fx_quotes (code, rate_type, source, value, ask, label, quote_ts, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const ts = '2026-11-25T15:00:00.000Z';
  ins.run('EUR', 'comercial', 'AwesomeAPI', 6.1, 6.11, null, ts, ts); ins.run('USD', 'comercial', 'AwesomeAPI', 5.7, 5.71, null, ts, ts);
  const v = currenciesView(db, new Date('2026-11-25T15:05:00Z'));
  const eur = v.currencies.find((c) => c.code === 'EUR'), usd = v.currencies.find((c) => c.code === 'USD');
  assert.equal(eur.types.find((t) => t.type === 'comercial').label, 'Euro comercial (mercado)');
  assert.equal(usd.types.find((t) => t.type === 'comercial').label, 'Dólar comercial (mercado)');
  assert.equal(historyView(db, 'EUR', 'comercial', '30d').label, 'Euro comercial (mercado)');
});

test('CNY e ARS: a ausência de PTAX é explicada como limitação do endpoint, sem afirmar que o BCB não publica', () => {
  const db = openDb(':memory:');
  const v = currenciesView(db, new Date('2026-11-25T15:05:00Z'));
  for (const code of ['CNY', 'ARS']) {
    const c = v.currencies.find((x) => x.code === code);
    assert.equal(c.hasPtax, false); assert.equal(c.ptaxNota, NOTA_BCB_TABELA);
  }
  assert.match(NOTA_BCB_TABELA, /endpoint/); assert.match(NOTA_BCB_TABELA, /Cotações de todas as moedas/); assert.match(NOTA_BCB_TABELA, /não foi confirmada como igual à da PTAX/);
  assert.equal(v.currencies.find((x) => x.code === 'USD').ptaxNota, null);
  assert.equal(byCode.CNY.ptax, false);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.equal(/Banco Central não publica taxa de referência/.test(app), false, 'texto antigo e impreciso removido');
});
