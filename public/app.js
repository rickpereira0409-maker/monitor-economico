import { fill, h, s, ext, api, initMode, fmtNum, fmtPct, fmtDT, fmtD, fmtDay, ago, sparkline, lineChart, getOffline } from './lib.js';
import { applyLive, livePairs, refreshFreshness, marketStatusClient } from './static-api.js';
import { criarRegra, validarRegra, avaliarTodas, regraParaSettings, DIRECOES } from './alertas-taxa.js';
import { feriadosNacionais, motivoNaoUtil } from './calendario.js';
import { PAISES_LISTA, NATUREZAS, STATUS, FONTES, OUTROS, EXPORTACAO, IBS_CBS, sugerirIR, sugerirIOF } from './tributos.js';
import { viewSimulador as montarSimulador } from './simulador.js';
import { viewOperacoes as montarOperacoes, viewExposicao as montarExposicao, viewModelos as montarModelos } from './gestao.js';
import { viewInicio as montarInicio } from './inicio.js';
import { toast } from './ui.js';

const CH_LABEL = { inapp: 'No painel', email: 'E-mail', telegram: 'Telegram', ntfy: 'Celular (ntfy)' };

const app = document.getElementById('app');
const state = { meta: null, status: null, prefs: null, fxType: {}, news: { level: '', direction: '', topic: '', q: '', official: false }, legis: null, timer: null, live: null, static: false };

const DIR = { alta: 'Pressão de ALTA sobre o dólar', baixa: 'Pressão de BAIXA sobre o dólar', incerto: 'Efeito incerto sobre o dólar' };
const LEVEL = { alta: 'Relevância alta', media: 'Relevância média', baixa: 'Relevância baixa' };
const SETORES = ['Indústria', 'Comércio', 'Serviços', 'Agropecuária', 'Construção', 'Transporte e logística', 'Tecnologia', 'Saúde', 'Educação', 'Financeiro', 'Energia e combustíveis'];
const KINDS = { cambio: 'Câmbio', noticia: 'Notícia', legislacao: 'Legislação', prazo: 'Prazo', resumo: 'Resumo', fonte: 'Fonte de dados' };
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const term = (name, label) => {
  const tip = state.meta?.glossary?.[name];
  return tip ? h('abbr', { class: 'term', title: tip, tabindex: 0 }, label || name) : (label || name);
};
const chip = (text, cls = '') => h('span', { class: `chip ${cls}` }, text);
const banner = (cls, ...kids) => h('div', { class: `banner ${cls}`, role: cls === 'bad' ? 'alert' : 'status' }, ...kids);
const demoChip = () => chip('DEMONSTRAÇÃO', 'demo');
const errBox = (e) => banner('bad', `Não foi possível carregar: ${e.message}`);

async function toggleFav(kind, ref, on) { await api('/favorites', { method: 'POST', body: { kind, ref: String(ref), on } }); }
function favBtn(kind, ref, initial) {
  let on = initial;
  const b = h('button', { class: 'icon-btn', type: 'button', 'aria-pressed': String(on), title: 'Favoritar', 'aria-label': 'Favoritar' }, on ? '★' : '☆');
  b.addEventListener('click', async () => {
    try { on = !on; await toggleFav(kind, ref, on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '★' : '☆'; } catch (e) { on = !on; alert(e.message); }
  });
  return b;
}

// =============== Estrutura ===============
const AREAS = {
  inicio: { rotulo: 'Início', icone: 'inicio', cor: 'mercado', subs: [] },
  mercado: { rotulo: 'Mercado', icone: 'moedas', cor: 'mercado', subs: [['cotacoes', 'Cotações'], ['noticias', 'Notícias']] },
  operacoes: { rotulo: 'Operações', icone: 'simulador', cor: 'operacoes', subs: [['simulador', 'Simulador'], ['lista', 'Minhas operações'], ['exposicao', 'Exposição'], ['modelos', 'Modelos']] },
  tributos: { rotulo: 'Tributos', icone: 'tributos', cor: 'tributos', subs: [['paises', 'Por país'], ['legislacao', 'Legislação'], ['agenda', 'Agenda e prazos']] },
  mais: { rotulo: 'Mais', icone: 'config', cor: 'config', subs: [['alertas', 'Alertas'], ['favoritos', 'Favoritos'], ['config', 'Configurações']] },
};
const PADRAO = { mercado: 'cotacoes', operacoes: 'simulador', tributos: 'paises', mais: 'alertas' };
// Endereços antigos continuam valendo (links de alertas, favoritos salvos, atalhos instalados).
const ALIAS = { moedas: 'mercado/cotacoes', noticias: 'mercado/noticias', legislacao: 'tributos/legislacao', agenda: 'tributos/agenda', simulador: 'operacoes/simulador', alertas: 'mais/alertas', favoritos: 'mais/favoritos', config: 'mais/config', tributos: 'tributos/paises' };

function resolverRota(hash) {
  let p = String(hash || '').replace(/^#\/?/, '').split('?')[0].replace(/\/$/, '');
  if (!p) p = 'inicio';
  if (ALIAS[p]) p = ALIAS[p];
  let [a, b] = p.split('/');
  let nova = false;
  if (p === 'operacoes/nova') { a = 'operacoes'; b = 'lista'; nova = true; }
  if (!AREAS[a]) { a = 'inicio'; b = ''; }
  if (a !== 'inicio' && !AREAS[a].subs.some(([k]) => k === b)) b = PADRAO[a];
  const cor = b === 'agenda' ? 'agenda' : AREAS[a].cor;
  return { area: a, sub: b || '', chave: b ? `${a}/${b}` : a, cor, nova };
}
const subRotulo = (a, b) => (AREAS[a].subs.find(([k]) => k === b) || [])[1] || '';

const ICONS = {
  inicio: ['M4 11l8-7 8 7', 'M6 10v10h12V10', 'M10 20v-5h4v5'],
  moedas: ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
  noticias: ['M4 5h13v14H6a2 2 0 0 1-2-2V5z', 'M17 9h3v8a2 2 0 0 1-2 2', 'M8 9h6M8 13h6'],
  tributos: ['M12 3l9 5H3l9-5z', 'M5 10v8M10 10v8M14 10v8M19 10v8', 'M3 20h18'],
  agenda: ['M4 6h16v14H4z', 'M4 10h16M9 3v4M15 3v4'],
  simulador: ['M6 3h12v18H6z', 'M9 7h6', 'M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01'],
  alertas: ['M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2z', 'M10 21h4'],
  favoritos: ['M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z'],
  config: ['M4 7h10M18 7h2M4 17h2M10 17h10', 'M14 5v4M6 15v4'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  mais: ['M5 12h.01M12 12h.01M19 12h.01'],
};
const icon = (name) => s('svg', { class: 'ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, ...ICONS[name].map((d) => s('path', { d })));
const loading = (text = 'Carregando…') => h('div', { class: 'state', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), text);

const UI_KEY = 'rp.ui.v1';
const lerUI = () => { try { return JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch { return {}; } };
const gravarUI = (patch) => { try { localStorage.setItem(UI_KEY, JSON.stringify({ ...lerUI(), ...patch })); } catch { /* sem armazenamento: a preferência vale só nesta sessão */ } };

function setSheet(open, devolverFoco = false) {
  const sh = document.getElementById('sheet'), bg = document.getElementById('sheetbg'), mais = document.getElementById('mais');
  if (!sh || !bg) return;
  sh.hidden = !open; bg.hidden = !open;
  mais?.setAttribute('aria-expanded', String(open));
  if (open) sh.querySelector('a')?.focus(); else if (devolverFoco) mais?.focus();
}

function renderShell() {
  const ui = lerUI();
  const mono = h('span', { class: 'mono', 'aria-hidden': 'true' }, 'RP');
  const itemSide = (area, sub, rot, ic) => h('a', { href: sub ? `#/${area}/${sub}` : `#/${area}`, 'data-nav': area, 'data-area': area, ...(sub ? { 'data-sub': sub } : {}), title: rot }, icon(ic), h('span', { class: 'rot' }, rot), area === 'mais' && sub === 'alertas' ? h('span', { class: 'count unread-c', hidden: true }) : null);
  const bottom = (area, rot, ic) => h('a', { href: `#/${area}`, 'data-nav': area, 'data-area': area }, icon(ic), rot, null);
  const layout = h('div', { class: `layout${ui.recolhido ? ' recolhido' : ''}` },
    h('aside', { class: 'side' },
      h('div', { class: 'brand' }, mono, h('div', { class: 'nome' }, h('span', { class: 'wordmark' }, 'RP Intercontinental'), h('small', null, 'Câmbio e operações internacionais'))),
      h('nav', { class: 'tabs', 'aria-label': 'Áreas' },
        itemSide('inicio', '', 'Início', 'inicio'), itemSide('mercado', '', 'Mercado', 'moedas'), itemSide('operacoes', '', 'Operações', 'simulador'), itemSide('tributos', '', 'Tributos', 'tributos'),
        h('div', { class: 'nav-sep' }), itemSide('mais', 'alertas', 'Alertas', 'alertas'), itemSide('mais', 'favoritos', 'Favoritos', 'favoritos'), itemSide('mais', 'config', 'Configurações', 'config')),
      h('div', { class: 'side-foot' }, h('span', null, 'Lucro Real · dados públicos'),
        state.status?.authRequired ? h('button', { class: 'btn small', type: 'button', onclick: async () => { await api('/logout', { method: 'POST' }).catch(() => {}); location.reload(); } }, 'Sair') : null)),
    h('div', { class: 'content' },
      h('header', { class: 'pagebar' },
        h('button', { class: 'icon-btn so-desk', type: 'button', id: 'recolher', 'aria-label': 'Recolher ou expandir o menu', 'aria-pressed': String(!!ui.recolhido), onclick: (e) => { const l = document.querySelector('.layout'); const r = l.classList.toggle('recolhido'); e.currentTarget.setAttribute('aria-pressed', String(r)); gravarUI({ recolhido: r }); } }, icon('menu')),
        h('span', { class: 'mbrand' }, h('span', { class: 'mono', 'aria-hidden': 'true' }, 'RP'), 'RP Intercontinental'),
        h('div', { class: 'crumb' }, 'RP Intercontinental / ', h('b', { id: 'pagetitle' })),
        h('div', { class: 'tools' }, h('span', { id: 'marketchip' }), h('span', { id: 'updated' }), h('button', { class: 'btn small', type: 'button', id: 'refresh', onclick: async () => { await refreshStatus(); await route(); toast('Dados atualizados.'); } }, 'Atualizar'))),
      h('div', { class: 'shell' }, h('div', { id: 'notices' }), h('main', { id: 'main', tabindex: -1 }))));
  app.replaceChildren(layout,
    h('nav', { class: 'bottom', 'aria-label': 'Navegação principal' }, bottom('inicio', 'Início', 'inicio'), bottom('mercado', 'Mercado', 'moedas'), bottom('operacoes', 'Operações', 'simulador'), bottom('tributos', 'Tributos', 'tributos'),
      h('button', { type: 'button', id: 'mais', 'data-nav': 'mais', 'aria-expanded': 'false', 'aria-controls': 'sheet', onclick: () => setSheet(document.getElementById('sheet').hidden) }, icon('mais'), 'Mais', h('span', { class: 'count unread-c', hidden: true }))),
    h('div', { class: 'sheet-bg', id: 'sheetbg', hidden: true, onclick: () => setSheet(false, true) }),
    h('div', { class: 'sheet', id: 'sheet', hidden: true, role: 'dialog', 'aria-label': 'Mais telas' }, h('h2', null, 'Mais'),
      ...[['alertas', 'Alertas', 'alertas'], ['favoritos', 'Favoritos', 'favoritos'], ['config', 'Configurações', 'config']].map(([sub, rot, ic]) => h('a', { href: `#/mais/${sub}`, 'data-area': 'mais', 'data-sub': sub }, icon(ic), rot))));
  if (!renderShell.keys) { renderShell.keys = true; document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.getElementById('sheet')?.hidden) setSheet(false, true); }); }
}

function renderNotices() {
  const st = state.status, box = document.getElementById('notices');
  if (!st || !box) return;
  const out = [];
  const off = getOffline();
  if (off) out.push(banner('warn', h('strong', null, 'Sem conexão com os dados: '), `mostrando a última cópia guardada neste aparelho${off.cachedAt ? `, gravada em ${fmtDT(off.cachedAt)}` : ''}. Os valores podem estar antigos; eles não são recentes só porque estão na tela.`));
  if (st.demo) out.push(banner('demo', 'Há dados de DEMONSTRAÇÃO no sistema (marcados como tal). Não são dados reais.'));
  const ageMin = st.generatedAt ? (Date.now() - new Date(st.generatedAt).getTime()) / 60000 : 0;
  if (ageMin > 90) out.push(banner('warn', h('strong', null, 'Dados desatualizados: '), `a última coleta automática foi ${ago(st.generatedAt)}. O agendamento do GitHub pode estar pausado ou com falha: abra a aba Actions do repositório e reative.`));
  const bad = st.jobs.filter((j) => j.consecutiveFailures >= 2 || (j.stale && j.lastRunAt));
  if (bad.length) out.push(banner('warn', h('strong', null, 'Algumas fontes estão com problema: '), bad.map((j) => `${j.label}${j.lastOkAt ? ` (última coleta bem-sucedida ${ago(j.lastOkAt)})` : ' (nunca coletou)'}`).join('; '), '. Os dados dessas áreas podem estar desatualizados.'));
  box.replaceChildren(...out);
  const upd = document.getElementById('updated');
  if (upd) upd.textContent = st.generatedAt ? `Dados coletados ${ago(st.generatedAt)}` : '';
  const chipEl = document.getElementById('marketchip');
  if (chipEl) { chipEl.replaceChildren(chip(st.market.label, st.market.open ? 'ok' : ''));  chipEl.title = st.market.reason; }
  for (const u of document.querySelectorAll('.unread-c')) { u.hidden = !st.unreadAlerts; u.textContent = st.unreadAlerts; }
}

async function refreshStatus() { try { state.status = await api('/status'); renderNotices(); } catch { /* sessão expirada tratada em auth-required */ } }

// =============== Moedas ===============
function fxCard(c, onChange) {
  const avail = (c.types || []).filter((t) => t.available);
  const card = h('article', { class: 'card' });
  if (!avail.length) {
    card.append(h('div', { class: 'fx-head' }, h('div', null, h('div', { class: 'fx-pair' }, c.pair), h('div', { class: 'muted small' }, c.name))), h('p', { class: 'muted' }, 'Aguardando a primeira coleta de dados desta moeda…'));
    return card;
  }
  const cur = avail.find((t) => t.type === state.fxType[c.code]) || avail.find((t) => t.type === 'comercial') || avail[0];
  const up = cur.changePct > 0;
  fill(card,
    h('div', { class: 'fx-head' },
      h('div', null, h('div', { class: 'fx-pair' }, c.pair), h('div', { class: 'muted small' }, c.name)),
      favBtn('currency', c.code, c.favorite)),
    h('div', { class: 'seg', role: 'group', 'aria-label': `Tipo de cotação de ${c.code}` }, avail.map((t) => h('button', { type: 'button', 'aria-pressed': String(t.type === cur.type), onclick: () => { state.fxType[c.code] = t.type; onChange(); } }, t.short))),
    h('div', { class: 'fx-value' }, `R$ ${fmtNum(cur.value, c.decimals)}`),
    h('div', null,
      cur.changePct == null ? h('span', { class: 'muted small' }, 'Sem fechamento anterior para comparar.')
        : [h('span', { class: `delta ${up ? 'up' : 'down'}` }, `${up ? '▲' : cur.changePct < 0 ? '▼' : '•'} ${fmtPct(cur.changePct)}`),
          h('span', { class: 'muted small' }, ` sobre o fechamento de ${fmtDay(cur.prevDate)} (R$ ${fmtNum(cur.prevClose, c.decimals)})`)]),
    sparkline(cur.spark),
    cur.stale ? banner('warn', cur.staleNote) : null,
    h('dl', { class: 'meta' },
      h('dt', null, 'Tipo'), h('dd', null, cur.type === 'ptax' ? term('PTAX', cur.label) : cur.type === 'comercial' ? term('Cotação comercial', cur.label) : term('Cotação turismo', cur.label)),
      h('dt', null, 'Fonte'), h('dd', null, cur.source),
      h('dt', null, 'Cotação de'), h('dd', null, `${fmtDT(cur.quoteTs)} (Brasília) · ${ago(cur.quoteTs)}`),
      cur.boletim ? [h('dt', null, 'Boletim'), h('dd', null, cur.boletim)] : null,
      cur.ask && cur.type === 'comercial' ? [h('dt', null, 'Venda (ask)'), h('dd', null, `R$ ${fmtNum(cur.ask, c.decimals)}`)] : null),
    !c.hasPtax ? h('p', { class: 'muted small' }, `Sem PTAX neste app. ${c.ptaxNota || 'O Banco Central não publica PTAX para essa moeda no endpoint usado.'}`) : null,
    h('details', { class: 'explain' }, h('summary', null, 'O que é este tipo de cotação?'), h('p', { class: 'small' }, cur.desc)),
    h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => openHistory(c, cur.type) }, 'Histórico e gráfico')));
  return card;
}

