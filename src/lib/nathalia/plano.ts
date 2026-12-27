// Planejamento semanal da Nathalia. Porte de invoicePlan_ e invoiceHistory_ (legacy/Codigo.gs).
//
// Orçamento do mês = salário - guardado - fatura inicial - casa, dividido pelas segundas-feiras do mês.
// Mudanças posteriores na fatura saem só da semana em que aconteceram.
// Gastos lançados pelo app saem da semana ou são divididos, conforme o desconto escolhido.
// Despesas de casa + compras conjuntas: vale o valor do início do mês; uma mudança no meio do mês
// (planilha atualizada) é repartida entre a semana em que aconteceu e as que faltam. A exceção é o crédito
// das compras divididas no cartão da Nathalia: ela já pagou a compra cheia na fatura daquela semana, então a
// metade volta inteira na semana em que a compra entra na planilha.
import { mesLongo, somarMeses } from "@/lib/datas";
import type { Ciclo } from "@/lib/semanas";

export type Resumo = {
  salario: number | null;
  guardado: number | null;
  fatura_atual: number | null;
  despesas_casa: number | null;
};
// Registros do histórico da fatura atual do mês, em ordem.
// gasto = parte da mudança que veio de um gasto lançado no app.
export type RegistroFatura = { data: string; valor_anterior?: number; valor_novo: number; gasto: number };
export type GastoLancado = { data: string; parcela: number; desconto: "semana" | "dividir" };
// Valores de despesas de casa + compras conjuntas registrados ao longo do tempo, em ordem.
// credito_cartao: metade das compras divididas no cartão dela; nulo em registros antigos (desconhecido).
export type RegistroDespesas = { data: string; valor: number; credito_cartao?: number | null };

export type Semana = {
  inicio: string;
  fim: string;
  cota: number;
  saldoAnterior: number;
  ajuste: number;
  saldo: number;
  atual: boolean;
};

export type Plano =
  | { ok: false; aviso: string }
  | {
      ok: true;
      semanas: Semana[];
      divisor: number; // em quantas semanas o orçamento foi dividido
      sobraDoMes: number; // o que sobra no fim do mês (informativo, não passa para o seguinte)
      orcamento: number;
      composicao: { salario: number; guardado: number; faturaInicial: number; casa: number; casaAtual: number };
    };

