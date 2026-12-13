import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, setPrefs } from '../src/db.js';
import { criarRegra, validarRegra, avaliarRegra, avaliarTodas, regraParaSettings, DIRECOES } from '../public/alertas-taxa.js';
import { evaluateSourceHealth, LIMITE_FALHAS } from '../src/alerts/health.js';
import { regrasView } from '../src/services/views.js';
import { applySettings } from '../src/services/settings.js';
import { evaluateFxRules } from '../src/alerts/engine.js';

const AGORA = new Date('2026-12-14T15:00:00Z');
const R = (extra = {}) => criarRegra({ code: 'USD', tipo: 'comercial', direcao: 'acima', limite: 6, agora: AGORA, ...extra });
const cot = (value, extra = {}) => ({ value, quoteTs: '2026-12-14T14:59:00Z', stale: false, estado: 'atual', ...extra });

test('regra local: validação de moeda, tipo, direção e limite', () => {
  assert.deepEqual(validarRegra(R()), []);
  assert.equal(validarRegra({ ...R(), code: '' }).length, 1); assert.equal(validarRegra({ ...R(), tipo: 'xx' }).length, 1);
  assert.equal(validarRegra({ ...R(), direcao: 'igual' }).length, 1); assert.equal(validarRegra({ ...R(), limite: 0 }).length, 1);
  assert.equal(validarRegra({ ...R(), limite: NaN }).length, 1); assert.equal(validarRegra(null)[0], 'regra inválida');
  assert.equal(R().armada, true); assert.equal(R().ultimoDisparo, null);
});

test('regra local: dispara uma vez ao cruzar, registra o último disparo e só rearma ao voltar', () => {
  let r = R();
  assert.equal(avaliarRegra(r, cot(5.9), AGORA).disparou, false);
  const d1 = avaliarRegra(r, cot(6.02), AGORA); assert.equal(d1.disparou, true);
  r = d1.regra; assert.equal(r.armada, false); assert.equal(r.ultimoDisparo, AGORA.toISOString()); assert.equal(r.ultimoValor, 6.02);
  const d2 = avaliarRegra(r, cot(6.1), AGORA); assert.equal(d2.disparou, false); assert.match(d2.motivo, /já disparou/);
  r = avaliarRegra(r, cot(5.95), AGORA).regra; assert.equal(r.armada, true, 'voltou ao outro lado: rearma');
  assert.equal(avaliarRegra(r, cot(6.3), AGORA).disparou, true);
  const baixo = R({ direcao: 'abaixo', limite: 5.5 });
  assert.equal(avaliarRegra(baixo, cot(5.5), AGORA).disparou, true, 'igual ao limite conta');
});

test('regra local: cotação desatualizada, horário inválido, valor não positivo ou regra desativada nunca disparam', () => {
  const r = R();
  assert.equal(avaliarRegra(r, cot(7, { stale: true }), AGORA).disparou, false);
  assert.match(avaliarRegra(r, cot(7, { estado: 'invalido' }), AGORA).motivo, /desatualizada ou inválida/);
  assert.equal(avaliarRegra(r, cot(0), AGORA).disparou, false); assert.equal(avaliarRegra(r, cot(NaN), AGORA).disparou, false);
  assert.equal(avaliarRegra(r, null, AGORA).disparou, false);
  assert.equal(avaliarRegra({ ...r, ativa: false }, cot(7), AGORA).motivo, 'regra desativada');
});

test('avaliarTodas usa o tipo de cotação certo e devolve fonte e rótulo no disparo', () => {
  const dados = { currencies: [{ code: 'USD', pair: 'USD/BRL', types: [
    { type: 'ptax', available: true, value: 5.9, quoteTs: 'x', stale: false, estado: 'atual', label: 'PTAX', source: 'BCB' },
    { type: 'comercial', available: true, value: 6.2, quoteTs: 'y', stale: false, estado: 'atual', label: 'Dólar comercial (mercado)', source: 'AwesomeAPI' }] }] };
  const regras = [R({ tipo: 'comercial' }), R({ tipo: 'ptax' }), R({ code: 'EUR' })];
  const { regras: novas, disparos } = avaliarTodas(regras, dados, AGORA);
  assert.equal(disparos.length, 1); assert.equal(disparos[0].par, 'USD/BRL'); assert.equal(disparos[0].fonte, 'AwesomeAPI'); assert.equal(disparos[0].valor, 6.2);
  assert.equal(novas[0].armada, false); assert.equal(novas[1].armada, true, 'PTAX 5,9 está abaixo de 6: não dispara'); assert.equal(novas[2].ultimoDisparo, null);
});

