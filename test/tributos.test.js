import test from 'node:test';
import assert from 'node:assert/strict';
import { sugerirIR, sugerirIOF, calcOutros, NATUREZAS, NATUREZAS_RECEBIMENTO, PAISES_LISTA, STATUS, FONTES, OUTROS } from '../public/tributos.js';

test('Paraguai: serviço técnico 15% observado (Rendimento); outro serviço 25% pela IN 1.455', () => {
  const t = sugerirIR('Paraguai', 'tecnico');
  assert.equal(t.ir, 15); assert.equal(t.status, 'observado');
  assert.deepEqual(t.fontes, ['in1455'], 'mesmo com nota observada, cita a norma');
  const s = sugerirIR('Paraguai', 'servico');
  assert.equal(s.ir, 25); assert.equal(s.status, 'texto');
});

test('Panamá: país de tributação favorecida paga 25% em serviço; viagem 8% (observado na XP)', () => {
  assert.equal(sugerirIR('Panamá', 'tecnico').ir, 25);
  assert.equal(sugerirIR('Panamá', 'servico').ir, 25);
  assert.equal(sugerirIR('Panamá', 'royalties').ir, 25);
  // CONTRATO REVISADO (dez/2026): viagem só recebe alíquota reduzida com os requisitos confirmados e na vigência da lei.
  const v = sugerirIR('Panamá', 'viagem', '2026-11-18', { elegivel: true });
  assert.equal(v.ir, 8); assert.equal(v.status, 'observado'); assert.equal(v.evidencias.observado[0].banco, 'XP');
  const sem = sugerirIR('Panamá', 'viagem', '2026-11-18');
  assert.equal(sem.ir, null); assert.equal(sem.pendente, true); assert.equal(sem.irCondicional, 8);
  assert.equal(sugerirIR('Panamá', 'tecnico').favorecida, true);
});

test('Argentina e Chile: tratado dá faixa (irMin) e serviço não técnico fica "a confirmar"', () => {
  const at = sugerirIR('Argentina', 'tecnico');
  assert.equal(at.ir, 15); assert.equal(at.irMin, 10); assert.equal(at.status, 'texto');
  const as = sugerirIR('Argentina', 'servico');
  assert.equal(as.ir, 25); assert.equal(as.irMin, 0); assert.equal(as.status, 'confirmar');
  const ct = sugerirIR('Chile', 'tecnico');
  assert.equal(ct.ir, 15); assert.equal(ct.irMin, 10); assert.equal(ct.status, 'texto', 'item 5 do protocolo de 2001 lido literalmente');
  assert.equal(sugerirIR('Chile', 'royalties').status, 'texto');
});

test('Colômbia e Outro país usam a regra interna, marcados como a confirmar', () => {
  const c = sugerirIR('Colômbia', 'tecnico');
  assert.equal(c.ir, 15); assert.equal(c.status, 'confirmar'); assert.equal(c.irMin, null);
  assert.equal(sugerirIR('Colômbia', 'servico').ir, 25);
  const o = sugerirIR('Outro país', 'tecnico');
  assert.equal(o.ir, 15); assert.equal(o.status, 'confirmar');
});

test('Peru: tratado em vigor equipara serviços técnicos e consultorias a royalties, teto de 15%', () => {
  const t = sugerirIR('Peru', 'tecnico');
  assert.equal(t.ir, 15); assert.equal(t.status, 'texto'); assert.deepEqual(t.fontes, ['peru', 'adi5']);
  assert.equal(sugerirIR('Peru', 'royalties').ir, 15);
  const s = sugerirIR('Peru', 'servico');
  assert.equal(s.ir, 15); assert.equal(s.irMin, 0); assert.equal(s.status, 'confirmar');
  assert.ok(PAISES_LISTA.includes('Peru'));
});

test('Panamá: sem tratado; a nota explica o engano de uma fonte secundária', () => {
  assert.match(sugerirIR('Panamá', 'tecnico').tratado, /Emirados/);
});