const ESTADO = { atual: ['Atual', 'ok'], fechado: ['Último fechamento', 'info'], atrasado: ['Atrasada', 'warn'], desatualizado: ['Desatualizada', 'warn'], invalido: ['Horário inválido', 'bad'] };
const chipEstado = (t) => { const e = ESTADO[t.estado] || (t.stale ? ESTADO.desatualizado : ESTADO.atual); return chip(e[0], e[1]); };
const hhmm = (d) => new Date(d).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const nomeTipo = (t) => (t === 'ptax' ? 'PTAX' : t === 'comercial' ? 'Comercial' : 'Turismo');

function fxTile(c, onChange, selecionada) {
  const avail = (c.types || []).filter((t) => t.available);
  const tile = h('article', { class: `tile${selecionada ? ' sel' : ''}`, tabindex: 0, role: 'button', 'aria-pressed': String(!!selecionada), 'aria-label': `Ver gráfico de ${c.pair}` });
  const head = h('div', { class: 'head' }, h('div', null, h('div', { class: 'pair' }, c.pair), h('div', { class: 'nm' }, c.name)), favBtn('currency', c.code, c.favorite));
  if (!avail.length) return fill(tile, head, h('p', { class: 'muted small' }, 'Aguardando a primeira coleta de dados desta moeda…'));
  const cur = avail.find((t) => t.type === state.fxType[c.code]) || avail.find((t) => t.type === 'comercial') || avail[0];
  const abrir = () => { state.mercadoSel = c.code; onChange(); };
  tile.addEventListener('click', (e) => { if (!e.target.closest('.icon-btn')) abrir(); });
  tile.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === tile) { e.preventDefault(); abrir(); } });
  return fill(tile, head, h('div', { class: 'fx-value' }, `R$ ${fmtNum(cur.value, c.decimals)}`),
    h('div', { class: 'row' }, chipEstado(cur), variacao(cur)),
    sparkline(cur.spark),
    h('div', { class: 'src' }, h('span', null, `${cur.short} · ${cur.source.split(' (')[0]}`), h('span', null, `${fmtDT(cur.quoteTs)} (Brasília) · ${ago(cur.quoteTs)}`)));
}

/** Variação com seta e sinal: alta e queda descrevem o movimento do preço, sem dizer se é ganho ou perda. */
function variacao(t) {
  if (t.changePct == null) return h('span', { class: 'muted small' }, 'Sem fechamento anterior.');
  const p = t.changePct, cls = Math.abs(p) < 0.005 ? 'flat' : p > 0 ? 'up' : 'down', seta = cls === 'flat' ? '•' : p > 0 ? '▲' : '▼';
  return [h('span', { class: `delta ${cls}` }, `${seta} ${fmtPct(p)}`), h('span', { class: 'muted small' }, `sobre ${fmtDay(t.prevDate)}`)];
}

const FAIXAS = [['7d', 7], ['30d', 30], ['90d', 90], ['365d', 365]];
state.histCache = state.histCache || new Map();
/** Gráfico principal: só oferece períodos que o histórico disponível sustenta; nunca inventa nem interpola pontos. */
async function pintarPrincipal(box, c, redesenhar) {
  const avail = (c.types || []).filter((t) => t.available);
  if (!avail.length) { fill(box, h('div', { class: 'empty' }, 'Sem dados desta moeda ainda.')); return; }
  const cur = avail.find((t) => t.type === state.fxType[c.code]) || avail.find((t) => t.type === 'comercial') || avail[0];
  const corpo = h('div'), faixasBox = h('div', { class: 'seg', role: 'group', 'aria-label': 'Período do gráfico' });
  const chave = `${c.code}|${cur.type}`;
  fill(box, h('div', { class: 'card principal', id: 'principal' },
    h('div', { class: 'topo' }, h('div', null, h('div', { class: 'label-kicker' }, `${c.pair} · ${cur.label}`), h('div', { class: 'valor-grande' }, `R$ ${fmtNum(cur.value, c.decimals)}`)), chipEstado(cur), h('div', null, variacao(cur)),
      h('div', { class: 'grow' }), h('button', { class: 'btn small', type: 'button', onclick: () => abrirAlertaTaxa(c, cur) }, 'Avisar nesta taxa')),
    h('div', { class: 'row' }, h('div', { class: 'seg', role: 'group', 'aria-label': `Tipo de cotação de ${c.code}` }, avail.map((t) => h('button', { type: 'button', 'aria-pressed': String(t.type === cur.type), onclick: () => { state.fxType[c.code] = t.type; redesenhar(); } }, t.short))), faixasBox),
    h('p', { class: 'small muted' }, `Fonte: ${cur.source} · cotação de ${fmtDT(cur.quoteTs)} (Brasília) · ${ago(cur.quoteTs)}${cur.boletim ? ` · ${cur.boletim}` : ''}`),
    cur.stale || cur.estado === 'invalido' ? banner(cur.estado === 'invalido' ? 'bad' : 'warn', cur.staleNote || 'Cotação desatualizada.') : null,
    corpo,
    h('details', { class: 'explain' }, h('summary', null, 'O que é este tipo de cotação?'), h('p', { class: 'small' }, cur.desc || ''))));
  fill(corpo, loading('Carregando o histórico…'));
  let longo = null;
  try { longo = await api(`/currencies/${c.code}/history?type=${cur.type}&range=365d`); state.histCache.set(chave, longo); } catch (e) { longo = state.histCache.get(chave) || null; if (longo) fill(corpo, banner('warn', `Não foi possível atualizar o histórico agora (${e.message}). Mostrando o último histórico válido carregado.`)); }
  if (!longo || !longo.points || longo.points.length < 2) { fill(corpo, h('div', { class: 'empty' }, 'Ainda não há pontos suficientes para o gráfico. O app acumula o histórico a cada coleta.')); return; }
  const pts = longo.points, fim = Date.parse(`${pts[pts.length - 1].t.slice(0, 10)}T12:00:00Z`), vao = (fim - Date.parse(`${pts[0].t.slice(0, 10)}T12:00:00Z`)) / 86400000;
  const faixas = FAIXAS.filter(([, dias]) => vao >= dias * 0.6).map(([k, dias]) => [k, dias]);
  let intra = null;
  try { const d1 = await api(`/currencies/${c.code}/history?type=${cur.type}&range=1d`); if ((d1.points || []).length >= 2) intra = d1.points; } catch { /* sem intradiário */ }
  const opcoes = [...(intra ? [['1d', '24 h']] : []), ...faixas.map(([k]) => [k, { '7d': '7 dias', '30d': '30 dias', '90d': '90 dias', '365d': '1 ano' }[k]])];
  if (!opcoes.length) opcoes.push(['tudo', `Todo o histórico (${Math.max(1, Math.round(vao))} dias)`]);
  if (!opcoes.some(([k]) => k === state.faixa)) state.faixa = (opcoes.find(([k]) => k === '30d') || opcoes[opcoes.length - 1])[0];
  const desenhar = () => {
    const k = state.faixa;
    const dados = k === '1d' ? intra : k === 'tudo' ? pts : pts.filter((p) => Date.parse(`${p.t.slice(0, 10)}T12:00:00Z`) >= fim - FAIXAS.find(([x]) => x === k)[1] * 86400000);
    const vs = dados.map((p) => p.v), mn = Math.min(...vs), mx = Math.max(...vs);
    fill(corpo, lineChart(dados, { decimals: c.decimals, intraday: k === '1d' }), h('p', { class: 'small' }, `Mínimo R$ ${fmtNum(mn, c.decimals)} · Máximo R$ ${fmtNum(mx, c.decimals)} · Variação no período ${fmtPct(((dados[dados.length - 1].v - dados[0].v) / dados[0].v) * 100)} · ${dados.length} pontos coletados`));
    faixasBox.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
  };
  fill(faixasBox, opcoes.map(([k, l]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(state.faixa === k), onclick: () => { state.faixa = k; desenhar(); } }, l)));
  desenhar();
}
function fxTable(act, ver) {
  const cols = [['ptax', 'PTAX', 'Banco Central do Brasil · referência oficial'], ['comercial', 'Comercial', 'Mercado entre empresas e bancos · AwesomeAPI'], ['turismo', 'Turismo', 'Venda ao viajante, com spread · AwesomeAPI']];
  const cell = (c, k) => {
    const t = (c.types || []).find((x) => x.type === k && x.available);
    if (!t) return h('td', { class: 'na' }, k === 'ptax' && !c.hasPtax ? 'Sem PTAX neste app' : 'Não disponível');
    return h('td', { class: 'cell' }, h('span', { class: 'v' }, `R$ ${fmtNum(t.value, c.decimals)}`),
      h('span', { class: 't' }, `${t.changePct == null ? 'sem variação' : fmtPct(t.changePct)} · ${fmtDT(t.quoteTs)}`), t.stale ? chip('Desatualizada', 'warn') : null);
  };
  return h('div', { class: 'card flush tw' }, h('table', { class: 't cmp' },
    h('thead', null, h('tr', null, h('th', null, 'Moeda'), ...cols.map(([, l, sub]) => h('th', null, l, h('small', null, sub))), h('th', null, ''))),
    h('tbody', null, act.map((c) => {
      const first = (c.types || []).find((t) => t.available);
      return h('tr', null, h('td', { class: 'pairc' }, h('strong', null, c.pair), h('span', { class: 'muted small' }, c.name)), ...cols.map(([k]) => cell(c, k)),
        h('td', null, first ? h('button', { class: 'btn small', type: 'button', onclick: () => ver(c) }, 'Ver gráfico') : null));
    }))));
}

