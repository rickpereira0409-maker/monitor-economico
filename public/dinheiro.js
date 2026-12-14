// Leitura e formatação de números no padrão brasileiro. Lógica pura, testada em test/dinheiro.test.js.
// Campo vazio é null (não é zero). Texto que não é número é NaN, para a tela mostrar o erro junto ao campo.

/**
 * Lê "1.234,56", "1234,56", "R$ 1.234,56", "5.07" ou "5,07".
 * `milhar: true` (valores em dinheiro): um ponto seguido de exatamente 3 dígitos ("1.234") é separador de milhar.
 * `milhar: false` (taxas e percentuais): o ponto único é sempre decimal ("5.070" = 5,07).
 */
export function parseBR(texto, { milhar = true } = {}) {
  if (texto === null || texto === undefined) return null;
  if (typeof texto === 'number') return Number.isFinite(texto) ? texto : NaN;
  let s = String(texto).replace(/[\s ]|R\$|US\$|€|£/g, '');
  if (s === '') return null;
  const neg = s.startsWith('-');
  if (neg || s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || /^[.,]/.test(s) || /[.,]$/.test(s)) return NaN;
  let n;
  const virgulas = (s.match(/,/g) || []).length;
  if (virgulas > 1) return NaN;
  if (virgulas === 1) {
    const [int, dec] = s.split(',');
    if (int.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(int)) return NaN;
    if (!/^\d+$/.test(dec)) return NaN;
    n = Number(`${int.replace(/\./g, '')}.${dec}`);
  } else {
    const pontos = (s.match(/\./g) || []).length;
    if (pontos === 0) n = Number(s);
    else if (pontos > 1) { if (!/^\d{1,3}(\.\d{3})+$/.test(s)) return NaN; n = Number(s.replace(/\./g, '')); }
    else n = milhar && /^\d{1,3}\.\d{3}$/.test(s) ? Number(s.replace('.', '')) : Number(s);
  }
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

/** Formata no padrão brasileiro com `casas` decimais fixas (sem símbolo de moeda). */
export const formatBR = (n, casas = 2) => (n === null || n === undefined || !Number.isFinite(+n) ? '' : (+n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));

/** Versão para o campo digitável: não força casas decimais (mantém o que o usuário escreveu, só troca para vírgula). */
export const formatCampo = (n) => (n === null || n === undefined || !Number.isFinite(+n) ? '' : String(+n).replace('.', ','));
