// Resumo diário legível. Lógica pura. É montado NO APARELHO a partir de dados já carregados e só pode ser copiado pelo usuário:
// não há função de envio. Detalhes privados (compromissos, valores, contrapartes) nunca entram no resumo enviado por notificações.
const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');
const hora = (ts) => new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const n2 = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function hostDe(url) { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; } }
export const tituloLegivel = (t, max = 140) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };

/** Linha de notícia legível: título e fonte; o endereço só aparece como domínio, e nunca o de redirecionamento do Google. */
export function linhaNoticia(n) {
  const host = hostDe(n.url || n.link || '');
  const mostra = host && !/(^|\.)google\.com$/.test(host) && host !== n.fonte ? ` (${host})` : '';
  return `${tituloLegivel(n.titulo || n.title)} — ${n.fonte || n.source || 'fonte não informada'}${mostra}`;
}

export function montarResumo({ hoje, favoritas = [], vencimentos = { atrasados: [], proximos: [] }, pendencias = [], alertas = [], noticias = [], tiposTexto = { pagar: 'a pagar', receber: 'a receber' } }) {
  const secoes = [];
  secoes.push({ titulo: 'Moedas acompanhadas', linhas: favoritas.length ? favoritas.map((f) => `${f.par}: R$ ${n2(f.valor)} (${f.rotulo}; fonte ${f.fonte}; cotação de ${hora(f.quoteTs)}${f.estado ? `; ${f.estado}` : ''})`) : ['Nenhuma moeda favorita escolhida.'] });
  const venc = [...vencimentos.atrasados.map((c) => `ATRASADO desde ${dm(c.vencimento)}: ${c.descricao}, ${tiposTexto[c.tipo]} ${n2(c.valor)} ${c.moeda}`), ...vencimentos.proximos.map((c) => `${dm(c.vencimento)}: ${c.descricao}, ${tiposTexto[c.tipo]} ${n2(c.valor)} ${c.moeda}`)];
  secoes.push({ titulo: 'Vencimentos', linhas: venc.length ? venc : ['Nenhum vencimento em aberto no período.'] });
  if (pendencias.length) secoes.push({ titulo: 'Pendências', linhas: pendencias.map((p) => p.texto || p) });
  secoes.push({ titulo: 'Alertas', linhas: alertas.length ? alertas.map((a) => `${tituloLegivel(a.titulo || a.title)}${a.quando ? ` (${hora(a.quando)})` : ''}`) : ['Nenhum alerta novo.'] });
  if (noticias.length) secoes.push({ titulo: 'Notícias de maior relevância (interpretação automática: confira na fonte)', linhas: noticias.map(linhaNoticia) });
  const texto = [`RP Intercontinental: resumo de ${dm(hoje)}`, ...secoes.flatMap((s) => ['', s.titulo.toUpperCase(), ...s.linhas.map((l) => `• ${l}`)]), '', 'Resumo gerado neste aparelho. Os valores dos seus compromissos não são enviados a nenhum serviço.'].join('\n');
  return { texto, secoes, privado: true };
}