// =============== Alertas de taxa ===============
const RT_KEY = 'rp.regrasTaxa.v1';
const lerRegrasTaxa = () => { try { const l = JSON.parse(localStorage.getItem(RT_KEY) || '[]'); return Array.isArray(l) ? l.filter((r) => validarRegra(r).length === 0) : []; } catch { return []; } };
const gravarRegrasTaxa = (l) => { try { localStorage.setItem(RT_KEY, JSON.stringify(l)); return true; } catch { return false; } };
state.disparosLocais = state.disparosLocais || [];
/** Avalia as regras LOCAIS (só rodam com o app aberto) contra as cotações carregadas. */
function avaliarLocais(data) {
  const regras = lerRegrasTaxa();
  if (!regras.length) return;
  const { regras: novas, disparos } = avaliarTodas(regras, data);
  gravarRegrasTaxa(novas);
  for (const d of disparos) state.disparosLocais.unshift({ ...d, em: new Date().toISOString() });
  state.disparosLocais = state.disparosLocais.slice(0, 10);
}
const textoDisparo = (d) => `${d.par} (${d.rotulo}) ${DIRECOES[d.regra.direcao]} ${fmtNum(d.regra.limite, 4)}: agora R$ ${fmtNum(d.valor, 4)}, cotação de ${fmtDT(d.quoteTs)} (Brasília). Fonte: ${d.fonte}.`;

function abrirAlertaTaxa(c, cur) {
  const dlg = h('dialog', { 'aria-label': `Avisar quando ${c.pair} atingir uma taxa` });
  const tipo = h('select', null, (c.types || []).filter((t) => t.available).map((t) => h('option', { value: t.type, selected: t.type === cur.type }, t.label)));
  const direcao = h('select', null, [['acima', 'Subir até ou passar de'], ['abaixo', 'Cair até ou passar de']].map(([v, l]) => h('option', { value: v }, l)));
  const limite = h('input', { type: 'number', step: 'any', min: 0, value: Number(cur.value.toFixed(c.decimals)) });
  const out = h('div', { class: 'stack' });
  const regraAtual = () => criarRegra({ code: c.code, tipo: tipo.value, direcao: direcao.value, limite: limite.value });
  const erros = () => validarRegra(regraAtual());
  const salvarLocal = () => {
    const e = erros(); if (e.length) { fill(out, banner('bad', e.join(' '))); return; }
    const l = lerRegrasTaxa(); l.push(regraAtual());
    fill(out, gravarRegrasTaxa(l) ? banner('info', 'Regra local salva neste aparelho. Ela só avisa enquanto este app estiver ABERTO: com o app fechado não há notificação.') : banner('bad', 'Não foi possível guardar a regra neste aparelho (armazenamento indisponível).'));
  };
  const central = async () => {
    const e = erros(); if (e.length) { fill(out, banner('bad', e.join(' '))); return; }
    const regra = regraParaSettings(regraAtual());
    if (!state.static) {
      try { await api('/rules', { method: 'POST', body: regra }); fill(out, banner('info', 'Regra central criada no servidor: ela avisa pelos canais configurados (ntfy etc.) mesmo com o app fechado.')); } catch (err) { fill(out, banner('bad', `Não foi possível criar a regra: ${err.message}`)); }
      return;
    }
    const trecho = JSON.stringify(regra, null, 2);
    const ta = h('textarea', { rows: 9, readonly: true }, trecho);
    fill(out, banner('info', 'No modo estático o app não grava regras centrais. Copie o trecho abaixo para a lista "rules" do arquivo config/settings.json no GitHub: a próxima coleta (até ~15 min) passa a avisar pelo ntfy mesmo com o app fechado.'), ta,
      h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(trecho); fill(out, banner('info', 'Trecho copiado.'), ta); } catch { ta.select(); } } }, 'Copiar trecho'));
  };
  dlg.append(h('div', { class: 'row' }, h('h2', { class: 'grow' }, `Avisar nesta taxa: ${c.pair}`), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
    h('div', { class: 'filters' }, h('label', { class: 'field' }, 'Tipo de cotação', tipo), h('label', { class: 'field' }, 'Quando a taxa', direcao), h('label', { class: 'field' }, 'Limite (R$)', limite)),
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: salvarLocal }, 'Aviso local (app aberto)'), h('button', { class: 'btn primary', type: 'button', onclick: central }, 'Aviso central (celular, app fechado)')),
    h('p', { class: 'small muted' }, 'Local: guardado neste aparelho e avaliado só com o app aberto. Central: avaliado pelo coletor a cada ~15 minutos e enviado pelo ntfy. O aviso só dispara com cotação atual; cotação desatualizada nunca dispara.'), out);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
}

// =============== Mercado paralelo (referência informal) ===============
function parallelSection(par) {
  if (!par) return [h('h2', null, 'Mercado paralelo (referência informal)'), banner('warn', 'Não foi possível carregar as cotações do mercado paralelo agora. As demais cotações não foram afetadas.')];
  const side = (x, big) => (x.available
    ? [h('span', { class: 'v' }, fmtNum(x.sell, 2)), h('span', { class: 't' }, `venda${x.buy != null ? ` · compra ${fmtNum(x.buy, 2)}` : ''}`)]
    : [h('span', { class: 'muted' }, 'Sem dados')]);
  const rows = par.countries.map((c) => {
    const when = (x) => (x.available ? `${x.kind === 'oficial' ? 'Oficial' : 'Paralelo'}: ${fmtDT(x.quoteTs)} · ${ago(x.quoteTs)}` : null);
    const stale = (c.oficial.stale || c.paralelo.stale);
    return h('tr', null,
      h('td', { class: 'pairc' }, h('strong', null, c.name), h('span', { class: 'muted small' }, c.unit)),
      h('td', { class: 'cell' }, ...side(c.oficial)),
      h('td', { class: 'cell' }, ...side(c.paralelo), h('span', { class: 't' }, c.paralelo.label)),
      h('td', { class: 'cell' }, c.gapPct == null ? h('span', { class: 'muted' }, '—') : [h('span', { class: 'v' }, fmtPct(c.gapPct)), h('span', { class: 't' }, c.prevGapPct == null ? 'sobre o oficial (venda)' : `sobre o oficial · dia anterior ${fmtPct(c.prevGapPct)}`)]),
      h('td', { class: 'cell upd' }, ...[when(c.oficial), when(c.paralelo)].filter(Boolean).map((t) => h('span', { class: 't' }, t)), h('span', { class: 't' }, `Fonte: ${c.sourceName}`), stale ? chip('Desatualizada', 'warn') : null),
      h('td', null, c.paralelo.available ? h('button', { class: 'btn small', type: 'button', onclick: () => openParallelHistory(c) }, 'Histórico') : null));
  });
  return [
    h('h2', null, 'Mercado paralelo (referência informal)'),
    banner('warn', h('strong', null, 'Não é cotação para operar. '), par.note),
    h('div', { class: 'card flush tw' }, h('table', { class: 't cmp' },
      h('thead', null, h('tr', null, h('th', null, 'País'), h('th', null, 'Oficial', h('small', null, 'cotação oficial do país')), h('th', null, 'Paralelo', h('small', null, 'câmbio informal, não oficial')), h('th', null, 'Diferença', h('small', null, 'paralelo sobre oficial')), h('th', null, 'Atualização e fonte'), h('th', null, ''))),
      h('tbody', null, rows))),
    h('p', { class: 'muted small' }, 'Só Argentina e Bolívia têm cotação informal divulgada publicamente. Paraguai, Peru, Chile, Colômbia e Panamá não aparecem porque não há fonte pública confiável.'),
  ];
}

async function openParallelHistory(c) {
  const dlg = h('dialog', { 'aria-label': `Histórico do mercado paralelo: ${c.name}` });
  let kind = 'paralelo', range = '30d';
  const body = h('div');
  const load = async () => {
    fill(body, loading());
    try {
      const d = await api(`/parallel/${c.code}/history?kind=${kind}&range=${range}`);
      const pct = kind === 'brecha';
      fill(body,
        h('p', { class: 'small muted' }, `${d.label} · ${pct ? 'em %' : d.unit} · fonte: ${c.sourceName}`),
        lineChart(d.points, { decimals: 2, prefix: '', suffix: pct ? '%' : '' }),
        d.stats ? h('p', { class: 'small' }, `Mínimo ${fmtNum(d.stats.min, 2)}${pct ? '%' : ''} · Máximo ${fmtNum(d.stats.max, 2)}${pct ? '%' : ''}${d.stats.changePct != null ? ` · Variação no período ${fmtPct(d.stats.changePct)}` : ''}`) : null,
        c.code === 'BO' ? h('p', { class: 'small muted' }, 'O histórico da Bolívia começa na primeira coleta deste app e vai crescendo a cada dia.') : null);
    } catch (e) { fill(body, errBox(e)); }
  };
  const seg = (items, get, set) => h('div', { class: 'seg' }, items.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(get() === v), onclick: (e) => { set(v); e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); load(); } }, l)));
  dlg.append(
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, `${c.name}: oficial × paralelo`), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
    h('div', { class: 'row' }, seg([['paralelo', 'Paralelo'], ['oficial', 'Oficial'], ['brecha', 'Diferença %']], () => kind, (v) => { kind = v; }), seg([['7d', '7 dias'], ['30d', '30 dias'], ['90d', '90 dias']], () => range, (v) => { range = v; })),
    body);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal(); load();
}