test('Bolívia segue a regra geral; mercadoria 0% a confirmar; viagem 8% pela Lei 14.537', () => {
  assert.equal(sugerirIR('Bolívia', 'tecnico').ir, 15);
  assert.equal(sugerirIR('Bolívia', 'servico').ir, 25);
  const m = sugerirIR('Bolívia', 'mercadoria');
  assert.equal(m.ir, 0); assert.equal(m.status, 'confirmar');
  const v = sugerirIR('Bolívia', 'viagem', '2026-06-01', { elegivel: true });
  assert.equal(v.ir, 8); assert.deepEqual(v.fontes, ['lei14537']);
  assert.equal(sugerirIR('Bolívia', 'viagem', '2027-06-01', { elegivel: true }).ir, 9);
  assert.equal(sugerirIR('Bolívia', 'viagem', '2025-06-01', { elegivel: true }).ir, 7);
  const fora = sugerirIR('Bolívia', 'viagem', '2028-01-10', { elegivel: true });
  assert.equal(fora.ir, null); assert.equal(fora.semRegra, true); assert.match(fora.motivo, /a 31\/12\/2027/);
});

test('entradas inválidas retornam null; toda combinação válida tem status e fontes conhecidas', () => {
  assert.equal(sugerirIR('Marte', 'tecnico'), null);
  assert.equal(sugerirIR('Paraguai', 'xyz'), null);
  for (const p of PAISES_LISTA) for (const n of Object.keys(NATUREZAS)) {
    const s = sugerirIR(p, n);
    assert.ok(s, `${p}/${n}`);
    assert.ok(STATUS[s.status], `${p}/${n} status`);
    if (s.ir === null) assert.ok(s.pendente || s.semRegra, `${p}/${n} sem alíquota precisa explicar o motivo`);
    else assert.ok(Number.isFinite(s.ir) && s.ir >= 0 && s.ir <= 25, `${p}/${n} ir`);
    for (const f of s.fontes) assert.ok(FONTES[f], `fonte ${f}`);
  }
});

test('calcOutros: serviço técnico do Paraguai (R$ 17.314,05) tem CIDE, PIS e Cofins', () => {
  const o = calcOutros({ reais: 17314.05, natureza: 'tecnico', iss: 0 });
  const v = Object.fromEntries(o.itens.map((i) => [i.id, i.valor]));
  assert.equal(v.cide, 1731.41); assert.equal(v.pis, 285.68); assert.equal(v.cofins, 1315.87);
  assert.equal(o.total, 3332.96);
  assert.equal(o.creditavel, 1601.55, 'PIS + Cofins, possível crédito no Lucro Real');
  assert.equal(o.itens.some((i) => i.id === 'iss'), false, 'ISS só entra se a alíquota for informada');
});

test('calcOutros: outro serviço não paga CIDE; ISS entra quando informado; viagem e mercadoria não têm esses tributos', () => {
  const s = calcOutros({ reais: 10000, natureza: 'servico', iss: 3 });
  assert.deepEqual(s.itens.map((i) => i.id), ['pis', 'cofins', 'iss']);
  assert.equal(s.itens.find((i) => i.id === 'iss').valor, 300);
  assert.equal(calcOutros({ reais: 1000, natureza: 'viagem' }).total, 0);
  assert.equal(calcOutros({ reais: 1000, natureza: 'mercadoria' }).itens.length, 0);
  const r = calcOutros({ reais: 10000, natureza: 'royalties' });
  assert.deepEqual(r.itens.map((i) => i.id), ['cide', 'pis', 'cofins']);
  assert.equal(calcOutros({ reais: 1, natureza: 'xyz' }), null);
});

test('ISS não entra por padrão (não se aplica ao caso); se informado, vale só para serviço', () => {
  const o = calcOutros({ reais: 17314.05, natureza: 'tecnico' });
  assert.equal(o.itens.some((i) => i.id === 'iss'), false);
  assert.equal(o.total, 3332.96);
  const c = calcOutros({ reais: 17314.05, natureza: 'tecnico', iss: 3 });
  assert.equal(c.itens.find((i) => i.id === 'iss').valor, 519.42);
  assert.equal(c.total, 3852.38);
  assert.equal(calcOutros({ reais: 1000, natureza: 'royalties', iss: 3 }).itens.some((i) => i.id === 'iss'), false);
});

test('alíquotas padrão dos outros tributos', () => {
  assert.equal(OUTROS.cide.pct, 10); assert.equal(OUTROS.pis.pct, 1.65); assert.equal(OUTROS.cofins.pct, 7.6); assert.equal(OUTROS.iss.pct, 0);
});

