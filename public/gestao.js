// Operações a pagar e a receber, exposição por moeda e modelos. Tudo privado: fica só neste aparelho (localStorage).
import { h, fill, fmtNum, fmtPct, fmtDay, fmtDT } from './lib.js';
import { parseBR, formatBR } from './dinheiro.js';
import { toast, baixar } from './ui.js';
import { criarCompromisso, validarCompromisso, mudarSituacao, compararEtapas, adicionarDivergencia, exposicao, exportarCSVCompromissos, criarColecao, validarModelo, exportarBackup, importarBackup,
  TIPOS, SITUACOES, TRANSICOES, ETAPAS, CHAVE_COMPROMISSOS, CHAVE_MODELOS } from './compromissos.js';
import { criarRepositorio, mesclar } from './operacoes.js';

const armazenamento = () => globalThis.localStorage || { getItem: () => null, setItem() { throw new Error('sem armazenamento'); } };
export const repoComp = criarColecao(armazenamento(), CHAVE_COMPROMISSOS, validarCompromisso);
export const repoModelos = criarColecao(armazenamento(), CHAVE_MODELOS, validarModelo);
export const repoOps = criarRepositorio(armazenamento());
export const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const brl = (v) => `R$ ${fmtNum(v, 2)}`;
const sel = (opts, valor) => h('select', null, opts.map(([v, l]) => h('option', { value: v, selected: v === valor }, l)));
const field = (rot, el, erro) => h('label', { class: 'field' }, rot, el, erro);
const txtIn = (v = '', extra = {}) => h('input', { type: 'text', value: v, maxlength: 120, ...extra });
const moneyIn = (v = '', extra = {}) => { const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'num', value: v === '' || v == null ? '' : formatBR(v, 2), ...extra }); el.addEventListener('blur', () => { const n = parseBR(el.value); if (Number.isFinite(n)) el.value = formatBR(n, 2); }); return el; };
const taxaIn = (v = '') => { const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'num', value: v === '' || v == null ? '' : String(v).replace('.', ',') }); return el; };

/** Persistência com aviso: nunca anuncia sucesso antes de gravar; se falhar, o erro fica na tela até ser dispensado. */
function gravar(r, msgOk, acao) {
  if (r.ok) { toast(msgOk, acao ? { acao } : {}); return true; }
  toast(`Não foi possível gravar neste aparelho (${r.erro}). Exporte um backup para não perder os dados.`, { erro: true });
  return false;
}