async function viewMoedas(main) {
  const [data, par] = await Promise.all([api('/currencies'), api('/parallel').catch(() => null)]);
  const tiles = h('div', { class: 'tiles' }), principalBox = h('div'), cmpBox = h('div'), statusBox = h('div', { class: 'stack', role: 'status' }), locaisBox = h('div', { class: 'stack' });
  const consulta = { ultima: null, erro: null, n: 0 };
  refreshFreshness(data);
  const pintarLocais = () => fill(locaisBox, state.disparosLocais.map((d) => banner('warn', h('strong', null, 'Aviso local de taxa (app aberto): '), textoDisparo(d))));
  const pintarStatus = () => {
    refreshFreshness(data);
    const tipos = data.currencies.filter((c) => c.active).flatMap((c) => c.types || []).filter((t) => t.available);
    const maisNova = tipos.map((t) => t.quoteTs).sort().pop();
    const lentas = tipos.filter((t) => t.stale), m = marketStatusClient();
    fill(statusBox,
      h('div', { class: 'row' }, chip(m.label, m.open ? 'ok' : 'info'), h('span', { class: 'muted small' }, m.reason)),
      h('dl', { class: 'meta' },
        h('dt', null, 'Cotação mais recente recebida'), h('dd', null, maisNova ? `${fmtDT(maisNova)} (Brasília) · ${ago(maisNova)}` : '—'),
        h('dt', null, 'Última coleta automática bem-sucedida'), h('dd', null, state.status?.generatedAt ? `${fmtDT(state.status.generatedAt)} · ${ago(state.status.generatedAt)}` : '—'),
        state.static ? [h('dt', null, 'Última consulta direta ao agregador'), h('dd', null, !consulta.ultima ? 'consultando…' : consulta.erro ? `${hhmm(consulta.ultima)}: falhou (${consulta.erro})` : `${hhmm(consulta.ultima)}: ${consulta.n ? `${consulta.n} cotação(ões) mais nova(s)` : 'nenhuma cotação mais nova que a coletada'}`)] : null),
      !m.open ? banner('info', `Mercado fechado. Os valores mostrados são o último fechamento: isso não é falha de coleta.`) : null,
      lentas.length && m.open ? banner('warn', `${lentas.length} cotação(ões) atrasada(s) com o mercado aberto. A idade de cada uma vem do horário da cotação, não da consulta.`) : null,
      lentas.length && !m.open ? banner('warn', 'Há cotações sem atualização há mais de 72 horas (contando feriados): confira a coleta automática.') : null,
      consulta.erro ? banner('warn', `Não foi possível consultar o agregador agora (${consulta.erro}). Mostrando a última coleta; o app tenta de novo em 30 s.`) : null,
      tipos.some((t) => t.estado === 'invalido') ? banner('bad', 'Alguma cotação veio com horário inválido ou futuro e foi marcada como inválida.') : null);
  };
  const ver = (c) => { state.mercadoSel = c.code; draw(); document.getElementById('principal')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const draw = () => {
    const act = data.currencies.filter((c) => c.active).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
    const sel = act.find((c) => c.code === state.mercadoSel) || act[0];
    if (sel) state.mercadoSel = sel.code;
    tiles.replaceChildren(...act.map((c) => fxTile(c, draw, sel && c.code === sel.code))); cmpBox.replaceChildren(fxTable(act, ver));
    if (sel) pintarPrincipal(principalBox, sel, draw);
    avaliarLocais(data); pintarLocais(); pintarStatus();
  };
  draw();
  clearInterval(state.live);
  if (state.static) {
    const poll = async () => {
      try {
        const r = await fetch(`https://economia.awesomeapi.com.br/json/last/${livePairs(data).join(',')}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const n = applyLive(data, await r.json());
        state.consultaEm = new Date(); consulta.ultima = state.consultaEm; consulta.erro = null; consulta.n = n;
        draw();
      } catch (e) { consulta.ultima = new Date(); consulta.erro = String(e.message || e).slice(0, 80); draw(); }
    };
    poll(); state.live = setInterval(poll, 30000);
  }
  fill(main, 
    h('h1', null, 'Moedas'),
    h('p', { class: 'lead' }, 'Cotações frente ao real. Os indicadores mostram um tipo de cotação por vez e a tabela compara os três lado a lado; ', term('PTAX'), ', ', term('Cotação comercial', 'comercial'), ' e ', term('Cotação turismo', 'turismo'), ' são valores diferentes e nunca são misturados. Os dados não são em tempo real: a coleta acontece a cada poucos minutos.'),
    statusBox, locaisBox,
    h('h2', null, 'Moedas'), tiles, principalBox,
    h('p', { class: 'muted small' }, '▲ alta e ▼ queda mostram só o movimento do câmbio, sem dizer se é bom ou ruim: para quem paga no exterior a alta aumenta o custo; para quem exporta, a alta aumenta o valor recebido em reais.'),
    h('h2', null, 'Comparativo por tipo de cotação'), cmpBox,
    parallelSection(par),
    h('p', { class: 'muted small' }, 'Variação = cotação atual comparada ao último fechamento diário do mesmo tipo de cotação. Mercado: AwesomeAPI (agregador, não oficial). Referência: Banco Central do Brasil (PTAX). Para ativar outras moedas, vá em Configurações.'));
}

async function openHistory(c, type0) {
  const dlg = h('dialog', { 'aria-label': `Histórico ${c.pair}` });
  let type = type0, range = '30d';
  const body = h('div');
  const load = async () => {
    fill(body, loading());
    try {
      const d = await api(`/currencies/${c.code}/history?type=${type}&range=${range}`);
      fill(body, 
        h('p', { class: 'small muted' }, `${d.label} · ${d.granularity}`),
        lineChart(d.points, { decimals: c.decimals, intraday: range === '1d' }),
        d.stats ? h('p', { class: 'small' }, `Mínimo R$ ${fmtNum(d.stats.min, c.decimals)} · Máximo R$ ${fmtNum(d.stats.max, c.decimals)} · Variação no período ${fmtPct(d.stats.changePct)}`) : null);
    } catch (e) { fill(body, errBox(e)); }
  };
  const types = (c.types || []).filter((t) => t.available).map((t) => t.type);
  const seg = (items, get, set) => h('div', { class: 'seg' }, items.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(get() === v), onclick: (e) => { set(v); e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); load(); } }, l)));
  dlg.append(
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, `${c.pair} — ${c.name}`), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
    h('div', { class: 'row' },
      seg(types.map((t) => [t, { ptax: 'PTAX', comercial: 'Comercial', turismo: 'Turismo' }[t]]), () => type, (v) => { type = v; }),
      seg([['1d', '24 h'], ['7d', '7 dias'], ['30d', '30 dias'], ['90d', '90 dias'], ['365d', '1 ano']], () => range, (v) => { range = v; })),
    body);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal(); load();
}

// =============== Notícias ===============
function newsCard(n) {
  const a = n.analysis, i = a?.interpretacao, f = a?.fatos;
  return h('article', { class: 'card item' },
    h('div', { class: 'row' },
      h('div', { class: 'tags grow' }, chip(LEVEL[n.level] || n.level, n.level === 'alta' ? 'warn' : ''), n.official ? chip('Fonte oficial', 'info') : null, n.revision > 1 ? chip(`Atualizada (versão ${n.revision})`, 'info') : null, n.isDemo ? demoChip() : null),
      favBtn('news', n.id, n.favorite)),
    h('h3', null, ext(n.url, n.title)),
    h('div', { class: 'muted small' }, `${n.source} · ${n.publishedAt ? fmtDT(n.publishedAt) + ' (Brasília)' : 'data de publicação não informada'}`),
    h('div', { class: 'facts' },
      h('div', { class: 'label-kicker' }, 'O que foi publicado (fato, segundo a fonte)'),
      h('p', { class: 'small' }, f?.resumo_da_fonte || 'A fonte não trouxe resumo. Abra a publicação original.'),
      ext(n.url, 'Abrir publicação original ↗', 'small')),
    h('div', { class: 'interp' },
      h('div', { class: 'label-kicker' }, 'Interpretação automática (não é fato nem previsão)'),
      h('div', { class: 'tags' }, h('span', { class: `chip dir-${n.direction}` }, DIR[n.direction]), ...n.topics.map((t) => chip(state.meta.topics.find((x) => x.id === t)?.label || t))),
      i?.nota ? h('p', { class: 'small muted' }, i.nota) : null,
      h('details', { class: 'explain' },
        h('summary', null, 'Por que isso pode influenciar o câmbio e as empresas'),
        h('div', { class: 'stack small' },
          ...(i?.por_que_pode_influenciar || []).map((x) => h('p', null, h('strong', null, `${x.tema}: `), x.texto)),
          h('p', null, h('strong', null, 'Possível efeito sobre empresas brasileiras: ')), ...(i?.efeito_empresas || []).map((x) => h('p', null, `• ${x.texto}`)),
          i?.motivos_direcao?.length ? h('p', null, h('strong', null, 'Sinais que levaram a esta direção: '), i.motivos_direcao.join(' ')) : null,
          h('p', { class: 'muted' }, `Confiança da regra: ${i?.confianca || 'baixa'}. ${i?.aviso || ''}`)))));
}

async function viewNoticias(main) {
  const F = state.news;
  const list = h('div', { class: 'lista noticias' });
  const load = async () => {
    list.replaceChildren(loading());
    const q = new URLSearchParams(Object.entries({ level: F.level, direction: F.direction, topic: F.topic, q: F.q, official: F.official ? '1' : '' }).filter(([, v]) => v));
    try {
      const items = await api(`/news?${q}`);
      list.replaceChildren(...(items.length ? items.map(newsCard) : [h('p', { class: 'empty' }, 'Nenhuma notícia com esses filtros. O sistema coleta novas publicações a cada ~20 minutos.')]));
    } catch (e) { list.replaceChildren(errBox(e)); }
  };
  const sel = (label, key, opts) => h('label', { class: 'field' }, label, h('select', { onchange: (e) => { F[key] = e.target.value; load(); } }, opts.map(([v, l]) => h('option', { value: v, selected: F[key] === v }, l))));
  fill(main, 
    h('h1', null, 'Notícias que podem influenciar o câmbio'),
    h('p', { class: 'lead' }, 'Acontecimentos no Brasil e no exterior. Cada cartão separa o que a fonte publicou (fato) da interpretação automática do sistema, que é uma explicação geral do mecanismo econômico: ela não prova que a notícia causou qualquer oscilação e vários fatores atuam ao mesmo tempo.'),
    h('div', { class: 'filters' },
      sel('Relevância', 'level', [['', 'Todas'], ['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']]),
      sel('Efeito sobre o dólar', 'direction', [['', 'Qualquer'], ['alta', 'Pressão de alta'], ['baixa', 'Pressão de baixa'], ['incerto', 'Incerto']]),
      sel('Assunto', 'topic', [['', 'Todos'], ...state.meta.topics.map((t) => [t.id, t.label])]),
      h('label', { class: 'field' }, 'Buscar', h('input', { type: 'text', value: F.q, placeholder: 'palavra no título', oninput: (e) => { F.q = e.target.value; clearTimeout(viewNoticias.t); viewNoticias.t = setTimeout(load, 350); } })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: F.official, onchange: (e) => { F.official = e.target.checked; load(); } }), 'Só fontes oficiais')),
    list);
  load();
}

// =============== Legislação ===============
function stageSteps(item) {
  const stages = state.meta.stages.slice(0, 5); // etapas que a API oficial permite inferir; as demais dependem de conferência manual
  const idx = Math.min(stages.findIndex((x) => x.id === item.stage), 4);
  const cur = item.stage === 'proposta' || item.stage === 'comissao' || item.stage === 'aprovada_casa' || item.stage === 'aprovacao_legislativa' || item.stage === 'sancionada' ? idx : 4;
  return h('ol', { class: 'steps', 'aria-label': `Etapa: ${item.stageLabel}` }, stages.map((st, i) => h('li', { class: i < cur ? 'done' : i === cur ? 'cur' : '', title: st.label })));
}

function legisCard(it) {
  const chips = (list, empty) => (list.length && !list.includes('indeterminado') ? list.map((x) => chip(x === 'todos' || x === 'todas' ? (x === 'todos' ? 'Todos' : 'Todo o país') : x)) : [chip(empty, 'warn')]);
  const events = h('div');
  let loaded = false;
  return h('article', { class: 'card item' },
    h('div', { class: 'row' },
      h('div', { class: 'tags grow' }, chip(`${it.sigla} ${it.numero}/${it.ano}`), it.curated ? chip('Acompanhada pelo sistema', 'info') : chip('Descoberta automática', ''), it.isDemo ? demoChip() : null,
        it.special ? chip({ arquivada: 'Arquivada', retirada: 'Retirada', rejeitada: 'Rejeitada', veto: 'Com veto' }[it.special] || it.special, 'bad') : null),
      favBtn('legis', it.id, it.favorite)),
    h('h3', null, it.title),
    it.ementa ? h('p', { class: 'small' }, it.ementa) : null,
    h('div', null, h('div', { class: 'tags' }, chip(it.stageLabel, it.isLaw ? 'ok' : 'warn')), stageSteps(it),
      it.isLaw
        ? banner('info', h('strong', null, 'Norma publicada'), it.norma ? `: ${it.norma}.` : '.', ' ', 'A entrada em vigor e o início dos efeitos podem ter datas próprias e regulamentação pendente: confira os prazos no texto da norma.')
        : banner('warn', h('strong', null, 'Ainda não é regra vigente. '), it.stageHelp)),
    h('dl', { class: 'meta' },
      h('dt', null, 'Situação'), h('dd', null, `${it.situacao || 'não informada'}${it.orgao ? ` (${it.orgao})` : ''}`),
      h('dt', null, 'Última movimentação'), h('dd', null, `${it.lastMoveAt ? fmtDT(it.lastMoveAt) : '—'}${it.lastMoveText ? ` — ${it.lastMoveText.slice(0, 280)}` : ''}`),
      h('dt', null, 'Tributos'), h('dd', null, it.tributos.length ? it.tributos.join(', ') : 'Não identificados automaticamente')),
    h('div', { class: 'stack small' },
      h('div', null, h('strong', null, 'Empresas potencialmente afetadas: '), h('span', { class: 'tags' }, ...chips(it.regimes, 'Regime: não determinado'))),
      h('div', null, h('strong', null, 'Setores: '), h('span', { class: 'tags' }, ...chips(it.setores, 'Setor: não determinado'))),
      h('div', null, h('strong', null, 'Localização: '), h('span', { class: 'tags' }, ...chips(it.ufs, 'UF: não determinada'))),
      it.notes ? h('p', null, h('strong', null, it.curated ? 'Leitura editorial (não oficial): ' : 'Atenção: '), it.notes) : null,
      it.watch ? h('p', null, h('strong', null, 'O que acompanhar: '), it.watch) : null),
    h('div', { class: 'row small' }, ext(it.officialUrl, 'Ficha de tramitação oficial (Câmara) ↗'), it.textUrl ? ext(it.textUrl, 'Texto/inteiro teor ↗') : null),
    h('details', { class: 'explain', ontoggle: async (e) => {
      if (!e.target.open || loaded) return; loaded = true;
      try { const d = await api(`/legislation/${encodeURIComponent(it.id)}/events`); events.replaceChildren(h('ul', { class: 'timeline' }, d.events.map((ev) => h('li', null, h('strong', null, `${fmtD(ev.ts)} · ${ev.orgao || ''}`), h('div', null, (ev.descricao || ev.situacao || '').slice(0, 320)))))); } catch (err) { events.replaceChildren(errBox(err)); }
    } }, h('summary', null, 'Histórico de tramitação'), events));
}

async function viewLegislacao(main) {
  const p = state.prefs.profile || {};
  const F = state.legis || (state.legis = { regime: p.regime || '', setor: p.setor || '', uf: p.uf || '', stage: '', onlyCurated: true, hideUndetermined: false });
  const list = h('div', { class: 'lista' });
  const load = async () => {
    list.replaceChildren(loading());
    const q = new URLSearchParams(Object.entries({ regime: F.regime, setor: F.setor, uf: F.uf, stage: F.stage, onlyCurated: F.onlyCurated ? '1' : '', hideUndetermined: F.hideUndetermined ? '1' : '' }).filter(([, v]) => v));
    try {
      const items = await api(`/legislation?${q}`);
      list.replaceChildren(...(items.length ? items.map(legisCard) : [h('p', { class: 'empty' }, 'Nenhuma proposição ou norma com esses filtros. Os dados são carregados pela primeira coleta (alguns segundos após iniciar o servidor).')]));
    } catch (e) { list.replaceChildren(errBox(e)); }
  };
  const sel = (label, key, opts) => h('label', { class: 'field' }, label, h('select', { onchange: (e) => { F[key] = e.target.value; load(); } }, opts.map(([v, l]) => h('option', { value: v, selected: F[key] === v }, l))));
  fill(main, 
    h('h1', null, 'Reforma tributária e legislação'),
    h('p', { class: 'lead' }, 'Situação de projetos e normas que afetam empresas, a partir da API de dados abertos da Câmara dos Deputados. O sistema diferencia proposta, aprovação em comissão ou em uma das Casas, aprovação legislativa e sanção/publicação. Projeto em tramitação ', h('strong', null, 'não é regra vigente'), '.'),
    h('div', { class: 'filters' },
      sel('Regime tributário', 'regime', [['', 'Todos'], ...state.meta.regimes.map((r) => [r, r])]),
      sel('Setor', 'setor', [['', 'Todos'], ...SETORES.map((r) => [r, r])]),
      sel('Estado (UF)', 'uf', [['', 'Todos'], ...state.meta.ufs.map((r) => [r, r])]),
      sel('Etapa', 'stage', [['', 'Todas'], ...state.meta.stages.slice(0, 5).map((x) => [x.id, x.label])]),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: F.onlyCurated, onchange: (e) => { F.onlyCurated = e.target.checked; load(); } }), 'Só as acompanhadas pelo sistema'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: F.hideUndetermined, onchange: (e) => { F.hideUndetermined = e.target.checked; load(); } }), 'Ocultar aplicação não determinada')),
    banner('info', 'Quando o sistema não consegue determinar se uma regra se aplica ao seu regime, setor ou estado, isso aparece explicitamente como "não determinado" em vez de ser omitido. A classificação por regime/setor/UF é editorial e simplificada: confirme sempre na fonte oficial.'),
    list,
    h('p', { class: 'muted small' }, 'Limitação: as etapas "em regulamentação" e "em vigor" não são inferidas automaticamente (a API não as informa de forma estruturada). Normas do Planalto, Diário Oficial da União e atos da Receita Federal devem ser conferidos diretamente nas fontes oficiais; notícias da Receita Federal aparecem na seção Notícias.'));
  load();
}

// =============== Agenda ===============
async function viewAgenda(main) {
  const d = await api('/agenda');
  const form = h('form', { class: 'card stack', onsubmit: async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await api('/deadlines', { method: 'POST', body: Object.fromEntries(f) }); viewAgenda(main); } catch (err) { alert(err.message); }
  } },
    h('h3', null, 'Adicionar prazo ou evento'),
    h('div', { class: 'filters' },
      h('label', { class: 'field' }, 'Título', h('input', { type: 'text', name: 'title', required: true, maxlength: 160 })),
      h('label', { class: 'field' }, 'Data', h('input', { type: 'date', name: 'date', required: true })),
      h('label', { class: 'field' }, 'Tipo', h('select', { name: 'kind' }, [['prazo', 'Prazo'], ['obrigacao', 'Obrigação'], ['vigencia', 'Início de vigência'], ['evento', 'Evento']].map(([v, l]) => h('option', { value: v }, l)))),
      h('label', { class: 'field' }, 'Link da fonte oficial', h('input', { type: 'text', name: 'sourceUrl', placeholder: 'https://…' }))),
    h('label', { class: 'field' }, 'Descrição (opcional)', h('input', { type: 'text', name: 'description', maxlength: 600 })),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Adicionar'), h('span', { class: 'muted small' }, 'Você receberá lembretes conforme a regra "Lembretes de prazos".')));
  const row = (x) => h('div', { class: 'card alert-row' },
    h('div', { class: 'row' }, h('strong', { class: 'grow' }, x.title), x.isDemo ? demoChip() : null, chip(x.daysLeft === 0 ? 'HOJE' : x.daysLeft > 0 ? `em ${x.daysLeft} dia(s)` : `há ${-x.daysLeft} dia(s)`, x.daysLeft >= 0 && x.daysLeft <= 3 ? 'warn' : ''), chip(fmtDay(x.date))),
    x.description ? h('div', { class: 'small' }, x.description) : null,
    h('div', { class: 'row small' }, x.sourceUrl ? ext(x.sourceUrl, 'Fonte ↗') : h('span', { class: 'muted' }, 'Sem fonte informada'), x.origin === 'usuario' ? h('button', { class: 'btn small danger', type: 'button', onclick: async () => { if (confirm('Remover este item?')) { await api(`/deadlines/${x.id}`, { method: 'DELETE' }); viewAgenda(main); } } }, 'Remover') : null));
  fill(main, 
    h('h1', null, 'Agenda de eventos e prazos'),
    h('p', { class: 'lead' }, 'Prazos que você cadastra e movimentações recentes das proposições acompanhadas. O sistema não inventa datas: marcos legais só entram na agenda quando você os cadastra com a fonte oficial.'),
    state.static ? banner('info', 'Para cadastrar prazos, edite a lista "deadlines" no arquivo config/settings.json do repositório no GitHub (título, data AAAA-MM-DD e link oficial). Eles entram na próxima coleta e geram lembretes no celular.', ' ', ext(`${repoUrl()}/edit/main/config/settings.json`, 'Abrir o arquivo para editar ↗')) : form,
    h('h2', null, 'Próximos prazos'), h('div', { class: 'stack' }, d.upcoming.length ? d.upcoming.map(row) : [h('p', { class: 'empty' }, 'Nenhum prazo cadastrado.')]),
    h('h2', null, 'Movimentações legislativas recentes (últimos 45 dias)'),
    h('div', { class: 'stack' }, d.recentMoves.length ? d.recentMoves.map((m) => h('div', { class: 'card alert-row' }, h('strong', null, m.title), h('div', { class: 'small muted' }, `${fmtDT(m.ts)} · ${m.stage ? state.meta.stages.find((x) => x.id === m.stage)?.label : ''}`), h('div', { class: 'small' }, (m.descricao || m.situacao || '').slice(0, 300)), ext(m.official_url, 'Ficha oficial ↗', 'small'))) : [h('p', { class: 'muted' }, 'Sem movimentações recentes nas proposições acompanhadas.')]),
    d.past.length ? [h('h2', null, 'Prazos passados'), h('div', { class: 'stack' }, d.past.map(row))] : null);
}

// =============== Alertas ===============
async function viewAlertas(main) {
  let kind = '', unread = false;
  const regrasBox = h('div', { class: 'stack' });
  const pintarRegras = async () => {
    const locais = lerRegrasTaxa();
    let centrais = [];
    try { centrais = ((await api('/rules')).rules || []).filter((r) => r.type === 'price_above' || r.type === 'price_below'); } catch { /* sem regras centrais */ }
    const quando = (x) => (x ? `${fmtDT(x)} (Brasília)` : 'nunca');
    fill(regrasBox,
      h('p', { class: 'small muted' }, 'Regras LOCAIS valem só neste aparelho e só avisam com o app aberto. Regras CENTRAIS são avaliadas pelo coletor e avisam pelo ntfy mesmo com o app fechado. Crie uma em Moedas, no botão "Avisar nesta taxa".'),
      h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Onde', 'Moeda e tipo', 'Condição', 'Situação', 'Último disparo', ''].map((x) => h('th', null, x)))),
        h('tbody', null,
          ...locais.map((r) => h('tr', null, h('td', null, chip('Local (app aberto)', 'info')), h('td', null, `${r.code} · ${nomeTipo(r.tipo)}`), h('td', { class: 'v' }, `${DIRECOES[r.direcao]} ${fmtNum(r.limite, 4)}`), h('td', null, r.armada ? 'aguardando o limite' : 'disparou; aguarda voltar'), h('td', null, quando(r.ultimoDisparo)),
            h('td', null, h('button', { class: 'btn small danger', type: 'button', onclick: () => { gravarRegrasTaxa(lerRegrasTaxa().filter((x) => x.id !== r.id)); pintarRegras(); } }, 'Remover')))),
          ...centrais.map((r) => h('tr', null, h('td', null, chip('Central (ntfy)', 'ok')), h('td', null, `${r.params.code} · ${nomeTipo(r.params.rate_type)}`), h('td', { class: 'v' }, `${r.type === 'price_above' ? 'acima de' : 'abaixo de'} ${fmtNum(r.params.value, 4)}`), h('td', null, r.enabled ? (r.armed === false ? 'disparou; aguarda voltar' : 'aguardando o limite') : 'desativada'), h('td', null, quando(r.lastFiredAt)), h('td', null))),
          !locais.length && !centrais.length ? h('tr', null, h('td', { colspan: 6 }, h('span', { class: 'muted' }, 'Nenhuma regra de taxa ainda.'))) : null))));
  };
  const list = h('div', { class: 'stack' });
  const load = async () => {
    const q = new URLSearchParams(Object.entries({ kind, unread: unread ? '1' : '' }).filter(([, v]) => v));
    try {
      const d = await api(`/alerts?${q}`);
      list.replaceChildren(...(d.alerts.length ? d.alerts.map((a) => h('article', { class: `card alert-row ${a.severity} ${a.read ? '' : 'unread'}` },
        h('div', { class: 'row' }, chip(KINDS[a.kind] || a.kind), a.isDemo ? demoChip() : null, h('span', { class: 'muted small grow' }, fmtDT(a.createdAt)),
          ...a.delivery.map((x) => chip(`${CH_LABEL[x.channel] || x.channel}:${{ sent: 'enviado', pending: 'na fila', failed: 'falhou', skipped: 'não enviado' }[x.status] || x.status}`, x.status === 'failed' ? 'bad' : '')),
          a.read ? null : h('button', { class: 'btn small', type: 'button', onclick: async () => { await api(`/alerts/${a.id}/read`, { method: 'POST', body: {} }); await refreshStatus(); load(); } }, 'Marcar como lido')),
        h('strong', null, a.title), a.body ? h('div', { class: 'body small' }, a.body) : null,
        a.link ? (a.link.startsWith('#') ? h('a', { href: a.link, class: 'small' }, 'Abrir no painel') : ext(a.link, 'Abrir fonte ↗', 'small')) : null)) : [h('p', { class: 'empty' }, 'Nenhum alerta ainda. Configure regras em Configurações.')]));
    } catch (e) { list.replaceChildren(errBox(e)); }
  };
  fill(main, 
    h('h1', null, 'Central de alertas'),
    h('p', { class: 'lead' }, 'Histórico de tudo o que o sistema detectou conforme suas regras. Alertas repetidos sobre o mesmo acontecimento são evitados; republicações de notícias não geram novo alerta.'),
    h('div', { class: 'filters' },
      h('label', { class: 'field' }, 'Tipo', h('select', { onchange: (e) => { kind = e.target.value; load(); } }, [['', 'Todos'], ...Object.entries(KINDS)].map(([v, l]) => h('option', { value: v }, l)))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { unread = e.target.checked; load(); } }), 'Só não lidos'),
      h('button', { class: 'btn', type: 'button', onclick: async () => { await api('/alerts/read-all', { method: 'POST', body: {} }); await refreshStatus(); load(); } }, 'Marcar todos como lidos')),
    list,
    h('h2', null, 'Regras de taxa'), regrasBox);
  load(); pintarRegras();
}

// =============== Favoritos ===============
async function viewFavoritos(main) {
  const [favs, cur, news, legis] = await Promise.all([api('/favorites'), api('/currencies'), api('/news'), api('/legislation')]);
  const set = (k) => new Set(favs.filter((f) => f.kind === k).map((f) => f.ref));
  const fc = set('currency'), fn = set('news'), fl = set('legis');
  const cs = cur.currencies.filter((c) => c.active && fc.has(c.code)), ns = news.filter((n) => fn.has(String(n.id))), ls = legis.filter((l) => fl.has(l.id));
  fill(main, 
    h('h1', null, 'Favoritos'),
    !(cs.length + ns.length + ls.length) ? h('p', { class: 'lead' }, 'Marque com ☆ moedas, notícias e proposições para acompanhá-las aqui.') : null,
    cs.length ? [h('h2', null, 'Moedas'), h('div', { class: 'grid' }, cs.map((c) => fxCard(c, () => viewFavoritos(main))))] : null,
    ns.length ? [h('h2', null, 'Notícias'), h('div', { class: 'lista noticias' }, ns.map(newsCard))] : null,
    ls.length ? [h('h2', null, 'Legislação'), h('div', { class: 'lista' }, ls.map(legisCard))] : null);
}

// =============== Configurações ===============
function ruleFormFields(type) {
  const M = state.meta;
  const field = (label, el) => h('label', { class: 'field' }, label, el);
  const code = h('select', null, M.currencies.map((c) => h('option', { value: c.code }, c.pair)));
  const rt = h('select', null, [['comercial', 'Comercial'], ['ptax', 'PTAX'], ['turismo', 'Turismo']].map(([v, l]) => h('option', { value: v }, l)));
  const val = h('input', { type: 'number', step: 'any', min: 0 });
  const pct = h('input', { type: 'number', step: '0.1', min: 0.1, value: 1 });
  const win = h('select', null, [[15, '15 minutos'], [60, '1 hora'], [240, '4 horas'], [1440, '24 horas']].map(([v, l]) => h('option', { value: v, selected: v === 60 }, l)));
  if (type === 'price_above' || type === 'price_below') return { nodes: [field('Moeda', code), field('Tipo de cotação', rt), field(type === 'price_above' ? 'Avisar quando ficar acima de (R$)' : 'Avisar quando ficar abaixo de (R$)', val)], get: () => ({ code: code.value, rate_type: rt.value, value: +val.value }) };
  if (type === 'pct_move') return { nodes: [field('Moeda', code), field('Tipo de cotação', rt), field('Variação mínima (%)', pct), field('Em uma janela de', win)], get: () => ({ code: code.value, rate_type: rt.value, pct: +pct.value, windowMin: +win.value }) };
  if (type === 'news') {
    const lvl = h('select', null, [['alta', 'Só relevância alta'], ['media', 'Média e alta']].map(([v, l]) => h('option', { value: v }, l)));
    const topics = M.topics.map((t) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: t.id }), t.label));
    return { nodes: [field('Relevância mínima', lvl), h('fieldset', null, h('legend', { class: 'small' }, 'Assuntos (nenhum marcado = todos)'), ...topics)], get: () => ({ minLevel: lvl.value, topics: topics.map((l) => l.firstChild).filter((i) => i.checked).map((i) => i.value) }) };
  }
  if (type === 'legis') {
    const mode = h('select', null, [['stage', 'Só mudança de etapa/situação'], ['any', 'Qualquer movimentação (pode ser muito frequente)']].map(([v, l]) => h('option', { value: v }, l)));
    return { nodes: [field('Avisar quando houver', mode)], get: () => ({ mode: mode.value, onlyCurated: true }) };
  }
  const days = h('input', { type: 'text', value: '7,3,1,0' });
  return { nodes: [field('Avisar quantos dias antes (separe por vírgula)', days)], get: () => ({ daysBefore: days.value.split(',').map((x) => +x.trim()).filter((x) => Number.isFinite(x)) }) };
}

function ruleSummary(r) {
  const p = r.params, c = state.meta.currencies.find((x) => x.code === p.code);
  switch (r.type) {
    case 'price_above': return `${c?.pair} (${p.rate_type}) acima de R$ ${fmtNum(p.value, 4)}`;
    case 'price_below': return `${c?.pair} (${p.rate_type}) abaixo de R$ ${fmtNum(p.value, 4)}`;
    case 'pct_move': return `${c?.pair} (${p.rate_type}) variar ±${p.pct}% em ${p.windowMin} min`;
    case 'news': return `Notícias de relevância ${p.minLevel === 'alta' ? 'alta' : 'média ou alta'}${p.topics?.length ? ` · ${p.topics.length} assunto(s)` : ''}`;
    case 'legis': return p.mode === 'any' ? 'Qualquer movimentação nas proposições acompanhadas' : 'Mudança de etapa/situação nas proposições acompanhadas';
    default: return `Prazos: ${p.daysBefore?.join(', ')} dia(s) antes`;
  }
}

/** URL do repositório, deduzida do endereço do GitHub Pages (usuario.github.io/repositorio). */
function repoUrl() {
  const m = /^([^.]+)\.github\.io$/.exec(location.hostname);
  const repo = location.pathname.split('/').filter(Boolean)[0];
  return m && repo ? `https://github.com/${m[1]}/${repo}` : 'https://github.com';
}

async function viewConfigStatic(main) {
  const [meta, cur, rules, prefs, status] = await Promise.all([Promise.resolve(state.meta), api('/currencies'), api('/rules'), api('/prefs'), api('/status')]);
  const edit = ext(`${repoUrl()}/edit/main/config/settings.json`, 'Editar config/settings.json no GitHub ↗');
  const d = prefs.delivery;
  main.replaceChildren(...[
    h('h1', null, 'Configurações'),
    banner('info', h('strong', null, 'Nesta versão as configurações ficam em um arquivo. '), 'Para mudar moedas, regras de alerta, horários ou prazos, edite o arquivo no GitHub e salve; a próxima coleta (até ~15 min) aplica. ', edit),
    h('div', { class: 'card stack' }, h('h3', null, 'Receber alertas no celular (ntfy)'),
      h('ol', { class: 'small' }, h('li', null, 'Instale o app gratuito ', h('strong', null, 'ntfy'), ' (Android: Google Play · iPhone: App Store).'), h('li', null, 'No app, toque em "+" e assine o tópico secreto que foi informado a você na configuração.'), h('li', null, 'Pronto: os alertas chegam como notificação, mesmo com este app fechado.')),
      chip(status.channels.ntfy ? 'ntfy configurado no servidor' : 'ntfy ainda NÃO configurado (falta o segredo NTFY_TOPIC no GitHub)', status.channels.ntfy ? 'ok' : 'warn')),
    h('div', { class: 'card stack' }, h('h3', null, 'Moedas acompanhadas'), h('div', { class: 'tags' }, ...cur.currencies.filter((c) => c.active).map((c) => chip(`${c.pair}`)))),
    h('div', { class: 'card stack' }, h('h3', null, 'Regras de alerta'), ...rules.rules.map((r) => h('div', { class: 'alert-row card' }, h('div', { class: 'row' }, h('strong', { class: 'grow' }, r.name), r.enabled ? chip('Ativa', 'ok') : chip('Desativada'), ...r.channels.map((c) => chip(CH_LABEL[c] || c))), h('div', { class: 'small muted' }, ruleSummary(r))))),
    h('div', { class: 'card stack' }, h('h3', null, 'Recebimento'),
      h('p', { class: 'small' }, `Notificações no celular entre ${d.startHour}h e ${d.endHour}h (Brasília)${d.weekdaysOnly ? ', só em dias úteis' : ''}, com intervalo mínimo de ${d.minIntervalMin} min; alertas acumulados saem juntos.`),
      h('p', { class: 'small' }, `Resumo diário: ${prefs.digest.daily.enabled ? `às ${prefs.digest.daily.hour}h` : 'desativado'} · Resumo semanal: ${prefs.digest.weekly.enabled ? `${WEEKDAYS[prefs.digest.weekly.weekday]}, ${prefs.digest.weekly.hour}h` : 'desativado'}`)),
    h('div', { class: 'card stack' }, h('h3', null, 'Estado das coletas'),
      h('p', { class: 'small muted' }, `Última geração dos dados: ${fmtDT(status.generatedAt)} (${ago(status.generatedAt)}). O GitHub executa a coleta de ~15 em ~15 min, com atrasos possíveis.`),
      h('table', { class: 't' }, h('thead', null, h('tr', null, ['Tarefa', 'Última coleta ok', 'Situação'].map((x) => h('th', null, x)))),
        h('tbody', null, status.jobs.map((j) => h('tr', null, h('td', null, j.label), h('td', null, j.lastOkAt ? `${fmtDT(j.lastOkAt)} (${ago(j.lastOkAt)})` : 'nunca'), h('td', null, j.consecutiveFailures ? chip(`${j.consecutiveFailures} falha(s): ${(j.lastError || '').slice(0, 90)}`, 'bad') : j.stale ? chip('desatualizada', 'warn') : chip('ok', 'ok'))))))),
    h('h2', null, 'Ajuda'),
    h('div', { class: 'card stack' }, h('h3', null, 'Glossário'), h('dl', { class: 'meta' }, Object.entries(meta.glossary).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]))),
  ]);
}

async function viewConfig(main) {
  if (state.static) return viewConfigStatic(main);
  const [meta, cur, rules, prefs, status] = await Promise.all([Promise.resolve(state.meta), api('/currencies'), api('/rules'), api('/prefs'), api('/status')]);
  state.prefs = prefs; state.status = status; renderNotices();
  const av = status.channels;

  // Moedas
  const curBox = h('div', { class: 'card stack' }, h('h3', null, 'Moedas acompanhadas'),
    h('p', { class: 'muted small' }, 'Marque para ativar. Moedas novas passam a ser coletadas na próxima rodada e o histórico é carregado automaticamente.'),
    h('div', { class: 'grid' }, cur.currencies.map((c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.active, onchange: async (e) => { try { await api(`/currencies/${c.code}/active`, { method: 'POST', body: { active: e.target.checked } }); } catch (err) { alert(err.message); e.target.checked = !e.target.checked; } } }), `${c.pair} — ${c.name}`, !c.hasPtax ? h('span', { class: 'muted small' }, ' (sem PTAX)') : null))));

  // Regras
  let ruleType = 'price_above', ff = ruleFormFields(ruleType);
  const ffBox = h('div', { class: 'filters' }, ...ff.nodes);
  const name = h('input', { type: 'text', maxlength: 120, placeholder: 'Nome (opcional)' });
  const chEmail = h('input', { type: 'checkbox' }), chTg = h('input', { type: 'checkbox' }), chNt = h('input', { type: 'checkbox' });
  const cool = h('input', { type: 'number', min: 0, max: 1440, value: 60 });
  const typeSel = h('select', { onchange: (e) => { ruleType = e.target.value; ff = ruleFormFields(ruleType); ffBox.replaceChildren(...ff.nodes); } }, Object.entries(meta.ruleTypes).map(([v, l]) => h('option', { value: v }, l)));
  const rulesList = h('div', { class: 'stack' }, rules.rules.map((r) => h('div', { class: 'card alert-row' },
    h('div', { class: 'row' }, h('strong', { class: 'grow' }, r.name), chip(meta.ruleTypes[r.type]), ...r.channels.map((c) => chip(CH_LABEL[c] || c))),
    h('div', { class: 'small muted' }, ruleSummary(r)),
    h('div', { class: 'row' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: r.enabled, onchange: async (e) => { await api(`/rules/${r.id}`, { method: 'PUT', body: { enabled: e.target.checked } }); } }), 'Ativa'),
      h('button', { class: 'btn small danger', type: 'button', onclick: async () => { if (confirm('Remover esta regra?')) { await api(`/rules/${r.id}`, { method: 'DELETE' }); viewConfig(main); } } }, 'Remover')))));
  const ruleForm = h('form', { class: 'card stack', onsubmit: async (e) => {
    e.preventDefault();
    const channels = ['inapp', ...(chEmail.checked ? ['email'] : []), ...(chTg.checked ? ['telegram'] : []), ...(chNt.checked ? ['ntfy'] : [])];
    try { await api('/rules', { method: 'POST', body: { type: ruleType, name: name.value, params: ff.get(), channels, cooldown_min: +cool.value } }); viewConfig(main); } catch (err) { alert(err.message); }
  } },
    h('h3', null, 'Nova regra de alerta'),
    h('label', { class: 'field' }, 'Tipo de alerta', typeSel), ffBox, h('div', { class: 'filters' }, h('label', { class: 'field' }, 'Nome', name), h('label', { class: 'field' }, 'Intervalo mínimo entre disparos (min)', cool)),
    h('div', { class: 'row' }, h('span', { class: 'small' }, 'Enviar também por:'),
      h('label', { class: 'check' }, chEmail, 'E-mail'), h('label', { class: 'check' }, chTg, 'Telegram'), h('label', { class: 'check' }, chNt, 'Celular (ntfy)')),
    h('button', { class: 'btn primary', type: 'submit' }, 'Adicionar regra'));

  // Entrega e canais
  const d = prefs.delivery, E = prefs.channels.email, T = prefs.channels.telegram, DD = prefs.digest.daily, WW = prefs.digest.weekly;
  const num = (v, a, b) => h('input', { type: 'number', min: a, max: b, value: v });
  const startH = num(d.startHour, 0, 23), endH = num(d.endHour, 0, 24), minInt = num(d.minIntervalMin, 0, 1440);
  const wk = h('input', { type: 'checkbox', checked: d.weekdaysOnly });
  const ntEn = h('input', { type: 'checkbox', checked: prefs.channels.ntfy?.enabled });
  const emEn = h('input', { type: 'checkbox', checked: E.enabled }), emTo = h('input', { type: 'email', value: E.to, placeholder: 'voce@empresa.com.br' });
  const tgEn = h('input', { type: 'checkbox', checked: T.enabled }), tgId = h('input', { type: 'text', value: T.chatId, placeholder: 'ex.: 123456789' });
  const dEn = h('input', { type: 'checkbox', checked: DD.enabled }), dHr = num(DD.hour, 0, 23);
  const wEn = h('input', { type: 'checkbox', checked: WW.enabled }), wHr = num(WW.hour, 0, 23);
  const wDay = h('select', null, WEEKDAYS.map((n, i) => h('option', { value: i, selected: i === WW.weekday }, n)));
  const dEm = h('input', { type: 'checkbox', checked: DD.channels.includes('email') }), dTg = h('input', { type: 'checkbox', checked: DD.channels.includes('telegram') });
  const wEm = h('input', { type: 'checkbox', checked: WW.channels.includes('email') }), wTg = h('input', { type: 'checkbox', checked: WW.channels.includes('telegram') });
  const regime = h('select', null, [['', 'Não informado'], ...meta.regimes.map((r) => [r, r])].map(([v, l]) => h('option', { value: v, selected: prefs.profile.regime === v }, l)));
  const setor = h('select', null, [['', 'Não informado'], ...SETORES.map((r) => [r, r])].map(([v, l]) => h('option', { value: v, selected: prefs.profile.setor === v }, l)));
  const uf = h('select', null, [['', 'Não informado'], ...meta.ufs.map((r) => [r, r])].map(([v, l]) => h('option', { value: v, selected: prefs.profile.uf === v }, l)));
  const msg = h('span', { class: 'small', role: 'status' });
  const chans = (a, b) => [...['inapp'], ...(a.checked ? ['email'] : []), ...(b.checked ? ['telegram'] : [])];
  const test = (ch) => h('button', { class: 'btn small', type: 'button', disabled: !av[ch], title: av[ch] ? '' : 'Credenciais não configuradas no servidor', onclick: async () => { msg.textContent = 'Enviando teste…'; try { await api('/channels/test', { method: 'POST', body: { channel: ch } }); msg.textContent = 'Teste enviado. Verifique sua caixa.'; } catch (e) { msg.textContent = e.message; } } }, 'Enviar teste');
  const tgFind = h('button', { class: 'btn small', type: 'button', disabled: !av.telegram, onclick: async () => { msg.textContent = 'Procurando…'; try { const r = await api('/telegram/chats'); msg.textContent = r.chats.length ? `Chats encontrados: ${r.chats.map((c) => `${c.id} (${c.nome})`).join('; ')}` : r.dica; if (r.chats[0]) tgId.value = r.chats[0].id; } catch (e) { msg.textContent = e.message; } } }, 'Descobrir meu Chat ID');
  const save = async () => {
    try {
      state.prefs = await api('/prefs', { method: 'PUT', body: {
        delivery: { startHour: +startH.value, endHour: +endH.value, weekdaysOnly: wk.checked, minIntervalMin: +minInt.value },
        channels: { email: { enabled: emEn.checked, to: emTo.value }, telegram: { enabled: tgEn.checked, chatId: tgId.value }, ntfy: { enabled: ntEn.checked } },
        digest: { daily: { enabled: dEn.checked, hour: +dHr.value, channels: chans(dEm, dTg) }, weekly: { enabled: wEn.checked, hour: +wHr.value, weekday: +wDay.value, channels: chans(wEm, wTg) } },
        profile: { regime: regime.value, setor: setor.value, uf: uf.value },
      } });
      state.legis = null; msg.textContent = 'Configurações salvas.';
    } catch (e) { msg.textContent = e.message; }
  };
  const cfg = (...kids) => h('div', { class: 'card stack' }, ...kids);
  const f = (l, el) => h('label', { class: 'field' }, l, el);
  const delivery = cfg(h('h3', null, 'Recebimento e canais externos'),
    banner('info', 'Os alertas sempre aparecem no painel. E-mail e Telegram só funcionam se o servidor tiver as credenciais configuradas (variáveis de ambiente). Envios fora do horário ficam na fila até a janela abrir; alertas comuns acumulados saem juntos em uma mensagem, respeitando o intervalo mínimo.'),
    h('div', { class: 'filters' }, f('Receber a partir de (hora)', startH), f('Receber até (hora)', endH), f('Intervalo mínimo entre mensagens (min)', minInt), h('label', { class: 'check' }, wk, 'Só em dias úteis')),
    h('div', { class: 'filters' }, h('label', { class: 'check' }, emEn, 'E-mail'), f('Enviar para', emTo), chip(av.email ? 'SMTP configurado no servidor' : 'SMTP NÃO configurado', av.email ? 'ok' : 'warn'), test('email')),
    h('div', { class: 'filters' }, h('label', { class: 'check' }, ntEn, 'Celular (ntfy)'), chip(av.ntfy ? 'NTFY_TOPIC configurado' : 'NTFY_TOPIC NÃO configurado', av.ntfy ? 'ok' : 'warn'), test('ntfy')),
    h('div', { class: 'filters' }, h('label', { class: 'check' }, tgEn, 'Telegram'), f('Chat ID', tgId), chip(av.telegram ? 'Bot configurado no servidor' : 'Bot NÃO configurado', av.telegram ? 'ok' : 'warn'), test('telegram'), tgFind),
    h('h3', null, 'Resumos'),
    h('div', { class: 'filters' }, h('label', { class: 'check' }, dEn, 'Resumo diário'), f('às (hora)', dHr), h('label', { class: 'check' }, dEm, 'e-mail'), h('label', { class: 'check' }, dTg, 'Telegram')),
    h('div', { class: 'filters' }, h('label', { class: 'check' }, wEn, 'Resumo semanal'), f('dia', wDay), f('às (hora)', wHr), h('label', { class: 'check' }, wEm, 'e-mail'), h('label', { class: 'check' }, wTg, 'Telegram')),
    h('h3', null, 'Perfil da empresa (filtro padrão da legislação)'),
    h('div', { class: 'filters' }, f('Regime tributário', regime), f('Setor', setor), f('Estado (UF)', uf)),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Salvar'), msg),
    h('p', { class: 'muted small' }, 'Horários no fuso America/Sao_Paulo (Brasília).'));

  // Fontes
  const src = h('div', { class: 'card stack' }, h('h3', null, 'Estado das coletas'),
    h('table', { class: 't' }, h('thead', null, h('tr', null, ['Tarefa', 'Frequência', 'Última coleta ok', 'Situação'].map((x) => h('th', null, x)))),
      h('tbody', null, status.jobs.map((j) => h('tr', null, h('td', null, j.label), h('td', null, `a cada ${j.everyMin >= 1440 ? '24 h' : j.everyMin + ' min'}`), h('td', null, j.lastOkAt ? `${fmtDT(j.lastOkAt)} (${ago(j.lastOkAt)})` : 'nunca'), h('td', null, j.consecutiveFailures ? chip(`${j.consecutiveFailures} falha(s): ${(j.lastError || '').slice(0, 90)}`, 'bad') : j.stale ? chip('desatualizada', 'warn') : chip('ok', 'ok')))))));

  // Glossário
  const gloss = h('div', { class: 'card stack' }, h('h3', null, 'Glossário'), h('dl', { class: 'meta' }, Object.entries(meta.glossary).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])));

  fill(main, h('h1', null, 'Configurações'), curBox, h('h2', null, 'Regras de alerta'), rulesList, ruleForm, h('h2', null, 'Entrega'), delivery, h('h2', null, 'Fontes'), src, h('h2', null, 'Ajuda'), gloss);
}

