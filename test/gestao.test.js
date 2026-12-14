import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBR, formatBR, formatCampo } from '../public/dinheiro.js';
import { calcularPeloLiquido, CUSTOS_DESCONHECIDOS } from '../public/calc-extra.js';
import { simulate, CalcError } from '../public/calc.js';
import { criarCompromisso, validarCompromisso, mudarSituacao, compararEtapas, adicionarDivergencia, vencimentos, pendencias, exposicao, exportarCSVCompromissos, criarModelo, validarModelo, aplicarModelo, criarColecao, exportarBackup, importarBackup, TRANSICOES, SITUACOES, VERSAO } from '../public/compromissos.js';
import { criarRegistro, exportarJSON } from '../public/operacoes.js';
import { montarResumo, linhaNoticia, hostDe, tituloLegivel } from '../public/resumo.js';

const AGORA = new Date('2026-12-14T15:00:00Z');
const C = (extra = {}) => criarCompromisso({ agora: AGORA, tipo: 'pagar', descricao: 'Invoice 1234', contraparte: 'Eximius S.A.', instituicao: 'Rendimento', moeda: 'usd', valor: 3415, vencimento: '2026-12-20', ...extra });

test('dinheiro: padrão brasileiro, milhar, taxas e entradas inválidas', () => {
  const casos = [['1.234,56', 1234.56], ['1234,56', 1234.56], ['R$ 1.234,56', 1234.56], ['3415', 3415], ['5.07', 5.07], ['5,07', 5.07], ['1.234', 1234], ['1.234.567,8', 1234567.8], ['0,5', 0.5], ['-12,5', -12.5], [3.5, 3.5], [' 10 ', 10]];
  for (const [t, v] of casos) assert.equal(parseBR(t), v, String(t));
  assert.equal(parseBR('5.070', { milhar: false }), 5.07, 'taxa: ponto único é decimal');
  for (const t of [null, undefined, '', '   ']) assert.equal(parseBR(t), null, 'vazio não é zero');
  assert.equal(parseBR('0'), 0);
  for (const t of ['abc', '1,2,3', '12.34.5', '1.23,4', ',5', '5,', '1e3', '--1', NaN, Infinity]) assert.ok(Number.isNaN(parseBR(t)), String(t));
  assert.equal(formatBR(1234.5), '1.234,50'); assert.equal(formatBR(5.07, 4), '5,0700'); assert.equal(formatBR(null), ''); assert.equal(formatCampo(5.07), '5,07');
});

test('valor líquido: com gross-up o contratado é o alvo; sem gross-up sobe pelo IR; custos desconhecidos sempre listados', () => {
  const g = calcularPeloLiquido({ liquidoAlvo: 3415, rate: 5.07, iofPct: 3.5, irPct: 15, grossUp: true, fee: 150.9 });
  assert.equal(g.amount, 3415); assert.equal(g.resultado.total, 21126.36); assert.equal(g.liquidoCalculado, 3415); assert.equal(g.garantido, false);
  for (const d of CUSTOS_DESCONHECIDOS) assert.ok(g.desconhecidos.includes(d));
  assert.equal(g.desconhecidos.includes('Tarifa do seu banco não informada'), false);
  const r = calcularPeloLiquido({ liquidoAlvo: 1000, rate: 5, iofPct: 3.5, irPct: 15, grossUp: false });
  assert.equal(r.amount, 1176.48, '1000 ÷ 0,85 arredondado para cima'); assert.ok(r.liquidoCalculado >= 1000 && r.liquidoCalculado <= 1000.01);
  assert.ok(r.desconhecidos.includes('Tarifa do seu banco não informada'));
  assert.deepEqual(r.resultado, simulate({ amount: 1176.48, rate: 5, iofPct: 3.5, irPct: 15, grossUp: false, fee: 0 }), 'usa o núcleo existente');
  assert.throws(() => calcularPeloLiquido({ liquidoAlvo: 0, rate: 5 }), CalcError); assert.throws(() => calcularPeloLiquido({ liquidoAlvo: NaN, rate: 5 }), CalcError);
  assert.throws(() => calcularPeloLiquido({ liquidoAlvo: 100, rate: 5, irPct: 100, grossUp: false }), CalcError);
  assert.ok(calcularPeloLiquido({ liquidoAlvo: 100, rate: 5, pendencias: ['IR não definido'] }).desconhecidos.includes('IR não definido'));
});

