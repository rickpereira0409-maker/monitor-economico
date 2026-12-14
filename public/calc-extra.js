// Cálculos complementares ao núcleo (calc.js), sem alterá-lo: o valor líquido a receber no destino vira o valor contratado.
import { simulate, CalcError } from './calc.js';

/** Custos que o app não conhece: nunca prometa o líquido como garantido. */
export const CUSTOS_DESCONHECIDOS = [
  'Tarifas do banco do destinatário',
  'Tarifas de bancos intermediários (correspondentes)',
  'Possível conversão de moeda no destino',
];

/**
 * Quanto enviar para o destinatário receber `liquidoAlvo` (na moeda estrangeira).
 *  - IR por conta do pagador (gross-up): o destinatário recebe o valor contratado inteiro, então contratado = alvo.
 *  - IR retido do bruto: contratado = alvo ÷ (1 − alíquota).
 * O contratado é arredondado PARA CIMA ao centavo para que o líquido não fique abaixo do alvo por arredondamento.
 * Retorna { amount, resultado, liquidoCalculado, desconhecidos, garantido: false }.
 */
export function calcularPeloLiquido({ liquidoAlvo, rate, iofPct = 0, irPct = 0, grossUp = true, fee = 0, pendencias = [] }) {
  if (!Number.isFinite(liquidoAlvo) || liquidoAlvo <= 0) throw new CalcError([{ campo: 'liquidoAlvo', codigo: 'valor_invalido', mensagem: 'Informe quanto o destinatário precisa receber (maior que zero).' }]);
  if (!grossUp && Number.isFinite(irPct) && irPct >= 100) throw new CalcError([{ campo: 'irPct', codigo: 'ir_invalido', mensagem: 'O IR retido não pode chegar a 100%.' }]);
  const t = (irPct || 0) / 100;
  const bruto = grossUp ? liquidoAlvo : liquidoAlvo / (1 - t);
  const amount = Math.ceil(bruto * 100 - 1e-9) / 100;
  const resultado = simulate({ amount, rate, iofPct, irPct, grossUp, fee });
  const desconhecidos = [...CUSTOS_DESCONHECIDOS, ...pendencias];
  if (!(fee > 0)) desconhecidos.push('Tarifa do seu banco não informada');
  return { amount, resultado, liquidoCalculado: resultado.liquidoBeneficiarioMoeda, desconhecidos, garantido: false };
}
