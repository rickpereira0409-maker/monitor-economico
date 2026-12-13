// Calendário de dias sem publicação das fontes de câmbio (BCB/PTAX e mercado interbancário).
// Lógica pura, usada pelo painel e pelo coletor. NÃO é o calendário oficial: são os feriados nacionais usuais e os dias
// de expediente bancário reduzido (Carnaval, Sexta-feira Santa, Corpus Christi). O calendário bancário oficial (BCB/Febraban)
// pode divergir em feriados estaduais, municipais e decisões pontuais: confira lá antes de depender de uma data.

/** Domingo de Páscoa (calendário gregoriano, algoritmo anônimo de Meeus/Jones/Butcher). Retorna 'YYYY-MM-DD'. */
export function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

const soma = (data, n) => { const d = new Date(`${data}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Feriados nacionais e dias sem expediente bancário do ano: [{ data, nome, tipo }] ordenados. tipo: 'feriado' | 'ponto_facultativo'. */
export function feriadosNacionais(ano) {
  const p = pascoa(ano), f = (mm, dd) => `${ano}-${mm}-${dd}`;
  const lista = [
    [f('01', '01'), 'Confraternização Universal', 'feriado'],
    [soma(p, -48), 'Carnaval (segunda-feira)', 'ponto_facultativo'],
    [soma(p, -47), 'Carnaval (terça-feira)', 'ponto_facultativo'],
    [soma(p, -2), 'Sexta-feira Santa', 'feriado'],
    [f('04', '21'), 'Tiradentes', 'feriado'],
    [f('05', '01'), 'Dia do Trabalho', 'feriado'],
    [soma(p, 60), 'Corpus Christi', 'ponto_facultativo'],
    [f('09', '07'), 'Independência do Brasil', 'feriado'],
    [f('10', '12'), 'Nossa Senhora Aparecida', 'feriado'],
    [f('11', '02'), 'Finados', 'feriado'],
    [f('11', '15'), 'Proclamação da República', 'feriado'],
    [f('11', '20'), 'Consciência Negra', 'feriado'],
    [f('12', '25'), 'Natal', 'feriado'],
  ];
  return lista.map(([data, nome, tipo]) => ({ data, nome, tipo })).sort((a, b) => (a.data < b.data ? -1 : 1));
}

const cache = new Map();
const doAno = (ano) => { if (!cache.has(ano)) cache.set(ano, new Map(feriadosNacionais(ano).map((x) => [x.data, x]))); return cache.get(ano); };

/** Feriado/dia sem expediente nessa data, ou null. */
export const feriadoEm = (data) => doAno(+data.slice(0, 4)).get(data) || null;
const diaSemana = (data) => new Date(`${data}T12:00:00Z`).getUTCDay();
/** Dia útil para câmbio: segunda a sexta e fora da lista de feriados acima. */
export const ehDiaUtil = (data) => { const w = diaSemana(data); return w >= 1 && w <= 5 && !feriadoEm(data); };
/** Último dia útil em ou antes da data. */
export function diaUtilAteh(data) { let d = data; for (let i = 0; i < 15; i++) { if (ehDiaUtil(d)) return d; d = soma(d, -1); } return d; }
/** Por que a data não é dia útil: 'Fim de semana', nome do feriado, ou null se é dia útil. */
export function motivoNaoUtil(data) {
  const w = diaSemana(data);
  if (w === 0 || w === 6) return 'Fim de semana';
  const f = feriadoEm(data);
  return f ? f.nome : null;
}
/** Quantos dias de semana feriados existem entre duas datas (inclusive). Usado para ampliar a tolerância após feriados. */
export function feriadosUteisEntre(de, ate) {
  let n = 0;
  for (let d = de; d <= ate; d = soma(d, 1)) { const w = diaSemana(d); if (w >= 1 && w <= 5 && feriadoEm(d)) n++; }
  return n;
}
