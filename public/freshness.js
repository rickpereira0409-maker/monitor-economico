// Situação do mercado e atualidade das cotações. Lógica pura, usada pelo painel (navegador) e pelo coletor/servidor.
// Distingue: horário da cotação (quoteTs), horário da consulta e última coleta bem-sucedida. Uma resposta HTTP bem-sucedida
// NÃO torna a cotação recente: a idade sempre vem do horário da cotação.
import { ehDiaUtil, diaUtilAteh, motivoNaoUtil, feriadosUteisEntre } from './calendario.js';

const TZ = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function partesSP(d) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute, weekday: WD.indexOf(p.weekday) };
}
const somaDias = (data, n) => { const d = new Date(`${data}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Mercado cambial interbancário brasileiro: 9h–17h em dia útil (fim de semana e feriados nacionais usuais ficam fechados). */
export function marketStatus(now = new Date()) {
  const p = partesSP(now), mins = p.hour * 60 + p.minute;
  const util = ehDiaUtil(p.date), open = util && mins >= 9 * 60 && mins < 17 * 60;
  let reason = 'Mercado interbancário brasileiro aberto (9h às 17h, dias úteis).';
  if (!open) {
    const motivo = motivoNaoUtil(p.date);
    reason = !util ? (motivo === 'Fim de semana' ? 'Fim de semana: mercado interbancário fechado.' : `${motivo}: sem expediente bancário (feriado nacional usual; confira o calendário oficial do BCB).`) : 'Fora do horário do mercado interbancário (9h às 17h).';
  }
  return { open, label: open ? 'Mercado aberto' : 'Mercado fechado', reason, diaUtil: util };
}

/**
 * Atualidade de uma cotação pelo HORÁRIO DA COTAÇÃO.
 *  - ptax: atual se for do último dia útil esperado (o 1º boletim sai ~10h; antes das 10h30 vale o dia útil anterior).
 *  - demais, mercado aberto: atrasada se tiver mais de 20 min e o mercado já estiver aberto há mais de 20 min.
 *  - demais, mercado fechado: não é falha. Atrasada só se passar de 72 h (mais 24 h por feriado de dia útil na janela).
 * Retorna { stale, ageMin, note, state }: state ∈ 'atual' | 'fechado' | 'atrasado' | 'desatualizado' | 'invalido'.
 */
export function freshness(quoteTs, rateType, now = new Date()) {
  const q = new Date(quoteTs).getTime();
  if (!Number.isFinite(q)) return { stale: true, ageMin: null, note: 'Horário da cotação inválido.', state: 'invalido' };
  const ageMin = (now.getTime() - q) / 60000;
  if (ageMin < -5) return { stale: true, ageMin: Math.round(ageMin), note: 'O horário da cotação está no futuro: valor ignorado.', state: 'invalido' };
  const age = Math.max(0, ageMin);
  const p = partesSP(now);
  if (rateType === 'ptax') {
    const todayExpected = ehDiaUtil(p.date) && p.hour * 60 + p.minute >= 10 * 60 + 30;
    const expected = todayExpected ? p.date : diaUtilAteh(somaDias(p.date, -1));
    const stale = partesSP(new Date(q)).date < expected;
    return { stale, ageMin: Math.round(age), note: stale ? 'A PTAX mais recente é anterior à esperada para hoje (confira o calendário bancário do BCB).' : null, state: stale ? 'desatualizado' : 'atual' };
  }
  const m = marketStatus(now);
  if (m.open) {
    const sinceOpen = p.hour * 60 + p.minute - 9 * 60;
    const stale = age > 20 && sinceOpen > 20;
    return { stale, ageMin: Math.round(age), note: stale ? `Dados atrasados: última cotação há ${Math.round(age)} min com o mercado aberto.` : null, state: stale ? 'atrasado' : 'atual' };
  }
  const extra = feriadosUteisEntre(somaDias(p.date, -5), p.date) * 24 * 60;
  const stale = age > 72 * 60 + extra;
  return {
    stale, ageMin: Math.round(age),
    note: stale ? 'Dados desatualizados: sem cotação nova há mais de 72 h (contando feriados).' : null,
    state: stale ? 'desatualizado' : 'fechado',
  };
}

/** Texto curto para o rótulo de estado de uma cotação, sem chamar mercado fechado de falha. */
export function rotuloEstado(f, mercado) {
  if (f.state === 'invalido') return { texto: 'Horário inválido', nivel: 'bad' };
  if (f.state === 'atrasado' || f.state === 'desatualizado') return { texto: f.state === 'atrasado' ? 'Atrasada' : 'Desatualizada', nivel: 'warn' };
  if (f.state === 'fechado' || (mercado && !mercado.open)) return { texto: 'Último fechamento', nivel: 'info' };
  return { texto: 'Atual', nivel: 'ok' };
}
