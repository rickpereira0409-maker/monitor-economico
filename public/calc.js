// Cálculos do simulador de remessa. Lógica pura (sem DOM), testada em test/calc.test.js.
//
// Política de arredondamento: cada componente em reais (IOF, base do IR, IR, total) é arredondado para 2 casas,
// "metade afasta de zero" (0,005 → 0,01), como os bancos fazem em cada linha da confirmação. Taxas, VET e custos por
// unidade NÃO são arredondados no cálculo (só na exibição). O total é a soma dos componentes já arredondados.

/** Erro de entrada inválida: `erros` traz [{ codigo, campo, mensagem }] para a interface mostrar campo a campo. */
export class CalcError extends Error {
  constructor(erros) {
    super(erros.map((e) => e.mensagem).join(' '));
    this.name = 'CalcError';
    this.erros = erros;
  }
}

/** Arredonda para 2 casas, metade afasta de zero, sem o erro de ponto flutuante (1,005 → 1,01). */
export const arredondar = (x) => {
  if (!Number.isFinite(x)) return x;
  const s = x < 0 ? -1 : 1;
  return s * Number(`${Math.round(Number(`${Math.abs(x)}e2`))}e-2`);
};
const r2 = arredondar;
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
/** Campo "informado": vazio (null, undefined, '' ou NaN) NÃO é zero confirmado. */
export const informado = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(+v);

/** Valida as entradas de simulate. Retorna a lista de erros (vazia se tudo certo). */
export function validar({ amount, rate, iofPct = 0, irPct = 0, grossUp = true, fee = 0 } = {}) {
  const e = [];
  const add = (campo, codigo, mensagem) => e.push({ campo, codigo, mensagem });
  if (!finito(amount) || amount <= 0) add('amount', 'valor_invalido', 'Informe um valor em moeda estrangeira maior que zero.');
  if (!finito(rate) || rate <= 0) add('rate', 'taxa_invalida', 'Informe uma taxa de câmbio maior que zero.');
  if (!finito(iofPct) || iofPct < 0 || iofPct > 100) add('iofPct', 'iof_invalido', 'O IOF deve ser um percentual entre 0 e 100.');
  if (!finito(irPct) || irPct < 0) add('irPct', 'ir_invalido', 'O IR deve ser um percentual igual ou maior que zero.');
  else if (grossUp && irPct >= 100) add('irPct', 'ir_gross_up_impossivel', 'Com gross-up o IR precisa ser menor que 100%: a base seria infinita.');
  else if (irPct > 100) add('irPct', 'ir_invalido', 'O IR não pode passar de 100%.');
  if (!finito(fee) || fee < 0) add('fee', 'tarifa_invalida', 'A tarifa deve ser zero ou maior.');
  return e;
}

/**
 * Pagamento ao exterior (você compra moeda). `amount` é o valor contratado em moeda estrangeira.
 * IOF incide sobre o valor em reais.
 *
 * Quem arca com o IR (`grossUp`):
 *  - true  ("por conta do devedor"): o beneficiário recebe o valor cheio; o pagador acrescenta o IR, calculado sobre
 *    valor_líquido / (1 − alíquota) (XP, 18/11/2026: 8.640,03 / 0,92 = 9.391,34; 8% = 751,31). Desembolso = reais + IOF + IR + tarifa.
 *  - false: o IR é retido do valor bruto contratado. O beneficiário recebe bruto − IR; o pagador desembolsa
 *    reais + IOF + tarifa (o IR NÃO é somado de novo). Mudança de contrato em relação à versão anterior, que somava o IR ao total.
 *
 * Campos: `total` = desembolso do pagador (alias `desembolsoPagador`). `ir` = imposto recolhido (DARF).
 */