// =============== Simulador de remessa ===============
// =============== Tributos por país (referência) ===============
function viewTributos(main) {
  const chipS = (st) => chip(STATUS[st].label, STATUS[st].cls);
  const fontesNodes = (ids) => (ids || []).flatMap((id, i) => (FONTES[id] ? [i ? ' · ' : '', ext(FONTES[id][1], FONTES[id][0])] : []));
  const nats = Object.entries(NATUREZAS);
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const irTxt = (x) => (x.ir != null ? `${fmtNum(x.ir, 0)}%` : x.irCondicional != null ? `${fmtNum(x.irCondicional, 0)}% (só se cumprir os requisitos)` : '—');
  const tabela = h('div', { class: 'card flush tw' }, h('table', { class: 't' },
    h('thead', null, h('tr', null, h('th', null, 'IRRF na remessa'), ...nats.map(([, n]) => h('th', null, n.label)))),
    h('tbody', null, PAISES_LISTA.map((p) => h('tr', null, h('td', null, h('strong', null, p)), ...nats.map(([k]) => {
      const s = sugerirIR(p, k, hoje);
      return h('td', null, h('div', null, h('strong', null, irTxt(s)), s.irMin != null && s.irMin !== s.ir ? h('span', { class: 'muted small' }, ` (até ${fmtNum(s.irMin, 0)}%)`) : null), chipS(s.status));
    }))))));
  const porPais = PAISES_LISTA.map((p) => {
    const detalhes = nats.map(([k, n]) => sugerirIR(p, k, hoje));
    return h('details', { class: 'explain' }, h('summary', null, p),
      h('div', { class: 'stack small' },
        h('p', null, h('strong', null, 'Tratado / lista: '), detalhes[0].tratado),
        ...detalhes.map((s) => h('p', null, h('strong', null, `${NATUREZAS[s.natureza].label}: ${irTxt(s)}`), ' ', chipS(s.status), ' ', s.nota, s.motivo ? ` ${s.motivo}` : '', s.dispositivo ? ` Dispositivo: ${s.dispositivo}.` : '', s.condicoes.length ? ` Condições: ${s.condicoes.join(' ')}` : '', ` Revisada em ${fmtDay(s.revisadoEm)}; validada por profissional: ${s.validada ? 'sim' : 'não'}.`, s.fontes.length ? h('span', null, ' Fontes: ', ...fontesNodes(s.fontes)) : null))));
  });
  const outros = Object.values(OUTROS).map((o) => h('div', { class: 'small' }, h('strong', null, `${o.label}${o.pct ? `: ${fmtNum(o.pct, 2)}%` : ''}`), ' ', chipS(o.status), ' ', o.nota, o.fontes.length ? h('span', null, ' Fontes: ', ...fontesNodes(o.fontes)) : null));
  fill(main,
    h('h1', null, 'Tributos por país'),
    h('p', { class: 'lead' }, 'Referência rápida do imposto de renda retido (IRRF) ao pagar serviços ao exterior e dos demais tributos da operação. Cada linha mostra o grau de confiança e a fonte. Nada aqui foi validado por contador.'),
    banner('warn', h('strong', null, 'Use para orçar, não para decidir sozinho. '), 'Onde há faixa (por exemplo 15% e "até 10%"), orce com o maior valor. As regras e as páginas de origem mudam: a lista de tributação favorecida que li só mostra alterações até 2017, e a Colômbia não teve os artigos do tratado lidos.'),
    tabela,
    h('h2', null, 'Detalhe por país'), h('div', { class: 'stack' }, ...porPais),
    h('h2', null, 'Outros tributos do serviço importado (a empresa recolhe)'),
    h('div', { class: 'card stack' }, ...outros, h('p', { class: 'small' }, h('strong', null, 'IBS e CBS: '), IBS_CBS, ' ', h('span', null, 'Fonte: '), ...fontesNodes(['lc214']))),
    h('h2', null, 'IOF'),
    h('div', { class: 'card stack small' }, ...[['Pagamento ao exterior: serviço', { modo: 'pagamento', natureza: 'tecnico' }], ['Pagamento ao exterior: importação de mercadoria', { modo: 'pagamento', natureza: 'mercadoria' }], ['Recebimento de exportação', { modo: 'recebimento', natureza: 'exportacao' }], ['Outro ingresso (reembolso, devolução etc.)', { modo: 'recebimento', natureza: 'outro' }]].map(([titulo, p]) => {
      const r = sugerirIOF({ ...p, data: hoje });
      return h('div', { class: 'stack' }, h('p', null, h('strong', null, `${titulo}: ${r.pct != null ? `${fmtNum(r.pct, 2)}%` : 'sem regra para a data'} `), chipS(r.status), ' ', r.inciso ? `${r.inciso}; ${r.ato}.` : r.motivo || ''), ...(r.condicoes || []).map((c) => h('p', { class: 'muted' }, '• ', c)));
    }), h('p', null, 'Fonte: ', ...fontesNodes(['iof']), ` Revisado em ${fmtDay('2026-12-13')}. Não é validação profissional: confirme com o banco o enquadramento da finalidade informada.`)),
    h('h2', null, 'Exportação do Rompex'),
    h('div', { class: 'card stack small' }, ...EXPORTACAO.map((e) => h('p', null, h('strong', null, e.titulo + ': '), chipS(e.status), ' ', e.texto, e.fontes ? h('span', null, ' Fontes: ', ...fontesNodes(e.fontes)) : null))),
    h('h2', null, 'Pendente de confirmação'),
    h('div', { class: 'card stack small' }, h('ul', null,
      h('li', null, 'Alíquotas de IRRF por país conferidas por contador, especialmente serviço técnico e não técnico.'),
      h('li', null, 'Texto e vigência do tratado com a Colômbia, e a equiparação de serviço técnico a royalties no tratado com o Chile.'),
      h('li', null, 'Se a CIDE de 10% se aplica ao seu caso concreto (a cotação do banco não a inclui).'),
      h('li', null, 'Alíquota de ISS do seu município e tratamento de PIS/Cofins-importação (base e crédito).'),
      h('li', null, 'Tratamento tributário de uma NF-e de exportação do Rompex e a tarifa de importação em cada país de destino.'))));
}

