// Componentes pequenos de interface (só navegador): aviso curto com desfazer e ajuda contextual.
import { h } from './lib.js';

let regiao = null;
/**
 * Aviso curto de confirmação ou erro. Confirmações somem sozinhas; erros ficam até serem dispensados.
 * `acao: { rotulo, fn }` oferece "Desfazer" (ou outra ação) no próprio aviso.
 */
export function toast(msg, { acao = null, erro = false, ms = 4500 } = {}) {
  regiao ||= document.getElementById('toasts') || document.body.appendChild(h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const t = h('div', { class: `toast${erro ? ' erro' : ''}` }, h('span', null, msg),
    acao ? h('button', { type: 'button', onclick: () => { t.remove(); acao.fn(); } }, acao.rotulo) : null,
    h('button', { type: 'button', 'aria-label': 'Dispensar aviso', onclick: () => t.remove() }, '×'));
  regiao.append(t);
  if (!erro) setTimeout(() => t.remove(), acao ? 8000 : ms);
  return t;
}

/** Botão "?" com explicação curta: aparece como dica e também como aviso curto (funciona sem hover, no celular). */
export function ajuda(texto) {
  return h('button', { type: 'button', class: 'dica', title: texto, 'aria-label': `Ajuda: ${texto}`, onclick: (e) => { e.preventDefault(); toast(texto, { ms: 8000 }); } }, '?');
}

/** Copia texto e confirma com aviso curto; se o navegador recusar, avisa e deixa o texto selecionável. */
export async function copiar(texto, aviso = 'Copiado.') {
  try { await navigator.clipboard.writeText(texto); toast(aviso); return true; } catch { toast('Não consegui copiar automaticamente: selecione o texto e copie.', { erro: true }); return false; }
}

/** Baixa um arquivo gerado no aparelho (nada é enviado). */
export function baixar(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = h('a', { href: url, download: nome }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
