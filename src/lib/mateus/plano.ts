// Semanas da guia Mateus, no mesmo jeito da Nathalia (src/lib/nathalia/plano.ts):
// disponível do mês = receitas - despesas + flash, dividido pelas segundas-feiras do mês. Vale o valor do início do mês.
// Mudança depois: despesas, complementos e Flash saem (ou voltam) só da semana em que aconteceram; só as receitas
// (seção "receita": salário e semelhantes) são repartidas entre a semana da mudança e as que faltam.
// As compras no cartão (C6) saem da semana em que foram feitas, ou são divididas pelas semanas do mês se a fatura fechou.
import type { Ciclo } from "@/lib/semanas";

export type ItemMateus = { secao: "despesa" | "outra" | "receita"; descricao: string; valor: number };
// salarios = só a seção "receita" (a parte que a semana reparte); receitas inclui também os complementos.
export type TotaisMateus = { receitas: number; salarios: number; despesas: number; total: number; disponivel: number };
// receitas: nulo em registros antigos (desconhecido: a mudança conta toda como de despesa, só da semana).
export type RegistroMateus = { data: string; valor: number; flash: number | null; receitas?: number | null };
export type CompraPlano = { data: string; parcela: number; desconto: "semana" | "dividir" };
export type SemanaMateus = { inicio: string; fim: string; cota: number; saldoAnterior: number; ajuste: number; saldo: number; atual: boolean };

export const ehAluguel = (i: { secao: string; descricao: string }) => i.secao === "despesa" && i.descricao.trim().toLowerCase() === "aluguel";

// Põe o Aluguel calculado pelas contas da casa no lugar do digitado (cria a linha se faltar). null = fica como está.
export function comAluguel(itens: ItemMateus[], valor: number | null): ItemMateus[] {
  if (valor === null) return itens;
  const i = itens.findIndex(ehAluguel);
  if (i < 0) return [...itens, { secao: "despesa", descricao: "Aluguel", valor }];
  // Só uma linha "Aluguel": uma repetida contaria em dobro.
  return itens.flatMap((x, k) => (k === i ? [{ ...x, valor }] : ehAluguel(x) ? [] : [x]));
}

// complNath = "Complemento Nathalia" (automático, fixo): soma aos complementos.
export function totaisMateus(itens: ItemMateus[], flash: number, complNath: number): TotaisMateus {
  const soma = (s: ItemMateus["secao"]) => itens.filter((i) => i.secao === s).reduce((t, i) => t + i.valor, 0);
  // Complementos (seção "outra") somam às receitas e entram na semana como qualquer outro valor.
  const receitas = soma("outra") + soma("receita") + complNath;
  const despesas = soma("despesa");
  const total = receitas - despesas;
  return { receitas, salarios: soma("receita"), despesas, total, disponivel: total + flash };
}

export function planoMateus(mes: string, hoje: string, disponivel: number, flash: number, salarios: number, historico: RegistroMateus[], compras: CompraPlano[],
  ciclo: Ciclo): { semanas: SemanaMateus[]; inicial: number; sobraDoMes: number } {
  const { cotas, ate } = ciclo;
  const segundas = ciclo.semanas.map((s) => s.inicio);
  const ultimoDia = ciclo.semanas[ciclo.semanas.length - 1].fim;
  const semanaDe = (data: string) => {
    let i = 0;
    segundas.forEach((s, k) => { if (data >= s) i = k; });
    return i;
  };

  // O valor atual ainda não registrado conta como mudança de hoje (só considerado no cálculo, sem gravar).
  const registros = [...historico];
  const ultimo = registros[registros.length - 1];
  if (ultimo && hoje <= ultimoDia && (ultimo.valor !== disponivel || (ultimo.flash ?? flash) !== flash || (ultimo.receitas ?? salarios) !== salarios)) {
    registros.push({ data: hoje, valor: disponivel, flash, receitas: salarios });
  }

  let inicial = registros.length ? registros[0].valor : disponivel;
  registros.forEach((r) => { if (r.data < segundas[0]) inicial = r.valor; });

  const ajustes = segundas.map(() => 0);
  // Reparte um valor (pode ser negativo) da semana "inicio" até a última, sem perder centavos.
  const repartir = (valor: number, inicio: number) => {
    // Divide pelas semanas com cota que faltam; numa semana extra, cai tudo nela.
    const partes = (inicio < cotas ? cotas : inicio + 1) - inicio;
    const resto = ((valor % partes) + partes) % partes;
    for (let i = 0; i < partes; i++) ajustes[inicio + i] += Math.floor(valor / partes) + (i < resto ? 1 : 0);
  };
  // Despesas, complementos e flash (saldo que diminui conforme o uso) saem inteiros da semana em que aconteceram; só a
  // mudança nas receitas é repartida.
  let anterior = inicial;
  let receitasAnterior = registros.length ? registros[0].receitas ?? salarios : salarios;
  registros.forEach((r) => { if (r.data < segundas[0]) receitasAnterior = r.receitas ?? receitasAnterior; });
  let flashAnterior = registros.length ? registros[0].flash ?? flash : flash;
  registros.forEach((r) => { if (r.data < segundas[0]) flashAnterior = r.flash ?? flashAnterior; });
  registros.forEach((r) => {
    if (r.data < segundas[0]) return;
    const f = r.flash ?? flashAnterior;
    const rec = r.receitas ?? receitasAnterior;
    const semana = semanaDe(r.data);
    const dReceitas = rec - receitasAnterior;
    const dResto = (r.valor - f - rec) - (anterior - flashAnterior - receitasAnterior); // despesas e complementos
    if (dReceitas) repartir(-dReceitas, semana); // disponível maior = ajuste negativo
    ajustes[semana] -= dResto + (f - flashAnterior);
    anterior = r.valor;
    flashAnterior = f;
    receitasAnterior = rec;
  });
  compras.forEach((c) => {
    if (c.desconto === "dividir") repartir(c.parcela, semanaDe(c.data));
    else ajustes[semanaDe(c.data)] += c.parcela;
  });

  const sobra = ((inicial % cotas) + cotas) % cotas;
  let saldo = 0;
  const semanas = segundas.map((inicio, i) => {
    const cota = i < cotas ? Math.floor(inicial / cotas) + (i < sobra ? 1 : 0) : 0;
    const saldoAnterior = saldo;
    saldo = cota + saldoAnterior - ajustes[i];
    const { fim } = ciclo.semanas[i];
    return { inicio, fim, cota, saldoAnterior, ajuste: ajustes[i], saldo, atual: ciclo.comecou && inicio <= hoje && fim >= hoje };
  });
  return { semanas: semanas.slice(0, ate), inicial, sobraDoMes: saldo };
}