test('compromisso: validação, situações e transições', () => {
  const c = C(); assert.equal(validarCompromisso(c).ok, true); assert.equal(c.moeda, 'USD'); assert.equal(c.situacao, 'rascunho'); assert.equal(c.versao, VERSAO);
  for (const ruim of [{ tipo: 'x' }, { descricao: '  ' }, { moeda: 'DOLAR' }, { valor: 0 }, { valor: '10' }, { vencimento: '20/12/2026' }, { situacao: 'paga' }, { id: '../x' }]) assert.equal(validarCompromisso({ ...c, ...ruim }).ok, false, JSON.stringify(ruim));
  assert.equal(validarCompromisso(null).ok, false);
  assert.equal(validarCompromisso({ ...c, etapas: { orcado: { total: -1 }, contratado: null, liquidado: null } }).ok, false);
  let r = mudarSituacao(c, 'aguardando', AGORA); assert.equal(r.ok, true); assert.equal(r.compromisso.historico.length, 2);
  r = mudarSituacao(r.compromisso, 'liquidada', AGORA); assert.equal(r.ok, false); assert.match(r.erro, /Não é possível passar/);
  r = mudarSituacao(c, 'contratada', AGORA); assert.equal(r.ok, false); assert.match(r.erro, /contratação/);
  const contratada = { ...c, situacao: 'contratada', etapas: { orcado: null, contratado: { total: 21126.36, taxa: 5.07, data: '2026-12-15' }, liquidado: null } };
  assert.match(mudarSituacao(contratada, 'liquidada', AGORA).erro, /liquidação/);
  assert.equal(mudarSituacao({ ...contratada, etapas: { ...contratada.etapas, liquidado: { total: 21200, taxa: 5.08, data: '2026-12-20' } } }, 'liquidada', AGORA).ok, true);
  assert.deepEqual(TRANSICOES.liquidada, []); assert.equal(mudarSituacao(c, 'inexistente').ok, false); assert.equal(mudarSituacao(c, 'rascunho').ok, true);
  assert.deepEqual(Object.keys(SITUACOES), ['rascunho', 'aguardando', 'contratada', 'liquidada', 'cancelada']);
});

test('conferência por etapas: diferenças absolutas e percentuais, divergência explicada', () => {
  let c = C({ etapas: { orcado: { total: 21126.36, taxa: 5.07 }, contratado: { total: 21300, taxa: 5.1 }, liquidado: { total: 21300, taxa: 5.1 } } });
  let l = compararEtapas(c);
  assert.deepEqual(l.map((x) => x.rotulo), ['Orçado → Contratado', 'Contratado → Liquidado', 'Orçado → Liquidado']);
  assert.equal(l[0].diferenca, 173.64); assert.ok(Math.abs(l[0].pct - 0.822) < 0.001); assert.equal(l[0].divergente, true); assert.equal(l[0].explicada, false);
  assert.equal(l[1].diferenca, 0); assert.equal(l[1].divergente, false); assert.ok(Math.abs(l[0].taxaDiferenca - 0.03) < 1e-9);
  c = adicionarDivergencia(c, 'orcado-contratado', 'Taxa do banco acima da referência', AGORA);
  l = compararEtapas(c); assert.equal(l[0].explicada, true); assert.deepEqual(l[0].explicacoes, ['Taxa do banco acima da referência']);
  assert.deepEqual(compararEtapas(C()), [], 'sem etapas, nada a comparar');
  assert.equal(compararEtapas(C({ etapas: { orcado: { total: 100 }, contratado: null, liquidado: { total: 90 } } })).length, 1);
});

test('vencimentos e pendências ignoram liquidadas e canceladas', () => {
  const lista = [C({ id: 'cp_a_000001', vencimento: '2026-12-10' }), C({ id: 'cp_b_000002', vencimento: '2026-12-16', situacao: 'aguardando' }), C({ id: 'cp_c_000003', vencimento: '2026-12-30' }),
    C({ id: 'cp_d_000004', vencimento: '2026-12-15', situacao: 'liquidada' }), C({ id: 'cp_e_000005', vencimento: '2026-12-15', situacao: 'cancelada' })];
  const v = vencimentos(lista, '2026-12-14', 14);
  assert.deepEqual(v.atrasados.map((c) => c.id), ['cp_a_000001']); assert.deepEqual(v.proximos.map((c) => c.id), ['cp_b_000002']);
  const p = pendencias(lista, '2026-12-14', 7);
  assert.ok(p.some((x) => /aguardando cotação/.test(x.texto))); assert.ok(p.some((x) => /cp_|Invoice/.test(x.texto)) && p.every((x) => x.compromisso.situacao !== 'liquidada'));
});

