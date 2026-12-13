// Comparador manual de propostas de bancos (XP, Rendimento, outro). Lógica pura, testada em test/comparador.test.js.
// Não há integração bancária nem cotação executável: o usuário digita o que cada banco ofereceu, no mesmo momento de referência.
import { simulate, simulateReceipt, calcularTarifas, CalcError, arredondar } from './calc.js';

/**
 * Compara propostas equivalentes (mesma operação, moeda, valor e beneficiário).
 * modo 'pagamento': vence o MENOR desembolso do pagador, entre propostas em que o beneficiário recebe o mesmo valor.
 * modo 'recebimento': vence o MAIOR líquido em reais.
 * Cada proposta: { banco, taxa, iofPct, irPct, grossUp, tarifaBRL, tarifaFx, tarifaQtd, tarifaFxRate, tarifaEmbutida, liquidacao, observacao }.
 * Retorna { linhas, melhorIndice, equivalentes, avisos }. Proposta com dados inválidos fica com `erros` e não concorre.
 */
export function compararPropostas({ modo = 'pagamento', moeda = null, amount, propostas = [] }) {
  const avisos = [];
  const linhas = propostas.map((p, i) => {
    const base = { indice: i, banco: p.banco || `Banco ${i + 1}`, liquidacao: p.liquidacao || '', observacao: p.observacao || '', taxa: p.taxa };
    try {
      const t = calcularTarifas({ feeBRL: p.tarifaBRL, feeFx: p.tarifaFx, feeQty: p.tarifaQtd, feeFxRate: p.tarifaFxRate, rate: p.taxa, moeda, embutida: p.tarifaEmbutida });
      if (t.incompleto) return { ...base, erros: t.avisos.map((m) => ({ campo: 'tarifa', mensagem: m })) };
      if (modo === 'recebimento') {
        const r = simulateReceipt({ amount, rate: p.taxa, iofPct: p.iofPct || 0, fee: t.total });
        return { ...base, resultado: r, valor: r.liquido, liquidoBeneficiarioMoeda: null, impostos: r.iof, tarifas: t.total, avisos: t.avisos };
      }
      const r = simulate({ amount, rate: p.taxa, iofPct: p.iofPct || 0, irPct: p.irPct || 0, grossUp: p.grossUp !== false, fee: t.total });
      return { ...base, resultado: r, valor: r.total, liquidoBeneficiarioMoeda: r.liquidoBeneficiarioMoeda, impostos: arredondar(r.iof + r.ir), tarifas: t.total, avisos: t.avisos };
    } catch (e) {
      if (e instanceof CalcError) return { ...base, erros: e.erros };
      throw e;
    }
  });
  const validas = linhas.filter((l) => !l.erros);
  // Em pagamento, propostas só são comparáveis se o beneficiário recebe o mesmo valor (gross-up x retido do bruto mudam isso).
  let equivalentes = true;
  if (modo === 'pagamento' && validas.length > 1) {
    const ref = validas[0].liquidoBeneficiarioMoeda;
    equivalentes = validas.every((l) => Math.abs(l.liquidoBeneficiarioMoeda - ref) < 0.01);
    if (!equivalentes) avisos.push('As propostas NÃO são equivalentes: o beneficiário recebe valores diferentes (um banco tem o IR por conta do pagador e outro retido do valor bruto). Compare só depois de igualar esse ponto.');
  }
  const comparaveis = equivalentes ? validas : [];
  let melhorIndice = null;
  if (comparaveis.length >= 1) {
    const melhor = comparaveis.reduce((a, b) => ((modo === 'recebimento' ? b.valor > a.valor : b.valor < a.valor) ? b : a));
    melhorIndice = melhor.indice;
    for (const l of validas) {
      l.diferenca = arredondar(modo === 'recebimento' ? l.valor - melhor.valor : l.valor - melhor.valor); // negativo no recebimento = recebe menos
      l.diferencaPct = melhor.valor ? ((l.valor - melhor.valor) / melhor.valor) * 100 : null;
      l.melhor = l.indice === melhor.indice;
    }
  }
  if (validas.length < propostas.length) avisos.push('Alguma proposta tem dados inválidos e ficou fora da comparação.');
  if (propostas.length < 2) avisos.push('Informe pelo menos duas propostas para comparar.');
  return { modo, linhas, melhorIndice, equivalentes, avisos, rotuloValor: modo === 'recebimento' ? 'Líquido recebido (R$)' : 'Desembolso do pagador (R$)' };
}
