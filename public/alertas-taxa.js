// Alertas de taxa criados no painel ("avisar quando atingir esta taxa"). Lógica pura, testada em test/alertas-taxa.test.js.
//
// ATENÇÃO ao que o modo estático (GitHub Pages) pode e não pode fazer:
//  - Regra LOCAL (guardada neste aparelho): só é avaliada enquanto o app está ABERTO. Com o app fechado não há notificação,
//    porque nada roda no aparelho. A interface deve dizer isso.
//  - Regra CENTRAL (config/settings.json, ou POST /api/rules no modo servidor): avaliada pelo coletor a cada ~15 min e enviada
//    pelo ntfy mesmo com o app fechado. No modo estático ela só entra editando config/settings.json no GitHub: `regraParaSettings`
//    gera o trecho pronto.
import { informado } from './calc.js';

export const TIPOS_COTACAO = ['ptax', 'comercial', 'turismo'];
export const DIRECOES = { acima: 'acima de', abaixo: 'abaixo de' };

export function novoIdRegra() { return `rt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`; }

export function criarRegra({ code, tipo = 'comercial', direcao, limite, agora = new Date(), id = null }) {
  return { id: id || novoIdRegra(), code, tipo, direcao, limite: +limite, criadaEm: agora.toISOString(), ativa: true, armada: true, ultimoDisparo: null, ultimoValor: null };
}

/** Valida uma regra. Retorna lista de mensagens (vazia = válida). */
export function validarRegra(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['regra inválida'];
  if (typeof r.code !== 'string' || !/^[A-Z]{3}$/.test(r.code)) e.push('Escolha uma moeda.');
  if (!TIPOS_COTACAO.includes(r.tipo)) e.push('Escolha o tipo de cotação (PTAX, comercial ou turismo).');
  if (!DIRECOES[r.direcao]) e.push('Escolha se o aviso é para acima ou abaixo do limite.');
  if (!informado(r.limite) || !(+r.limite > 0)) e.push('Informe um limite maior que zero.');
  return e;
}

/**
 * Avalia uma regra contra a cotação atual. Dispara uma vez ao cruzar o limite e só rearma depois que a taxa volta ao outro lado
 * (como a regra do coletor): evita avisar de novo a cada leitura.
 * Cotação desatualizada, com horário inválido ou valor não positivo NUNCA dispara.
 * `cotacao`: { value, quoteTs, stale, estado }. Retorna { regra (atualizada), disparou, motivo }.
 */
export function avaliarRegra(regra, cotacao, agora = new Date()) {
  const base = { ...regra };
  if (!regra.ativa) return { regra: base, disparou: false, motivo: 'regra desativada' };
  if (!cotacao || !Number.isFinite(+cotacao.value) || !(+cotacao.value > 0)) return { regra: base, disparou: false, motivo: 'sem cotação válida' };
  if (cotacao.stale || cotacao.estado === 'invalido') return { regra: base, disparou: false, motivo: 'cotação desatualizada ou inválida: não dispara' };
  const cond = regra.direcao === 'acima' ? cotacao.value >= regra.limite : cotacao.value <= regra.limite;
  if (!cond) { base.armada = true; return { regra: base, disparou: false, motivo: 'fora do limite' }; }
  if (!regra.armada) return { regra: base, disparou: false, motivo: 'já disparou; aguardando voltar ao outro lado do limite' };
  base.armada = false; base.ultimoDisparo = agora.toISOString(); base.ultimoValor = cotacao.value;
  return { regra: base, disparou: true, motivo: 'limite atingido' };
}

/** Avalia todas as regras locais contra a visão de moedas (currencies.json). Retorna { regras, disparos }. */
export function avaliarTodas(regras, dados, agora = new Date()) {
  const disparos = [];
  const novas = regras.map((r) => {
    const c = (dados?.currencies || []).find((x) => x.code === r.code);
    const t = c?.types?.find((x) => x.type === r.tipo && x.available);
    const res = avaliarRegra(r, t ? { value: t.value, quoteTs: t.quoteTs, stale: t.stale, estado: t.estado } : null, agora);
    if (res.disparou) disparos.push({ regra: res.regra, valor: t.value, quoteTs: t.quoteTs, par: c.pair, rotulo: t.label, fonte: t.source });
    return res.regra;
  });
  return { regras: novas, disparos };
}

/** Trecho pronto para config/settings.json: regra CENTRAL avaliada pelo coletor, com envio pelo ntfy mesmo com o app fechado. */
export function regraParaSettings(r) {
  return {
    name: `Taxa ${r.code} ${r.tipo} ${DIRECOES[r.direcao]} ${r.limite}`,
    type: r.direcao === 'acima' ? 'price_above' : 'price_below',
    params: { code: r.code, rate_type: r.tipo, value: r.limite },
    channels: ['inapp', 'ntfy'],
    cooldown_min: 120,
  };
}

/** Corpo para POST /api/rules no modo servidor (mesma regra central). */
export const regraParaApi = regraParaSettings;