test('exposição por moeda e mês: a pagar e a receber separados, taxa e data identificadas, cenários e moeda sem taxa', () => {
  const lista = [C({ id: 'cp_a_000001', valor: 1000 }), C({ id: 'cp_b_000002', tipo: 'receber', valor: 2500, vencimento: '2027-01-10' }), C({ id: 'cp_c_000003', moeda: 'eur', valor: 300 }), C({ id: 'cp_d_000004', valor: 99, situacao: 'liquidada' })];
  const e = exposicao({ compromissos: lista, taxas: { USD: { valor: 5, fonte: 'PTAX', data: '2026-12-11' } } });
  const usd = e.porMoeda.find((m) => m.moeda === 'USD');
  assert.equal(usd.pagar, 1000); assert.equal(usd.receber, 2500); assert.equal(usd.liquida, 1500); assert.deepEqual(usd.brl, { pagar: 5000, receber: 12500, liquida: 7500 }); assert.equal(usd.taxa.fonte, 'PTAX');
  assert.deepEqual(usd.cenarios.map((c) => c.variacaoPct), [-5, -2, -1, 1, 2, 5]); assert.equal(usd.cenarios.find((c) => c.variacaoPct === 1).liquida, 7575); assert.equal(usd.cenarios.find((c) => c.variacaoPct === -5).diferenca, -375);
  assert.deepEqual(e.semTaxa, ['EUR']); assert.equal(e.porMoeda.find((m) => m.moeda === 'EUR').brl, null); assert.equal(e.total, 3, 'liquidada fora');
  assert.deepEqual(e.porPeriodo.map((p) => `${p.mes}|${p.moeda}|${p.pagar}|${p.receber}`), ['2026-12|EUR|300|0', '2026-12|USD|1000|0', '2027-01|USD|0|2500']);
});

test('CSV de compromissos: fórmulas neutralizadas, situação legível', () => {
  const csv = exportarCSVCompromissos([C({ descricao: '=HYPERLINK("x")', contraparte: '@cmd' })]);
  assert.ok(csv.startsWith('﻿')); assert.ok(csv.includes("'=HYPERLINK")); assert.ok(csv.includes("'@cmd")); assert.ok(csv.includes('A pagar')); assert.ok(csv.includes('Rascunho')); assert.ok(csv.split('\r\n')[0].includes('Vencimento'));
});

test('modelos: guardam a configuração, zeram taxa e data e exigem revisão', () => {
  const m = criarModelo({ nome: 'Serviço Paraguai', agora: AGORA, estado: { modo: 'pagamento', moeda: 'USD', pais: 'Paraguai', natureza: 'tecnico', valor: '3415', taxaManual: '5.07', fonteTaxa: 'manual', dataOp: '2026-05-19', iof: '3.5', ir: '15', gross: true, tarifaBRL: '150.9' } });
  assert.equal(validarModelo(m).ok, true); assert.equal(m.estado.pais, 'Paraguai'); assert.equal('taxaManual' in m.estado, false, 'taxa não é guardada'); assert.equal('dataOp' in m.estado, false); assert.equal('ir' in m.estado, false);
  const e = aplicarModelo(m, '2026-12-14');
  assert.equal(e.dataOp, '2026-12-14'); assert.equal(e.fonteTaxa, 'ptax'); assert.equal(e.taxaManual, ''); assert.equal(e.ir, ''); assert.equal(e.revisaoPendente, true); assert.equal(e.modeloOrigem, m.id); assert.equal(e.tarifaBRL, '150.9');
  assert.equal(validarModelo({ ...m, nome: ' ' }).ok, false); assert.equal(validarModelo(null).ok, false);
});

const memoria = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };

test('coleção: salva, edita, remove, ignora corrompidos e NÃO finge persistência', () => {
  const st = memoria(); const col = criarColecao(st, 'rp.compromissos.v1', validarCompromisso);
  const c = C({ id: 'cp_a_000001' });
  assert.equal(col.salvar(c).ok, true); assert.equal(col.listar().length, 1); assert.equal(col.obter('cp_a_000001').descricao, 'Invoice 1234');
  assert.equal(col.salvar({ ...c, descricao: 'Editada' }).ok, true); assert.equal(col.listar().length, 1); assert.equal(col.obter('cp_a_000001').descricao, 'Editada');
  assert.equal(col.salvar({ ...c, valor: 'x' }).ok, false);
  st.setItem('rp.compromissos.v1', JSON.stringify([c, { quebrado: 1 }])); assert.equal(col.listar().length, 1);
  assert.equal(col.remover('cp_a_000001').ok, true); assert.equal(col.listar().length, 0);
  const cheio = criarColecao({ getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } }, 'k', validarCompromisso);
  const r = cheio.salvar(C({ id: 'cp_q_000001' })); assert.equal(r.ok, false); assert.equal(cheio.persistente, false); assert.equal(cheio.listar().length, 1, 'fica visível na sessão para o backup');
});