export function planoSemanal(
  mes: string, hoje: string, resumo: Resumo, historico: RegistroFatura[], gastos: GastoLancado[],
  historicoDespesas: RegistroDespesas[] = [],
  creditoCartaoAtual: number,
  ciclo: Ciclo,
): Plano {
  const { salario, guardado, fatura_atual, despesas_casa } = resumo;
  if (salario === null || guardado === null || fatura_atual === null || despesas_casa === null) {
    return { ok: false, aviso: `Faltam valores de ${mesLongo(mes)} (salário, guardado ou fatura inicial). Preencha na tela Contas, em Resumo do mês (contas de ${mesLongo(somarMeses(mes, 1))}).` };
  }
  const { cotas, ate } = ciclo;
  const segundas = ciclo.semanas.map((s) => s.inicio);
  const ultimoDia = ciclo.semanas[ciclo.semanas.length - 1].fim;

  // O app antigo gravava o valor atual no histórico ao abrir a tela, se tivesse mudado.
  // Aqui isso é só considerado no cálculo, sem gravar.
  const registros = [...historico];
  const ultimo = registros[registros.length - 1];
  if (!ciclo.porFechamento && hoje <= ultimoDia && (!ultimo || ultimo.valor_novo !== fatura_atual)) {
    registros.push({ data: hoje, valor_novo: fatura_atual, gasto: 0 });
  }

  // Tira dos valores da fatura o que veio de gastos lançados no app (esses entram pela lista de gastos).
  let lancado = 0;
  const ajustado = registros.map((r) => {
    lancado += r.gasto;
    return { data: r.data, valor: r.valor_novo - lancado };
  });

  // Mês aberto pelo "Fechou": o que mudou sem passar pelo histórico (fatura inicial editada na tela Contas) corrige o
  // valor de começo. Só o que o histórico registrou (Atualizar e compras) conta nas semanas.
  let pulo = 0; // soma das mudanças sem registro até aqui
  let valorRegistrado: number | null = null;
  if (ciclo.porFechamento) {
    registros.forEach((r, i) => {
      if (valorRegistrado !== null) pulo += (r.valor_anterior ?? r.valor_novo) - valorRegistrado;
      ajustado[i].valor -= pulo;
      valorRegistrado = r.valor_novo;
    });
    // Depois de "pulo", a série fica na escala do 1º registro; traz para a do valor atual.
    const total = pulo + (ultimo ? fatura_atual - ultimo.valor_novo : 0);
    ajustado.forEach((r) => { r.valor += total; });
  }

  let base = ajustado.length ? ajustado[0].valor : fatura_atual;
  ajustado.forEach((r) => { if (r.data < segundas[0]) base = r.valor; });

  const semanaDe = (data: string) => {
    let i = 0;
    segundas.forEach((s, k) => { if (data >= s) i = k; });
    return i;
  };

  const ajustes = segundas.map(() => 0);
  let anterior = base;
  ajustado.forEach((r) => {
    if (r.data < segundas[0]) return;
    ajustes[semanaDe(r.data)] += r.valor - anterior;
    anterior = r.valor;
  });

  // Reparte um valor (pode ser negativo) da semana "inicio" até a última, sem perder centavos.
  const repartir = (valor: number, inicio: number) => {
    // Divide pelas semanas com cota que faltam; numa semana extra, cai tudo nela.
    const partes = (inicio < cotas ? cotas : inicio + 1) - inicio;
    const resto = ((valor % partes) + partes) % partes;
    for (let i = 0; i < partes; i++) ajustes[inicio + i] += Math.floor(valor / partes) + (i < resto ? 1 : 0);
  };

  gastos.forEach((g) => {
    const inicio = semanaDe(g.data);
    if (g.desconto === "dividir") repartir(g.parcela, inicio);
    else ajustes[inicio] += g.parcela;
  });

  // Despesas de casa: o valor atual ainda não registrado conta como mudança de hoje (como na fatura).
  const regDespesas = [...historicoDespesas];
  const ultimaDespesa = regDespesas[regDespesas.length - 1];
  if (hoje <= ultimoDia && (!ultimaDespesa || ultimaDespesa.valor !== despesas_casa
    || (ultimaDespesa.credito_cartao ?? creditoCartaoAtual) !== creditoCartaoAtual)) {
    regDespesas.push({ data: hoje, valor: despesas_casa, credito_cartao: creditoCartaoAtual });
  }
  let inicial: RegistroDespesas = regDespesas.length ? regDespesas[0] : { data: hoje, valor: despesas_casa };
  regDespesas.forEach((r) => { if (r.data < segundas[0]) inicial = r; });
  let casaInicial = inicial.valor;
  let despesaAnterior = inicial;
  regDespesas.forEach((r) => {
    if (r.data < segundas[0]) return;
    const semana = semanaDe(r.data);
    // Crédito novo do cartão dela volta todo nesta semana; gasto do chat no cartão do Mateus sai todo nesta semana
    // (crédito negativo). Sem o crédito de um dos lados, conta tudo como "outras".
    const credito = r.credito_cartao != null && despesaAnterior.credito_cartao != null ? r.credito_cartao - despesaAnterior.credito_cartao : 0;
    const outras = r.valor - despesaAnterior.valor + credito; // despesas = outras − crédito
    // Mês aberto pelo "Fechou": na 1ª semana, ajuste nas contas (boleto, mercado) corrige o valor de começo.
    if (ciclo.porFechamento && semana === 0) casaInicial += outras;
    else if (outras) repartir(outras, semana);
    if (credito) ajustes[semana] -= credito;
    despesaAnterior = r;
  });

  const orcamento = salario - guardado - base - casaInicial;
  const sobra = ((orcamento % cotas) + cotas) % cotas;
  let saldo = 0;
  const semanas = segundas.map((inicio, i) => {
    const cota = i < cotas ? Math.floor(orcamento / cotas) + (i < sobra ? 1 : 0) : 0;
    const saldoAnterior = saldo;
    saldo = cota + saldoAnterior - ajustes[i];
    const { fim } = ciclo.semanas[i];
    return { inicio, fim, cota, saldoAnterior, ajuste: ajustes[i], saldo, atual: ciclo.comecou && inicio <= hoje && fim >= hoje };
  });

  return {
    ok: true, orcamento,
    semanas: semanas.slice(0, ate),
    divisor: cotas,
    sobraDoMes: saldo,
    composicao: { salario, guardado, faturaInicial: base, casa: casaInicial, casaAtual: despesas_casa },
  };
}

// Parcelas que continuam na próxima fatura (a última, como 5/5, fica de fora),
// só do cartão da Nathalia, mais os parcelados lançados no app. Porte de loadNathInstallments.
export function parcelasProximoMes(
  itensFatura: { tipo: string; titular: string; parcela: string | null; valor: number }[],
  gastos: { total: number; parcelas: number }[],
): number {
  const doApp = gastos.filter((g) => g.parcelas > 1).reduce((t, g) => t + Math.floor(g.total / g.parcelas), 0);
  const daFatura = itensFatura
    .filter((i) => {
      if (i.tipo !== "compra" || !i.parcela) return false;
      const [paga, total] = i.parcela.split("/").map(Number);
      return paga < total && normalizar(i.titular).startsWith("nathalia");
    })
    .reduce((t, i) => t + i.valor, 0);
  return doApp + daFatura;
}

function normalizar(t: string) {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
