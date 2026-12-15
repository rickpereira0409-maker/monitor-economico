// Simulador de remessa em passos (operação, moeda e natureza, câmbio/tributos/tarifas, resultado), comparador de bancos,
// conferência de confirmação e histórico de simulações. Monta tudo a partir de funções puras: calc.js (contas), calc-extra.js
// (valor líquido), tributos.js (regras com data), operacoes.js (histórico privado), comparador.js e invoice.js.
// Nada sai do aparelho: invoices são lidas no navegador e os registros ficam no localStorage.
import { h, fill, ext, api, fmtNum, fmtPct, fmtDT, fmtDay } from './lib.js';
import { refreshFreshness } from './static-api.js';
import { trySimulate, trySimulateReceipt, checkConfirmation, cenarios, calcularTarifas, MODOS, PRESETS, CalcError } from './calc.js';
import { calcularPeloLiquido } from './calc-extra.js';
import { sugerirIR, sugerirIOF, calcOutros, PAISES_LISTA, NATUREZAS, NATUREZAS_RECEBIMENTO, OUTROS, STATUS, FONTES, VIAGEM_LIMITE_MENSAL } from './tributos.js';
import { parseInvoice } from './invoice.js';
import { readPdf } from './pdf-text.js';
import { criarRegistro, exportarJSON, importarJSON, mesclar, exportarCSV, TIPOS } from './operacoes.js';
import { compararPropostas } from './comparador.js';
import { parseBR, formatBR, formatCampo } from './dinheiro.js';
import { criarModelo, aplicarModelo } from './compromissos.js';
import { toast, ajuda, baixar } from './ui.js';
import { repoOps, repoModelos, abrirForm, hojeSP } from './gestao.js';

const VERSAO_REGRAS = '2026-12-13';
const brl = (v) => `R$ ${fmtNum(v, 2)}`;
const NAT_INVOICE = { servico: 'Serviço (natureza tributária a definir)', viagem: 'Viagem / hospedagem', mercadoria: 'Mercadoria', misto: 'Misto', outro: 'Outro' };

// Rascunho que sobrevive à navegação dentro da sessão: voltar ao simulador não perde o que foi digitado.
let RASC = null;
let tecladoOuvindo = false;

