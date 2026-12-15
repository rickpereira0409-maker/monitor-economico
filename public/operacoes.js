// Histórico PRIVADO de simulações, cotações e operações. Fica só no aparelho (localStorage) e nunca vai para o GitHub,
// para os JSONs públicos, para logs ou para notificações. Lógica pura (sem DOM), testada em test/operacoes.test.js.
//
// Três tipos de registro, que não se misturam:
//  - 'simulacao': conta feita no simulador, sem proposta de banco;
//  - 'cotacao': proposta/cotação recebida de um banco, ainda não fechada;
//  - 'operacao': câmbio realizado (confirmação emitida).
export const FORMATO = 'rp-cambios-operacoes';
export const VERSAO = 1;
export const TIPOS = { simulacao: 'Simulação', cotacao: 'Cotação de banco', operacao: 'Operação realizada' };
export const MAX_REGISTROS = 500;
const MAX_TEXTO = 200;

const iso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z?)?$/.test(v) && !Number.isNaN(Date.parse(v));
const dia = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const txt = (v, max = MAX_TEXTO) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : '');

export const novoId = () => `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * Monta o snapshot completo de uma operação a partir do estado do simulador. Nada é recalculado depois:
 * entradas, fontes e datas das taxas, versão das regras e resultados ficam congelados como estavam.
 */
export function criarRegistro({ tipo = 'simulacao', agora = new Date(), ...d }) {
  return {
    id: d.id || novoId(), versao: VERSAO, tipo,
    criadoEm: agora.toISOString(), dataOperacao: d.dataOperacao || agora.toISOString().slice(0, 10),
    modo: d.modo, banco: txt(d.banco, 60), moeda: txt(d.moeda, 3).toUpperCase(), valor: d.valor,
    pais: txt(d.pais, 40), natureza: txt(d.natureza, 40), finalidade: txt(d.finalidade, 80),
    taxa: {
      valor: d.taxa?.valor, origem: txt(d.taxa?.origem, 30), fonte: txt(d.taxa?.fonte, 80), dataReferencia: d.taxa?.dataReferencia || null,
      cotacaoEm: d.taxa?.cotacaoEm || null, spreadPct: num(d.taxa?.spreadPct) ? d.taxa.spreadPct : 0, perspectiva: txt(d.taxa?.perspectiva, 40),
    },
    tributos: {
      iofPct: d.tributos?.iofPct ?? 0, irPct: d.tributos?.irPct ?? 0, grossUp: !!d.tributos?.grossUp,
      iofRegra: d.tributos?.iofRegra || null, irRegra: d.tributos?.irRegra || null, ajusteManual: !!d.tributos?.ajusteManual,
    },
    tarifas: { brl: d.tarifas?.brl ?? 0, fx: d.tarifas?.fx ?? 0, qtd: d.tarifas?.qtd ?? 1, taxaTarifa: d.tarifas?.taxaTarifa ?? null, embutida: !!d.tarifas?.embutida },
    versaoRegras: txt(d.versaoRegras, 30), resultado: d.resultado || null, liquidacao: txt(d.liquidacao, 20), observacao: txt(d.observacao, 300),
  };
}

/** Valida um registro importado ou carregado. Retorna { ok, erros }. Rejeita tipos errados em vez de aceitar "quase certo". */
export function validarRegistro(r) {
  const e = [];
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, erros: ['registro não é um objeto'] };
  if (typeof r.id !== 'string' || !/^[\w-]{3,60}$/.test(r.id)) e.push('id inválido');
  if (r.versao !== VERSAO) e.push(`versão ${r.versao} não suportada`);
  if (!TIPOS[r.tipo]) e.push('tipo inválido');
  if (!iso(r.criadoEm)) e.push('criadoEm inválido');
  if (!dia(r.dataOperacao)) e.push('dataOperacao inválida');
  if (!['pagamento', 'recebimento'].includes(r.modo)) e.push('modo inválido');
  if (typeof r.moeda !== 'string' || !/^[A-Z]{3}$/.test(r.moeda)) e.push('moeda inválida');
  if (!num(r.valor) || r.valor <= 0) e.push('valor inválido');
  if (!r.taxa || !num(r.taxa.valor) || r.taxa.valor <= 0) e.push('taxa inválida');
  if (!r.tributos || !num(r.tributos.iofPct) || !num(r.tributos.irPct)) e.push('tributos inválidos');
  if (!r.tarifas || !num(r.tarifas.brl) || !num(r.tarifas.fx) || !Number.isInteger(r.tarifas.qtd)) e.push('tarifas inválidas');
  for (const k of ['banco', 'pais', 'natureza', 'finalidade', 'observacao']) if (r[k] != null && typeof r[k] !== 'string') e.push(`${k} deve ser texto`);
  if (r.resultado != null && (typeof r.resultado !== 'object' || Array.isArray(r.resultado))) e.push('resultado inválido');
  return { ok: e.length === 0, erros: e };
}

/** Converte o formato antigo (só alíquotas e spread, chave monitor.ops) em registros do tipo 'cotacao' marcados como legado. */
export function migrarLegado(lista) {
  if (!Array.isArray(lista)) return [];
  const out = [];
  for (const o of lista) {
    if (!o || typeof o !== 'object' || !num(o.iofPct) || !num(o.irPct)) continue;
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(o.data || '');
    const data = m ? `${m[3]}-${m[2]}-${m[1]}` : new Date().toISOString().slice(0, 10);
    out.push({
      id: novoId(), versao: VERSAO, tipo: 'cotacao', criadoEm: `${data}T12:00:00Z`, dataOperacao: data, modo: 'pagamento', banco: '', moeda: 'USD', valor: 1,
      pais: txt(o.pais, 40), natureza: '', finalidade: txt(o.finalidade, 80), taxa: { valor: 1, origem: 'legado', fonte: 'registro antigo (só alíquotas)', dataReferencia: null, cotacaoEm: null, spreadPct: num(o.spreadVsPtax) ? o.spreadVsPtax : 0, perspectiva: '' },
      tributos: { iofPct: o.iofPct, irPct: o.irPct, grossUp: !!o.grossUp, iofRegra: null, irRegra: null, ajusteManual: false }, tarifas: { brl: 0, fx: 0, qtd: 1, taxaTarifa: null, embutida: false },
      versaoRegras: '', resultado: null, liquidacao: '', observacao: 'Importado do registro antigo: guardava só alíquotas e spread, sem valor nem taxa.', legado: true,
    });
  }
  return out;
}

export function exportarJSON(registros, agora = new Date()) {
  return JSON.stringify({ formato: FORMATO, versao: VERSAO, exportadoEm: agora.toISOString(), registros }, null, 1);
}

/** Lê um backup. Aceita só o formato certo; registros inválidos são descartados e listados, nunca "consertados" em silêncio. */
export function importarJSON(texto) {
  let o;
  try { o = JSON.parse(texto); } catch { return { ok: false, erro: 'O arquivo não é um JSON válido.', registros: [], descartados: [] }; }
  if (!o || o.formato !== FORMATO) return { ok: false, erro: 'Este arquivo não é um backup do RP Intercontinental.', registros: [], descartados: [] };
  if (o.versao !== VERSAO) return { ok: false, erro: `Versão ${o.versao} do backup não é suportada (esperado ${VERSAO}).`, registros: [], descartados: [] };
  if (!Array.isArray(o.registros)) return { ok: false, erro: 'O backup não tem a lista de registros.', registros: [], descartados: [] };
  const registros = [], descartados = [];
  o.registros.forEach((r, i) => { const v = validarRegistro(r); if (v.ok) registros.push(r); else descartados.push({ indice: i, erros: v.erros }); });
  return { ok: true, registros: registros.slice(0, MAX_REGISTROS), descartados };
}

/** Junta registros novos aos existentes por id (o existente vence). Mantém os mais recentes até o limite. */
export function mesclar(existentes, novos) {
  const ids = new Set(existentes.map((r) => r.id));
  const acrescentados = novos.filter((r) => !ids.has(r.id));
  const todos = [...existentes, ...acrescentados].sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1)).slice(0, MAX_REGISTROS);
  return { registros: todos, acrescentados: acrescentados.length, repetidos: novos.length - acrescentados.length };
}

/** Célula de CSV segura: neutraliza fórmulas (=, +, -, @, tab, CR) e escapa aspas. */
export function celulaCSV(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v).replace('.', ',') : ''; // número de verdade (inclusive negativo) não é fórmula
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const COLUNAS = [
  ['criadoEm', 'Registrado em'], ['dataOperacao', 'Data da operação'], ['tipo', 'Tipo'], ['modo', 'Modo'], ['banco', 'Banco'], ['moeda', 'Moeda'], ['valor', 'Valor'], ['pais', 'País'], ['natureza', 'Natureza'],
  ['taxa.valor', 'Taxa'], ['taxa.origem', 'Origem da taxa'], ['taxa.dataReferencia', 'Data da referência'], ['tributos.iofPct', 'IOF %'], ['tributos.irPct', 'IR %'], ['tributos.grossUp', 'Gross-up'],
  ['resultado.reais', 'Valor em reais'], ['resultado.iof', 'IOF R$'], ['resultado.ir', 'IR R$'], ['resultado.fee', 'Tarifas R$'], ['resultado.total', 'Desembolso R$'], ['resultado.liquido', 'Líquido recebido R$'],
  ['versaoRegras', 'Versão das regras'], ['observacao', 'Observação'],
];
const pegar = (o, caminho) => caminho.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

/** CSV com separador ';' (Excel em português), BOM e células protegidas contra injeção de fórmula. */
export function exportarCSV(registros) {
  const linhas = [COLUNAS.map(([, t]) => celulaCSV(t)).join(';')];
  for (const r of registros) linhas.push(COLUNAS.map(([c]) => { const v = pegar(r, c); return celulaCSV(typeof v === 'boolean' ? (v ? 'sim' : 'não') : v); }).join(';'));
  return `﻿${linhas.join('\r\n')}\r\n`;
}

/**
 * Repositório em localStorage que NÃO finge persistência: se gravar falhar (cota cheia, navegação privada, bloqueio),
 * os registros ficam só na memória, `persistente` vira false e a interface deve avisar e oferecer o backup.
 */
export function criarRepositorio(storage, chave = 'rp.operacoes.v1', chaveLegada = 'monitor.ops') {
  let memoria = null, persistente = true, ultimoErro = null;
  const ler = () => {
    try {
      const bruto = storage.getItem(chave);
      const lista = bruto ? JSON.parse(bruto) : [];
      const validos = Array.isArray(lista) ? lista.filter((r) => validarRegistro(r).ok) : [];
      if (!bruto) {
        const legado = migrarLegado(JSON.parse(storage.getItem(chaveLegada) || '[]'));
        if (legado.length) { memoria = legado; return legado; }
      }
      return validos;
    } catch (e) { persistente = false; ultimoErro = String(e.message || e); return memoria || []; }
  };
  const gravar = (lista) => {
    memoria = lista;
    try { storage.setItem(chave, JSON.stringify(lista)); persistente = true; ultimoErro = null; return { ok: true }; } catch (e) { persistente = false; ultimoErro = String(e.message || e); return { ok: false, erro: ultimoErro }; }
  };
  return {
    listar: () => (memoria && !persistente ? memoria : ler()).slice().sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1)),
    salvar(r) { const v = validarRegistro(r); if (!v.ok) return { ok: false, erro: v.erros.join('; ') }; const lista = [r, ...(memoria && !persistente ? memoria : ler()).filter((x) => x.id !== r.id)].slice(0, MAX_REGISTROS); return gravar(lista); },
    remover(id) { return gravar((memoria && !persistente ? memoria : ler()).filter((x) => x.id !== id)); },
    substituir: (lista) => gravar(lista),
    get persistente() { return persistente; },
    get ultimoErro() { return ultimoErro; },
  };
}