test('backup combinado: ida e volta, formato antigo, arquivo estranho e registros inválidos descartados', () => {
  const op = criarRegistro({ tipo: 'cotacao', agora: AGORA, dataOperacao: '2026-05-19', modo: 'pagamento', moeda: 'usd', valor: 3415, taxa: { valor: 5.07, origem: 'manual' }, tributos: { iofPct: 3.5, irPct: 15, grossUp: true }, tarifas: { brl: 150.9 } });
  const txt = exportarBackup({ operacoes: [op], compromissos: [C({ id: 'cp_a_000001' })], modelos: [criarModelo({ nome: 'M', estado: { moeda: 'USD' }, agora: AGORA })], regras: [{ id: 'rt_1', code: 'USD', limite: 6 }] }, AGORA);
  const r = importarBackup(txt);
  assert.equal(r.ok, true); assert.equal(r.operacoes.length, 1); assert.equal(r.compromissos.length, 1); assert.equal(r.modelos.length, 1); assert.equal(r.regras.length, 1); assert.equal(r.descartados.length, 0);
  const velho = importarBackup(exportarJSON([op], AGORA)); assert.equal(velho.ok, true); assert.equal(velho.operacoes.length, 1); assert.equal(velho.compromissos.length, 0);
  assert.equal(importarBackup('lixo').ok, false); assert.match(importarBackup(JSON.stringify({ formato: 'outro' })).erro, /não é um backup/); assert.match(importarBackup(JSON.stringify({ formato: 'rp-intercontinental-backup', versao: 9 })).erro, /Versão 9/);
  const ruim = importarBackup(JSON.stringify({ formato: 'rp-intercontinental-backup', versao: 1, compromissos: [C({ id: 'cp_ok_000001' }), { ...C(), valor: -1 }, 3], modelos: [{ id: 'x' }] }));
  assert.equal(ruim.compromissos.length, 1); assert.equal(ruim.descartados.length, 3); assert.ok(ruim.descartados.every((d) => d.erros.length));
});

test('resumo diário: links legíveis, sem endereço de redirecionamento e sem envio', () => {
  assert.equal(hostDe('https://www.infomoney.com.br/x/y'), 'infomoney.com.br'); assert.equal(hostDe('javascript:alert(1)'), ''); assert.equal(hostDe('lixo'), '');
  assert.equal(linhaNoticia({ titulo: 'Dólar fecha em alta', fonte: 'InfoMoney', url: 'https://news.google.com/rss/articles/CBMi...?oc=5' }), 'Dólar fecha em alta — InfoMoney');
  assert.equal(linhaNoticia({ titulo: 'Selic', fonte: 'Agência Brasil', url: 'https://agenciabrasil.ebc.com.br/economia/noticia/x' }), 'Selic — Agência Brasil (agenciabrasil.ebc.com.br)');
  assert.equal(tituloLegivel('  muito   espaço  '), 'muito espaço'); assert.ok(tituloLegivel('x'.repeat(300)).length <= 140);
  const venc = vencimentos([C({ vencimento: '2026-12-10' }), C({ id: 'cp_b_000002', vencimento: '2026-12-16' })], '2026-12-14');
  const r = montarResumo({ hoje: '2026-12-14', favoritas: [{ par: 'USD/BRL', rotulo: 'Dólar comercial (mercado)', valor: 5.7445, fonte: 'AwesomeAPI', quoteTs: '2026-12-11T19:04:00Z', estado: 'último fechamento' }], vencimentos: venc, pendencias: [{ texto: 'Invoice 1234: aguardando cotação' }], alertas: [{ titulo: 'USD acima de 5,70', quando: '2026-12-14T12:00:00Z' }], noticias: [{ titulo: 'Copom mantém Selic', fonte: 'G1', url: 'https://g1.globo.com/a' }] });
  assert.equal(r.privado, true); assert.match(r.texto, /RP Intercontinental: resumo de 14\/12\/2026/); assert.match(r.texto, /ATRASADO desde 10\/12\/2026: Invoice 1234, a pagar 3\.415,00 USD/); assert.match(r.texto, /Copom mantém Selic — G1 \(g1\.globo\.com\)/);
  assert.equal(/https?:\/\//.test(r.texto), false, 'nenhum endereço cru no texto'); assert.match(r.texto, /não são enviados a nenhum serviço/);
  const vazio = montarResumo({ hoje: '2026-12-14' }); assert.match(vazio.texto, /Nenhuma moeda favorita/); assert.match(vazio.texto, /Nenhum vencimento/);
});