// ---------- formulário de operação ----------
export function abrirForm({ existente = null, base = {}, moedas = [], aoSalvar = () => {} }) {
  const dlg = h('dialog', { 'aria-label': existente ? 'Editar operação' : 'Nova operação' });
  const e = existente || {};
  const tipo = sel(Object.entries(TIPOS), e.tipo || base.tipo || 'pagar'), situ = sel(Object.entries(SITUACOES), e.situacao || 'rascunho');
  const desc = txtIn(e.descricao || base.descricao || '', { placeholder: 'ex.: Invoice 1234' }), contra = txtIn(e.contraparte || base.contraparte || ''), inst = txtIn(e.instituicao || base.instituicao || '', { placeholder: 'ex.: XP, Rendimento' });
  const moeda = sel(moedas.map((m) => [m, m]), e.moeda || base.moeda || moedas[0]), valor = moneyIn(e.valor ?? base.valor ?? ''), venc = h('input', { type: 'date', value: e.vencimento || base.vencimento || '' });
  const pais = txtIn(e.pais || base.pais || ''), obs = h('textarea', { rows: 2, maxlength: 300 }, e.observacao || '');
  const erros = { descricao: h('span', { class: 'erro-campo', role: 'alert' }), valor: h('span', { class: 'erro-campo', role: 'alert' }), vencimento: h('span', { class: 'erro-campo', role: 'alert' }), moeda: h('span', { class: 'erro-campo', role: 'alert' }) };
  const geral = h('div');
  const salvar = () => {
    for (const k of Object.keys(erros)) erros[k].textContent = '';
    const v = parseBR(valor.value);
    const c = criarCompromisso({ ...e, id: e.id, tipo: tipo.value, descricao: desc.value, contraparte: contra.value, instituicao: inst.value, moeda: moeda.value, valor: Number.isFinite(v) ? v : NaN, vencimento: venc.value,
      situacao: e.situacao || situ.value, pais: pais.value, natureza: e.natureza || base.natureza || '', simulacaoId: e.simulacaoId || base.simulacaoId || null, observacao: obs.value, etapas: e.etapas || base.etapas, divergencias: e.divergencias, criadoEm: e.criadoEm, historico: e.historico });
    if (!existente && situ.value !== 'rascunho') c.situacao = 'rascunho'; // situações além de rascunho exigem os dados da etapa: use o detalhe da operação
    const val = validarCompromisso(c);
    if (!val.ok) {
      const m = val.erros.join(' ');
      if (/identificação/i.test(m)) erros.descricao.textContent = 'Informe uma identificação (descrição curta).';
      if (/valor/i.test(m)) erros.valor.textContent = Number.isNaN(v) ? 'Use apenas números, por exemplo 1.234,56.' : 'Informe um valor maior que zero.';
      if (/vencimento/i.test(m)) erros.vencimento.textContent = 'Informe o vencimento.';
      if (/moeda/i.test(m)) erros.moeda.textContent = 'Escolha a moeda.';
      fill(geral, h('div', { class: 'banner bad', role: 'alert' }, 'Corrija os campos marcados para salvar.'));
      return;
    }
    const r = repoComp.salvar(c);
    if (!gravar(r, existente ? 'Operação atualizada.' : 'Operação salva.')) { fill(geral, h('div', { class: 'banner bad', role: 'alert' }, `Não foi possível gravar: ${r.erro}. Os dados continuam nesta janela.`)); return; }
    dlg.close(); aoSalvar(c);
  };
  dlg.append(h('div', { class: 'row' }, h('h2', { class: 'grow' }, existente ? 'Editar operação' : 'Nova operação'), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
    h('div', { class: 'filters' }, field('Tipo', tipo), field('Identificação', desc, erros.descricao), field('Contraparte', contra), field('Instituição', inst)),
    h('div', { class: 'filters' }, field('Moeda', moeda, erros.moeda), field('Valor', valor, erros.valor), field('Vencimento', venc, erros.vencimento), field('País (opcional)', pais)),
    existente ? null : h('p', { class: 'small muted' }, 'A operação nasce como rascunho. Depois você registra orçamento, contratação e liquidação no detalhe.'),
    field('Observação', obs), geral,
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: salvar }, 'Salvar'), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancelar')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal(); desc.focus();
}

