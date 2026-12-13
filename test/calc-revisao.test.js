import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, simulateReceipt, trySimulate, trySimulateReceipt, validar, CalcError, arredondar, calcularTarifas, checkConfirmation, cenarios, informado, MODOS } from '../public/calc.js';

test('arredondamento: metade afasta de zero, sem erro de ponto flutuante', () => {
  assert.equal(arredondar(1.005), 1.01); assert.equal(arredondar(2.675), 2.68); assert.equal(arredondar(0.005), 0.01);
  assert.equal(arredondar(-1.005), -1.01); assert.equal(arredondar(1.004), 1); assert.equal(arredondar(10), 10);
  assert.ok(Number.isNaN(arredondar(NaN)));
});

test('núcleo valida entradas: nunca devolve NaN, Infinity nem total negativo', () => {
  const ruins = [
    [{ amount: 0, rate: 5 }, 'amount'], [{ amount: -1, rate: 5 }, 'amount'], [{ amount: NaN, rate: 5 }, 'amount'], [{ amount: '100', rate: 5 }, 'amount'],
    [{ amount: 100, rate: 0 }, 'rate'], [{ amount: 100, rate: Infinity }, 'rate'],
    [{ amount: 100, rate: 5, irPct: 100, grossUp: true }, 'irPct'], [{ amount: 100, rate: 5, irPct: 101, grossUp: true }, 'irPct'], [{ amount: 100, rate: 5, irPct: 101, grossUp: false }, 'irPct'],
    [{ amount: 100, rate: 5, irPct: -1 }, 'irPct'], [{ amount: 100, rate: 5, iofPct: -0.1 }, 'iofPct'], [{ amount: 100, rate: 5, iofPct: 101 }, 'iofPct'], [{ amount: 100, rate: 5, fee: -1 }, 'fee'],
  ];
  for (const [p, campo] of ruins) {
    assert.throws(() => simulate(p), (e) => e instanceof CalcError && e.erros.some((x) => x.campo === campo && x.codigo && x.mensagem), JSON.stringify(p));
    const t = trySimulate(p); assert.equal(t.ok, false); assert.ok(t.erros.length >= 1);
  }
  assert.equal(validar({ amount: 100, rate: 5, irPct: 99.9, grossUp: true }).length, 0, '99,9% é válido; só 100% é impossível');
  assert.equal(trySimulate({ amount: 100, rate: 5 }).ok, true);
  assert.throws(() => simulateReceipt({ amount: 0, rate: 5 }), CalcError);
  assert.throws(() => simulateReceipt({ amount: 10, rate: 5, fee: -3 }), CalcError);
  assert.equal(trySimulateReceipt({ amount: 10, rate: -1 }).ok, false);
});

test('sem gross-up: bruto contratado, líquido do beneficiário, retido e desembolso do pagador, sem contar o imposto duas vezes', () => {
  const r = simulate({ amount: 2000, rate: 5, iofPct: 3.5, irPct: 25, grossUp: false, fee: 100 });
  assert.equal(r.reais, 10000); assert.equal(r.ir, 2500); assert.equal(r.iof, 350);
  assert.equal(r.liquidoBeneficiarioReais, 7500); assert.equal(r.liquidoBeneficiarioMoeda, 1500);
  assert.equal(r.total, 10450, 'reais + IOF + tarifa: o IR sai do bruto');
  assert.equal(r.desembolsoPagador, r.total);
  const g = simulate({ amount: 2000, rate: 5, iofPct: 3.5, irPct: 25, grossUp: true, fee: 100 });
  assert.equal(g.irBase, 13333.33); assert.equal(g.ir, 3333.33); assert.equal(g.total, 13783.33); assert.equal(g.irSuportadoPor, 'pagador');
  assert.equal(g.liquidoBeneficiarioMoeda, 2000);
});

test('campos vazios não são zero: informado() só aceita número', () => {
  for (const v of [null, undefined, '', NaN, 'abc']) assert.equal(informado(v), false, String(v));
  for (const v of [0, '0', 1.5, '2.5']) assert.equal(informado(v), true, String(v));
});