test('regras carregam data, vigência, dispositivo, condições e a separação entre observado, texto e validação', () => {
  const t = sugerirIR('Argentina', 'tecnico', '2026-06-01');
  assert.equal(t.vigencia.inicio, '2019-01-01'); assert.match(t.dispositivo, /art\. XII/); assert.equal(t.classificacao, 'texto_oficial');
  assert.equal(t.validada, false); assert.equal(t.revisadoEm, '2026-11-26'); assert.ok(t.condicoes.some((c) => /transferência de tecnologia/.test(c)));
  const antes = sugerirIR('Argentina', 'tecnico', '2018-06-01');
  assert.equal(antes.ir, null); assert.equal(antes.semRegra, true); assert.match(antes.motivo, /2019-01-01/);
  const p = sugerirIR('Paraguai', 'tecnico', '2026-05-19');
  assert.equal(p.classificacao, 'exemplo_bancario'); assert.equal(p.evidencias.observado[0].banco, 'Banco Rendimento'); assert.equal(p.ir, 15);
  assert.equal(sugerirIR('Colômbia', 'tecnico', '2026-06-01').classificacao, 'a_confirmar');
});

test('Chile: a faixa de 10% só existe a partir de 1/1/2026 (data de efeito do protocolo de 2022)', () => {
  assert.equal(sugerirIR('Chile', 'tecnico', '2025-12-31').irMin, null);
  assert.equal(sugerirIR('Chile', 'tecnico', '2026-01-01').irMin, 10);
  assert.equal(sugerirIR('Chile', 'royalties', '2025-06-01').irMin, null);
});

test('viagem (Lei 14.537): pede requisitos, respeita o limite mensal e a transição de ano', () => {
  const sem = sugerirIR('Panamá', 'viagem', '2026-12-31');
  assert.equal(sem.pendente, true); assert.equal(sem.ir, null); assert.equal(sem.irCondicional, 8); assert.ok(sem.condicoes.some((c) => /GASTOS PESSOAIS/.test(c)));
  assert.equal(sugerirIR('Panamá', 'viagem', '2026-12-31', { elegivel: true }).ir, 8);
  assert.equal(sugerirIR('Panamá', 'viagem', '2027-01-01', { elegivel: true }).ir, 9, 'virada de ano');
  const limite = sugerirIR('Panamá', 'viagem', '2026-11-18', { elegivel: true, valorMensalBRL: 25000 });
  assert.equal(limite.pendente, true); assert.equal(limite.ir, null); assert.match(limite.motivo, /limite de R\$ 20 mil/);
  assert.equal(sugerirIR('Panamá', 'viagem', '2026-11-18', { elegivel: true, valorMensalBRL: 20000 }).ir, 8);
  assert.equal(sugerirIR('Panamá', 'viagem', '2022-12-31', { elegivel: true }).semRegra, true);
});

test('IOF por operação e data: 3,5% não é generalizado e cada resultado traz inciso, ato e vigência', () => {
  const s = sugerirIOF({ modo: 'pagamento', natureza: 'tecnico', data: '2026-05-19' });
  assert.equal(s.pct, 3.5); assert.equal(s.status, 'observado'); assert.match(s.inciso, /XXIV/); assert.match(s.ato, /12\.499\/2025/); assert.equal(s.vigencia.inicio, '2025-06-11');
  assert.ok(s.condicoes.some((c) => /176\/2025/.test(c)), 'cita o "vide" do DL 176/2025 e da ADC 96/2025');
  assert.equal(sugerirIOF({ modo: 'pagamento', natureza: 'mercadoria', data: '2026-05-19' }).status, 'confirmar');
  const antes = sugerirIOF({ modo: 'pagamento', natureza: 'tecnico', data: '2025-01-10' });
  assert.equal(antes.pct, null); assert.equal(antes.semRegra, true); assert.match(antes.motivo, /Informe o IOF da confirmação/);
  assert.equal(sugerirIOF({ modo: 'pagamento', data: '2026-05-19' }).pct, null, 'sem natureza não sugere');
  const exp = sugerirIOF({ modo: 'recebimento', natureza: 'exportacao', data: '2026-05-19' });
  assert.equal(exp.pct, 0); assert.match(exp.inciso, /15-B, I/); assert.equal(exp.status, 'texto');
  const outro = sugerirIOF({ modo: 'recebimento', natureza: 'outro', data: '2026-05-19' });
  assert.equal(outro.pct, 0.38); assert.equal(outro.status, 'confirmar'); assert.match(outro.inciso, /XXV/);
  assert.equal(sugerirIOF({ modo: 'recebimento', natureza: 'outro', data: '2025-01-01' }).semRegra, true);
  assert.equal(s.validada, false); assert.ok(Object.keys(NATUREZAS_RECEBIMENTO).includes('exportacao'));
});
