/** Variação percentual de `current` sobre `previous`. Retorna null se não for calculável. */
export function pctChange(current, previous) {
  if (current == null || previous == null || current === '' || previous === '') return null; // Number(null) seria 0 e geraria -100%
  const c = Number(current), p = Number(previous);
  if (!Number.isFinite(c) || !Number.isFinite(p) || p === 0) return null;
  return ((c - p) / p) * 100;
}

export const round = (x, n = 2) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);

/**
 * Variação dentro de uma janela de tempo.
 * series: [{t: ms, v: número}] em qualquer ordem. Usa o ponto mais antigo dentro da janela como base.
 * Exige ao menos 2 pontos e que a base esteja a pelo menos 50% da janela de distância
 * (evita chamar de "variação em 1 h" a diferença entre dois pontos de 2 minutos).
 */
export function windowChange(series, windowMs, nowMs) {
  const pts = series.filter((s) => Number.isFinite(s.v) && s.t <= nowMs && s.t >= nowMs - windowMs).sort((a, b) => a.t - b.t);
  if (pts.length < 2) return null;
  const first = pts[0], last = pts[pts.length - 1];
  if (last.t - first.t < windowMs * 0.5) return null;
  return { from: first, to: last, pct: pctChange(last.v, first.v) };
}

// Situação do mercado e atualidade: módulo compartilhado com o painel (public/freshness.js), com calendário de feriados.
export { marketStatus, freshness } from '../../public/freshness.js';