// ---------- detalhe: situação, etapas e conferência ----------
export function abrirDetalhe({ id, aoMudar = () => {}, navegar = () => {} }) {
  const c0 = repoComp.obter(id);
  if (!c0) return;
  const dlg = h('dialog', { 'aria-label': `Operação ${c0.descricao}` });
  const corpo = h('div', { class: 'stack' });
  const atualizar = (c) => { const r = repoComp.salvar(c); if (!r.ok) { toast(`Não foi possível gravar (${r.erro}).`, { erro: true }); return false; } aoMudar(); pintar(); return true; };
  const etapaForm = (c, chave) => {
    const e = c.etapas[chave] || {};
    const total = moneyIn(e.total ?? ''), taxa = taxaIn(e.taxa ?? ''), data = h('input', { type: 'date', value: e.data || '' }), conf = txtIn(e.confirmacao || '', { placeholder: 'nº da confirmação (opcional)' });
    const erro = h('span', { class: 'erro-campo', role: 'alert' });
    const gravarEtapa = () => {
      erro.textContent = '';
      const t = parseBR(total.value), tx = parseBR(taxa.value, { milhar: false });
      if (!Number.isFinite(t) || t < 0) { erro.textContent = 'Informe o total em reais (use 1.234,56).'; return; }
      if (taxa.value.trim() !== '' && !(tx > 0)) { erro.textContent = 'A taxa precisa ser um número maior que zero.'; return; }
      const nova = { total: t, taxa: tx > 0 ? tx : null, data: data.value || null, ...(chave === 'contratado' ? { confirmacao: conf.value } : {}) };
      if (atualizar({ ...c, etapas: { ...c.etapas, [chave]: nova }, atualizadoEm: new Date().toISOString() })) toast(`${ETAPAS[chave]} registrado.`);
    };
    return h('div', { class: 'card stack' }, h('h3', null, ETAPAS[chave]), field('Total em reais', total, erro), field('Taxa', taxa), field('Data', data), chave === 'contratado' ? field('Confirmação', conf) : null, h('button', { class: 'btn small', type: 'button', onclick: gravarEtapa }, 'Registrar'));
  };
  function pintar() {
    const c = repoComp.obter(id);
    if (!c) { dlg.close(); return; }
    const prox = TRANSICOES[c.situacao];
    const linhas = compararEtapas(c);
    const nota = h('input', { type: 'text', maxlength: 300, placeholder: 'Explique a diferença (ex.: spread do banco, tarifa não prevista)' });
    const par = sel(linhas.map((l) => [`${l.de}-${l.para}`, l.rotulo]), linhas[0] ? `${linhas[0].de}-${linhas[0].para}` : '');
    fill(corpo,
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, c.descricao), h('span', { class: 'badge-sit', 'data-s': c.situacao }, SITUACOES[c.situacao]), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
      h('p', { class: 'small muted' }, `${TIPOS[c.tipo]} · ${fmtNum(c.valor, 2)} ${c.moeda} · vence em ${fmtDay(c.vencimento)}${c.contraparte ? ` · ${c.contraparte}` : ''}${c.instituicao ? ` · ${c.instituicao}` : ''}`),
      prox.length ? h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Mudar situação:'), ...prox.map((s) => h('button', { class: 'btn small', type: 'button', onclick: () => {
        const r = mudarSituacao(c, s);
        if (!r.ok) { toast(r.erro, { erro: true }); return; }
        if (atualizar(r.compromisso)) toast(`Situação: ${SITUACOES[s]}.`);
      } }, SITUACOES[s]))) : h('p', { class: 'small muted' }, 'Situação final: não há próximas etapas.'),
      h('div', { class: 'etapas' }, etapaForm(c, 'orcado'), etapaForm(c, 'contratado'), etapaForm(c, 'liquidado')),
      h('h3', null, 'Orçamento, contratação e liquidação'),
      linhas.length ? h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Comparação', 'De (R$)', 'Para (R$)', 'Diferença (R$)', 'Diferença (%)', 'Explicação'].map((x) => h('th', null, x)))),
        h('tbody', null, linhas.map((l) => h('tr', null, h('td', null, l.rotulo), h('td', { class: 'v' }, fmtNum(l.base, 2)), h('td', { class: 'v' }, fmtNum(l.final, 2)), h('td', { class: 'v' }, `${l.diferenca > 0 ? '+' : ''}${fmtNum(l.diferenca, 2)}`), h('td', { class: 'v' }, l.pct == null ? '—' : fmtPct(l.pct)),
          h('td', null, l.divergente ? (l.explicada ? l.explicacoes.join(' · ') : h('span', { class: 'chip warn' }, 'Divergência sem explicação')) : h('span', { class: 'muted' }, 'sem diferença relevante'))))))) : h('p', { class: 'empty' }, 'Registre ao menos duas etapas para comparar.'),
      linhas.some((l) => l.divergente) ? h('div', { class: 'filters' }, field('Etapas', par), field('Explicação da divergência', nota), h('button', { class: 'btn', type: 'button', onclick: () => {
        if (!nota.value.trim()) { toast('Escreva a explicação antes de registrar.', { erro: true }); return; }
        if (atualizar(adicionarDivergencia(c, par.value, nota.value))) toast('Explicação registrada.');
      } }, 'Registrar explicação')) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); abrirForm({ existente: repoComp.obter(id), moedas: [c.moeda], aoSalvar: () => aoMudar() }); } }, 'Editar dados'), h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); navegar('conferir'); } }, 'Conferir confirmação do banco'),
        h('button', { class: 'btn danger', type: 'button', onclick: () => {
          const copia = repoComp.obter(id); repoComp.remover(id); dlg.close(); aoMudar();
          toast('Operação excluída.', { acao: { rotulo: 'Desfazer', fn: () => { repoComp.salvar(copia); aoMudar(); toast('Operação restaurada.'); } } });
        } }, 'Excluir')));
  }
  dlg.append(corpo); dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); pintar(); dlg.showModal();
}