test('tarifas: reais, moeda estrangeira × quantidade, taxa da tarifa, embutida e dados faltando', () => {
  assert.equal(calcularTarifas({ feeBRL: 150.9 }).total, 150.9);
  const t = calcularTarifas({ feeBRL: 150.9, feeFx: 30, feeQty: 2, rate: 5.07, moeda: 'USD' });
  assert.equal(t.total, 455.1, '150,90 + 30 × 2 × 5,07 = 150,90 + 304,20'); assert.equal(t.partes.length, 2);
  assert.equal(calcularTarifas({ feeFx: 30, rate: 5, feeFxRate: 5.4 }).total, 162, 'taxa própria da tarifa');
  const outra = calcularTarifas({ feeFx: 30, feeMoeda: 'EUR', moeda: 'USD', rate: 5 });
  assert.equal(outra.incompleto, true); assert.match(outra.avisos[0], /taxa de conversão/);
  const emb = calcularTarifas({ feeBRL: 100, embutida: true }); assert.equal(emb.total, 0); assert.equal(emb.bruto, 100); assert.match(emb.avisos[0], /não foi somada/);
  assert.equal(calcularTarifas({}).total, 0);
  assert.throws(() => calcularTarifas({ feeBRL: -1 }), CalcError);
  assert.throws(() => calcularTarifas({ feeFx: 30, feeQty: 1.5, rate: 5 }), CalcError);
});

const RENDIMENTO = { amount: 3415, rate: 5.07, iofPct: 3.5, irPct: 15, grossUp: true };

test('conferência com tarifa: o caso do Rendimento fecha em R$ 21.126,36 (e não em 20.975,46)', () => {
  assert.equal(simulate({ ...RENDIMENTO, fee: 150.9 }).total, 21126.36);
  const c = checkConfirmation({ ...RENDIMENTO, reais: 17314.05, iof: 605.99, ir: 3055.42, tarifaBRL: 150.9, totalBanco: 21126.36, vetBanco: 5.2916 });
  assert.equal(c.esperado.total, 21126.36); assert.equal(c.status, 'ok');
  const tot = c.componentes.find((x) => x.id === 'total'); assert.equal(tot.status, 'ok'); assert.equal(tot.diferenca, 0);
  assert.ok(c.achados.some((a) => /VET informado pelo banco \(5\.2916\) corresponde ao custo por unidade SEM o IRRF/.test(a.texto)));
  const sem = checkConfirmation({ ...RENDIMENTO, reais: 17314.05, iof: 605.99, ir: 3055.42, totalBanco: 21126.36 });
  assert.equal(sem.status, 'incompleto', 'sem tarifa informada não dá para confirmar o total');
  assert.equal(sem.tarifaImplicita, 150.9); assert.ok(sem.achados.some((a) => /Tarifa não informada/.test(a.texto)));
});

test('conferência: divergência por componente, tarifa em moeda estrangeira e total errado', () => {
  const base = { ...RENDIMENTO, reais: 17314.05, iof: 605.99, ir: 3055.42 };
  const fx = checkConfirmation({ ...base, tarifaFx: 30, tarifaQtd: 1, totalBanco: 21126.36 });
  assert.equal(fx.tarifa.total, 152.1, '30 × 5,07'); assert.equal(fx.componentes.find((x) => x.id === 'total').status, 'divergente');
  assert.equal(fx.status, 'divergente');
  const ok = checkConfirmation({ ...base, tarifaFx: 30, tarifaQtd: 1, tarifaFxRate: 5.03, totalBanco: 21126.36 });
  assert.equal(ok.status, 'ok', '30 × 5,03 = 150,90');
  const errado = checkConfirmation({ ...base, tarifaBRL: 150.9, totalBanco: 21000 });
  assert.equal(errado.status, 'divergente'); assert.equal(errado.componentes.find((x) => x.id === 'total').diferenca, -126.36);
  const vetRuim = checkConfirmation({ ...base, tarifaBRL: 150.9, totalBanco: 21126.36, vetBanco: 5.5 });
  assert.equal(vetRuim.componentes.find((x) => x.id === 'vet').status, 'divergente');
  const comIr = checkConfirmation({ ...base, tarifaBRL: 150.9, totalBanco: 21126.36, vetBanco: 6.1863 });
  assert.match(comIr.achados.find((a) => /VET informado/.test(a.texto)).texto, /COM o IRRF/);
});