test('regra central: o trecho gerado é aceito por applySettings e dispara no coletor', () => {
  const regra = regraParaSettings(R({ limite: 5.8 }));
  assert.deepEqual(regra.params, { code: 'USD', rate_type: 'comercial', value: 5.8 }); assert.equal(regra.type, 'price_above'); assert.deepEqual(regra.channels, ['inapp', 'ntfy']);
  assert.equal(regraParaSettings(R({ direcao: 'abaixo' })).type, 'price_below'); assert.match(regra.name, /acima de/); assert.ok(DIRECOES.acima);
  const db = openDb(':memory:');
  applySettings(db, { currencies: ['USD'], channels: { ntfy: { enabled: true } }, rules: [regra] }, AGORA);
  db.prepare('INSERT INTO fx_quotes (code, rate_type, source, value, ask, label, quote_ts, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('USD', 'comercial', 'AwesomeAPI', 5.95, 5.96, null, '2026-12-14T14:58:00.000Z', AGORA.toISOString());
  assert.equal(evaluateFxRules(db, AGORA), 1);
  const v = regrasView(db)[0];
  assert.equal(v.armed, false); assert.ok(v.lastFiredAt, 'o painel mostra o último disparo'); assert.equal(v.params.value, 5.8);
  assert.equal(evaluateFxRules(db, new Date(AGORA.getTime() + 60000)), 0, 'não repete');
});

// ---------- saúde das fontes ----------
const JOBS = [{ name: 'fx_market', label: 'Cotações de mercado', everyMs: 15 * 60000 }];
let n = 0;
const rodar = (db, ok, quando) => { const t = new Date(quando).toISOString(); db.prepare('INSERT INTO job_runs (job, started_at, finished_at, ok, error) VALUES (?, ?, ?, ?, ?)').run('fx_market', t, t, ok ? 1 : 0, ok ? null : `HTTP 503 #${++n}`); };
const alertas = (db) => db.prepare("SELECT kind, title, dedupe_key FROM alerts WHERE kind = 'fonte' ORDER BY id").all();

test('saúde: uma sequência de falhas gera UM aviso (não um por coleta) e a volta gera UM aviso de recuperação', () => {
  const db = openDb(':memory:'); setPrefs(db, { channels: { ntfy: { enabled: true } } });
  const t0 = Date.parse('2026-12-14T12:00:00Z'), min = 60000;
  rodar(db, true, t0);
  rodar(db, false, t0 + 15 * min); rodar(db, false, t0 + 30 * min);
  assert.equal(evaluateSourceHealth(db, JOBS, new Date(t0 + 31 * min)), 0, `abaixo de ${LIMITE_FALHAS} falhas não avisa`);
  rodar(db, false, t0 + 45 * min);
  assert.equal(evaluateSourceHealth(db, JOBS, new Date(t0 + 46 * min)), 1);
  for (let i = 4; i < 12; i++) { rodar(db, false, t0 + 15 * i * min); assert.equal(evaluateSourceHealth(db, JOBS, new Date(t0 + (15 * i + 1) * min)), 0, `coleta ${i}: sem repetir`); }
  assert.equal(alertas(db).length, 1); assert.match(alertas(db)[0].title, /Fonte com falha: Cotações de mercado/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM outbox WHERE channel = 'ntfy'").get().n, 1, 'um envio ao celular, não vários');
  rodar(db, true, t0 + 200 * min);
  assert.equal(evaluateSourceHealth(db, JOBS, new Date(t0 + 201 * min)), 1); assert.match(alertas(db)[1].title, /Fonte recuperada/);
  assert.equal(evaluateSourceHealth(db, JOBS, new Date(t0 + 215 * min)), 0, 'recuperação não repete');
  for (let i = 0; i < 3; i++) rodar(db, false, t0 + (220 + 15 * i) * min);
  assert.equal(evaluateSourceHealth(db, JOBS, new Date(t0 + 270 * min)), 1, 'nova sequência de falhas: novo aviso');
  assert.equal(alertas(db).length, 3);
});

test('saúde: fonte que nunca coletou e falha também é avisada uma vez; fonte saudável não gera nada', () => {
  const db = openDb(':memory:');
  for (let i = 0; i < 3; i++) rodar(db, false, Date.parse('2026-12-14T12:00:00Z') + i * 900000);
  assert.equal(evaluateSourceHealth(db, JOBS, AGORA), 1); assert.match(alertas(db)[0].dedupe_key, /:nunca$/); assert.equal(evaluateSourceHealth(db, JOBS, AGORA), 0);
  const ok = openDb(':memory:'); rodar(ok, true, AGORA.getTime() - 60000);
  assert.equal(evaluateSourceHealth(ok, JOBS, AGORA), 0); assert.equal(alertas(ok).length, 0);
});