// =============== Roteamento ===============
const navegar = (destino, extra) => {
  if (destino === 'conferir') { state.simPainel = 'conferir'; location.hash = '#/operacoes/simulador'; if (!state.rotaAtual || state.rotaAtual === 'operacoes/simulador') route(); return; }
  if (destino === 'modelo') { state.modeloAplicar = extra; location.hash = '#/operacoes/simulador'; if (state.rotaAtual === 'operacoes/simulador') route(); return; }
  const alvo = '#/' + destino; if (location.hash === alvo) route(); else location.hash = alvo;
};
const regrasTaxa = { ler: lerRegrasTaxa, gravar: gravarRegrasTaxa };
const ctxBase = () => ({ banner, chip, loading, errBox, state, navegar, regras: regrasTaxa });
const viewSimulador = (main) => montarSimulador(main, ctxBase());
const moedasAtivas = async () => (await api('/currencies')).currencies.filter((c) => c.active);
const viewOperacoes = async (main) => { const m = (await moedasAtivas()).map((c) => c.code); const nova = state.abrirNova; state.abrirNova = false; return montarOperacoes(main, { ...ctxBase(), moedas: m, abrirNova: nova }); };
const viewModelos = (main) => montarModelos(main, ctxBase());
const viewExposicao = async (main) => {
  const cur = await api('/currencies'); refreshFreshness(cur);
  const taxas = {};
  for (const c of cur.currencies.filter((x) => x.active)) { const t = (c.types || []).find((x) => x.type === 'ptax' && x.available) || (c.types || []).find((x) => x.type === 'comercial' && x.available); if (t) taxas[c.code] = { valor: t.value, fonte: t.short + (t.type === 'ptax' ? ' (BCB)' : ' (mercado)'), data: t.quoteTs.slice(0, 10) }; }
  return montarExposicao(main, { ...ctxBase(), taxas });
};
const viewInicio = (main) => montarInicio(main, { ...ctxBase(), api, toggleFav, refreshFreshness, disparosLocais: () => state.disparosLocais, navegar });
/** Saúde das fontes de dados e calendário de dias sem publicação (separado do cadastro de alíquotas e das operações). */
function saudeFontes() {
  const jobs = state.status?.jobs || [];
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const ano = +hoje.slice(0, 4);
  const lista = [...feriadosNacionais(ano), ...feriadosNacionais(ano + 1)].filter((x) => x.data >= hoje).slice(0, 8);
  const situacao = (j) => (j.consecutiveFailures >= 3 ? chip('Falhando', 'bad') : j.consecutiveFailures > 0 ? chip('Falha recente', 'warn') : j.stale ? chip('Atrasada', 'warn') : chip('Em dia', 'ok'));
  return [
    h('h2', null, 'Saúde das fontes de dados'),
    h('div', { class: 'card flush tw' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['Fonte', 'Situação', 'Última coleta bem-sucedida', 'Falhas seguidas', 'Último erro'].map((x) => h('th', null, x)))),
      h('tbody', null, jobs.length ? jobs.map((j) => h('tr', null, h('td', null, j.label), h('td', null, situacao(j)), h('td', null, j.lastOkAt ? `${fmtDT(j.lastOkAt)} · ${ago(j.lastOkAt)}` : 'nunca'), h('td', { class: 'v' }, String(j.consecutiveFailures)), h('td', null, j.lastError || '—'))) : [h('tr', null, h('td', { colspan: 5 }, h('span', { class: 'muted' }, 'Sem informação das coletas ainda.')))]))),
    h('p', { class: 'small muted' }, 'Falha persistente (3 coletas seguidas) gera UM aviso e outro quando a fonte volta: não há aviso a cada coleta. Fim de semana e feriado não são falha: o câmbio fica no último fechamento.'),
    h('h2', null, 'Dias sem publicação de câmbio'),
    h('div', { class: 'card stack small' }, h('p', null, motivoNaoUtil(hoje) ? `Hoje (${fmtDay(hoje)}): ${motivoNaoUtil(hoje)}. Não há PTAX nem mercado interbancário.` : `Hoje (${fmtDay(hoje)}) é dia útil.`),
      h('ul', null, lista.map((x) => h('li', null, `${fmtDay(x.data)}: ${x.nome}${x.tipo === 'ponto_facultativo' ? ' (ponto facultativo, sem expediente bancário)' : ''}`))),
      h('p', { class: 'muted' }, 'Lista dos feriados nacionais usuais. NÃO é o calendário oficial: o calendário bancário do BCB/Febraban pode divergir (feriados estaduais e municipais, decisões pontuais). A faixa de 9h às 17h do mercado é uma aproximação, não um horário oficial.')),
  ];
}
const viewConfigComSaude = async (main) => { await viewConfig(main); main.append(...saudeFontes()); };
const VIEWS = {
  inicio: viewInicio, 'mercado/cotacoes': viewMoedas, 'mercado/noticias': viewNoticias, 'operacoes/simulador': viewSimulador, 'operacoes/lista': viewOperacoes, 'operacoes/exposicao': viewExposicao, 'operacoes/modelos': viewModelos,
  'tributos/paises': viewTributos, 'tributos/legislacao': viewLegislacao, 'tributos/agenda': viewAgenda, 'mais/alertas': viewAlertas, 'mais/favoritos': viewFavoritos, 'mais/config': viewConfigComSaude,
};

