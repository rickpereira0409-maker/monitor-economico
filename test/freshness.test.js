import test from 'node:test';
import assert from 'node:assert/strict';
import { pascoa, feriadosNacionais, ehDiaUtil, diaUtilAteh, motivoNaoUtil, feriadosUteisEntre } from '../public/calendario.js';
import { marketStatus, freshness, rotuloEstado } from '../public/freshness.js';
import { applyLive, refreshFreshness, marketStatusClient } from '../public/static-api.js';
import { marketStatus as marketStatusServer, freshness as freshnessServer } from '../src/lib/fx.js';

test('calendário: Páscoa e feriados móveis de 2026 e 2027', () => {
  assert.equal(pascoa(2026), '2026-04-05'); assert.equal(pascoa(2027), '2027-03-28'); assert.equal(pascoa(2025), '2025-04-20');
  const f = Object.fromEntries(feriadosNacionais(2026).map((x) => [x.data, x.nome]));
  assert.equal(f['2026-02-16'], 'Carnaval (segunda-feira)'); assert.equal(f['2026-02-17'], 'Carnaval (terça-feira)');
  assert.equal(f['2026-04-03'], 'Sexta-feira Santa'); assert.equal(f['2026-06-04'], 'Corpus Christi'); assert.equal(f['2026-11-20'], 'Consciência Negra');
  assert.equal(feriadosNacionais(2026).length, 13);
});

test('dia útil: fim de semana e feriado não são; último dia útil anterior pula feriado', () => {
  assert.equal(ehDiaUtil('2026-11-25'), true); assert.equal(ehDiaUtil('2026-11-28'), false); assert.equal(ehDiaUtil('2026-11-20'), false);
  assert.equal(diaUtilAteh('2026-11-22'), '2026-11-19', 'domingo → sexta é feriado → quinta');
  assert.equal(motivoNaoUtil('2026-11-29'), 'Fim de semana'); assert.equal(motivoNaoUtil('2026-12-25'), 'Natal'); assert.equal(motivoNaoUtil('2026-11-25'), null);
  assert.equal(feriadosUteisEntre('2026-11-16', '2026-11-23'), 1);
});

test('mercado: feriado nacional fecha o mercado com o motivo; cliente e servidor usam a mesma regra', () => {
  const feriado = new Date('2026-11-20T15:00:00Z');
  const m = marketStatus(feriado);
  assert.equal(m.open, false); assert.match(m.reason, /Consciência Negra.*sem expediente/);
  assert.equal(marketStatus(new Date('2026-11-25T15:00:00Z')).open, true);
  for (const d of ['2026-11-20T15:00:00Z', '2026-11-25T15:00:00Z', '2026-11-28T15:00:00Z']) {
    assert.deepEqual(marketStatusClient(new Date(d)), marketStatusServer(new Date(d)));
    assert.deepEqual(freshness('2026-11-19T15:00:00Z', 'comercial', new Date(d)), freshnessServer('2026-11-19T15:00:00Z', 'comercial', new Date(d)));
  }
});

test('atualidade: horário inválido ou futuro nunca é "atual"', () => {
  const now = new Date('2026-11-25T15:00:00Z');
  assert.equal(freshness('lixo', 'comercial', now).state, 'invalido');
  const fut = freshness('2026-11-25T16:00:00Z', 'comercial', now);
  assert.equal(fut.state, 'invalido'); assert.equal(fut.stale, true); assert.match(fut.note, /futuro/);
  assert.equal(freshness('2026-11-25T15:03:00Z', 'comercial', now).state, 'atual', '3 min à frente é tolerância de relógio');
});

test('atualidade: mercado aberto atrasa em 20 min, mas não logo na abertura; fechado vira "último fechamento"', () => {
  const abertura = new Date('2026-11-23T12:05:00Z'); // segunda 09:05, cotação de sexta
  assert.equal(freshness('2026-11-20T20:00:00Z', 'comercial', abertura).stale, false, 'nos primeiros 20 min a fonte ainda não publicou');
  const depois = new Date('2026-11-23T13:00:00Z');
  const f = freshness('2026-11-20T20:00:00Z', 'comercial', depois);
  assert.equal(f.state, 'atrasado'); assert.equal(f.stale, true);
  const sab = freshness('2026-11-27T20:00:00Z', 'comercial', new Date('2026-11-28T15:00:00Z'));
  assert.equal(sab.state, 'fechado'); assert.equal(sab.stale, false); assert.equal(rotuloEstado(sab, marketStatus(new Date('2026-11-28T15:00:00Z'))).texto, 'Último fechamento');
  assert.equal(rotuloEstado(freshness('2026-11-25T14:50:00Z', 'comercial', new Date('2026-11-25T15:00:00Z')), { open: true }).texto, 'Atual');
});