// ---------- lista de operações ----------
export async function viewOperacoes(main, ctx) {
  const { banner, moedas, regras, abrirNova } = ctx;
  const F = ctx.state.filtrosOps ||= { tipo: '', situacao: '', moeda: '', q: '' };
  const lista = h('div'), aviso = h('div');
  const pintar = () => {
    let l = repoComp.listar().filter((c) => (!F.tipo || c.tipo === F.tipo) && (!F.situacao || c.situacao === F.situacao) && (!F.moeda || c.moeda === F.moeda) && (!F.q || `${c.descricao} ${c.contraparte} ${c.instituicao}`.toLowerCase().includes(F.q.toLowerCase())));
    fill(aviso, !repoComp.persistente ? banner('warn', `Este aparelho não está guardando as operações (${repoComp.ultimoErro || 'armazenamento indisponível'}). Elas existem só nesta sessão: exporte o backup.`) : null);
    fill(lista, l.length ? h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Vencimento', 'Tipo', 'Identificação', 'Valor', 'Situação', 'Orçado (R$)', 'Contratado (R$)', 'Liquidado (R$)', ''].map((x) => h('th', null, x)))),
      h('tbody', null, l.map((c) => h('tr', null, h('td', null, fmtDay(c.vencimento)), h('td', null, TIPOS[c.tipo]), h('td', null, h('strong', null, c.descricao), h('div', { class: 'small muted' }, [c.contraparte, c.instituicao].filter(Boolean).join(' · '))),
        h('td', { class: 'v' }, `${fmtNum(c.valor, 2)} ${c.moeda}`), h('td', null, h('span', { class: 'badge-sit', 'data-s': c.situacao }, SITUACOES[c.situacao])),
        ...['orcado', 'contratado', 'liquidado'].map((k) => h('td', { class: 'v' }, c.etapas[k] ? fmtNum(c.etapas[k].total, 2) : '—')),
        h('td', null, h('button', { class: 'btn small', type: 'button', onclick: () => abrirDetalhe({ id: c.id, aoMudar: pintar, navegar: ctx.navegar }) }, 'Abrir'))))))) :
      h('div', { class: 'empty' }, repoComp.listar().length ? 'Nenhuma operação com esses filtros.' : h('div', { class: 'stack' }, h('p', null, 'Você ainda não cadastrou operações a pagar ou a receber.'), h('p', { class: 'small' }, 'Cadastre uma operação (com moeda, valor e vencimento) para acompanhar a exposição e os vencimentos. Os dados ficam só neste aparelho.'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => abrirForm({ moedas, aoSalvar: pintar }) }, 'Cadastrar a primeira operação'))));
  };
  const impFile = h('input', { type: 'file', accept: 'application/json,.json' }), impOut = h('div', { class: 'stack' });
  impFile.addEventListener('change', async () => {
    const arq = impFile.files[0]; if (!arq) return;
    const r = importarBackup(await arq.text());
    if (!r.ok) { fill(impOut, banner('bad', r.erro)); return; }
    const mc = mesclar(repoComp.listar(), r.compromissos), mm = mesclar(repoModelos.listar(), r.modelos), mo = mesclar(repoOps.listar(), r.operacoes);
    const ok = [repoComp.substituir(mc.registros), repoModelos.substituir(mm.registros), repoOps.substituir(mo.registros)].every((x) => x.ok);
    let nr = 0; if (r.regras.length) { const atual = regras.ler(); const ids = new Set(atual.map((x) => x.id)); const novas = r.regras.filter((x) => !ids.has(x.id)); nr = novas.length; regras.gravar([...atual, ...novas]); }
    fill(impOut, banner(ok ? 'info' : 'warn', `Importado: ${mc.acrescentados} operação(ões), ${mm.acrescentados} modelo(s), ${mo.acrescentados} simulação(ões)/cotação(ões) e ${nr} regra(s) de taxa. ${mc.repetidos + mm.repetidos + mo.repetidos} já existiam e foram mantidos. ${r.descartados.length} registro(s) descartado(s) por dados inválidos.${ok ? '' : ' Não foi possível gravar tudo no aparelho: exporte o backup.'}`));
    pintar();
  });
  const backup = () => baixar(`rp-intercontinental-backup-${hojeSP()}.json`, exportarBackup({ operacoes: repoOps.listar(), compromissos: repoComp.listar(), modelos: repoModelos.listar(), regras: regras.ler() }), 'application/json');
  fill(main,
    h('h1', null, 'Minhas operações'),
    h('p', { class: 'lead' }, 'Compromissos a pagar e a receber, com vencimento, situação e conferência entre orçamento, contratação e liquidação. Tudo fica só neste aparelho.'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => abrirForm({ moedas, aoSalvar: pintar }) }, 'Nova operação'), h('button', { class: 'btn', type: 'button', onclick: () => baixar(`rp-intercontinental-operacoes-${hojeSP()}.csv`, exportarCSVCompromissos(repoComp.listar()), 'text/csv;charset=utf-8') }, 'Exportar CSV'), h('button', { class: 'btn', type: 'button', onclick: backup }, 'Exportar backup')),
    h('div', { class: 'filters mt3' }, field('Tipo', sel([['', 'Todos'], ...Object.entries(TIPOS)], F.tipo)), field('Situação', sel([['', 'Todas'], ...Object.entries(SITUACOES)], F.situacao)), field('Moeda', sel([['', 'Todas'], ...moedas.map((m) => [m, m])], F.moeda)), field('Buscar', txtIn(F.q, { placeholder: 'descrição ou contraparte' })),
      field('Importar backup', impFile)),
    impOut, aviso, lista, h('p', { class: 'small muted' }, 'CSV e backup incluem dados privados: guarde-os em local seguro. Nada é enviado a nenhum serviço.'));
  const ctrls = main.querySelectorAll('.filters select, .filters input[type=text]');
  const chaves = ['tipo', 'situacao', 'moeda', 'q'];
  ctrls.forEach((el, i) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { F[chaves[i]] = el.value; pintar(); }));
  pintar();
  if (abrirNova) abrirForm({ moedas, aoSalvar: pintar });
}

