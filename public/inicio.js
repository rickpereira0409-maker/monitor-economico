// Tela inicial: "o que preciso acompanhar ou resolver hoje?". Só mostra o que tem utilidade; sem dados, orienta o próximo passo.
import { h, fill, fmtNum, fmtDay, fmtDT, ago } from './lib.js';
import { repoComp, hojeSP, abrirForm } from './gestao.js';
import { vencimentos, pendencias, TIPOS, SITUACOES } from './compromissos.js';
import { montarResumo } from './resumo.js';
import { toast, copiar } from './ui.js';

const CHAVE = 'rp.inicio.v1';
const BLOCOS = [['pendencias', 'Pendências e vencimentos'], ['moedas', 'Moedas favoritas'], ['operacoes', 'Operações próximas'], ['alertas', 'Alertas acionados'], ['noticias', 'Notícias relevantes']];
const lerPrefs = () => { try { const p = JSON.parse(localStorage.getItem(CHAVE) || '{}'); return { ocultos: Array.isArray(p.ocultos) ? p.ocultos.filter((x) => BLOCOS.some(([k]) => k === x)) : [] }; } catch { return { ocultos: [] }; } };
const gravarPrefs = (p) => { try { localStorage.setItem(CHAVE, JSON.stringify(p)); return true; } catch { return false; } };

const ESTADO = { atual: 'Atual', fechado: 'Último fechamento', atrasado: 'Atrasada', desatualizado: 'Desatualizada', invalido: 'Horário inválido' };