state.scroll = state.scroll || {};
async function route() {
  const r = resolverRota(location.hash);
  if (r.nova) state.abrirNova = true;
  if (state.rotaAtual) state.scroll[state.rotaAtual] = window.scrollY; // lembra a posição de rolagem da tela que está saindo
  state.rotaAtual = r.chave;
  for (const a of document.querySelectorAll('nav a[data-area], .sheet a[data-area]')) { const atual = a.dataset.area === r.area && (!a.dataset.sub || a.dataset.sub === r.sub); if (atual) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  const mais = document.getElementById('mais'); if (mais) { if (r.area === 'mais') mais.setAttribute('aria-current', 'page'); else mais.removeAttribute('aria-current'); }
  const lay = document.querySelector('.layout'); if (lay) lay.dataset.area = r.cor;
  const bar = document.body; bar.dataset.area = r.cor;
  const rot = r.area === 'inicio' ? 'Início' : `${AREAS[r.area].rotulo} · ${subRotulo(r.area, r.sub)}`;
  const pt = document.getElementById('pagetitle'); if (pt) pt.textContent = rot;
  document.title = `${rot} · RP Intercontinental`;
  setSheet(false);
  const main = document.getElementById('main');
  const subs = AREAS[r.area].subs;
  const corpo = h('div', { class: 'corpo' }, loading());
  main.classList.remove('entra');
  fill(main, subs.length ? h('nav', { class: 'subtabs', 'aria-label': `Seções de ${AREAS[r.area].rotulo}` }, subs.map(([k, l]) => h('a', { href: `#/${r.area}/${k}`, 'aria-current': k === r.sub ? 'page' : null }, l))) : null, corpo);
  try { await VIEWS[r.chave](corpo); } catch (e) { if (e.message !== 'Sessão expirada') fill(corpo, errBox(e)); }
  main.classList.add('entra');
  window.scrollTo(0, state.scroll[r.chave] || 0);
  main.focus({ preventScroll: true });
  clearInterval(state.timer);
  if (r.chave !== 'mercado/cotacoes') clearInterval(state.live);
  if (r.chave === 'mercado/cotacoes' && !state.static) state.timer = setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]')) VIEWS[r.chave](corpo).catch(() => {}); }, 60000);
}

