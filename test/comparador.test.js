import test from 'node:test';
import assert from 'node:assert/strict';
import { compararPropostas } from '../public/comparador.js';

const P = (banco, taxa, extra = {}) => ({ banco, taxa, iofPct: 3.5, irPct: 15, grossUp: true, ...extra });

test('envio: vence o menor desembolso entre propostas equivalentes e mostra diferença absoluta e percentual', () => {
  const c = compararPropostas({ modo: 'pagamento', moeda: 'USD', amount: 3415, propostas: [P('XP', 5.1, { tarifaBRL: 100 }), P('Rendimento', 5.07, { tarifaBRL: 150.9 }), P('Outro', 5.2)] });
  assert.equal(c.equivalentes, true);
  const rend = c.linhas.find((l) => l.banco === 'Rendimento'), xp = c.linhas.find((l) => l.banco === 'XP');
  assert.equal(rend.valor, 21126.36); assert.equal(rend.melhor, true); assert.equal(c.melhorIndice, 1);
  assert.ok(xp.diferenca > 0 && xp.diferencaPct > 0 && c.linhas[2].diferenca > xp.diferenca);
  assert.equal(c.linhas[2].melhor, false); assert.equal(c.rotuloValor, 'Desembolso do pagador (R$)');
  assert.equal(rend.liquidoBeneficiarioMoeda, 3415);
});

test('envio: gross-up e IR retido do bruto NÃO são equivalentes; não declara vencedor', () => {
  const c = compararPropostas({ modo: 'pagamento', moeda: 'USD', amount: 1000, propostas: [P('A', 5), P('B', 5, { grossUp: false })] });
  assert.equal(c.equivalentes, false); assert.equal(c.melhorIndice, null); assert.ok(c.avisos.some((a) => /NÃO são equivalentes/.test(a)));
});

test('recebimento: vence o maior líquido; IOF de exportação zero', () => {
  const c = compararPropostas({ modo: 'recebimento', moeda: 'USD', amount: 10000, propostas: [{ banco: 'A', taxa: 5.8, tarifaBRL: 80 }, { banco: 'B', taxa: 5.82, tarifaBRL: 150 }] });
  assert.equal(c.linhas[0].valor, 57920); assert.equal(c.linhas[1].valor, 58050);
  assert.equal(c.melhorIndice, 1); assert.equal(c.linhas[0].diferenca, -130); assert.ok(c.linhas[0].diferencaPct < 0);
  assert.equal(c.rotuloValor, 'Líquido recebido (R$)');
});

test('proposta inválida fica fora com o motivo; tarifa em outra moeda sem taxa de conversão é inválida; menos de duas avisa', () => {
  const c = compararPropostas({ modo: 'pagamento', moeda: 'USD', amount: 100, propostas: [P('A', 5), P('B', 0), P('C', 5, { tarifaFx: 30, tarifaMoeda: 'EUR' })] });
  assert.equal(c.linhas[1].erros[0].campo, 'rate'); assert.ok(c.linhas[1].valor === undefined);
  assert.equal(c.melhorIndice, 0); assert.ok(c.avisos.some((a) => /dados inválidos/.test(a)));
  const so = compararPropostas({ modo: 'pagamento', moeda: 'USD', amount: 100, propostas: [P('A', 5)] });
  assert.ok(so.avisos.some((a) => /pelo menos duas/.test(a)));
  const vazio = compararPropostas({ amount: 100, propostas: [] });
  assert.equal(vazio.melhorIndice, null);
});

test('tarifa em moeda estrangeira e embutida entram do jeito certo', () => {
  const c = compararPropostas({ modo: 'pagamento', moeda: 'USD', amount: 3415, propostas: [P('A', 5.07, { tarifaFx: 30, tarifaFxRate: 5.03 }), P('B', 5.07, { tarifaBRL: 150.9, tarifaEmbutida: true })] });
  assert.equal(c.linhas[0].tarifas, 150.9); assert.equal(c.linhas[0].valor, 21126.36);
  assert.equal(c.linhas[1].tarifas, 0, 'embutida não soma'); assert.equal(c.linhas[1].valor, 20975.46); assert.equal(c.melhorIndice, 1);
});
