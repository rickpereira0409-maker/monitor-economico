# RP Intercontinental: câmbio e operações internacionais

PWA em português (HTML, CSS e JavaScript puros, sem build), publicado no GitHub Pages, com coleta pelo GitHub Actions e avisos pelo ntfy. Nada aqui foi validado por contador.

## Navegação

| Área | Telas | Endereço |
|---|---|---|
| Início | Pendências e vencimentos, moedas favoritas, operações próximas, alertas acionados, notícias relevantes, atalhos e resumo do dia | `#/inicio` |
| Mercado | Cotações (PTAX, comercial e turismo separados; gráfico principal; mercado paralelo) e Notícias | `#/mercado`, `#/mercado/noticias` |
| Operações | Simulador (em 4 passos, comparador de bancos, conferência, histórico de simulações), Minhas operações (a pagar e a receber), Exposição e Modelos | `#/operacoes/simulador`, `/lista`, `/nova`, `/exposicao`, `/modelos` |
| Tributos | Por país, Legislação, Agenda e prazos | `#/tributos`, `/legislacao`, `/agenda` |
| Mais | Alertas, Favoritos, Configurações (inclui saúde das fontes e dias sem publicação) | `#/mais/alertas`, `/favoritos`, `/config` |

Os endereços antigos (`#/moedas`, `#/simulador`, `#/alertas` etc.) continuam valendo. No computador a barra lateral pode ser recolhida (a escolha fica salva). No celular há navegação inferior com cinco itens; "Mais" abre uma folha com Alertas, Favoritos e Configurações.

## Dados privados e armazenamento

Tudo abaixo fica **só no navegador do aparelho** (nunca em JSON público, commit, log ou notificação):

| Chave | Conteúdo |
|---|---|
| `rp.operacoes.v1` | Simulações e cotações salvas (existente, preservada) |
| `rp.regrasTaxa.v1` | Regras locais de aviso de taxa (existente, preservada) |
| `monitor.ops` | Formato antigo, migrado na primeira leitura (preservada) |
| `rp.compromissos.v1` | Operações a pagar e a receber (nova) |
| `rp.modelos.v1` | Modelos reutilizáveis (nova) |
| `rp.inicio.v1`, `rp.ui.v1` | Preferências do Início e do menu (novas) |

O backup completo (operações, modelos, simulações e regras de taxa) está em Operações > Minhas operações. O importador também aceita o backup antigo (só simulações). O app não finge persistência: se o navegador recusar gravar, o aviso fica na tela até ser dispensado e o backup é oferecido.

O PWA mantém `start_url` e `scope` (`./`) e declara `id: "./"` (igual ao padrão), então a instalação existente continua a mesma.

## Funções novas (esta evolução)

- **Operações a pagar e a receber** (`public/compromissos.js`, `public/gestao.js`): identificação, contraparte, instituição, moeda, valor, vencimento e situação (rascunho, aguardando cotação, contratada, liquidada, cancelada, com transições permitidas). Contratar e liquidar exigem os dados da etapa.
- **Conferência por etapas**: orçado → contratado → liquidado, com diferença em reais e em percentual e campo para explicar a divergência.
- **Exposição por moeda**: a pagar e a receber separados, taxa e data da conversão, cenários de ±1%, ±2% e ±5% (não são previsões).
- **Modelos**: guardam moeda, país, natureza, valor e tarifas. A taxa, a data e as regras tributárias nunca são reaproveitadas: a nova operação exige marcar "Revisei".
- **Valor líquido a receber** (`public/calc-extra.js`): calcula o valor a enviar com o núcleo existente e lista os custos que o app não conhece (banco do destinatário, bancos intermediários, conversão no destino). Nunca promete o líquido como garantido.
- **Valores no padrão brasileiro** (`public/dinheiro.js`): `1.234,56`; campo vazio não é zero; erro junto ao campo.
- **Exportação**: CSV de operações (com proteção contra fórmulas), backup JSON validado e relatório de simulação por impressão ("Salvar como PDF"). O relatório diz que é simulação, não comprovante bancário.
- **Resumo do dia** (`public/resumo.js`): montado no aparelho, com links legíveis (título e fonte, sem endereço longo). Só pode ser copiado; não há envio. O resumo enviado por notificação (servidor) não contém dados privados e também passou a mostrar título e fonte em vez do link de redirecionamento.

## Sistema visual

Variáveis de tema em `public/styles.css` (`:root`): cores, espaçamentos de 4 px, raios de 8 a 12 px, tempos de movimento (140, 200 ms) e fonte do sistema. Cores por área (Mercado azul, Operações petróleo, Tributos violeta, Agenda ocre, Configurações cinza) aparecem só em ícone, seleção, abas e detalhes; botões e links usam sempre o mesmo azul. Alta e queda usam laranja e petróleo com seta e sinal e não indicam ganho ou perda. Movimento só em `opacity` e `transform` e desligado com `prefers-reduced-motion`. Contraste conferido com `node scripts/contraste.cjs` (todos os pares acima de 4,5:1, nos dois temas). Os ícones foram gerados de `scripts/icone.html` (monograma "RP", versões "any" e "maskable").

## Limites conhecidos

- O app não lê comprovantes escaneados (OCR) e não tem integração bancária: cotações de bancos são digitadas.
- Operações, modelos e backups ficam em um aparelho só; não há sincronização entre dispositivos.
- Avisos de taxa locais só funcionam com o app aberto; avisos centrais exigem editar `config/settings.json` (modo estático) ou usar o modo servidor.
- A impressão do relatório depende do navegador (não testada em celular real).