function showLogin(msg) {
  app.replaceChildren(h('form', { class: 'card login stack', onsubmit: async (e) => {
    e.preventDefault();
    try { await api('/login', { method: 'POST', body: { password: e.target.password.value } }); start(); } catch (err) { document.getElementById('lerr').textContent = err.message; }
  } }, h('h1', null, 'RP Intercontinental'), h('p', { class: 'muted' }, msg || 'Informe a senha de acesso.'),
  h('label', { class: 'field' }, 'Senha', h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true, autofocus: true })),
  h('div', { id: 'lerr', class: 'small', role: 'alert' }), h('button', { class: 'btn primary', type: 'submit' }, 'Entrar')));
}

async function start() {
  state.static = await initMode();
  if (state.static && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  try {
    [state.meta, state.status, state.prefs] = await Promise.all([api('/meta'), api('/status'), api('/prefs')]);
  } catch (e) { if (e.message !== 'Sessão expirada') app.replaceChildren(errBox(e)); return; }
  renderShell(); renderNotices(); await route();
  setInterval(() => { if (!document.hidden) refreshStatus(); }, 60000);
}

window.addEventListener('auth-required', () => showLogin('Sua sessão expirou ou é necessário entrar.'));
window.addEventListener('hashchange', () => { if (state.meta) route(); });
start();