export async function viewInicio(main, ctx) {
  const { api, state, chip, banner, toggleFav, refreshFreshness, disparosLocais, navegar } = ctx;
  const hoje = hojeSP();
  const [cur, favs, alertas, agenda, noticias] = await Promise.all([api('/currencies'), api('/favorites').catch(() => []), api('/alerts?unread=1').catch(() => ({ alerts: [] })), api('/agenda').catch(() => ({ upcoming: [] })), api('/news?level=alta').catch(() => [])]);
  refreshFreshness(cur);
  const prefs = lerPrefs();
  const ativas = cur.currencies.filter((c) => c.active);
  const favCodes = new Set(favs.filter((f) => f.kind === 'currency').map((f) => f.ref));
  const favoritas = ativas.filter((c) => favCodes.has(c.code));
  const comp = repoComp.listar();
  const v = vencimentos(comp, hoje, 14), pend = pendencias(comp, hoje, 7);
  const proximas = comp.filter((c) => c.situacao !== 'liquidada' && c.situacao !== 'cancelada' && c.vencimento >= hoje).slice(0, 5);
  const prazosFiscais = (agenda.upcoming || []).filter((x) => x.daysLeft >= 0 && x.daysLeft <= 14).slice(0, 5);
  const linhaFav = (c) => { const t = (c.types || []).find((x) => x.type === 'comercial' && x.available) || (c.types || []).find((x) => x.available); return t ? { c, t } : null; };
  const favLinhas = favoritas.map(linhaFav).filter(Boolean);

  const bloco = (id, titulo, icone, filhos, classe = '') => (prefs.ocultos.includes(id) ? null : h('section', { class: `bloco ${classe}` }, h('div', { class: 'card' }, h('div', { class: 'bloco-head' }, h('h2', null, titulo)), ...filhos)));
  const vazio = (t) => h('p', { class: 'small muted' }, t);

  // ---- blocos ----
  const bPend = bloco('pendencias', 'Pendências e vencimentos', 'agenda', [
    (v.atrasados.length + pend.length + v.proximos.length + prazosFiscais.length) ? h('ul', { class: 'lista-simples' },
      ...v.atrasados.map((c) => h('li', null, h('span', { class: 'quando' }, fmtDay(c.vencimento)), h('span', null, chip('Atrasada', 'bad'), ' ', c.descricao, h('span', { class: 'muted' }, ` · ${TIPOS[c.tipo].toLowerCase()} ${fmtNum(c.valor, 2)} ${c.moeda}`)))),
      ...pend.map((p) => h('li', null, h('span', { class: 'quando' }, 'Pendente'), h('span', null, p.texto))),
      ...v.proximos.map((c) => h('li', null, h('span', { class: 'quando' }, fmtDay(c.vencimento)), h('span', null, c.descricao, h('span', { class: 'muted' }, ` · ${TIPOS[c.tipo].toLowerCase()} ${fmtNum(c.valor, 2)} ${c.moeda}`)))),
      ...prazosFiscais.map((x) => h('li', null, h('span', { class: 'quando' }, fmtDay(x.date)), h('span', null, x.title, h('span', { class: 'muted' }, x.daysLeft === 0 ? ' · hoje' : ` · em ${x.daysLeft} dia(s)`)))),
    ) : vazio('Nada vencendo nos próximos 14 dias e nenhuma pendência.'),
  ], 'largo');

  const bMoedas = bloco('moedas', 'Moedas favoritas', 'moedas', [
    favLinhas.length ? h('div', { class: 'mini-fx' }, ...favLinhas.map(({ c, t }) => h('button', { class: 'm', type: 'button', onclick: () => { state.mercadoSel = c.code; navegar('mercado'); } },
      h('span', { class: 'par' }, c.pair), h('span', { class: 'val' }, `R$ ${fmtNum(t.value, c.decimals)}`), h('span', { class: 'meta' }, `${t.short}: ${ESTADO[t.estado] || 'Atual'}`), h('span', { class: 'meta' }, `${t.source.split(' (')[0]} · ${fmtDT(t.quoteTs)}`))))
      : vazio('Escolha as moedas que você acompanha todo dia.'),
    h('button', { class: 'btn small mt3', type: 'button', onclick: () => escolherMoedas() }, favLinhas.length ? 'Escolher moedas' : 'Escolher moedas favoritas'),
  ]);

  const bOps = bloco('operacoes', 'Operações próximas', 'simulador', [
    proximas.length ? h('ul', { class: 'lista-simples' }, ...proximas.map((c) => h('li', null, h('span', { class: 'quando' }, fmtDay(c.vencimento)), h('span', null, c.descricao, h('span', { class: 'muted' }, ` · ${fmtNum(c.valor, 2)} ${c.moeda} · `), h('span', { class: 'badge-sit', 'data-s': c.situacao }, SITUACOES[c.situacao])))))
      : h('div', { class: 'stack' }, vazio(comp.length ? 'Nenhuma operação em aberto com vencimento a partir de hoje.' : 'Você ainda não cadastrou operações. Cadastre a primeira para acompanhar vencimentos e a exposição por moeda.'), h('button', { class: 'btn small primary', type: 'button', onclick: () => abrirForm({ moedas: ativas.map((c) => c.code), aoSalvar: () => navegar('inicio') }) }, 'Cadastrar operação')),
  ]);

  const locais = disparosLocais().slice(0, 3);
  const bAlertas = bloco('alertas', 'Alertas acionados', 'alertas', [
    (alertas.alerts.length + locais.length) ? h('ul', { class: 'lista-simples' },
      ...locais.map((d) => h('li', null, h('span', { class: 'quando' }, 'App aberto'), h('span', null, `${d.par}: ${d.regra.direcao} de ${fmtNum(d.regra.limite, 4)}, agora R$ ${fmtNum(d.valor, 4)}`))),
      ...alertas.alerts.slice(0, 5).map((a) => h('li', null, h('span', { class: 'quando' }, ago(a.createdAt)), h('span', null, a.title)))) : vazio('Nenhum alerta novo.'),
    h('a', { class: 'btn small mt3', href: '#/mais/alertas' }, 'Ver todos os alertas'),
  ]);

  const bNoticias = bloco('noticias', 'Notícias relevantes', 'noticias', [
    noticias.length ? h('ul', { class: 'lista-simples' }, ...noticias.slice(0, 3).map((n) => h('li', null, h('span', { class: 'quando' }, ago(n.publishedAt)), h('span', null, h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, n.title), h('span', { class: 'muted' }, ` · ${n.source}`)))))
      : vazio('Nenhuma notícia de alta relevância agora.'),
    h('a', { class: 'btn small mt3', href: '#/mercado/noticias' }, 'Ver notícias'),
  ]);

  const atalhos = h('div', { class: 'card' }, h('div', { class: 'atalhos' },
    h('a', { class: 'btn', href: '#/operacoes/simulador' }, 'Simular remessa'),
    h('button', { class: 'btn', type: 'button', onclick: () => { state.simPainel = 'conferir'; navegar('operacoes/simulador'); } }, 'Conferir confirmação'),
    h('a', { class: 'btn', href: '#/operacoes/nova' }, 'Cadastrar operação'),
    h('button', { class: 'btn', type: 'button', onclick: () => resumoDia() }, 'Resumo do dia')));

  function escolherMoedas() {
    const dlg = h('dialog', { 'aria-label': 'Escolher moedas favoritas' });
    const caixas = ativas.map((c) => ({ c, el: h('input', { type: 'checkbox', checked: favCodes.has(c.code) }) }));
    dlg.append(h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Moedas favoritas'), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
      h('p', { class: 'small muted' }, 'As favoritas aparecem aqui e em destaque em Mercado. Moedas desativadas se ativam em Configurações.'),
      ...caixas.map(({ c, el }) => h('label', { class: 'check' }, el, `${c.code}: ${c.name}`)),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        try { for (const { c, el } of caixas) if (el.checked !== favCodes.has(c.code)) await toggleFav('currency', c.code, el.checked); dlg.close(); toast('Moedas favoritas salvas.'); navegar('inicio'); } catch (e) { toast(`Não foi possível salvar: ${e.message}`, { erro: true }); }
      } }, 'Salvar')));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  }
  function resumoDia() {
    const r = montarResumo({ hoje, favoritas: favLinhas.map(({ c, t }) => ({ par: c.pair, rotulo: t.label, valor: t.value, fonte: t.source.split(' (')[0], quoteTs: t.quoteTs, estado: ESTADO[t.estado] })), vencimentos: v, pendencias: pend,
      alertas: [...locais.map((d) => ({ titulo: `${d.par}: limite ${fmtNum(d.regra.limite, 4)} atingido`, quando: d.em })), ...alertas.alerts.slice(0, 5).map((a) => ({ titulo: a.title, quando: a.createdAt }))], noticias: noticias.slice(0, 3).map((n) => ({ titulo: n.title, fonte: n.source, url: n.url })) });
    const dlg = h('dialog', { 'aria-label': 'Resumo do dia' });
    const ta = h('textarea', { rows: 16, readonly: true }, r.texto);
    dlg.append(h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Resumo do dia'), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')),
      h('p', { class: 'small muted' }, 'Montado neste aparelho. Inclui valores das suas operações: copie só se quiser compartilhar. Nada é enviado automaticamente.'), ta,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => copiar(r.texto, 'Resumo copiado.') }, 'Copiar resumo')));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  }
  function personalizar() {
    const dlg = h('dialog', { 'aria-label': 'Personalizar início' });
    const cx = BLOCOS.map(([k, t]) => ({ k, el: h('input', { type: 'checkbox', checked: !prefs.ocultos.includes(k) }) }));
    dlg.append(h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Personalizar o início'), h('button', { class: 'btn small', type: 'button', onclick: () => dlg.close() }, 'Fechar')), h('p', { class: 'small muted' }, 'Escolha os blocos que aparecem. A preferência fica só neste aparelho.'),
      ...cx.map(({ k, el }, i) => h('label', { class: 'check' }, el, BLOCOS[i][1])),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => {
        const ok = gravarPrefs({ ocultos: cx.filter((x) => !x.el.checked).map((x) => x.k) });
        if (!ok) { toast('Não foi possível guardar a preferência neste aparelho.', { erro: true }); return; }
        dlg.close(); toast('Preferência salva.'); navegar('inicio');
      } }, 'Salvar')));
    dlg.addEventListener('close', () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  }

  fill(main, h('h1', null, 'Início'), h('p', { class: 'lead' }, 'O que acompanhar ou resolver hoje.'),
    h('div', { class: 'row mb3' }, h('span', { class: 'small muted' }, cur.market?.label ? `${cur.market.label}: ${cur.market.reason}` : ''), h('button', { class: 'btn small ml-auto', type: 'button', onclick: personalizar }, 'Personalizar')),
    atalhos, h('div', { class: 'home mt4' }, bPend, bMoedas, bOps, bAlertas, bNoticias));
}
