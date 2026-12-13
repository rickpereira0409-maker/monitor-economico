import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRegistro, validarRegistro, exportarJSON, importarJSON, mesclar, celulaCSV, exportarCSV, migrarLegado, criarRepositorio, FORMATO, VERSAO, MAX_REGISTROS } from '../public/operacoes.js';
import { simulate } from '../public/calc.js';

const AGORA = new Date('2026-12-13T15:00:00Z');
const base = (extra = {}) => criarRegistro({
  tipo: 'cotacao', agora: AGORA, dataOperacao: '2026-05-19', modo: 'pagamento', banco: 'Banco Rendimento', moeda: 'usd', valor: 3415, pais: 'Paraguai', natureza: 'tecnico',
  taxa: { valor: 5.07, origem: 'manual', fonte: 'cotação do banco', dataReferencia: '2026-05-19', cotacaoEm: null, spreadPct: 0, perspectiva: 'venda ao cliente' },
  tributos: { iofPct: 3.5, irPct: 15, grossUp: true, iofRegra: { inciso: 'XXIV' }, irRegra: { dispositivo: 'IN 1.455 art. 17' } }, tarifas: { brl: 150.9, fx: 0, qtd: 1 },
  versaoRegras: '2026-12-13', resultado: simulate({ amount: 3415, rate: 5.07, iofPct: 3.5, irPct: 15, fee: 150.9 }), ...extra,
});

test('snapshot guarda entradas, fontes, versão da regra e resultado congelados', () => {
  const r = base();
  assert.equal(validarRegistro(r).ok, true); assert.equal(r.moeda, 'USD'); assert.equal(r.tipo, 'cotacao');
  assert.equal(r.resultado.total, 21126.36); assert.equal(r.taxa.fonte, 'cotação do banco'); assert.equal(r.versaoRegras, '2026-12-13'); assert.equal(r.tributos.irRegra.dispositivo, 'IN 1.455 art. 17');
  assert.ok(r.id.startsWith('op_'));
});

test('validação rejeita tipos errados em vez de aceitar quase certo', () => {
  const ruins = [{ valor: '3415' }, { valor: -1 }, { moeda: 'DOLAR' }, { tipo: 'x' }, { modo: 'troca' }, { dataOperacao: '19/05/2026' }, { versao: 2 }, { id: '../etc' }, { banco: 42 }];
  for (const r of ruins) assert.equal(validarRegistro({ ...base(), ...r }).ok, false, JSON.stringify(r));
  assert.equal(validarRegistro(null).ok, false); assert.equal(validarRegistro([]).ok, false);
  assert.equal(validarRegistro({ ...base(), taxa: { valor: 0 } }).ok, false);
});

test('exportar e importar JSON: ida e volta, arquivo estranho, versão errada e registros ruins descartados com motivo', () => {
  const a = base(), b = base({ id: 'op_b_000001', tipo: 'operacao' });
  const txt = exportarJSON([a, b], AGORA);
  assert.equal(JSON.parse(txt).formato, FORMATO);
  const ok = importarJSON(txt); assert.equal(ok.ok, true); assert.equal(ok.registros.length, 2); assert.equal(ok.descartados.length, 0);
  assert.equal(importarJSON('não é json').ok, false);
  assert.match(importarJSON(JSON.stringify({ formato: 'outro', versao: 1, registros: [] })).erro, /não é um backup/);
  assert.match(importarJSON(JSON.stringify({ formato: FORMATO, versao: 99, registros: [] })).erro, /Versão 99/);
  assert.equal(importarJSON(JSON.stringify({ formato: FORMATO, versao: VERSAO })).ok, false);
  const misto = JSON.stringify({ formato: FORMATO, versao: VERSAO, registros: [a, { ...b, valor: 'abc' }, 7] });
  const m = importarJSON(misto); assert.equal(m.registros.length, 1); assert.deepEqual(m.descartados.map((d) => d.indice), [1, 2]); assert.ok(m.descartados[0].erros.includes('valor inválido'));
});