// ---------- exposição por moeda ----------
export async function viewExposicao(main, ctx) {
  const { banner, taxas } = ctx;
  const lista = repoComp.listar();
  const e = exposicao({ compromissos: lista, taxas });
  const tipoTaxa = (m) => (m.taxa ? `${fmtNum(m.taxa.valor, 4)} (${m.taxa.fonte}, ${m.taxa.data ? fmtDay(m.taxa.data) : '—'})` : 'sem taxa');
  fill(main, h('h1', null, 'Exposição por moeda'),
    h('p', { class: 'lead' }, 'Compromissos em aberto (rascunho, aguardando cotação e contratadas) consolidados por moeda e período. Liquidadas e canceladas ficam de fora.'),
    !lista.length ? h('div', { class: 'empty' }, h('p', null, 'Sem operações cadastradas: não há exposição para mostrar.'), h('a', { class: 'btn primary', href: '#/operacoes/nova' }, 'Cadastrar operação')) : [
      e.semTaxa.length ? banner('warn', `Sem taxa de conversão para ${e.semTaxa.join(', ')}: essas moedas aparecem em moeda original, sem valor em reais.`) : null,
      h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Moeda', 'A pagar', 'A receber', 'Líquida', 'Taxa usada (fonte, data)', 'Líquida em R$'].map((x, i) => h('th', { class: i > 0 && i < 4 || i === 5 ? 'v' : '' }, x)))),
        h('tbody', null, e.porMoeda.map((m) => h('tr', null, h('td', null, h('strong', null, m.moeda)), h('td', { class: 'v' }, fmtNum(m.pagar, 2)), h('td', { class: 'v' }, fmtNum(m.receber, 2)), h('td', { class: 'v' }, `${m.liquida > 0 ? '+' : ''}${fmtNum(m.liquida, 2)}`), h('td', null, tipoTaxa(m)), h('td', { class: 'v' }, m.brl ? brl(m.brl.liquida) : '—')))))),
      h('h2', null, 'Cenários de variação da taxa'),
      h('p', { class: 'small muted' }, 'Efeito, em reais, sobre a posição líquida (a receber menos a pagar). São cenários, não previsões; usam a taxa e a data indicadas acima.'),
      ...e.porMoeda.filter((m) => m.cenarios.length).map((m) => h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('caption', { class: 'small muted legenda' }, `${m.moeda}: posição líquida ${fmtNum(m.liquida, 2)} ${m.moeda}, taxa ${tipoTaxa(m)}`),
        h('thead', null, h('tr', null, ['Variação da taxa', 'Taxa (R$)', 'Líquida em R$', 'Diferença (R$)'].map((x, i) => h('th', { class: i ? 'v' : '' }, x)))),
        h('tbody', null, m.cenarios.map((c) => h('tr', null, h('td', null, fmtPct(c.variacaoPct)), h('td', { class: 'v' }, fmtNum(c.taxa, 4)), h('td', { class: 'v' }, fmtNum(c.liquida, 2)), h('td', { class: 'v exp-cenario' }, `${c.diferenca > 0 ? '+' : ''}${fmtNum(c.diferenca, 2)}`))))))),
      h('h2', null, 'Por período de vencimento'),
      h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Mês', 'Moeda', 'A pagar', 'A receber'].map((x, i) => h('th', { class: i > 1 ? 'v' : '' }, x)))),
        h('tbody', null, e.porPeriodo.map((p) => h('tr', null, h('td', null, `${p.mes.slice(5)}/${p.mes.slice(0, 4)}`), h('td', null, p.moeda), h('td', { class: 'v' }, fmtNum(p.pagar, 2)), h('td', { class: 'v' }, fmtNum(p.receber, 2))))))),
    ]);
}