export function simulate(params) {
  const erros = validar(params);
  if (erros.length) throw new CalcError(erros);
  const { amount, rate, iofPct = 0, irPct = 0, grossUp = true, fee = 0 } = params;
  const t = irPct / 100;
  const reais = r2(amount * rate);
  const iof = r2((reais * iofPct) / 100);
  const gross = grossUp && irPct > 0;
  const irBase = gross ? r2(reais / (1 - t)) : reais;
  const ir = r2(irBase * t);
  const total = r2(reais + iof + (gross ? ir : 0) + fee);
  const liquidoBeneficiarioReais = gross ? reais : r2(reais - ir);
  return {
    reais, iof, irBase, ir, fee, total, desembolsoPagador: total,
    irSuportadoPor: irPct > 0 ? (gross ? 'pagador' : 'beneficiario') : null,
    brutoContratadoReais: gross ? irBase : reais,
    liquidoBeneficiarioReais,
    liquidoBeneficiarioMoeda: gross ? amount : r2(amount * (1 - t)),
    // Custo por unidade de moeda estrangeira (cálculo próprio, não é o VET do banco):
    custoUnitarioSemIrEstimado: (reais + iof + fee) / amount,
    custoUnitarioPagadorEstimado: total / amount, // inclui o IRRF quando o pagador o assume (gross-up)
    vetSemIr: (reais + iof + fee) / amount, // alias de custoUnitarioSemIrEstimado (nome antigo)
    vetComIr: total / amount, // alias de custoUnitarioPagadorEstimado (nome antigo)
    acimaDaTaxaPct: (total / reais - 1) * 100,
  };
}

/** Versão sem exceção: { ok: true, resultado } ou { ok: false, erros }. A interface usa esta. */
export function trySimulate(params) {
  try { return { ok: true, resultado: simulate(params) }; } catch (e) { if (e instanceof CalcError) return { ok: false, erros: e.erros }; throw e; }
}

/** Recebimento de exportação (você vende moeda ao banco). IOF zero para receitas de exportação (Dec. 6.306, art. 15-B, I). */
export function simulateReceipt(params = {}) {
  const { amount, rate, fee = 0, iofPct = 0 } = params;
  const erros = validar({ amount, rate, iofPct, irPct: 0, grossUp: false, fee });
  if (erros.length) throw new CalcError(erros);
  const reais = r2(amount * rate);
  const iof = r2((reais * iofPct) / 100);
  const liquido = r2(reais - iof - fee);
  return { reais, iof, fee, liquido, taxaEfetiva: (reais - iof - fee) / amount };
}

export function trySimulateReceipt(params) {
  try { return { ok: true, resultado: simulateReceipt(params) }; } catch (e) { if (e instanceof CalcError) return { ok: false, erros: e.erros }; throw e; }
}

/**
 * Tarifas do banco. Entradas: valor em reais, valor em moeda estrangeira (por cotação/serviço) × quantidade, convertido pela
 * taxa da tarifa (se diferente da taxa da operação). `embutida`: a tarifa já está dentro da taxa ou descontada do principal,
 * então NÃO entra no total (evita contar duas vezes). Retorna { total, partes, incompleto, avisos }.
 */
export function calcularTarifas({ feeBRL = 0, feeFx = 0, feeQty = 1, feeFxRate = null, rate = null, feeMoeda = null, moeda = null, embutida = false } = {}) {
  const avisos = [], partes = [];
  let incompleto = false;
  const brl = informado(feeBRL) ? +feeBRL : 0, fx = informado(feeFx) ? +feeFx : 0, q = informado(feeQty) ? +feeQty : 1;
  if (brl < 0 || fx < 0) throw new CalcError([{ campo: 'fee', codigo: 'tarifa_invalida', mensagem: 'A tarifa deve ser zero ou maior.' }]);
  if (!Number.isInteger(q) || q < 1) throw new CalcError([{ campo: 'feeQty', codigo: 'quantidade_invalida', mensagem: 'A quantidade de cotações deve ser um número inteiro de 1 em diante.' }]);
  if (brl > 0) partes.push({ descricao: 'Tarifa em reais', valor: r2(brl) });
  if (fx > 0) {
    const mesmaMoeda = !feeMoeda || !moeda || feeMoeda === moeda;
    const taxa = informado(feeFxRate) && +feeFxRate > 0 ? +feeFxRate : (mesmaMoeda && rate > 0 ? +rate : null);
    if (taxa == null) { incompleto = true; avisos.push(`Informe a taxa de conversão da tarifa em ${feeMoeda || 'moeda estrangeira'}: ela não é a moeda da operação.`); }
    else partes.push({ descricao: `Tarifa de ${fx} ${feeMoeda || moeda || ''} × ${q} (taxa ${taxa})`.replace(/\s+/g, ' '), valor: r2(fx * q * taxa) });
  }
  const soma = r2(partes.reduce((a, p) => a + p.valor, 0));
  if (embutida && soma > 0) avisos.push('Tarifa marcada como já embutida na taxa ou descontada do principal: não foi somada ao total.');
  return { total: embutida ? 0 : soma, bruto: soma, partes, incompleto, avisos };
}