test('mesclar: o existente vence, repetidos são contados e o limite é respeitado', () => {
  const a = base({ id: 'op_a_000001' }), a2 = { ...a, observacao: 'importado' }, c = base({ id: 'op_c_000003', criadoEm: '2027-01-01T00:00:00.000Z' });
  const r = mesclar([a], [a2, c]);
  assert.equal(r.acrescentados, 1); assert.equal(r.repetidos, 1); assert.equal(r.registros.find((x) => x.id === 'op_a_000001').observacao, '');
  assert.equal(r.registros[0].id, 'op_c_000003', 'mais recente primeiro');
  const muitos = Array.from({ length: MAX_REGISTROS + 20 }, (_, i) => base({ id: `op_m_${String(i).padStart(6, '0')}` }));
  assert.equal(mesclar([], muitos).registros.length, MAX_REGISTROS);
});

test('CSV: neutraliza fórmulas, escapa aspas e usa ponto e vírgula com BOM', () => {
  for (const perigosa of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd']) assert.ok(celulaCSV(perigosa).replace(/^"/, '').startsWith("'"), JSON.stringify(perigosa));
  assert.equal(celulaCSV('Banco "A"; B'), '"Banco ""A""; B"'); assert.equal(celulaCSV(null), ''); assert.equal(celulaCSV(-5.5), '-5,5'); assert.equal(celulaCSV(1234.56), '1234,56');
  const csv = exportarCSV([base({ banco: '=cmd|"/c calc"!A1', observacao: 'linha 1\nlinha 2' })]);
  assert.ok(csv.startsWith('﻿')); assert.ok(csv.includes("'=cmd")); assert.ok(csv.split('\r\n')[0].includes('Desembolso R$'));
  assert.ok(csv.includes('21126,36')); assert.ok(csv.includes('sim'), 'gross-up booleano legível');
});

test('formato antigo (monitor.ops, só alíquotas) migra como cotação de legado, sem inventar valor', () => {
  const legado = migrarLegado([{ data: '19/05/2026', pais: 'Paraguai', finalidade: 'serviço', iofPct: 3.5, irPct: 15, grossUp: true, spreadVsPtax: 0.8 }, { lixo: 1 }, null]);
  assert.equal(legado.length, 1); assert.equal(legado[0].legado, true); assert.equal(legado[0].dataOperacao, '2026-05-19'); assert.equal(legado[0].tipo, 'cotacao');
  assert.match(legado[0].observacao, /só alíquotas/); assert.equal(validarRegistro(legado[0]).ok, true);
  assert.deepEqual(migrarLegado('x'), []);
});

const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), _m: m }; };

test('repositório: salva, lista, remove, descarta registro corrompido e migra o legado na primeira leitura', () => {
  const st = memStorage();
  st.setItem('monitor.ops', JSON.stringify([{ data: '01/05/2026', pais: 'Panamá', finalidade: 'hotel', iofPct: 3.5, irPct: 8, grossUp: true }]));
  const repo = criarRepositorio(st);
  assert.equal(repo.listar().length, 1, 'legado aparece');
  const r = base({ id: 'op_x_000001' });
  assert.equal(repo.salvar(r).ok, true); assert.equal(repo.persistente, true);
  assert.equal(repo.listar().length, 2, 'ao salvar, o registro antigo é migrado junto para o formato novo e não se perde');
  assert.equal(repo.salvar({ ...r, valor: 'x' }).ok, false);
  st.setItem('rp.operacoes.v1', JSON.stringify([r, { quebrado: true }]));
  assert.equal(repo.listar().length, 1, 'registro corrompido é ignorado');
  assert.equal(repo.remover('op_x_000001').ok, true); assert.equal(repo.listar().length, 0);
});

test('repositório: falha ao gravar NÃO finge persistência e mantém em memória para o backup', () => {
  const cheio = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
  const repo = criarRepositorio(cheio);
  const r = base({ id: 'op_q_000001' });
  const s = repo.salvar(r);
  assert.equal(s.ok, false); assert.match(s.erro, /Quota/); assert.equal(repo.persistente, false); assert.match(repo.ultimoErro, /Quota/);
  assert.equal(repo.listar().length, 1, 'continua visível na sessão para exportar');
  const bloqueado = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } };
  const r2 = criarRepositorio(bloqueado); assert.deepEqual(r2.listar(), []); assert.equal(r2.persistente, false);
  assert.equal(r2.salvar(r).ok, false); assert.equal(r2.listar().length, 1);
});
