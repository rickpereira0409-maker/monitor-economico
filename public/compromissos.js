// Controle de operações a pagar e a receber, modelos reutilizáveis, exposição por moeda e backup combinado.
// Tudo PRIVADO: fica no localStorage do aparelho e nunca vai para JSON público, commits, logs ou notificações.
// Lógica pura (sem DOM), testada em test/compromissos.test.js.
import { celulaCSV, importarJSON as importarOperacoes, exportarJSON as exportarOperacoes, FORMATO as FORMATO_ANTIGO } from './operacoes.js';
import { simulate, simulateReceipt, arredondar } from './calc.js';

export const CHAVE_COMPROMISSOS = 'rp.compromissos.v1';
export const CHAVE_MODELOS = 'rp.modelos.v1';
export const VERSAO = 1;
export const FORMATO_BACKUP = 'rp-intercontinental-backup';
export const MAX = 500;

export const TIPOS = { pagar: 'A pagar', receber: 'A receber' };
export const SITUACOES = { rascunho: 'Rascunho', aguardando: 'Aguardando cotação', contratada: 'Contratada', liquidada: 'Liquidada', cancelada: 'Cancelada' };
export const TRANSICOES = {
  rascunho: ['aguardando', 'contratada', 'cancelada'],
  aguardando: ['rascunho', 'contratada', 'cancelada'],
  contratada: ['liquidada', 'cancelada'],
  liquidada: [],
  cancelada: ['rascunho'],
};
export const ETAPAS = { orcado: 'Orçado', contratado: 'Contratado', liquidado: 'Liquidado' };

const dia = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const iso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const txt = (v, max = 200) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : '');
export const novoId = (p = 'cp') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

// ---------- compromissos ----------
export function criarCompromisso({ agora = new Date(), id = null, ...d }) {
  return {
    id: id || novoId('cp'), versao: VERSAO, tipo: d.tipo, descricao: txt(d.descricao, 120), contraparte: txt(d.contraparte, 100), instituicao: txt(d.instituicao, 60),
    moeda: txt(d.moeda, 3).toUpperCase(), valor: d.valor, vencimento: d.vencimento, situacao: d.situacao || 'rascunho', pais: txt(d.pais, 40), natureza: txt(d.natureza, 40),
    simulacaoId: d.simulacaoId ? txt(d.simulacaoId, 60) : null, observacao: txt(d.observacao, 300),
    etapas: { orcado: d.etapas?.orcado || null, contratado: d.etapas?.contratado || null, liquidado: d.etapas?.liquidado || null },
    divergencias: Array.isArray(d.divergencias) ? d.divergencias : [], criadoEm: d.criadoEm || agora.toISOString(), atualizadoEm: agora.toISOString(),
    historico: Array.isArray(d.historico) ? d.historico : [{ em: agora.toISOString(), situacao: d.situacao || 'rascunho' }],
  };
}

const validarEtapa = (e, nome) => {
  if (e == null) return [];
  const er = [];
  if (typeof e !== 'object' || Array.isArray(e)) return [`${nome} inválida`];
  if (!num(e.total) || e.total < 0) er.push(`${nome}: total em reais inválido`);
  if (e.taxa != null && (!num(e.taxa) || e.taxa <= 0)) er.push(`${nome}: taxa inválida`);
  if (e.data != null && !dia(e.data)) er.push(`${nome}: data inválida`);
  return er;
};