export async function viewSimulador(main, ctx) {
  const { banner, chip, loading, state, navegar } = ctx;
  const cur = await api('/currencies');
  refreshFreshness(cur); // idade e atualidade pelo horário da cotação, no momento de abrir a tela
  const active = cur.currencies.filter((c) => c.active);
  const repo = repoOps;

  // ---------- helpers de campo (padrão brasileiro: 1.234,56; vazio não é zero; erro junto ao campo) ----------
  const campo = (v, milhar) => {
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'num', 'data-milhar': milhar ? '1' : '0', value: v === '' || v == null ? '' : (milhar ? formatBR(+v, 2) : formatCampo(+v)) });
    el.addEventListener('blur', () => { const n = parseBR(el.value, { milhar }); if (Number.isFinite(n)) el.value = milhar ? formatBR(n, 2) : formatCampo(n); });
    return el;
  };
  const dinheiroIn = (v = '') => campo(v, true), taxaIn = (v = '') => campo(v, false);
  const bruto = (el) => parseBR(el.value, { milhar: el.dataset.milhar !== '0' });
  const val = (el) => { const n = bruto(el); return Number.isNaN(n) ? null : n; };
  const dataIn = () => h('input', { type: 'date' });
  const errs = {};
  const field = (label, el, help, chave) => { const e = chave ? (errs[chave] = h('span', { class: 'erro-campo', role: 'alert' })) : null; return h('label', { class: 'field' }, label, el, help ? h('span', { class: 'muted small' }, help) : null, e); };
  const sel = (opts, value) => h('select', null, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  const confChip = (st) => chip(STATUS[st].label, STATUS[st].cls);

  // ---------- estado por modo (envio e recebimento nunca compartilham tributos) ----------
  const defaults = (m) => ({ moeda: active.find((c) => c.code === 'USD')?.code || active[0]?.code, valor: '1.000,00', modoValor: 'enviar', liquidoAlvo: '', fonteTaxa: 'ptax', taxaManual: '', spread: '0', dataOp: hojeSP(), pais: '', natureza: m === 'recebimento' ? 'exportacao' : '',
    iof: '', ir: '', iofAjustado: false, irAjustado: false, gross: MODOS[m].grossUp, banco: '', preset: '', elegivel: false, valorMensal: '', estimativaAtual: false, tarifaBRL: '0,00', tarifaFx: '0,00', tarFxQtd: '1', tarFxRate: '', tarEmbutida: false, outros: false, revisaoPendente: false });
  if (!RASC) RASC = { S: { modo: 'pagamento', painel: 'simular', estados: { pagamento: defaults('pagamento'), recebimento: defaults('recebimento') } }, conf: {}, props: null };
  const S = RASC.S;
  if (state.simPainel) { S.painel = state.simPainel; state.simPainel = null; }
  if (state.modeloAplicar) { const m = state.modeloAplicar; state.modeloAplicar = null; const modo = m.estado.modo || 'pagamento'; S.modo = modo; S.estados[modo] = { ...defaults(modo), ...aplicarModelo(m, hojeSP()) }; S.painel = 'simular'; }

  const f = {
    modo: sel([['pagamento', 'Pagamento ao exterior (envio)'], ['recebimento', 'Recebimento de exportação']], 'pagamento'), preset: h('select'), banco: h('input', { type: 'text', maxlength: 60, placeholder: 'ex.: XP, Rendimento' }),
    modoValor: sel([['enviar', 'Valor a enviar'], ['liquido', 'Valor que o destinatário recebe (líquido)']], 'enviar'), valor: dinheiroIn('1000'), liquidoAlvo: dinheiroIn(''),
    pais: h('select'), natureza: h('select'), dataOp: dataIn(), moeda: sel(active.map((c) => [c.code, `${c.code} — ${c.name}`])),
    fonteTaxa: h('select'), taxaManual: taxaIn(''), spread: taxaIn(0), iof: taxaIn(''), ir: taxaIn(''), gross: h('input', { type: 'checkbox' }),
    tarifaBRL: dinheiroIn(0), tarifaFx: dinheiroIn(0), tarFxQtd: taxaIn(1), tarFxRate: taxaIn(''), tarEmbutida: h('input', { type: 'checkbox' }),
    elegivel: h('input', { type: 'checkbox' }), valorMensal: dinheiroIn(''), outros: h('input', { type: 'checkbox' }), cide: taxaIn(OUTROS.cide.pct), pis: taxaIn(OUTROS.pis.pct), cofins: taxaIn(OUTROS.cofins.pct), iss: taxaIn(OUTROS.iss.pct), revisei: h('input', { type: 'checkbox' }),
  };
  const notas = { regras: h('div', { class: 'stack small' }), preset: h('p', { class: 'small muted' }), taxa: h('div', { class: 'small stack' }), viagem: h('div', { class: 'stack small' }), revisao: h('div') };
  const chipsIof = h('span'), chipsIr = h('span'), chipAvancado = h('span'), derivado = h('div', { class: 'small' });
  const outReg = h('div', { class: 'card stack', 'aria-live': 'polite', id: 'sim-resultado' }), mini = h('div', { class: 'sim-mini', hidden: true, role: 'status' });
  const histPtax = new Map(); // `${code}|${tipo}` -> { estado, pontos }

  const E = () => S.estados[S.modo];
  const gravar = () => {
    const e = E();
    Object.assign(e, { moeda: f.moeda.value, valor: f.valor.value, modoValor: f.modoValor.value, liquidoAlvo: f.liquidoAlvo.value, fonteTaxa: f.fonteTaxa.value, taxaManual: f.taxaManual.value, spread: f.spread.value, dataOp: f.dataOp.value, pais: f.pais.value, natureza: f.natureza.value,
      iof: f.iof.value, ir: f.ir.value, gross: f.gross.checked, banco: f.banco.value, elegivel: f.elegivel.checked, valorMensal: f.valorMensal.value, tarifaBRL: f.tarifaBRL.value, tarifaFx: f.tarifaFx.value,
      tarFxQtd: f.tarFxQtd.value, tarFxRate: f.tarFxRate.value, tarEmbutida: f.tarEmbutida.checked, outros: f.outros.checked, preset: f.preset.value });
  };
  const carregar = () => {
    const e = E(), rec = S.modo === 'recebimento';
    const nats = rec ? NATUREZAS_RECEBIMENTO : NATUREZAS;
    fill(f.natureza, [h('option', { value: '' }, 'Selecione a natureza'), ...Object.entries(nats).map(([k, n]) => h('option', { value: k }, n.label))]);
    fill(f.pais, [h('option', { value: '' }, rec ? 'País do cliente (opcional)' : 'Selecione o país'), ...PAISES_LISTA.map((p) => h('option', { value: p }, p))]);
    fill(f.preset, [h('option', { value: '' }, 'Personalizado'), ...PRESETS.filter((p) => p.modo === S.modo).map((p) => h('option', { value: p.id }, p.nome))]);
    fill(f.fonteTaxa, [...['ptax', 'comercial', 'turismo'].filter((t) => !(rec && t === 'turismo')).map((t) => h('option', { value: t }, { ptax: 'PTAX (referência do Banco Central)', comercial: 'Comercial (mercado)', turismo: 'Turismo (venda ao viajante)' }[t])), h('option', { value: 'manual' }, 'Informar a taxa do banco')]);
    f.modo.value = S.modo; f.moeda.value = e.moeda; f.valor.value = e.valor; f.modoValor.value = e.modoValor; f.liquidoAlvo.value = e.liquidoAlvo; f.fonteTaxa.value = e.fonteTaxa; f.taxaManual.value = e.taxaManual; f.spread.value = e.spread; f.dataOp.value = e.dataOp;
    f.pais.value = e.pais; f.natureza.value = e.natureza; f.iof.value = e.iof; f.ir.value = e.ir; f.gross.checked = e.gross; f.banco.value = e.banco; f.elegivel.checked = e.elegivel; f.valorMensal.value = e.valorMensal; f.tarifaBRL.value = e.tarifaBRL;
    f.tarifaFx.value = e.tarifaFx; f.tarFxQtd.value = e.tarFxQtd; f.tarFxRate.value = e.tarFxRate; f.tarEmbutida.checked = e.tarEmbutida; f.outros.checked = e.outros; f.preset.value = e.preset; f.revisei.checked = false;
    f.ir.disabled = rec; f.gross.disabled = rec;
    fill(notas.revisao, e.revisaoPendente ? [banner('warn', h('strong', null, 'Modelo em uso: '), 'revise a taxa, a data e as regras tributárias desta nova operação antes de salvar.'), h('label', { class: 'check' }, f.revisei, 'Revisei a taxa, a data e as regras desta operação')] : null);
  };

  // ---------- taxa de câmbio (data, ponta e fonte explícitas; nunca troca em silêncio) ----------
  const tipoDe = (c, tipo) => (c?.types || []).find((t) => t.type === tipo && t.available);
  const moedaAtual = () => active.find((c) => c.code === f.moeda.value);
  const pedirHist = (code, tipo) => {
    const key = `${code}|${tipo}`;
    if (histPtax.has(key)) return key;
    histPtax.set(key, { estado: 'carregando' });
    api(`/currencies/${code}/history?type=${tipo}&range=365d`).then((d) => histPtax.set(key, { estado: 'ok', pontos: d.points || [] })).catch(() => histPtax.set(key, { estado: 'erro' }))
      .finally(() => { if (`${f.moeda.value}|${f.fonteTaxa.value}` === key) recalcular(); }); // só repinta se ainda for a seleção atual
    return key;
  };
  function taxaReferencia() {
    const tipo = f.fonteTaxa.value, hoje = hojeSP(), data = f.dataOp.value || hoje, c = moedaAtual();
    const spread = val(f.spread) || 0, avisos = [];
    const base = { estado: 'indisponivel', avisos, spread, data };
    if (tipo === 'manual') { const v = val(f.taxaManual); return v > 0 ? { ...base, estado: 'ok', valor: v, origem: 'manual', rotulo: 'Taxa informada pelo usuário (banco)', fonte: 'digitada', dataReferencia: data, ponta: 'a do banco', manual: true } : { ...base, estado: 'manual', msg: 'Informe a taxa do banco.' }; }
    const t = tipoDe(c, tipo);
    if (!t) return { ...base, msg: `Sem cotação ${tipo.toUpperCase()} para ${f.moeda.value} neste app. Use "Informar a taxa do banco".` };
    if (data > hoje) return { ...base, estado: 'data_futura', msg: 'Data futura: não existe taxa. Informe a taxa do banco ou escolha outra data.' };
    const ponta = tipo === 'ptax' ? 'venda (PTAX)' : S.modo === 'pagamento' ? (tipo === 'comercial' ? 'venda' : 'venda ao viajante') : 'compra';
    if (data === hoje) {
      let v = t.value;
      if (tipo === 'comercial' && S.modo === 'pagamento') { if (t.ask > 0) v = t.ask; else avisos.push('Esta cotação não traz a ponta de venda: usando a de compra, que pode ser menor que a oferta de um banco.'); }
      if (t.stale) avisos.push(t.staleNote || 'Cotação desatualizada.');
      if (tipo === 'ptax') avisos.push('A PTAX é taxa de referência, não oferta de banco: serve para estimar.');
      if (tipo === 'comercial') avisos.push('Mercado agregado não é a oferta executável de um banco.');
      return { ...base, estado: 'ok', valor: v * (1 + spread / 100), valorRef: v, origem: tipo, rotulo: t.label, fonte: t.source, dataReferencia: data, cotacaoEm: t.quoteTs, ponta, avisos };
    }
    const key = pedirHist(f.moeda.value, tipo), h2 = histPtax.get(key);
    if (h2.estado === 'carregando') return { ...base, estado: 'carregando', msg: 'Buscando a taxa da data escolhida…' };
    const pontos = h2.estado === 'ok' ? h2.pontos.filter((p) => p.t <= data) : [];
    const ult = pontos[pontos.length - 1];
    if (ult && Date.parse(`${data}T12:00:00Z`) - Date.parse(`${ult.t}T12:00:00Z`) <= 7 * 86400000) {
      if (ult.t !== data) avisos.push(`Sem taxa em ${fmtDay(data)}: usando a de ${fmtDay(ult.t)} (dia anterior com cotação). Confirme se é a que o banco usou.`);
      if (tipo !== 'ptax') avisos.push('O histórico guarda só o fechamento da ponta de compra: pode ficar abaixo do que o banco vendeu.');
      return { ...base, estado: 'ok', valor: ult.v * (1 + spread / 100), valorRef: ult.v, origem: tipo, rotulo: `${tipo.toUpperCase()} de ${fmtDay(ult.t)}`, fonte: 'histórico coletado pelo app', dataReferencia: ult.t, ponta, avisos, anterior: ult.t !== data };
    }
    if (E().estimativaAtual && t.value > 0) return { ...base, estado: 'ok', valor: t.value * (1 + spread / 100), valorRef: t.value, origem: 'estimativa_atual', rotulo: `ESTIMATIVA com a taxa atual (${tipo.toUpperCase()})`, fonte: t.source, dataReferencia: data, cotacaoEm: t.quoteTs, ponta, avisos: [`Não há taxa para ${fmtDay(data)}. Esta é uma ESTIMATIVA com a taxa de hoje, escolhida por você: não representa o dia da operação.`], estimativa: true };
    return { ...base, estado: 'sem_historico', msg: `Sem histórico de ${tipo.toUpperCase()} para ${fmtDay(data)}. Informe a taxa do banco ou use a taxa atual como estimativa (identificada como tal).` };
  }

  // ---------- tributos sugeridos pela data, país e natureza ----------
  function sugestoes() {
    const data = f.dataOp.value || hojeSP(), nat = f.natureza.value;
    const iof = sugerirIOF({ modo: S.modo, natureza: nat || null, data });
    const ir = S.modo === 'pagamento' && f.pais.value && nat ? sugerirIR(f.pais.value, nat, data, { elegivel: f.elegivel.checked, valorMensalBRL: val(f.valorMensal) ?? undefined }) : null;
    return { iof, ir };
  }
  const numTxt = (n) => (n == null ? '' : formatCampo(n));
  function aplicarSugestoes() {
    const { iof, ir } = sugestoes(), e = E();
    if (!e.iofAjustado) f.iof.value = iof.pct != null ? numTxt(iof.pct) : (S.modo === 'pagamento' && !f.natureza.value ? numTxt(MODOS.pagamento.iofPct) : '');
    if (S.modo === 'recebimento') { f.ir.value = '0'; e.irAjustado = false; } else if (!e.irAjustado) f.ir.value = ir?.ir != null ? numTxt(ir.ir) : '';
    pintarRegras();
  }
  function pintarRegras() {
    const { iof, ir } = sugestoes(), e = E();
    fill(chipsIof, e.iofAjustado ? chip('Ajuste manual', 'warn') : iof.pct != null ? confChip(iof.status) : S.modo === 'pagamento' && !f.natureza.value ? chip('Padrão provisório: escolha a natureza', 'warn') : chip('IOF não definido', 'warn'));
    fill(chipsIr, S.modo === 'recebimento' ? chip('Sem IRRF no ingresso', '') : e.irAjustado ? chip('Ajuste manual', 'warn') : ir?.ir != null ? confChip(ir.status) : chip('IR não definido', 'warn'));
    const classe = (r) => ({ exemplo_bancario: 'Exemplo bancário observado', texto_oficial: 'Texto oficial consultado', a_confirmar: 'A confirmar' })[r.classificacao || (r.status === 'observado' ? 'exemplo_bancario' : r.status === 'texto' ? 'texto_oficial' : 'a_confirmar')];
    const bloco = (titulo, r) => {
      if (!r) return null;
      const itens = [];
      if (r.pct != null || r.ir != null) itens.push(h('li', null, h('strong', null, titulo), ' ', r.pct != null ? `${fmtNum(r.pct, 2)}%` : `${fmtNum(r.ir, 2)}%`, r.irMin != null && r.irMin !== r.ir ? ` (pode cair para ${fmtNum(r.irMin, 2)}% se a condição se aplicar; para orçar, use o maior)` : '', ' ', confChip(r.status), ' ', h('span', { class: 'muted' }, classe(r))));
      else itens.push(h('li', null, h('strong', null, titulo), ' ', chip('Sem sugestão', 'warn'), ' ', r.motivo || ''));
      if (r.motivo && (r.pct != null || r.ir != null)) itens.push(h('li', null, r.motivo));
      const det = [], inicio = r.vigencia?.inicio, fim = r.vigencia?.fim;
      if (r.inciso || r.dispositivo) det.push(h('div', null, h('strong', null, 'Dispositivo: '), r.inciso ? `${r.inciso}${r.ato ? `; ${r.ato}` : ''}` : r.dispositivo));
      det.push(h('div', null, h('strong', null, 'Vigência: '), inicio || fim ? `${inicio ? `desde ${fmtDay(inicio)}` : ''}${fim ? ` até ${fmtDay(fim)}` : ''}` : 'não confirmada'));
      for (const c of r.condicoes || []) det.push(h('div', null, '• ', c));
      for (const o of r.evidencias?.observado || []) det.push(h('div', null, `Visto em: ${o.banco}, ${fmtDay(o.data)}: ${o.detalhe}`));
      if (r.nota) det.push(h('div', { class: 'muted' }, r.nota));
      if (r.tratado) det.push(h('div', { class: 'muted' }, 'Tratado: ', r.tratado));
      det.push(h('div', null, h('strong', null, 'Validada por profissional: '), r.validada ? `sim (${r.validacao?.por || ''})` : 'não'), h('div', { class: 'muted' }, `Revisada em ${fmtDay(r.revisadoEm)}. Texto oficial consultado não é validação do caso concreto.`));
      const fontes = (r.fontes || []).filter((id) => FONTES[id]);
      if (fontes.length) det.push(h('div', null, 'Fontes: ', ...fontes.flatMap((id, i) => [i ? ' · ' : '', ext(FONTES[id][1], FONTES[id][0])])));
      return h('div', null, h('ul', { class: 'regras-lista' }, ...itens), h('details', { class: 'explain' }, h('summary', null, `Detalhes e fonte: ${titulo}`), h('div', { class: 'stack small' }, ...det)));
    };
    fill(notas.regras, bloco('IOF', iof), bloco('IR', ir));
    const viagem = f.natureza.value === 'viagem' && S.modo === 'pagamento';
    fill(notas.viagem, viagem ? [
      banner('info', h('strong', null, 'Lei 14.537/2023 (IR reduzido de viagem). '), 'Só vale para gastos pessoais, no exterior, de pessoa física residente no País, até R$ 20 mil por mês. Pagamento de evento, inscrição ou serviço da empresa pode ficar de fora.'),
      h('label', { class: 'check' }, f.elegivel, 'Confirmo que esta remessa cobre gasto pessoal de pessoa física residente e cabe nas condições da lei'),
      field('Total remetido no mês (R$), se houver outras remessas', f.valorMensal, `Limite: R$ ${VIAGEM_LIMITE_MENSAL.toLocaleString('pt-BR')}`, 'valorMensal'),
    ] : []);
  }

  // ---------- cálculo e resultado ----------
  const tarifasAtuais = (rate) => { try { return calcularTarifas({ feeBRL: val(f.tarifaBRL) ?? 0, feeFx: val(f.tarifaFx) ?? 0, feeQty: val(f.tarFxQtd) ?? 1, feeFxRate: val(f.tarFxRate), rate, moeda: f.moeda.value, embutida: f.tarEmbutida.checked }); } catch (e) { return { erro: e }; } };
  let ultimo = null;
  const linha = (k, v, extra) => h('tr', null, h('td', null, k, extra ? [' ', extra] : null), h('td', { class: 'v' }, v));
  const CAMPOS = [['valor', f.valor], ['liquidoAlvo', f.liquidoAlvo], ['taxaManual', f.taxaManual], ['spread', f.spread], ['iof', f.iof], ['ir', f.ir], ['tarifaBRL', f.tarifaBRL], ['tarifaFx', f.tarifaFx], ['tarFxRate', f.tarFxRate], ['valorMensal', f.valorMensal]];
  function validarCampos() {
    let algum = false;
    for (const [k, el] of CAMPOS) {
      const ruim = Number.isNaN(bruto(el)); el.setAttribute('aria-invalid', ruim ? 'true' : 'false');
      if (errs[k]) errs[k].textContent = ruim ? 'Use apenas números, por exemplo 1.234,56.' : '';
      algum ||= ruim;
    }
    return algum;
  }
  function atualizarAvancado() {
    const ativos = [];
    if ((val(f.spread) || 0) !== 0) ativos.push('spread');
    if ((val(f.tarifaFx) || 0) > 0) ativos.push('tarifa em moeda estrangeira');
    if (f.tarEmbutida.checked) ativos.push('tarifa embutida');
    if (f.outros.checked) ativos.push('CIDE/PIS/Cofins');
    if (f.preset.value) ativos.push('predefinição');
    fill(chipAvancado, ativos.length ? chip(`${ativos.length} ativo(s): ${ativos.join(', ')}`, 'warn') : null);
  }
  function recalcular() {
    gravar(); pintarRegras(); atualizarAvancado();
    const invalidos = validarCampos();
    const rate = taxaReferencia(), e = E(), pag = S.modo === 'pagamento', liqMode = pag && f.modoValor.value === 'liquido';
    ultimo = null; fill(mini, null); mini.hidden = true;
    const rb = [];
    if (rate.estado === 'ok') {
      rb.push(h('div', null, h('strong', null, `Taxa de referência: R$ ${fmtNum(rate.valorRef ?? rate.valor, 4)}`), rate.spread ? ` + spread ${fmtNum(rate.spread, 2)}% = R$ ${fmtNum(rate.valor, 4)}` : ''));
      rb.push(h('div', { class: 'muted' }, `${rate.rotulo} · fonte: ${rate.fonte} · ponta: ${rate.ponta} · taxa de ${fmtDay(rate.dataReferencia)}${rate.cotacaoEm ? ` · cotação de ${fmtDT(rate.cotacaoEm)}` : ''}`));
      for (const a of rate.avisos) rb.push(banner('warn', a));
    } else {
      rb.push(banner(rate.estado === 'carregando' ? 'info' : 'warn', rate.msg || 'Taxa indisponível.'));
      if (rate.estado === 'sem_historico' && tipoDe(moedaAtual(), f.fonteTaxa.value)) rb.push(h('button', { class: 'btn small', type: 'button', onclick: () => { E().estimativaAtual = true; recalcular(); } }, 'Usar a taxa atual como ESTIMATIVA'));
    }
    fill(notas.taxa, rb);
    if (e.estimativaAtual && rate.estado !== 'ok') e.estimativaAtual = false;
    let amount = val(f.valor);
    const alvo = val(f.liquidoAlvo);
    const vazioMsg = invalidos ? 'Corrija os campos marcados para ver o custo.' : liqMode ? (alvo > 0 ? null : 'Informe quanto o destinatário precisa receber.') : (amount > 0 ? null : 'Informe o valor em moeda estrangeira.');
    if (vazioMsg || rate.estado !== 'ok') { fill(outReg, h('p', { class: 'muted' }, vazioMsg || 'Defina a taxa de câmbio para ver o custo.')); fill(derivado, null); return; }
    const tar = tarifasAtuais(rate.valor);
    if (tar.erro) { fill(outReg, banner('bad', tar.erro instanceof CalcError ? tar.erro.message : String(tar.erro.message))); return; }
    if (tar.incompleto) fill(notas.taxa, [...rb, ...tar.avisos.map((a) => banner('warn', a))]);
    const iofPct = val(f.iof), irPct = val(f.ir), pend = [];
    if (iofPct == null) pend.push('IOF'); if (pag && irPct == null) pend.push('IR');
    let liq = null;
    if (liqMode) {
      try { liq = calcularPeloLiquido({ liquidoAlvo: alvo, rate: rate.valor, iofPct: iofPct ?? 0, irPct: irPct ?? 0, grossUp: f.gross.checked, fee: tar.total, pendencias: pend.map((p) => `${p} não definido: custo parcial`) }); amount = liq.amount; } catch (er) { fill(outReg, banner('bad', er instanceof CalcError ? er.message : String(er.message))); return; }
      fill(derivado, h('p', { class: 'small' }, h('strong', null, `Valor a enviar calculado: ${fmtNum(amount, 2)} ${f.moeda.value}`), ' (arredondado para cima ao centavo). ', 'O valor líquido no destino NÃO é garantido: faltam custos que o app não conhece.'));
    } else fill(derivado, null);
    const params = pag ? { amount, rate: rate.valor, iofPct: iofPct ?? 0, irPct: irPct ?? 0, grossUp: f.gross.checked, fee: tar.total } : { amount, rate: rate.valor, iofPct: iofPct ?? 0, fee: tar.total };
    const r = pag ? trySimulate(params) : trySimulateReceipt(params);
    if (!r.ok) { fill(outReg, banner('bad', r.erros.map((x) => x.mensagem).join(' '))); return; }
    const res = r.resultado, parcial = pend.length > 0;
    ultimo = { res, params, rate, tar, iofPct, irPct, parcial, pend, amount, liq };
    const kpiRot = pag ? (parcial ? `Total estimado PARCIAL (${pend.join(' e ')} ainda não definido${pend.length > 1 ? 's' : ''})` : 'Total estimado em reais (desembolso)') : (parcial ? 'Líquido estimado PARCIAL (IOF não definido)' : 'Você recebe (líquido estimado)');
    const kpiVal = pag ? res.total : res.liquido;
    const sub = pag ? `Câmbio ${fmtNum(rate.valor, 4)} · custo estimado por unidade incluindo IRRF: R$ ${fmtNum(res.custoUnitarioPagadorEstimado, 4)} · ${fmtNum(res.acimaDaTaxaPct, 2)}% acima da taxa` : `Câmbio ${fmtNum(rate.valor, 4)} · líquido por unidade: R$ ${fmtNum(res.taxaEfetiva, 4)}`;
    const linhas = pag ? [
      linha('Câmbio utilizado', `R$ ${fmtNum(rate.valor, 4)}`), linha(`Valor em reais (${fmtNum(amount, 2)} × câmbio)`, brl(res.reais)),
      linha(`IOF (${iofPct == null ? 'não definido' : `${fmtNum(iofPct, 2)}%`})`, iofPct == null ? '—' : brl(res.iof), chipsIof.cloneNode(true)),
      linha(`IR (${irPct == null ? 'não definido' : `${fmtNum(irPct, 2)}%${f.gross.checked && irPct > 0 ? ', gross-up' : ', retido do valor bruto'}`})`, irPct == null ? '—' : brl(res.ir), chipsIr.cloneNode(true)),
      irPct > 0 && f.gross.checked ? linha('Base do IR (reais ÷ (1 − alíquota))', brl(res.irBase)) : null,
      linha(tar.avisos.some((a) => /embutida/.test(a)) ? 'Tarifas (já embutidas: não somadas)' : 'Tarifas informadas', brl(tar.total)),
      linha('Desembolso do pagador (total estimado)', brl(res.total)),
      linha('Valor líquido estimado no destino', `${fmtNum(res.liquidoBeneficiarioMoeda, 2)} ${f.moeda.value}`), linha('Líquido no destino, em reais', brl(res.liquidoBeneficiarioReais)),
      res.irSuportadoPor ? linha('IR suportado por', res.irSuportadoPor === 'pagador' ? 'pagador (gross-up)' : 'beneficiário (retido do bruto)') : null,
      linha('VET estimado: câmbio + IOF + tarifas, sem IRRF (compare com o VET informado pelo banco)', `R$ ${fmtNum(res.custoUnitarioSemIrEstimado, 5)}`),
      linha('Custo total estimado por unidade, incluindo IRRF', `R$ ${fmtNum(res.custoUnitarioPagadorEstimado, 4)}`),
    ] : [
      linha('Câmbio utilizado', `R$ ${fmtNum(rate.valor, 4)}`), linha(`Valor bruto em reais (${fmtNum(amount, 2)} × câmbio)`, brl(res.reais)),
      linha(`IOF (${iofPct == null ? 'não definido' : `${fmtNum(iofPct, 2)}%`})`, iofPct == null ? '—' : brl(res.iof), chipsIof.cloneNode(true)), linha('Tarifas informadas', brl(res.fee)), linha('Líquido estimado em reais', brl(res.liquido)),
      linha('Líquido por unidade de moeda estrangeira', `R$ ${fmtNum(res.taxaEfetiva, 4)}`),
    ];
    const blocos = [h('div', { class: `kpi${parcial ? ' parcial' : ''}` }, h('span', { class: 'label-kicker' }, kpiRot), h('div', { class: 'val' }, brl(kpiVal)), h('div', { class: 'sub' }, sub)),
      h('table', { class: 't' }, h('tbody', null, linhas.filter(Boolean)))];
    if (pag && f.outros.checked) blocos.push(outrosNode(res));
    blocos.push(premissasNode(ultimo), cenariosNode(), h('p', { class: 'muted small' }, 'Estimativa. IOF e IR dependem da finalidade, do país e do tratado: confirme com o contador e o banco.'));
    fill(outReg, blocos);
    fill(mini, h('div', null, h('div', { class: 'rot' }, kpiRot), h('div', { class: 'v' }, brl(kpiVal))), h('button', { class: 'btn small', type: 'button', onclick: () => outReg.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Ver resumo'));
    mini.hidden = S.painel !== 'simular';
  }

  /** Premissas que afetam o resultado e custos que ainda não são conhecidos, separando informado de estimado. */
  function premissasNode(u) {
    const pag = S.modo === 'pagamento', itens = [];
    itens.push(h('li', null, u.rate.manual ? chip('Informado', 'ok') : chip('Estimado', 'info'), ` Câmbio: ${u.rate.rotulo}; fonte ${u.rate.fonte}; ponta ${u.rate.ponta}; taxa de ${fmtDay(u.rate.dataReferencia)}.`));
    itens.push(h('li', null, E().iofAjustado ? chip('Informado', 'ok') : chip('Estimado', 'info'), ` IOF ${u.iofPct == null ? 'não definido' : `${fmtNum(u.iofPct, 2)}%`}: regra sugerida para a data e a natureza.`));
    if (pag) itens.push(h('li', null, E().irAjustado ? chip('Informado', 'ok') : chip('Estimado', 'info'), ` IR ${u.irPct == null ? 'não definido: o total é parcial' : `${fmtNum(u.irPct, 2)}%`}${u.irPct > 0 ? (f.gross.checked ? ' por conta do pagador (gross-up)' : ' retido do valor bruto') : ''}.`));
    itens.push(h('li', null, u.tar.bruto > 0 ? chip('Informado', 'ok') : chip('Desconhecido', 'warn'), u.tar.bruto > 0 ? ` Tarifas do seu banco: ${brl(u.tar.bruto)}; confira se são todas.` : ' Tarifas do seu banco não informadas: o total pode ficar mais baixo que o real.'));
    const desconhecidos = pag ? ['Tarifas do banco do destinatário', 'Tarifas de bancos intermediários (correspondentes)', 'Possível conversão de moeda no destino'] : ['Spread e tarifas reais do banco, que só aparecem na confirmação'];
    for (const d of desconhecidos) itens.push(h('li', null, chip('Desconhecido', 'warn'), ` ${d}.`));
    return h('div', { class: 'premissas' }, h('strong', null, 'Premissas e custos ainda desconhecidos'), h('ul', null, itens));
  }

  function outrosNode(res) {
    if (!f.natureza.value) return h('p', { class: 'muted small' }, 'Escolha a natureza para estimar CIDE, PIS/Cofins-importação e ISS (a empresa recolhe; não entram na cotação do banco).');
    const o = calcOutros({ reais: res.reais, natureza: f.natureza.value, cide: val(f.cide) || 0, pis: val(f.pis) || 0, cofins: val(f.cofins) || 0, iss: val(f.iss) || 0 });
    if (!o.itens.length) return h('p', { class: 'muted small' }, 'Para esta natureza não estimo CIDE, PIS/Cofins-importação nem ISS.');
    const tot = Math.round((res.total + o.total) * 100) / 100;
    return h('div', { class: 'stack' }, h('h3', null, 'Tributos da empresa, fora da cotação do banco (ESTIMATIVA)'),
      h('p', { class: 'small muted' }, 'Cálculo simplificado sobre o valor em reais. Eventuais créditos de PIS/Cofins dependem da apuração da empresa: não são promessa de recuperação.'),
      h('table', { class: 't' }, h('tbody', null, ...o.itens.map((i) => linha(`${i.label} (${fmtNum(i.pct, 2)}%)`, brl(i.valor), confChip(i.status))), linha('Total desses tributos', brl(o.total)), linha('Custo total com tudo (banco + empresa)', brl(tot)),
        o.creditavel > 0 ? linha('Se PIS/Cofins virarem crédito (hipótese, Lucro Real)', brl(tot - o.creditavel)) : null)));
  }
  function cenariosNode() {
    if (!ultimo || ultimo.parcial) return h('span');
    const pag = S.modo === 'pagamento';
    let c; try { c = cenarios({ modo: S.modo, ...ultimo.params }); } catch { return h('span'); }
    return h('details', { class: 'explain' }, h('summary', null, 'Impacto de variações da taxa (cenários, não previsões)'),
      h('p', { class: 'small muted' }, pag ? 'Se a taxa subir, o custo sobe; se cair, o custo cai.' : 'Na exportação, taxa maior aumenta o valor recebido em reais.'),
      h('table', { class: 't' }, h('thead', null, h('tr', null, ['Variação', 'Taxa (R$)', pag ? 'Desembolso (R$)' : 'Líquido (R$)', 'Diferença (R$)'].map((x) => h('th', null, x)))),
        h('tbody', null, c.linhas.map((l) => h('tr', null, h('td', null, fmtPct(l.variacaoPct)), h('td', { class: 'v' }, fmtNum(l.taxa, 4)), h('td', { class: 'v' }, fmtNum(l.valor, 2)), h('td', { class: 'v' }, `${l.diferenca > 0 ? '+' : ''}${fmtNum(l.diferenca, 2)}`))))));
  }

  // ---------- eventos do formulário ----------
  const aposEnquadramento = () => { const e = E(); e.iofAjustado = false; e.irAjustado = false; e.estimativaAtual = false; aplicarSugestoes(); recalcular(); };
  f.modo.addEventListener('change', () => { gravar(); S.modo = f.modo.value; carregar(); aplicarSugestoes(); recalcular(); montarPaineis(); });
  f.pais.addEventListener('change', () => { gravar(); aposEnquadramento(); }); f.natureza.addEventListener('change', () => { gravar(); aposEnquadramento(); });
  f.dataOp.addEventListener('change', () => { gravar(); E().estimativaAtual = false; aplicarSugestoes(); recalcular(); });
  for (const el of [f.moeda, f.fonteTaxa]) el.addEventListener('change', () => { gravar(); E().estimativaAtual = false; recalcular(); });
  f.modoValor.addEventListener('change', () => { gravar(); montarPaineis(); recalcular(); });
  f.iof.addEventListener('input', () => { E().iofAjustado = true; recalcular(); }); f.ir.addEventListener('input', () => { E().irAjustado = true; recalcular(); });
  for (const el of [f.elegivel, f.valorMensal]) el.addEventListener('input', () => { gravar(); aplicarSugestoes(); recalcular(); });
  for (const el of [f.valor, f.liquidoAlvo, f.taxaManual, f.spread, f.gross, f.tarifaBRL, f.tarifaFx, f.tarFxQtd, f.tarFxRate, f.tarEmbutida, f.outros, f.cide, f.pis, f.cofins, f.iss, f.banco, f.revisei]) el.addEventListener('input', recalcular);
  f.preset.addEventListener('change', () => {
    const p = PRESETS.find((x) => x.id === f.preset.value), e = E();
    if (!p) { notas.preset.textContent = ''; recalcular(); return; }
    f.iof.value = numTxt(p.iofPct); f.ir.value = numTxt(p.irPct); f.gross.checked = p.grossUp; e.iofAjustado = true; e.irAjustado = true;
    fill(notas.preset, chip(p.status === 'a confirmar' ? 'A CONFIRMAR' : p.status === 'observado' ? 'Observado em operação real' : 'Texto oficial lido', p.status === 'a confirmar' ? 'warn' : 'ok'), ' ', 'Predefinição aplicada como ajuste manual. ', p.nota);
    recalcular();
  });
  const usarSugestao = (qual) => () => { const e = E(); if (qual === 'iof') e.iofAjustado = false; else e.irAjustado = false; aplicarSugestoes(); recalcular(); };

  // ---------- leitor de invoice (revisão antes de aplicar) ----------
  const invFile = h('input', { type: 'file', accept: '.pdf,.txt,application/pdf,text/plain,image/*' });
  const invText = h('textarea', { rows: 4, placeholder: 'ou cole aqui o texto da invoice' });
  const invOut = h('div', { class: 'stack', 'aria-live': 'polite' });
  const aplicarGrupo = (rev, nat, valorGrupo) => {
    S.modo = 'pagamento'; carregar();
    if (active.some((c) => c.code === rev.moeda.value)) f.moeda.value = rev.moeda.value;
    f.valor.value = formatBR(valorGrupo, 2); f.pais.value = rev.pais.value; f.natureza.value = nat || ''; f.dataOp.value = hojeSP(); S.painel = 'simular'; montarPaineis(); aposEnquadramento();
    outReg.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  function revisarInvoice(r) {
    const rev = { pais: sel([['', 'Selecione o país'], ...PAISES_LISTA.map((p) => [p, p])], PAISES_LISTA.includes(r.pais) ? r.pais : r.pais ? 'Outro país' : ''), moeda: sel(active.map((c) => [c.code, `${c.code} — ${c.name}`]), r.moeda), total: dinheiroIn(r.valor ?? '') };
    const natOpts = [['', 'Definir…'], ...Object.entries(NATUREZAS).map(([k, n]) => [k, n.label])];
    const itens = (r.itens.length ? r.itens : (r.valor != null ? [{ descricao: 'Valor total da invoice', valor: r.valor, natureza: r.natureza }] : [])).map((i) => ({ ...i, sel: sel(natOpts, i.natureza === 'mercadoria' ? 'mercadoria' : '') }));
    const resumo = h('div', { class: 'row' });
    const pintaResumo = () => {
      const g = {}; for (const i of itens) { const n = i.sel.value; if (n) g[n] = (g[n] || 0) + i.valor; }
      const sem = itens.filter((i) => !i.sel.value);
      fill(resumo, [...Object.entries(g).map(([n, v]) => h('button', { class: 'btn', type: 'button', onclick: () => aplicarGrupo(rev, n, Math.round(v * 100) / 100) }, `Simular ${fmtNum(v, 2)} (${NATUREZAS[n].label})`)), sem.length ? h('span', { class: 'muted small' }, `${sem.length} item(ns) sem natureza tributária definida: não entram em nenhuma simulação.`) : null]);
    };
    for (const i of itens) i.sel.addEventListener('change', pintaResumo);
    pintaResumo();
    fill(invOut,
      h('table', { class: 't' }, h('tbody', null, [['Número', r.numero || '—'], ['Data da invoice', r.data ? fmtDay(r.data) : '—'], ['Natureza lida', NAT_INVOICE[r.natureza] || '—'], [`País do fornecedor (detectado por ${r.paisFonte || 'texto'})`, '']].map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v))))),
      h('div', { class: 'filters' }, field('País do fornecedor', rev.pais, 'Confira: a leitura é automática'), field('Moeda', rev.moeda), field('Valor total lido', rev.total)),
      itens.length ? h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Item', 'Natureza lida', 'Valor', 'Natureza tributária'].map((x) => h('th', null, x)))),
        h('tbody', null, itens.map((i) => h('tr', null, h('td', null, i.descricao), h('td', null, NAT_INVOICE[i.natureza] || '—'), h('td', { class: 'v' }, `${r.moeda || ''} ${fmtNum(i.valor, 2)}`), h('td', null, i.sel)))))) : null,
      ...r.avisos.map((a) => banner('warn', a)),
      banner('info', 'Leitura automática. A invoice NÃO define o enquadramento tributário: escolha a natureza de cada item (licença, software, royalties, serviço técnico e hospedagem têm tratamentos diferentes). Itens sem natureza ficam de fora.'), resumo);
  }
  invFile.addEventListener('change', async () => {
    const file = invFile.files[0]; if (!file) return;
    fill(invOut, loading('Lendo o arquivo…'));
    try {
      if (file.type.startsWith('image/')) { fill(invOut, banner('warn', 'Fotos e PDFs escaneados ainda não são lidos (precisam de OCR). Cole o texto da invoice ou anexe o PDF original com texto.')); return; }
      const text = /pdf/i.test(file.type) || /\.pdf$/i.test(file.name) ? await readPdf(file) : await file.text();
      invText.value = text;
      if (!text.trim()) { fill(invOut, banner('warn', 'O PDF não tem texto selecionável (provavelmente é escaneado). Cole o texto manualmente.')); return; }
      revisarInvoice(parseInvoice(text));
    } catch (e) { fill(invOut, banner('bad', `Não foi possível ler o arquivo: ${e.message}`)); }
  });

  // ---------- ações do resultado: salvar, comparar, exportar, criar operação, modelo ----------
  const tipoSalvar = sel(Object.entries(TIPOS).map(([k, l]) => [k, l]), 'simulacao');
  const obs = h('input', { type: 'text', maxlength: 300, placeholder: 'observação (opcional)' });
  const avisoSalvar = h('div', { class: 'stack' });
  const registroAtual = (tipo) => {
    const e = E(), { res, rate, tar, iofPct, irPct, amount } = ultimo, sg = sugestoes();
    return criarRegistro({ tipo, dataOperacao: f.dataOp.value || hojeSP(), modo: S.modo, banco: f.banco.value, moeda: f.moeda.value, valor: amount, pais: f.pais.value, natureza: f.natureza.value,
      taxa: { valor: rate.valor, origem: rate.origem, fonte: rate.fonte, dataReferencia: rate.dataReferencia, cotacaoEm: rate.cotacaoEm || null, spreadPct: rate.spread || 0, perspectiva: rate.ponta },
      tributos: { iofPct: iofPct ?? 0, irPct: irPct ?? 0, grossUp: f.gross.checked, iofRegra: sg.iof, irRegra: sg.ir, ajusteManual: e.iofAjustado || e.irAjustado }, tarifas: { brl: val(f.tarifaBRL) ?? 0, fx: val(f.tarifaFx) ?? 0, qtd: val(f.tarFxQtd) ?? 1, taxaTarifa: val(f.tarFxRate), embutida: f.tarEmbutida.checked },
      versaoRegras: VERSAO_REGRAS, resultado: res, observacao: obs.value });
  };
  const bloqueado = () => {
    if (!ultimo) { fill(avisoSalvar, banner('warn', 'Complete a simulação (taxa, valor e tributos) antes de continuar.')); return true; }
    if (E().revisaoPendente && !f.revisei.checked) { fill(avisoSalvar, banner('warn', 'Este modelo exige revisar a taxa, a data e as regras: marque "Revisei" no topo do formulário antes de salvar.')); return true; }
    return false;
  };
  const salvarAtual = () => {
    if (bloqueado()) return;
    const reg = registroAtual(tipoSalvar.value), r = repo.salvar(reg);
    if (r.ok) { fill(avisoSalvar, null); toast(`Salvo como ${TIPOS[reg.tipo].toLowerCase()}, só neste aparelho.`); } else fill(avisoSalvar, [banner('bad', `NÃO foi possível gravar no aparelho (${r.erro}). O registro está só na memória desta sessão: baixe o backup agora.`), h('button', { class: 'btn', type: 'button', onclick: baixarJSON }, 'Baixar backup (JSON)')]);
    pintarOperacoes();
  };
  const compararAgora = () => {
    if (bloqueado()) return;
    RASC.props = [{ banco: f.banco.value || 'Seu banco', taxa: formatCampo(ultimo.rate.valor), iof: numTxt(ultimo.iofPct ?? 3.5), ir: numTxt(ultimo.irPct ?? 0), gross: f.gross.checked, tarBRL: f.tarifaBRL.value, tarFx: f.tarifaFx.value, tarRate: f.tarFxRate.value, liq: '' }, { banco: '', taxa: '', iof: numTxt(ultimo.iofPct ?? 3.5), ir: numTxt(ultimo.irPct ?? 0), gross: f.gross.checked, tarBRL: '0', tarFx: '0', tarRate: '', liq: '' }];
    linhasProp.length = 0; S.painel = 'comparar'; montarPaineis();
  };
  const exportarRelatorio = () => {
    if (bloqueado()) return;
    const u = ultimo, pag = S.modo === 'pagamento', res = u.res, agora = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const linhas = [['Operação', pag ? 'Pagamento ao exterior (envio)' : 'Recebimento de exportação'], ['Data da operação', fmtDay(f.dataOp.value || hojeSP())], ['Moeda e valor', `${fmtNum(u.amount, 2)} ${f.moeda.value}`], ['País / natureza', `${f.pais.value || '—'} / ${f.natureza.value ? (pag ? NATUREZAS : NATUREZAS_RECEBIMENTO)[f.natureza.value].label : '—'}`],
      ['Câmbio utilizado', `R$ ${fmtNum(u.rate.valor, 4)} (${u.rate.rotulo}; fonte ${u.rate.fonte}; ponta ${u.rate.ponta}; taxa de ${fmtDay(u.rate.dataReferencia)})`], ['Valor em reais', brl(res.reais)], ['IOF', `${u.iofPct == null ? 'não definido' : `${fmtNum(u.iofPct, 2)}%`}: ${brl(res.iof)}`],
      ...(pag ? [['IR', `${u.irPct == null ? 'não definido' : `${fmtNum(u.irPct, 2)}%`}: ${brl(res.ir)}`], ['Tarifas informadas', brl(u.tar.total)], [u.parcial ? 'TOTAL ESTIMADO (PARCIAL)' : 'Total estimado (desembolso)', brl(res.total)], ['Valor líquido estimado no destino', `${fmtNum(res.liquidoBeneficiarioMoeda, 2)} ${f.moeda.value}`], ['VET estimado (sem IRRF)', `R$ ${fmtNum(res.custoUnitarioSemIrEstimado, 5)}`], ['Custo total estimado por unidade (com IRRF)', `R$ ${fmtNum(res.custoUnitarioPagadorEstimado, 4)}`]] : [['Tarifas informadas', brl(res.fee)], ['Líquido estimado em reais', brl(res.liquido)]])];
    const rel = h('section', { class: 'relatorio' }, h('h1', null, 'RP Intercontinental: relatório de simulação'), h('p', null, `Gerado em ${agora} (horário de Brasília).`),
      h('div', { class: 'aviso' }, h('strong', null, 'Isto é uma SIMULAÇÃO, não um comprovante bancário. '), 'Os valores são estimativas com as premissas abaixo; a cotação e a confirmação do banco prevalecem. Nada aqui foi validado por contador.'),
      h('table', null, h('tbody', null, linhas.map(([k, v]) => h('tr', null, h('td', null, h('strong', null, k)), h('td', { class: 'v' }, v))))),
      h('h2', null, 'Premissas e custos ainda desconhecidos'), h('ul', null, ...[...premissasNode(u).querySelectorAll('li')].map((li) => h('li', null, li.textContent))),
      h('p', null, `Regras tributárias: versão ${VERSAO_REGRAS}; texto oficial consultado não é validação do caso concreto.`));
    main.append(rel); document.body.classList.add('imprimindo');
    const limpar = () => { rel.remove(); document.body.classList.remove('imprimindo'); window.removeEventListener('afterprint', limpar); };
    window.addEventListener('afterprint', limpar); setTimeout(() => window.print(), 60);
  };
  const criarOperacao = () => {
    if (bloqueado()) return;
    const reg = registroAtual('simulacao'), r = repo.salvar(reg);
    if (!r.ok) toast(`A simulação não pôde ser guardada (${r.erro}); a operação será criada sem o vínculo.`, { erro: true });
    abrirForm({ moedas: active.map((c) => c.code), base: { tipo: S.modo === 'pagamento' ? 'pagar' : 'receber', moeda: f.moeda.value, valor: ultimo.amount, pais: f.pais.value, natureza: f.natureza.value, simulacaoId: r.ok ? reg.id : null,
      etapas: { orcado: { total: S.modo === 'pagamento' ? ultimo.res.total : ultimo.res.liquido, taxa: ultimo.rate.valor, data: f.dataOp.value || hojeSP() }, contratado: null, liquidado: null }, descricao: f.banco.value ? `Operação ${f.banco.value}` : '' }, aoSalvar: () => navegar('operacoes/lista') });
  };
  const salvarModelo = () => {
    const nome = h('input', { type: 'text', maxlength: 80, placeholder: 'ex.: Serviço Paraguai mensal' }), erro = h('span', { class: 'erro-campo', role: 'alert' });
    const dlg = h('dialog', { 'aria-label': 'Salvar como modelo' });
    dlg.append(h('h2', null, 'Salvar como modelo'), h('p', { class: 'small muted' }, 'Guarda moeda, país, natureza, valor e tarifas. A taxa, a data e as regras tributárias NÃO são guardadas: cada nova operação exige revisar.'), field('Nome do modelo', nome, null, null), erro,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => {
        if (!nome.value.trim()) { erro.textContent = 'Dê um nome ao modelo.'; return; }
        gravar(); const r = repoModelos.salvar(criarModelo({ nome: nome.value, estado: { ...E(), modo: S.modo } }));
        if (!r.ok) { erro.textContent = `Não foi possível gravar (${r.erro}).`; return; }
        dlg.close(); toast('Modelo salvo.');
      } }, 'Salvar'), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar')));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal(); nome.focus();
  };

  // ---------- histórico de simulações e cotações ----------
  const opsBox = h('div', { class: 'stack' });
  const baixarJSON = () => baixar(`rp-intercontinental-simulacoes-${hojeSP()}.json`, exportarJSON(repo.listar()), 'application/json');
  const baixarCSV = () => baixar(`rp-intercontinental-simulacoes-${hojeSP()}.csv`, exportarCSV(repo.listar()), 'text/csv;charset=utf-8');
  const impFile = h('input', { type: 'file', accept: 'application/json,.json' }), impOut = h('div', { class: 'stack' });
  impFile.addEventListener('change', async () => {
    const arq = impFile.files[0]; if (!arq) return;
    const r = importarJSON(await arq.text());
    if (!r.ok) { fill(impOut, banner('bad', r.erro)); return; }
    const m = mesclar(repo.listar(), r.registros), g = repo.substituir(m.registros);
    fill(impOut, banner(g.ok ? 'info' : 'warn', `${m.acrescentados} registro(s) importado(s), ${m.repetidos} já existiam, ${r.descartados.length} descartado(s) por dados inválidos${r.descartados.length ? ` (itens ${r.descartados.map((d) => d.indice + 1).join(', ')})` : ''}.${g.ok ? '' : ' Não foi possível gravar no aparelho: baixe o backup.'}`));
    pintarOperacoes();
  });
  function pintarOperacoes() {
    const lista = repo.listar();
    fill(opsBox,
      !repo.persistente ? banner('warn', `O aparelho não está guardando os registros (${repo.ultimoErro || 'armazenamento indisponível'}). Eles existem só nesta sessão: baixe o backup para não perder.`) : null,
      lista.length ? h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Data', 'Tipo', 'Banco', 'Operação', 'Taxa (fonte)', 'IOF / IR', 'Total (R$)', ''].map((x) => h('th', null, x)))),
        h('tbody', null, lista.map((o) => h('tr', null, h('td', null, fmtDay(o.dataOperacao)), h('td', null, TIPOS[o.tipo]), h('td', null, o.banco || '—'),
          h('td', null, `${o.modo === 'pagamento' ? 'Envio' : 'Recebimento'} ${fmtNum(o.valor, 2)} ${o.moeda}${o.pais ? ` · ${o.pais}` : ''}${o.legado ? ' (registro antigo)' : ''}`),
          h('td', { class: 'v' }, `${fmtNum(o.taxa.valor, 4)} (${o.taxa.origem}${o.taxa.dataReferencia ? ` ${fmtDay(o.taxa.dataReferencia)}` : ''})`), h('td', { class: 'v' }, `${fmtNum(o.tributos.iofPct, 2)}% / ${fmtNum(o.tributos.irPct, 2)}%`),
          h('td', { class: 'v' }, o.resultado ? fmtNum(o.resultado.total ?? o.resultado.liquido, 2) : '—'),
          h('td', null, h('button', { class: 'btn small danger', type: 'button', onclick: () => { const copia = o; repo.remover(o.id); pintarOperacoes(); toast('Registro removido.', { acao: { rotulo: 'Desfazer', fn: () => { repo.salvar(copia); pintarOperacoes(); toast('Registro restaurado.'); } } }); } }, 'Remover'))))))) : h('p', { class: 'empty' }, 'Nenhum registro ainda. Salve uma simulação ou uma cotação recebida.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: baixarJSON }, 'Exportar backup (JSON)'), h('button', { class: 'btn', type: 'button', onclick: baixarCSV }, 'Exportar planilha (CSV)'), field('Importar backup (JSON)', impFile)), impOut,
      h('p', { class: 'small muted' }, 'Os registros ficam só neste aparelho (nunca vão para o GitHub nem para os arquivos públicos). Limpar os dados do navegador apaga tudo: faça backup. O backup completo (com operações e modelos) está em Operações > Minhas operações.'));
  }

  // ---------- comparador de bancos ----------
  const linhasProp = [];
  const compOut = h('div', { class: 'stack' }), compBox = h('div', { class: 'stack' });
  const novaProposta = (ini = {}) => {
    const p = { banco: h('input', { type: 'text', maxlength: 60, value: ini.banco || '', placeholder: 'Banco' }), taxa: taxaIn(ini.taxa ?? ''), iof: taxaIn(ini.iof ?? '3,5'), ir: taxaIn(ini.ir ?? '0'), gross: h('input', { type: 'checkbox', checked: ini.gross !== false }), tarBRL: dinheiroIn(ini.tarBRL ?? 0), tarFx: dinheiroIn(ini.tarFx ?? 0), tarRate: taxaIn(ini.tarRate ?? ''), liq: sel([['', '—'], ['D+0', 'D+0'], ['D+1', 'D+1'], ['D+2', 'D+2'], ['outro', 'Outro']], ini.liq || '') };
    for (const el of Object.values(p)) el.addEventListener('input', () => { comparar(); guardarProps(); });
    return p;
  };
  const guardarProps = () => { RASC.props = linhasProp.map((p) => ({ banco: p.banco.value, taxa: p.taxa.value, iof: p.iof.value, ir: p.ir.value, gross: p.gross.checked, tarBRL: p.tarBRL.value, tarFx: p.tarFx.value, tarRate: p.tarRate.value, liq: p.liq.value })); };
  const comparar = () => {
    const amount = ultimo?.amount ?? val(f.valor);
    const props = linhasProp.map((p) => ({ banco: p.banco.value, taxa: val(p.taxa), iofPct: val(p.iof) ?? 0, irPct: val(p.ir) ?? 0, grossUp: p.gross.checked, tarifaBRL: val(p.tarBRL) ?? 0, tarifaFx: val(p.tarFx) ?? 0, tarifaFxRate: val(p.tarRate), liquidacao: p.liq.value }));
    const c = compararPropostas({ modo: S.modo, moeda: f.moeda.value, amount, propostas: props.map((p) => ({ ...p, taxa: p.taxa ?? 0 })) });
    fill(compOut, ...c.avisos.map((a) => banner('warn', a)),
      h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Banco', 'Taxa', 'Impostos (R$)', 'Tarifas (R$)', c.rotuloValor, 'Diferença', 'Prazo', ''].map((x) => h('th', null, x)))),
        h('tbody', null, c.linhas.map((l) => h('tr', { class: l.melhor ? 'melhor' : '' }, h('td', null, l.banco), h('td', { class: 'v' }, l.taxa ? fmtNum(l.taxa, 4) : '—'),
          l.erros ? h('td', { colspan: 5 }, chip('Dados inválidos', 'bad'), ' ', l.erros.map((e) => e.mensagem).join(' ')) : [h('td', { class: 'v' }, fmtNum(l.impostos, 2)), h('td', { class: 'v' }, fmtNum(l.tarifas, 2)), h('td', { class: 'v' }, h('strong', null, fmtNum(l.valor, 2))),
            h('td', { class: 'v' }, l.melhor ? chip(S.modo === 'recebimento' ? 'Maior líquido' : 'Menor desembolso', 'ok') : l.diferenca != null ? `${l.diferenca > 0 ? '+' : ''}${fmtNum(l.diferenca, 2)} (${fmtPct(l.diferencaPct)})` : '—'), h('td', null, l.liquidacao || '—')],
          h('td', null)))))),
      h('p', { class: 'small muted' }, 'Compare propostas recebidas no mesmo momento, para a mesma moeda, valor e beneficiário. Não há integração com bancos: os números são os que você digitou. Em envio, só há vencedor entre propostas em que o beneficiário recebe o mesmo valor.'));
  };
  const salvarProps = () => {
    const amount = ultimo?.amount ?? val(f.valor); let n = 0, falha = null;
    for (const p of linhasProp) {
      const taxa = val(p.taxa); if (!(taxa > 0) || !(amount > 0)) continue;
      const tar = calcularTarifas({ feeBRL: val(p.tarBRL) ?? 0, feeFx: val(p.tarFx) ?? 0, feeFxRate: val(p.tarRate), rate: taxa, moeda: f.moeda.value });
      const params = S.modo === 'pagamento' ? { amount, rate: taxa, iofPct: val(p.iof) ?? 0, irPct: val(p.ir) ?? 0, grossUp: p.gross.checked, fee: tar.total } : { amount, rate: taxa, iofPct: val(p.iof) ?? 0, fee: tar.total };
      const rr = S.modo === 'pagamento' ? trySimulate(params) : trySimulateReceipt(params); if (!rr.ok) continue;
      const g = repo.salvar(criarRegistro({ tipo: 'cotacao', dataOperacao: f.dataOp.value || hojeSP(), modo: S.modo, banco: p.banco.value, moeda: f.moeda.value, valor: amount, pais: f.pais.value, natureza: f.natureza.value, liquidacao: p.liq.value,
        taxa: { valor: taxa, origem: 'proposta do banco', fonte: p.banco.value || 'banco', dataReferencia: f.dataOp.value || hojeSP(), cotacaoEm: null, spreadPct: 0, perspectiva: S.modo === 'pagamento' ? 'venda ao cliente' : 'compra do cliente' },
        tributos: { iofPct: val(p.iof) ?? 0, irPct: val(p.ir) ?? 0, grossUp: p.gross.checked, ajusteManual: true }, tarifas: { brl: val(p.tarBRL) ?? 0, fx: val(p.tarFx) ?? 0, qtd: 1, taxaTarifa: val(p.tarRate), embutida: false }, versaoRegras: VERSAO_REGRAS, resultado: rr.resultado }));
      if (g.ok) n++; else falha = g.erro;
    }
    if (falha) toast(`Não foi possível gravar no aparelho (${falha}). Exporte o backup.`, { erro: true }); else toast(`${n} proposta(s) salva(s) como cotações, só neste aparelho.`);
    pintarOperacoes();
  };
  function montarComparador() {
    if (!linhasProp.length) for (const ini of RASC.props || [{ banco: 'XP' }, { banco: 'Rendimento' }]) linhasProp.push(novaProposta(ini));
    const camposProp = (p, i) => h('div', { class: 'card stack proposta' }, h('div', { class: 'filters' }, field(`Proposta ${i + 1}: banco`, p.banco), field('Taxa oferecida (R$)', p.taxa), field('IOF (%)', p.iof), S.modo === 'pagamento' ? field('IR (%)', p.ir) : null,
      S.modo === 'pagamento' ? h('label', { class: 'check' }, p.gross, 'IR por conta do pagador (gross-up)') : null, field('Tarifa (R$)', p.tarBRL), field('Tarifa em moeda estrangeira', p.tarFx), field('Taxa da tarifa (se outra)', p.tarRate), field('Liquidação', p.liq)));
    fill(compBox, h('p', { class: 'small muted' }, `Operação: ${S.modo === 'pagamento' ? 'envio' : 'recebimento'} de ${fmtNum(ultimo?.amount ?? val(f.valor) ?? 0, 2)} ${f.moeda.value} (valor e moeda do simulador).`), ...linhasProp.map(camposProp),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { linhasProp.push(novaProposta()); guardarProps(); montarComparador(); comparar(); } }, 'Adicionar proposta'), linhasProp.length > 2 ? h('button', { class: 'btn', type: 'button', onclick: () => { linhasProp.pop(); guardarProps(); montarComparador(); comparar(); } }, 'Remover a última') : null,
        h('button', { class: 'btn', type: 'button', onclick: salvarProps }, 'Salvar propostas como cotações')), compOut);
    guardarProps(); comparar();
  }

  // ---------- conferência de confirmação de câmbio ----------
  const cv = RASC.conf;
  const c = { amount: dinheiroIn(cv.amount ?? ''), rate: taxaIn(cv.rate ?? ''), reais: dinheiroIn(cv.reais ?? ''), iof: dinheiroIn(cv.iof ?? ''), ir: dinheiroIn(cv.ir ?? ''), tarBRL: dinheiroIn(cv.tarBRL ?? ''), tarFx: dinheiroIn(cv.tarFx ?? ''), tarQtd: taxaIn(cv.tarQtd ?? ''), tarRate: taxaIn(cv.tarRate ?? ''), total: dinheiroIn(cv.total ?? ''), vet: taxaIn(cv.vet ?? ''), iofPct: taxaIn(cv.iofPct ?? '3,5'), irPct: taxaIn(cv.irPct ?? '0'),
    gross: h('input', { type: 'checkbox', checked: cv.gross !== false }), emb: h('input', { type: 'checkbox', checked: !!cv.emb }), tarMoeda: sel([['', 'mesma moeda da operação'], ...active.map((x) => [x.code, x.code])], cv.tarMoeda || '') };
  const cOut = h('div', { class: 'stack', 'aria-live': 'polite' });
  const ST = { ok: ['Confere', 'ok'], divergente: ['Divergente', 'bad'], incompleto: ['Incompleto', 'warn'], nao_informado: ['Não informado', 'warn'] };
  const conferir = () => {
    for (const [k, el] of Object.entries(c)) cv[k] = el.type === 'checkbox' ? el.checked : el.value;
    const amount = val(c.amount), rate = val(c.rate);
    if (!(amount > 0) || !(rate > 0)) { fill(cOut, h('p', { class: 'muted' }, 'Informe o valor em moeda estrangeira e a taxa da confirmação.')); return; }
    try {
      const r = checkConfirmation({ amount, rate, moeda: f.moeda.value, reais: val(c.reais), iof: val(c.iof), ir: val(c.ir), iofPct: val(c.iofPct) ?? 0, irPct: val(c.irPct) ?? 0, grossUp: c.gross.checked, tarifaBRL: val(c.tarBRL), tarifaFx: val(c.tarFx), tarifaQtd: val(c.tarQtd) ?? 1, tarifaFxRate: val(c.tarRate), tarifaMoeda: c.tarMoeda.value || null, tarifaEmbutida: c.emb.checked, totalBanco: val(c.total), vetBanco: val(c.vet) });
      const rot = { ok: ['Conferência concluída: confere', 'info'], divergente: ['DIVERGÊNCIA encontrada', 'bad'], incompleto: ['Conferência INCOMPLETA: faltam dados', 'warn'] }[r.status];
      fill(cOut, banner(rot[1], rot[0]),
        h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Componente', 'Esperado (R$)', 'Informado pelo banco', 'Diferença', 'Situação'].map((x) => h('th', null, x)))),
          h('tbody', null, r.componentes.map((k) => h('tr', null, h('td', null, k.nome), h('td', { class: 'v' }, k.esperado == null ? '—' : fmtNum(k.esperado, 2)), h('td', { class: 'v' }, k.informado == null ? '—' : fmtNum(k.informado, k.id === 'vet' ? 5 : 2)), h('td', { class: 'v' }, k.diferenca == null ? '—' : `${k.diferenca > 0 ? '+' : ''}${fmtNum(k.diferenca, 2)}`), h('td', null, chip(...ST[k.status])))))),
        ),
        ...r.achados.map((a) => banner(a.nivel === 'erro' ? 'bad' : a.nivel === 'aviso' ? 'warn' : 'info', a.texto)),
        h('p', { class: 'small muted' }, `Esperado: valor em reais ${brl(r.esperado.reais)} · IOF ${brl(r.esperado.iof)} · IR ${brl(r.esperado.ir)} · tarifas ${brl(r.tarifa.total)} · total ${brl(r.esperado.total)}. Conferência aritmética com as alíquotas informadas: não comprova o enquadramento legal.`));
    } catch (e) { fill(cOut, banner('bad', e instanceof CalcError ? e.message : `Erro: ${e.message}`)); }
  };
  for (const el of Object.values(c)) el.addEventListener('input', conferir);
  conferir();

  // ---------- montagem ----------
  const corpo = h('div');
  const painelTabs = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ferramentas do simulador' });
  const PAINEIS = [['simular', 'Simular'], ['comparar', 'Comparar bancos'], ['conferir', 'Conferir confirmação'], ['historico', 'Histórico de simulações']];
  function montarPaineis() {
    fill(painelTabs, PAINEIS.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(S.painel === k), onclick: () => { S.painel = k; montarPaineis(); } }, l)));
    mini.hidden = S.painel !== 'simular' || !ultimo;
    if (S.painel === 'simular') fill(corpo, formSimular());
    else if (S.painel === 'comparar') { montarComparador(); fill(corpo, h('div', { class: 'stack' }, h('h2', null, 'Comparar propostas de bancos'), compBox)); }
    else if (S.painel === 'conferir') fill(corpo, h('div', { class: 'stack' }, h('h2', null, 'Conferir uma confirmação de câmbio'), h('p', { class: 'small muted' }, 'Digite o que o banco informou. Campo vazio significa NÃO informado (não é zero). Informe 0 só se a confirmação mostrar zero.'),
      h('div', { class: 'card stack' }, h('div', { class: 'filters' }, field('Valor em moeda estrangeira', c.amount), field('Taxa de câmbio', c.rate), field('Valor em reais', c.reais), field('IOF cobrado (R$)', c.iof), field('IR cobrado (R$)', c.ir)),
        h('div', { class: 'filters' }, field('Tarifa em reais (R$)', c.tarBRL), field('Tarifa em moeda estrangeira (por cotação/serviço)', c.tarFx, 'ex.: 30, conforme a confirmação'), field('Quantidade', c.tarQtd), field('Moeda da tarifa', c.tarMoeda), field('Taxa de conversão da tarifa', c.tarRate, 'se diferente da operação'), h('label', { class: 'check' }, c.emb, 'Tarifa já embutida na taxa ou descontada do principal')),
        h('div', { class: 'filters' }, field('Total pago em reais (banco)', c.total), field('VET informado pelo banco', c.vet, 'número impresso, sem ajuste'), field('IOF esperado (%)', c.iofPct), field('IR esperado (%)', c.irPct), h('label', { class: 'check' }, c.gross, 'IR com gross-up')), cOut)));
    else { pintarOperacoes(); fill(corpo, h('div', { class: 'stack' }, h('h2', null, 'Histórico de simulações e cotações'), opsBox)); }
  }

  function formSimular() {
    const rec = S.modo === 'recebimento';
    const passo = (n, titulo, ...filhos) => h('section', { class: 'passo' }, h('div', { class: 'passo-head' }, h('span', { class: 'passo-n', 'aria-hidden': 'true' }, String(n)), h('h3', null, titulo)), ...filhos);
    return h('div', { class: 'sim' },
      h('div', { class: 'sim-result' }, outReg, h('div', { class: 'card stack salvar' }, h('h3', null, 'Ações'),
        h('div', { class: 'filters' }, field('Registrar como', tipoSalvar), field('Observação', obs), h('button', { class: 'btn primary', type: 'button', onclick: salvarAtual }, 'Salvar')), avisoSalvar,
        h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: compararAgora }, 'Comparar bancos'), h('button', { class: 'btn small', type: 'button', onclick: exportarRelatorio }, 'Exportar relatório'), h('button', { class: 'btn small', type: 'button', onclick: criarOperacao }, 'Criar operação'), h('button', { class: 'btn small', type: 'button', onclick: salvarModelo }, 'Salvar como modelo')))),
      h('div', { class: 'sim-form' },
        h('div', { class: 'card stack' }, notas.revisao,
          passo(1, 'Operação e valor', h('div', { class: 'filters' }, field('Tipo de operação', f.modo), rec ? null : field('Informar', f.modoValor), rec || f.modoValor.value === 'enviar' ? field('Valor em moeda estrangeira', f.valor, null, 'valor') : field('Valor que o destinatário recebe (líquido)', f.liquidoAlvo, 'Na moeda escolhida', 'liquidoAlvo'), field('Banco (opcional)', f.banco)), derivado),
          passo(2, 'Moeda, país, data e natureza', h('div', { class: 'filters' }, field('Moeda', f.moeda), field('País', f.pais), field('Natureza do pagamento', f.natureza), field('Data da operação', f.dataOp, 'define taxa e regras vigentes')), notas.viagem),
          passo(3, 'Câmbio, tributos e tarifas',
            h('div', { class: 'filters' }, field('Taxa de referência', f.fonteTaxa), field('Taxa do banco (se informar)', f.taxaManual, null, 'taxaManual')), notas.taxa,
            h('div', { class: 'filters' }, h('div', { class: 'field-regra' }, field('IOF (%)', f.iof, null, 'iof'), h('div', { class: 'row small' }, chipsIof, h('button', { class: 'btn small', type: 'button', onclick: usarSugestao('iof') }, 'Usar sugestão'))),
              rec ? null : [h('div', { class: 'field-regra' }, field('IR (%)', f.ir, null, 'ir'), h('div', { class: 'row small' }, chipsIr, h('button', { class: 'btn small', type: 'button', onclick: usarSugestao('ir') }, 'Usar sugestão'))), h('label', { class: 'check' }, f.gross, 'IR por conta do pagador (gross-up)', ajuda('Gross-up: você paga o imposto além do valor enviado, e o beneficiário recebe o valor cheio. Sem gross-up, o imposto sai do valor bruto.'))]),
            notas.regras, h('div', { class: 'filters' }, field('Tarifa em reais (R$)', f.tarifaBRL, null, 'tarifaBRL')),
            h('details', { class: 'avancado' }, h('summary', null, 'Opções avançadas', chipAvancado),
              h('div', { class: 'filters' }, field('Spread do banco sobre a referência (%)', f.spread, 'Só vale para PTAX/comercial/turismo', 'spread'), field('Predefinição', f.preset)), notas.preset,
              h('div', { class: 'filters' }, field('Tarifa em moeda estrangeira (por cotação/serviço)', f.tarifaFx, 'ex.: 30; confirme com o banco se é por cotação', 'tarifaFx'), field('Nº de cotações/serviços', f.tarFxQtd), field('Taxa de conversão da tarifa', f.tarFxRate, 'vazio = taxa da operação', 'tarFxRate'), h('label', { class: 'check' }, f.tarEmbutida, 'Tarifa já embutida na taxa ou descontada do principal (não somar)')),
              rec ? null : h('div', { class: 'stack' }, h('div', { class: 'filters' }, h('label', { class: 'check' }, f.outros, 'Estimar CIDE/PIS/Cofins (a conferência padrão é só IRRF + IOF)')), h('div', { class: 'filters' }, field('CIDE (%)', f.cide), field('PIS-imp. (%)', f.pis), field('Cofins-imp. (%)', f.cofins), field('ISS (%)', f.iss, 'padrão 0: preferência operacional, não afirma que a obrigação não exista')))),
          ),
          passo(4, 'Resultado e conferência', h('p', { class: 'small muted' }, 'O resultado aparece ao lado (no celular, acima dos campos e no resumo fixo). Salve, compare bancos ou exporte um relatório; depois confira a confirmação do banco na aba "Conferir confirmação".')),
        ),
        h('div', { class: 'card stack' }, h('h3', null, 'Ler uma invoice'), h('p', { class: 'small muted' }, 'Anexe o PDF (com texto) ou cole o texto. A leitura é feita neste aparelho: o arquivo não é enviado nem salvo. A invoice não define o enquadramento tributário.'),
          h('div', { class: 'filters' }, field('Arquivo', invFile), field('Texto da invoice', invText), h('button', { class: 'btn primary', type: 'button', onclick: () => revisarInvoice(parseInvoice(invText.value)) }, 'Ler texto colado')), invOut)));
  }

  // teclado aberto no celular: o resumo fixo some para não cobrir campos nem o teclado
  if (!tecladoOuvindo && globalThis.visualViewport) { tecladoOuvindo = true; const vv = globalThis.visualViewport; const t = () => document.body.classList.toggle('teclado', window.innerHeight - vv.height > 150); vv.addEventListener('resize', t); }
  if ('IntersectionObserver' in globalThis) new IntersectionObserver((es) => mini.classList.toggle('oculto', es.some((e) => e.isIntersecting)), { threshold: 0.2 }).observe(outReg); // resumo fixo só quando o resultado saiu da tela

  fill(main,
    h('h1', null, 'Simulador de remessa'),
    h('p', { class: 'lead' }, 'Estime o custo de pagar ou receber do exterior antes de o banco responder. As regras mostram data de vigência, dispositivo, grau de confiança e condições; nada foi validado por contador. Cada modo (envio e recebimento) guarda os próprios tributos.'),
    painelTabs, corpo, mini);
  carregar(); aplicarSugestoes(); montarPaineis(); recalcular();
}