test('atualidade: feriado prolonga a tolerância e a PTAX espera o dia útil certo', () => {
  const seg = new Date('2026-11-23T12:00:00Z'); // segunda 09:00, após o feriado de sexta (20/11): ainda vale a PTAX do último dia útil
  assert.equal(freshness('2026-11-19T16:00:00Z', 'ptax', seg).stale, false, 'PTAX de quinta é a esperada: sexta foi feriado');
  assert.equal(freshness('2026-11-18T16:00:00Z', 'ptax', seg).stale, true);
  const fechada = freshness('2026-11-19T20:00:00Z', 'comercial', new Date('2026-11-23T08:00:00Z')); // 84 h, com 1 feriado na janela
  assert.equal(fechada.stale, false, '72 h + 24 h do feriado');
});

const mk = () => ({
  currencies: [{ code: 'USD', active: true, hasTourism: true, types: [
    { type: 'ptax', available: true, value: 5.5, quoteTs: '2026-11-23T16:00:00Z', prevClose: 5.4 },
    { type: 'comercial', available: true, value: 5.58, ask: 5.59, quoteTs: '2026-11-20T21:00:00Z', prevClose: 5.5, source: 'AwesomeAPI (cotações de mercado agregadas)' },
    { type: 'turismo', available: true, value: 5.95, ask: 5.95, quoteTs: '2026-11-20T21:00:00Z', prevClose: 5.9 },
  ] }],
});
const NOW = Date.parse('2026-11-24T15:00:00Z'); // terça 12:00, mercado aberto
const tsAgo = (min) => String((NOW - min * 60000) / 1000);

test('applyLive: resposta HTTP boa com cotação de 5 h NÃO é "atual" (antes terminava com stale=false)', () => {
  const d = mk();
  const n = applyLive(d, { USDBRL: { bid: '5.60', ask: '5.61', timestamp: tsAgo(300) } }, NOW);
  assert.equal(n, 1);
  const com = d.currencies[0].types[1];
  assert.equal(com.live, true); assert.equal(com.ageMin, 300); assert.equal(com.stale, true); assert.equal(com.estado, 'atrasado');
  assert.match(com.staleNote, /300 min/);
  assert.equal(d.consulta.atualizadas, 1);
});

test('applyLive: compra e venda trocam juntas; venda inválida zera a venda em vez de manter a antiga', () => {
  const d = mk();
  applyLive(d, { USDBRL: { bid: '5.70', ask: '5.71', timestamp: tsAgo(2) }, USDBRLT: { bid: '5.9', ask: '6.20', timestamp: tsAgo(2) } }, NOW);
  const [, com, tur] = d.currencies[0].types;
  assert.equal(com.value, 5.7); assert.equal(com.ask, 5.71); assert.equal(com.stale, false); assert.equal(com.estado, 'atual');
  assert.equal(tur.value, 6.2); assert.equal(tur.ask, 6.2);
  const e = mk();
  applyLive(e, { USDBRL: { bid: '5.70', ask: '0', timestamp: tsAgo(2) } }, NOW);
  assert.equal(e.currencies[0].types[1].value, 5.7); assert.equal(e.currencies[0].types[1].ask, null, 'não mistura venda antiga com compra nova');
});

test('applyLive: rejeita valor não positivo, data inválida ou futura; mesmo horário não atualiza preço', () => {
  const d = mk();
  const n = applyLive(d, {
    USDBRL: { bid: '-1', ask: '5', timestamp: tsAgo(1) },
    USDBRLT: { bid: '5', ask: '6', timestamp: String((NOW + 3600e3) / 1000) },
  }, NOW);
  assert.equal(n, 0); assert.deepEqual(d.consulta.rejeitadas, ['USDBRL', 'USDBRLT']);
  assert.equal(d.currencies[0].types[1].value, 5.58);
  const sem = mk();
  assert.equal(applyLive(sem, { USDBRL: { bid: 'x', ask: '1', timestamp: 'abc' } }, NOW), 0);
  assert.equal(applyLive(sem, { USDBRL: { bid: '9', ask: '9', timestamp: String(Date.parse('2026-11-20T21:00:00Z') / 1000) } }, NOW), 0, 'mesmo horário: não troca o preço');
  assert.deepEqual(sem.consulta.semNovidade, ['USDBRL']); assert.equal(sem.currencies[0].types[1].value, 5.58);
});

test('refreshFreshness: a idade é recalculada mesmo sem preço novo (a tela não "rejuvenesce")', () => {
  const d = mk();
  refreshFreshness(d, Date.parse('2026-11-21T15:00:00Z')); // sábado
  assert.equal(d.currencies[0].types[1].estado, 'fechado'); assert.equal(d.currencies[0].types[1].stale, false);
  refreshFreshness(d, Date.parse('2026-11-26T15:00:00Z'));
  assert.equal(d.currencies[0].types[1].stale, true); assert.ok(d.currencies[0].types[1].ageMin > 5 * 24 * 60);
  assert.equal(d.currencies[0].types[0].estado, 'desatualizado', 'PTAX de 23/11 numa quinta 26/11 depois das 10h30');
});