/** Valida um compromisso (também usado ao importar backup). Retorna { ok, erros }. */
export function validarCompromisso(c) {
  const e = [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return { ok: false, erros: ['registro não é um objeto'] };
  if (typeof c.id !== 'string' || !/^[\w-]{3,60}$/.test(c.id)) e.push('id inválido');
  if (c.versao !== VERSAO) e.push(`versão ${c.versao} não suportada`);
  if (!TIPOS[c.tipo]) e.push('Escolha se é a pagar ou a receber.');
  if (typeof c.descricao !== 'string' || !c.descricao.trim()) e.push('Informe uma identificação (descrição curta).');
  if (typeof c.moeda !== 'string' || !/^[A-Z]{3}$/.test(c.moeda)) e.push('Escolha a moeda.');
  if (!num(c.valor) || c.valor <= 0) e.push('Informe um valor maior que zero.');
  if (!dia(c.vencimento)) e.push('Informe o vencimento.');
  if (!SITUACOES[c.situacao]) e.push('Situação inválida.');
  if (!c.etapas || typeof c.etapas !== 'object') e.push('etapas inválidas'); else for (const k of Object.keys(ETAPAS)) e.push(...validarEtapa(c.etapas[k], ETAPAS[k]));
  if (!Array.isArray(c.divergencias)) e.push('divergências inválidas');
  return { ok: e.length === 0, erros: e };
}

/** Muda a situação respeitando as transições permitidas. Liquidar exige a etapa "liquidado" preenchida. */
export function mudarSituacao(c, nova, agora = new Date()) {
  if (!SITUACOES[nova]) return { ok: false, erro: 'Situação desconhecida.' };
  if (nova === c.situacao) return { ok: true, compromisso: c };
  if (!TRANSICOES[c.situacao].includes(nova)) return { ok: false, erro: `Não é possível passar de "${SITUACOES[c.situacao]}" para "${SITUACOES[nova]}".` };
  if (nova === 'liquidada' && !c.etapas.liquidado) return { ok: false, erro: 'Para liquidar, informe antes os valores da liquidação.' };
  if (nova === 'contratada' && !c.etapas.contratado) return { ok: false, erro: 'Para marcar como contratada, informe antes os valores da contratação (taxa e total em reais).' };
  return { ok: true, compromisso: { ...c, situacao: nova, atualizadoEm: agora.toISOString(), historico: [...c.historico, { em: agora.toISOString(), situacao: nova }] } };
}

/** Diferenças entre orçamento, contratação e liquidação (em reais), com a explicação registrada, se houver. */
export function compararEtapas(c) {
  const pares = [['orcado', 'contratado'], ['contratado', 'liquidado'], ['orcado', 'liquidado']];
  const linhas = [];
  for (const [de, para] of pares) {
    const a = c.etapas[de], b = c.etapas[para];
    if (!a || !b) continue;
    const diferenca = arredondar(b.total - a.total);
    const nota = c.divergencias.filter((d) => d.etapa === `${de}-${para}`);
    linhas.push({ de, para, rotulo: `${ETAPAS[de]} → ${ETAPAS[para]}`, base: a.total, final: b.total, diferenca, pct: a.total ? (diferenca / a.total) * 100 : null,
      taxaDiferenca: a.taxa && b.taxa ? b.taxa - a.taxa : null, divergente: Math.abs(diferenca) > 0.05, explicacoes: nota.map((n) => n.texto), explicada: nota.length > 0 });
  }
  return linhas;
}
export const adicionarDivergencia = (c, etapa, texto, agora = new Date()) => ({ ...c, divergencias: [...c.divergencias, { etapa, texto: txt(texto, 300), em: agora.toISOString() }], atualizadoEm: agora.toISOString() });

const aberto = (c) => c.situacao !== 'liquidada' && c.situacao !== 'cancelada';
const somaDias = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Vencimentos em aberto: atrasados (antes de hoje) e próximos (hoje até hoje + dias), por data. */
export function vencimentos(lista, hoje, dias = 14) {
  const abertos = lista.filter(aberto).sort((a, b) => (a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : 0));
  const fim = somaDias(hoje, dias);
  return { atrasados: abertos.filter((c) => c.vencimento < hoje), proximos: abertos.filter((c) => c.vencimento >= hoje && c.vencimento <= fim) };
}
/** Pendências de cadastro: compromissos que pedem uma ação (aguardando cotação; vencendo sem contratação). */
export function pendencias(lista, hoje, dias = 7) {
  const fim = somaDias(hoje, dias);
  return lista.filter(aberto).flatMap((c) => {
    const p = [];
    if (c.situacao === 'aguardando') p.push({ compromisso: c, texto: `${c.descricao}: aguardando cotação` });
    if ((c.situacao === 'rascunho' || c.situacao === 'aguardando') && c.vencimento <= fim) p.push({ compromisso: c, texto: `${c.descricao}: vence em ${c.vencimento} e ainda não foi contratada` });
    return p;
  });
}

/**
 * Exposição por moeda e por mês, com cenários de variação da taxa (não são previsões).
 * `taxas`: { USD: { valor, fonte, data } } usadas para converter em reais; moeda sem taxa vai para `semTaxa` e não entra nos totais em reais.
 */
export function exposicao({ compromissos, taxas = {}, variacoes = [-5, -2, -1, 1, 2, 5] }) {
  const abertos = compromissos.filter(aberto);
  const porMoeda = {}, porPeriodo = {}, semTaxa = new Set();
  for (const c of abertos) {
    const m = (porMoeda[c.moeda] ||= { moeda: c.moeda, pagar: 0, receber: 0, liquida: 0, qtd: 0, taxa: taxas[c.moeda] || null });
    m[c.tipo === 'pagar' ? 'pagar' : 'receber'] += c.valor; m.qtd++;
    const mes = c.vencimento.slice(0, 7), k = `${mes}|${c.moeda}`;
    const p = (porPeriodo[k] ||= { mes, moeda: c.moeda, pagar: 0, receber: 0 });
    p[c.tipo === 'pagar' ? 'pagar' : 'receber'] += c.valor;
  }
  for (const m of Object.values(porMoeda)) {
    m.pagar = arredondar(m.pagar); m.receber = arredondar(m.receber); m.liquida = arredondar(m.receber - m.pagar);
    if (!m.taxa || !(m.taxa.valor > 0)) { semTaxa.add(m.moeda); m.brl = null; m.cenarios = []; continue; }
    const conv = (v, r) => arredondar(v * r);
    m.brl = { pagar: conv(m.pagar, m.taxa.valor), receber: conv(m.receber, m.taxa.valor), liquida: conv(m.liquida, m.taxa.valor) };
    m.cenarios = variacoes.map((v) => { const r = m.taxa.valor * (1 + v / 100); return { variacaoPct: v, taxa: r, liquida: conv(m.liquida, r), diferenca: arredondar(conv(m.liquida, r) - m.brl.liquida) }; });
  }
  return { porMoeda: Object.values(porMoeda).sort((a, b) => (a.moeda < b.moeda ? -1 : 1)), porPeriodo: Object.values(porPeriodo).sort((a, b) => (a.mes + a.moeda < b.mes + b.moeda ? -1 : 1)), semTaxa: [...semTaxa], total: abertos.length };
}

const COLS = [['id', 'Identificação'], ['tipo', 'Tipo'], ['descricao', 'Descrição'], ['contraparte', 'Contraparte'], ['instituicao', 'Instituição'], ['moeda', 'Moeda'], ['valor', 'Valor'], ['vencimento', 'Vencimento'], ['situacao', 'Situação'],
  ['etapas.orcado.total', 'Orçado (R$)'], ['etapas.contratado.total', 'Contratado (R$)'], ['etapas.liquidado.total', 'Liquidado (R$)'], ['observacao', 'Observação']];
const pegar = (o, c) => c.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
/** CSV das operações (separador ';', BOM, células protegidas contra fórmulas). Não é comprovante bancário. */
export function exportarCSVCompromissos(lista) {
  const l = [COLS.map(([, t]) => celulaCSV(t)).join(';')];
  for (const c of lista) l.push(COLS.map(([k]) => { const v = pegar(c, k); return celulaCSV(k === 'tipo' ? TIPOS[v] : k === 'situacao' ? SITUACOES[v] : v); }).join(';'));
  return `﻿${l.join('\r\n')}\r\n`;
}

// ---------- modelos ----------
const CAMPOS_MODELO = ['modo', 'moeda', 'pais', 'natureza', 'banco', 'valor', 'gross', 'tarifaBRL', 'tarifaFx', 'tarFxQtd', 'tarFxRate', 'tarEmbutida', 'outros', 'spread'];
export function criarModelo({ nome, estado, agora = new Date(), id = null }) {
  const e = {}; for (const k of CAMPOS_MODELO) if (estado && estado[k] !== undefined) e[k] = estado[k];
  return { id: id || novoId('md'), versao: VERSAO, nome: txt(nome, 80), criadoEm: agora.toISOString(), estado: e };
}
export function validarModelo(m) {
  const e = [];
  if (!m || typeof m !== 'object') return { ok: false, erros: ['modelo inválido'] };
  if (typeof m.id !== 'string' || !/^[\w-]{3,60}$/.test(m.id)) e.push('id inválido');
  if (m.versao !== VERSAO) e.push('versão não suportada');
  if (typeof m.nome !== 'string' || !m.nome.trim()) e.push('Dê um nome ao modelo.');
  if (!m.estado || typeof m.estado !== 'object') e.push('estado inválido');
  return { ok: e.length === 0, erros: e };
}
/** Estado do simulador a partir de um modelo, com TAXA e DATA zeradas: a nova operação exige revisar taxa, data e regras. */
export function aplicarModelo(m, hoje) {
  return { ...m.estado, dataOp: hoje, fonteTaxa: 'ptax', taxaManual: '', iof: '', ir: '', iofAjustado: false, irAjustado: false, estimativaAtual: false, revisaoPendente: true, modeloOrigem: m.id };
}

// ---------- coleção em localStorage que não finge persistência ----------
export function criarColecao(storage, chave, validar, max = MAX) {
  let memoria = null, persistente = true, ultimoErro = null;
  const ler = () => {
    try { const b = storage.getItem(chave); const l = b ? JSON.parse(b) : []; return Array.isArray(l) ? l.filter((x) => validar(x).ok) : []; } catch (e) { persistente = false; ultimoErro = String(e.message || e); return memoria || []; }
  };
  const atual = () => (memoria && !persistente ? memoria : ler());
  const gravar = (l) => { memoria = l; try { storage.setItem(chave, JSON.stringify(l)); persistente = true; ultimoErro = null; return { ok: true }; } catch (e) { persistente = false; ultimoErro = String(e.message || e); return { ok: false, erro: ultimoErro }; } };
  return {
    listar: () => atual().slice().sort((a, b) => ((a.vencimento || a.criadoEm) < (b.vencimento || b.criadoEm) ? -1 : 1)),
    obter: (id) => atual().find((x) => x.id === id) || null,
    salvar(r) { const v = validar(r); if (!v.ok) return { ok: false, erro: v.erros.join(' ') }; return gravar([r, ...atual().filter((x) => x.id !== r.id)].slice(0, max)); },
    remover: (id) => gravar(atual().filter((x) => x.id !== id)),
    substituir: (l) => gravar(l),
    get persistente() { return persistente; }, get ultimoErro() { return ultimoErro; },
  };
}

// ---------- backup combinado ----------
export function exportarBackup({ operacoes = [], compromissos = [], modelos = [], regras = [] }, agora = new Date()) {
  return JSON.stringify({ formato: FORMATO_BACKUP, versao: VERSAO, exportadoEm: agora.toISOString(), operacoes, compromissos, modelos, regras }, null, 1);
}
/** Aceita o backup novo e o formato antigo (só simulações). Registros inválidos são descartados e listados, nunca "consertados". */
export function importarBackup(texto) {
  let o;
  try { o = JSON.parse(texto); } catch { return { ok: false, erro: 'O arquivo não é um JSON válido.' }; }
  if (o && o.formato === FORMATO_ANTIGO) { const r = importarOperacoes(texto); return r.ok ? { ok: true, operacoes: r.registros, compromissos: [], modelos: [], regras: [], descartados: r.descartados } : r; }
  if (!o || o.formato !== FORMATO_BACKUP) return { ok: false, erro: 'Este arquivo não é um backup do RP Intercontinental.' };
  if (o.versao !== VERSAO) return { ok: false, erro: `Versão ${o.versao} do backup não é suportada (esperado ${VERSAO}).` };
  const descartados = [];
  const filtra = (lista, validar, nome) => (Array.isArray(lista) ? lista : []).filter((x, i) => { const v = validar(x); if (!v.ok) descartados.push({ lista: nome, indice: i, erros: v.erros }); return v.ok; });
  const ops = importarOperacoes(exportarOperacoes(Array.isArray(o.operacoes) ? o.operacoes : []));
  for (const d of ops.descartados) descartados.push({ lista: 'operacoes', ...d });
  const regras = (Array.isArray(o.regras) ? o.regras : []).filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && typeof r.code === 'string' && Number.isFinite(+r.limite));
  return { ok: true, operacoes: ops.registros, compromissos: filtra(o.compromissos, validarCompromisso, 'compromissos'), modelos: filtra(o.modelos, validarModelo, 'modelos'), regras, descartados };
}

/** Simula o orçamento de um compromisso reaproveitando o núcleo (sem recalcular regras tributárias aqui). */
export function orcar({ modo, amount, rate, iofPct = 0, irPct = 0, grossUp = true, fee = 0 }) {
  const r = modo === 'recebimento' ? simulateReceipt({ amount, rate, iofPct, fee }) : simulate({ amount, rate, iofPct, irPct, grossUp, fee });
  return { total: modo === 'recebimento' ? r.liquido : r.total, taxa: rate, resultado: r };
}