test('conferência: vazio não é zero; zero explícito é; imposto cobrado com alíquota esperada zero é erro', () => {
  const vazio = checkConfirmation({ amount: 1500, rate: 5.7, iofPct: 3.5, irPct: 8, grossUp: true });
  assert.equal(vazio.status, 'incompleto');
  assert.ok(vazio.achados.some((a) => a.nivel === 'aviso' && /IR não informado/.test(a.texto)));
  assert.equal(vazio.achados.some((a) => a.nivel === 'erro'), false, 'não acusa falta de imposto só porque o campo está vazio');
  const zero = checkConfirmation({ amount: 1500, rate: 5.7, iof: 299.25, ir: 0, iofPct: 3.5, irPct: 8, grossUp: true });
  assert.ok(zero.achados.some((a) => a.nivel === 'erro' && /IR NÃO foi cobrado/.test(a.texto)));
  const indevido = checkConfirmation({ amount: 1000, rate: 5, iof: 175, ir: 500, iofPct: 3.5, irPct: 0 });
  assert.ok(indevido.achados.some((a) => a.nivel === 'erro' && /IR cobrado .*alíquota esperada é 0%/.test(a.texto)));
  assert.equal(indevido.status, 'divergente');
  const iofIndevido = checkConfirmation({ amount: 1000, rate: 5, iof: 50, ir: 0, iofPct: 0, irPct: 0 });
  assert.ok(iofIndevido.achados.some((a) => a.nivel === 'erro' && /IOF cobrado .*alíquota esperada é 0%/.test(a.texto)));
  assert.throws(() => checkConfirmation({ amount: 0, rate: 5 }), CalcError);
});

test('conferência: tarifa embutida na taxa não é somada de novo', () => {
  const c = checkConfirmation({ ...RENDIMENTO, reais: 17314.05, iof: 605.99, ir: 3055.42, tarifaBRL: 150.9, tarifaEmbutida: true, totalBanco: 20975.46 });
  assert.equal(c.esperado.total, 20975.46); assert.equal(c.status, 'ok'); assert.ok(c.achados.some((a) => /não foi somada/.test(a.texto)));
});

test('cenários: ±1%, ±2% e ±5% sobre a taxa recalculam IOF e IR; recebimento usa o líquido', () => {
  const c = cenarios({ amount: 1000, rate: 5, iofPct: 3.5, irPct: 15, grossUp: true, fee: 50 });
  assert.deepEqual(c.linhas.map((l) => l.variacaoPct), [-5, -2, -1, 1, 2, 5]);
  assert.equal(c.valorBase, simulate({ amount: 1000, rate: 5, iofPct: 3.5, irPct: 15, fee: 50 }).total);
  const mais1 = c.linhas.find((l) => l.variacaoPct === 1);
  assert.equal(mais1.valor, simulate({ amount: 1000, rate: 5.05, iofPct: 3.5, irPct: 15, fee: 50 }).total);
  assert.ok(mais1.diferenca > 0 && c.linhas.find((l) => l.variacaoPct === -1).diferenca < 0);
  const r = cenarios({ modo: 'recebimento', amount: 10000, rate: 5.8, fee: 80, variacoes: [-1, 1] });
  assert.equal(r.valorBase, 57920); assert.equal(r.linhas[1].valor, simulateReceipt({ amount: 10000, rate: 5.858, fee: 80 }).liquido);
  assert.throws(() => cenarios({ amount: 0, rate: 5 }), CalcError);
});

test('modos têm estados separados: recebimento não herda o IOF do envio', () => {
  assert.equal(MODOS.pagamento.iofPct, 3.5); assert.equal(MODOS.recebimento.iofPct, 0); assert.equal(MODOS.recebimento.grossUp, false);
  assert.notEqual(MODOS.pagamento, MODOS.recebimento);
});