// ---------- modelos ----------
export async function viewModelos(main, ctx) {
  const { navegar } = ctx;
  const box = h('div');
  const pintar = () => {
    const l = repoModelos.listar();
    fill(box, l.length ? h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Modelo', 'Operação', 'Moeda e país', 'Natureza', ''].map((x) => h('th', null, x)))),
      h('tbody', null, l.map((m) => h('tr', null, h('td', null, h('strong', null, m.nome)), h('td', null, m.estado.modo === 'recebimento' ? 'Recebimento' : 'Envio'), h('td', null, [m.estado.moeda, m.estado.pais].filter(Boolean).join(' · ') || '—'), h('td', null, m.estado.natureza || '—'),
        h('td', null, h('div', { class: 'row' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => navegar('modelo', m) }, 'Usar'), h('button', { class: 'btn small danger', type: 'button', onclick: () => {
          const copia = m; repoModelos.remover(m.id); pintar(); toast('Modelo excluído.', { acao: { rotulo: 'Desfazer', fn: () => { repoModelos.salvar(copia); pintar(); toast('Modelo restaurado.'); } } });
        } }, 'Excluir')))))))) :
      h('div', { class: 'empty' }, h('p', null, 'Nenhum modelo salvo.'), h('p', { class: 'small' }, 'No Simulador, preencha uma operação recorrente e use "Salvar como modelo". Ao usar um modelo, a taxa, a data e as regras precisam ser revisadas de novo.')));
  };
  fill(main, h('h1', null, 'Modelos'), h('p', { class: 'lead' }, 'Configurações de operações recorrentes. O modelo guarda moeda, país, natureza, valor e tarifas; taxa, data e regras tributárias nunca são reaproveitadas: cada nova operação exige revisão.'), box);
  pintar();
}
