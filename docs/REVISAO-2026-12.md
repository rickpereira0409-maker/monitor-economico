# Revisão de dezembro de 2026: o que mudou, contratos e pendências

Branch de trabalho: `revisao-rp-cambios` (não publicada). Nenhuma regra tributária daqui foi validada por contador.

## Contratos que mudaram (leia antes de reutilizar as funções)

| Função | Antes | Agora |
|---|---|---|
| `simulate` / `simulateReceipt` (`public/calc.js`) | Aceitavam qualquer número e podiam devolver `NaN`, `Infinity` ou total negativo | Validam as entradas e lançam `CalcError` (`erros: [{ campo, codigo, mensagem }]`). `trySimulate` e `trySimulateReceipt` devolvem `{ ok, resultado }` ou `{ ok: false, erros }` |
| `simulate` com `grossUp: false` | Somava o IR ao total, contando o imposto duas vezes | O IR é retido do valor bruto: o beneficiário recebe bruto − IR e o pagador desembolsa reais + IOF + tarifa. Novos campos: `liquidoBeneficiarioReais`, `liquidoBeneficiarioMoeda`, `irSuportadoPor`, `desembolsoPagador` |
| Arredondamento | Misto | Cada componente em reais com 2 casas, metade afasta de zero (`arredondar`); taxas e custos por unidade não são arredondados |
| `checkConfirmation` | Ignorava tarifa; campo vazio virava zero | Recebe tarifas (reais e moeda estrangeira × quantidade, com taxa própria), total e VET do banco. Devolve `status` (`ok`, `divergente`, `incompleto`) e a situação de cada componente. Campo vazio é "não informado" |
| `sugerirIR(pais, natureza)` | Sem data; viagem fixa em 8% | `sugerirIR(pais, natureza, data, opts)`: considera vigência, devolve dispositivo, condições, revisão e a separação entre exemplo bancário, texto oficial e validação. Viagem exige `opts.elegivel === true` e respeita o limite mensal |
| IOF | 3,5% fixo | `sugerirIOF({ modo, natureza, data })` com inciso, ato e vigência (Decreto 6.306/2007, art. 15-B). O app ainda usa 3,5% como padrão provisório do envio enquanto a natureza não é escolhida, marcado como tal |
| `applyLive` (`public/static-api.js`) | `stale = false` sempre; só trocava o preço | Só aceita preço mais novo, positivo e com horário válido e não futuro; troca compra e venda juntas; recalcula a idade pelo horário da cotação. `refreshFreshness` recalcula sem preço novo |
| `marketStatus` / `freshness` | Só fim de semana; faixa fixa | Módulo compartilhado `public/freshness.js`, com calendário de feriados nacionais usuais (`public/calendario.js`). O servidor reexporta as mesmas funções |

## Arquivos novos

- `public/simulador.js`: tela do simulador (simular, comparar bancos, conferir confirmação, operações salvas).
- `public/operacoes.js`: histórico privado (snapshot, backup JSON validado, CSV protegido contra fórmulas, repositório que avisa quando não consegue gravar).
- `public/comparador.js`: comparador manual de propostas.
- `public/alertas-taxa.js`: regras de taxa locais e geração da regra central.
- `public/freshness.js`, `public/calendario.js`: atualidade e dias sem publicação.
- `src/alerts/health.js`: aviso único de falha persistente de fonte e aviso de recuperação.
- `test/`: `calc-revisao`, `freshness`, `operacoes`, `comparador`, `alertas-taxa`, `sw`, `privacidade`, `rotulos` e novos casos em `tributos`.

## Privacidade

- O site público (GitHub Pages) e a branch `data` são públicos. `prefs.json` agora omite e-mail, chat, tópico e credenciais (`publicPrefs`); um teste varre todos os JSON gerados.
- "Operações salvas" ficam só no `localStorage` do aparelho. Nada em `src/` ou `scripts/` os lê ou grava (teste automático). Invoices são lidas no navegador e não saem do aparelho.
- A branch `data` guarda o banco SQLite do estado: como é pública, nunca coloque nele dados privados da empresa.

## Fontes oficiais consultadas em 13/12/2026

- Lei 14.537/2023, art. 1º (altera o art. 60 da Lei 12.249/2010): 8% em 2026 e 9% em 2027, até R$ 20 mil por mês, gastos pessoais de pessoa física residente no País, nos termos de ato do Poder Executivo (não lido). A página do Planalto não mostra alterações posteriores; confirmar a versão consolidada da Lei 12.249/2010.
- Decreto 6.306/2007, art. 15-B, texto atualizado pela Câmara: inciso I (exportação, 0%), XXIV (demais transferências ao exterior, 3,5%), XXV (demais entradas, 0,38%), com remissão ao Decreto Legislativo 176/2025 e à ADC 96/2025. Não achei alteração de 2026 no art. 15-B; confirmar no Planalto/DOU.
- BCB: o endpoint Olinda de PTAX lista 10 moedas (sem CNY e ARS). A página "Cotações de todas as moedas" (ptax.bcb.gov.br) traz CNY e ARS (fonte Refinitiv, tipo A com paridade); a metodologia não foi confirmada como igual à da PTAX do dólar.
- Tratados (Argentina, Chile, Peru, Colômbia): não foram relidos nesta revisão; valem as notas de 26/11/2026.

## Backlog (sem mudança de infraestrutura)

- Coletar a tabela "Cotações de todas as moedas" do BCB como fonte separada (CSV diário), com proveniência e histórico próprios, para CNY e ARS.
- Contas a pagar e a receber por vencimento e moeda, e exposição cambial consolidada. Depende de um cadastro privado e, para sincronizar entre aparelhos, de um armazenamento privado (um backend ou arquivo criptografado).
- Calendário econômico com fonte oficial ou licenciada: a licença é o custo.
- Leitura OCR revisável de comprovantes escaneados: roda no aparelho (por exemplo com uma biblioteca de OCR), com revisão obrigatória antes de usar.
- Sincronização privada entre dispositivos: exige conta e armazenamento privado.
- Integração de leitura com o Alfred: só leitura dos JSON públicos; fase futura.
- Revalidação por contador das alíquotas por país e do enquadramento do IOF por finalidade.