const money = (v) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Confere uma confirmação de câmbio (pagamento ao exterior) contra as alíquotas informadas.
 * Entradas do que o banco INFORMOU (vazio = não informado, nunca zero): reais, iof, ir, tarifaBRL, tarifaFx×tarifaQtd (taxa tarifaFxRate),
 * totalBanco e vetBanco. Alíquotas esperadas: iofPct, irPct, grossUp.
 * Retorna { status: 'ok'|'divergente'|'incompleto', componentes, achados, esperado, tarifa, tarifaImplicita }.
 * `achados` (compatível com a versão anterior): [{ nivel: 'erro'|'aviso'|'ok', texto }].
 */
export function checkConfirmation(p, tol = 0.05) {
  const { amount, rate, iofPct = 0, irPct = 0, grossUp = true, moeda = null, tarifaMoeda = null, tarifaEmbutida = false } = p;
  const erros = validar({ amount, rate, iofPct, irPct, grossUp });
  if (erros.length) throw new CalcError(erros);
  const reaisInf = informado(p.reais) ? +p.reais : null;
  const ioInf = informado(p.iof) ? +p.iof : null;
  const irInf = informado(p.ir) ? +p.ir : null;
  const totalInf = informado(p.totalBanco) ? +p.totalBanco : null;
  const vetInf = informado(p.vetBanco) ? +p.vetBanco : null;
  const tarifaFornecida = informado(p.tarifaBRL) || informado(p.tarifaFx);
  const tar = calcularTarifas({ feeBRL: p.tarifaBRL, feeFx: p.tarifaFx, feeQty: p.tarifaQtd, feeFxRate: p.tarifaFxRate, rate, feeMoeda: tarifaMoeda, moeda, embutida: tarifaEmbutida });

  const exp0 = simulate({ amount, rate, iofPct, irPct, grossUp });
  const base = reaisInf != null && reaisInf > 0 ? reaisInf : exp0.reais; // IOF/IR são conferidos sobre o valor em reais que o banco usou
  const e2 = simulate({ amount, rate: base / amount, iofPct, irPct, grossUp, fee: tar.total });

  const achados = [], componentes = [];
  const comp = (id, nome, esperado, inf, extra = {}) => {
    let status = 'ok', dif = null;
    if (inf == null) status = 'nao_informado';
    else { dif = r2(inf - esperado); if (Math.abs(dif) > tol) status = 'divergente'; }
    componentes.push({ id, nome, esperado, informado: inf, diferenca: dif, status, ...extra });
    return status;
  };

  comp('reais', 'Valor em reais (valor × taxa)', exp0.reais, reaisInf);
  if (reaisInf != null && reaisInf > 0 && Math.abs(reaisInf - exp0.reais) > tol) achados.push({ nivel: 'aviso', texto: `Valor em reais (${money(reaisInf)}) não bate com valor × taxa (${money(exp0.reais)}).` });

  // IOF
  const sIof = comp('iof', `IOF (${iofPct}%)`, e2.iof, ioInf);
  if (iofPct > 0) {
    if (ioInf == null) achados.push({ nivel: 'aviso', texto: `IOF não informado: o esperado seria ${money(e2.iof)} (${iofPct}%). Preencha para concluir a conferência.` });
    else if (!(ioInf > 0)) achados.push({ nivel: 'erro', texto: `IOF não aparece na confirmação, mas era esperado ${money(e2.iof)} (${iofPct}%).` });
    else if (sIof === 'divergente') achados.push({ nivel: 'erro', texto: `IOF cobrado (${money(ioInf)}) difere do esperado (${money(e2.iof)} a ${iofPct}%).` });
  } else if (ioInf != null && ioInf > 0.005) achados.push({ nivel: 'erro', texto: `IOF cobrado (${money(ioInf)}), mas a alíquota esperada é 0%.` });

  // IR
  const sIr = comp('ir', `IR (${irPct}%${grossUp && irPct > 0 ? ', gross-up' : ''})`, e2.ir, irInf);
  if (irPct > 0) {
    if (irInf == null) achados.push({ nivel: 'aviso', texto: `IR não informado: o esperado seria ${money(e2.ir)} (${irPct}%${grossUp ? ' com gross-up' : ''}). Preencha para concluir a conferência.` });
    else if (!(irInf > 0.005)) achados.push({ nivel: 'erro', texto: `IR NÃO foi cobrado, mas era esperado ${money(e2.ir)} (${irPct}%${grossUp ? ' com gross-up' : ''}). Pode haver imposto devido sem retenção: fale com o contador e com o banco.` });
    else if (sIr === 'divergente') achados.push({ nivel: 'erro', texto: `IR cobrado (${money(irInf)}) difere do esperado (${money(e2.ir)}).` });
  } else if (irInf != null && irInf > 0.005) achados.push({ nivel: 'erro', texto: `IR cobrado (${money(irInf)}), mas a alíquota esperada é 0%.` });

  // Tarifa e total
  componentes.push({ id: 'tarifa', nome: 'Tarifas', esperado: null, informado: tarifaFornecida ? tar.bruto : null, diferenca: null, status: tarifaFornecida && !tar.incompleto ? 'ok' : tar.incompleto ? 'incompleto' : 'nao_informado' });
  for (const a of tar.avisos) achados.push({ nivel: 'aviso', texto: a });
  const parcial = r2(base + (ioInf ?? e2.iof) + (grossUp ? (irInf ?? e2.ir) : 0)); // reais + IOF + IR a cargo do pagador, sem tarifa
  let tarifaImplicita = null;
  if (totalInf != null) {
    if (tarifaFornecida && !tar.incompleto) {
      const st = comp('total', 'Total pago em reais', e2.total, totalInf);
      if (st === 'divergente') achados.push({ nivel: 'erro', texto: `Total informado (${money(totalInf)}) difere do esperado (${money(e2.total)}): diferença de ${money(r2(totalInf - e2.total))}.` });
    } else {
      comp('total', 'Total pago em reais', e2.total, totalInf, { status: 'incompleto' });
      tarifaImplicita = r2(totalInf - parcial);
      achados.push({ nivel: 'aviso', texto: `Tarifa não informada: o total ${money(totalInf)} deixa ${money(tarifaImplicita)} sem explicação além de valor, IOF e IR. Informe as tarifas para fechar a conferência.` });
    }
  } else comp('total', 'Total pago em reais', e2.total, null);

  // VET informado pelo banco
  if (vetInf != null) {
    const semIr = e2.vetSemIr, comIr = e2.vetComIr;
    const bate = (v) => Math.abs(vetInf - v) < 0.00015;
    const texto = bate(semIr) && bate(comIr) ? 'corresponde ao cálculo (não há IRRF a somar)' : bate(semIr) ? `corresponde ao custo por unidade SEM o IRRF (${semIr.toFixed(5)}); o custo incluindo IRRF seria ${comIr.toFixed(4)}` : bate(comIr) ? `corresponde ao custo por unidade COM o IRRF (${comIr.toFixed(5)})` : `não corresponde ao custo sem IRRF (${semIr.toFixed(5)}) nem com IRRF (${comIr.toFixed(5)}); confira tarifas e taxa`;
    componentes.push({ id: 'vet', nome: 'VET informado pelo banco', esperado: null, informado: vetInf, diferenca: null, status: bate(semIr) || bate(comIr) ? 'ok' : 'divergente' });
    achados.push({ nivel: bate(semIr) || bate(comIr) ? 'aviso' : 'erro', texto: `VET informado pelo banco (${vetInf}) ${texto}.` });
  } else if (irInf != null && irInf > 0.005) {
    achados.push({ nivel: 'aviso', texto: `O VET informado pelo banco pode ou não incluir o IRRF: compare com o custo estimado por unidade incluindo IRRF, R$ ${e2.vetComIr.toFixed(4)} (total ${money(e2.total)}).` });
  }

  const temErro = achados.some((a) => a.nivel === 'erro') || componentes.some((c) => c.status === 'divergente');
  const incompleta = componentes.some((c) => c.id !== 'tarifa' && (c.status === 'nao_informado' || c.status === 'incompleto')) || componentes.find((c) => c.id === 'tarifa')?.status === 'incompleto';
  const status = temErro ? 'divergente' : incompleta ? 'incompleto' : 'ok';
  const impostosOk = !achados.some((a) => a.nivel === 'erro') && (iofPct === 0 || sIof === 'ok') && (irPct === 0 || sIr === 'ok');
  if (impostosOk) achados.unshift({ nivel: 'ok', texto: 'IOF e IR conferem com as alíquotas informadas.' });
  if (status === 'incompleto') achados.unshift({ nivel: 'aviso', texto: 'Conferência INCOMPLETA: faltam dados da confirmação (total, tarifas ou impostos). Campo vazio não é zero confirmado.' });
  return { status, componentes, achados, esperado: e2, tarifa: tar, tarifaImplicita };
}

/** Cenários de variação da taxa (não são previsões): recalcula o custo/recebimento para cada variação percentual. */
export function cenarios({ modo = 'pagamento', variacoes = [-5, -2, -1, 1, 2, 5], ...params }) {
  const calc = (rate) => (modo === 'recebimento' ? simulateReceipt({ ...params, rate }) : simulate({ ...params, rate }));
  const base = calc(params.rate);
  const valor = (r) => (modo === 'recebimento' ? r.liquido : r.total);
  return {
    base, valorBase: valor(base),
    linhas: variacoes.map((v) => {
      const rate = params.rate * (1 + v / 100), r = calc(rate), val = valor(r);
      return { variacaoPct: v, taxa: rate, valor: val, diferenca: r2(val - valor(base)), resultado: r };
    }),
  };
}

/** Estados separados para envio e recebimento: um modo nunca herda os tributos do outro. */
export const MODOS = {
  pagamento: { iofPct: 3.5, irPct: 0, grossUp: true },
  recebimento: { iofPct: 0, irPct: 0, grossUp: false },
};

/** Predefinições. status: 'observado' (visto em operação real), 'confirmado' (texto oficial lido) ou 'a confirmar'. */
export const PRESETS = [
  { id: 'xp-panama', modo: 'pagamento', nome: 'Pagamento ao exterior — como a XP cobrou em 19/11/2026 (Panamá, finalidade "Viagem internacional")', iofPct: 3.5, irPct: 8, grossUp: true, status: 'observado',
    nota: 'IOF 3,5% e IR 8% com gross-up foram os valores cobrados nessa operação. O IR depende da finalidade e do país: confirme com o contador antes de generalizar.' },
  { id: 'servico-geral', modo: 'pagamento', nome: 'Serviço ao exterior — como o Rendimento cobrou (Paraguai, maio/2026, finalidade 46978)', iofPct: 3.5, irPct: 15, grossUp: true, status: 'observado',
    nota: 'Cotação do Banco Rendimento para serviço ao Paraguai: IOF 3,5% e IR 15% com gross-up (DARF 0422, 17,647% sobre o valor líquido), mais tarifa em reais. A cotação do banco não inclui outros tributos de serviço importado (PIS/Cofins-importação, ISS, CIDE), que a empresa apura: confirme com o contador. Outros países (com tratado) podem ter alíquota diferente.' },
  { id: 'exportacao', modo: 'recebimento', nome: 'Recebimento de exportação (IOF zero)', iofPct: 0, irPct: 0, grossUp: false, status: 'confirmado',
    nota: 'IOF zero para ingresso de receitas de exportação: Decreto 6.306/2007, art. 15-B, inciso I.' },
];
