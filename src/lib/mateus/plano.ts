// Semanas da guia Mateus, no mesmo jeito da Nathalia (src/lib/nathalia/plano.ts):
// disponível do mês = receitas - despesas + flash, dividido pelas segundas-feiras do mês. Vale o valor do início do mês;
// uma mudança depois em qualquer campo é repartida entre a semana em que aconteceu e as que faltam (a do Flash, não: sai
// só da semana em que aconteceu).
// As compras no cartão (C6) saem da semana em que foram feitas, ou são divididas pelas semanas do mês se a fatura fechou.
import { segundasDoMes, somarDias } from "@/lib/datas";

export type ItemMateus = { secao: "despesa" | "outra" | "receita"; descricao: string; valor: number };
export type TotaisMateus = { receitas: number; despesas: number; total: number; disponivel: number };
export type RegistroMateus = { data: string; valor: number; flash: number | null };
export type CompraPlano = { data: string; parcela: number; desconto: "semana" | "dividir" };
export type SemanaMateus = { inicio: string; fim: string; cota: number; saldoAnterior: number; ajuste: number; saldo: number; atual: boolean };

// complNath = "Complemento Nathalia" (automático, fixo): soma aos complementos.
export function totaisMateus(itens: ItemMateus[], flash: number, complNath: number): TotaisMateus {
  const soma = (s: ItemMateus["secao"]) => itens.filter((i) => i.secao === s).reduce((t, i) => t + i.valor, 0);
  // Complementos (seção "outra") somam às receitas e entram na semana como qualquer outro valor.
  const receitas = soma("outra") + soma("receita") + complNath;
  const despesas = soma("despesa");
  const total = receitas - despesas;
  return { receitas, despesas, total, disponivel: total + flash };
}

export function planoMateus(mes: string, hoje: string, disponivel: number, flash: number, historico: RegistroMateus[], compras: CompraPlano[]):
  { semanas: SemanaMateus[]; inicial: number } {
  const segundas = segundasDoMes(mes);
  const n = segundas.length;
  const ultimoDia = somarDias(segundas[n - 1], 6);
  const semanaDe = (data: string) => {
    let i = 0;
    segundas.forEach((s, k) => { if (data >= s) i = k; });
    return i;
  };

  // O valor atual ainda não registrado conta como mudança de hoje (só considerado no cálculo, sem gravar).
  const registros = [...historico];
  const ultimo = registros[registros.length - 1];
  if (ultimo && hoje <= ultimoDia && (ultimo.valor !== disponivel || (ultimo.flash ?? flash) !== flash)) registros.push({ data: hoje, valor: disponivel, flash });

  let inicial = registros.length ? registros[0].valor : disponivel;
  registros.forEach((r) => { if (r.data < segundas[0]) inicial = r.valor; });

  const ajustes = segundas.map(() => 0);
  // Reparte um valor (pode ser negativo) da semana "inicio" até a última, sem perder centavos.
  const repartir = (valor: number, inicio: number) => {
    const partes = n - inicio;
    const resto = ((valor % partes) + partes) % partes;
    for (let i = 0; i < partes; i++) ajustes[inicio + i] += Math.floor(valor / partes) + (i < resto ? 1 : 0);
  };
  // Mudança no flash (saldo que diminui conforme o uso) sai inteira da semana em que aconteceu; o resto é repartido.
  let anterior = inicial;
  let flashAnterior = registros.length ? registros[0].flash ?? flash : flash;
  registros.forEach((r) => { if (r.data < segundas[0]) flashAnterior = r.flash ?? flashAnterior; });
  registros.forEach((r) => {
    if (r.data < segundas[0]) return;
    const f = r.flash ?? flashAnterior;
    const semana = semanaDe(r.data);
    const outras = (r.valor - f) - (anterior - flashAnterior);
    if (outras) repartir(-outras, semana); // disponível maior = ajuste negativo
    if (f !== flashAnterior) ajustes[semana] -= f - flashAnterior;
    anterior = r.valor;
    flashAnterior = f;
  });
  compras.forEach((c) => {
    if (c.desconto === "dividir") repartir(c.parcela, semanaDe(c.data));
    else ajustes[semanaDe(c.data)] += c.parcela;
  });

  const sobra = ((inicial % n) + n) % n;
  let saldo = 0;
  const semanas = segundas.map((inicio, i) => {
    const cota = Math.floor(inicial / n) + (i < sobra ? 1 : 0);
    const saldoAnterior = saldo;
    saldo = cota + saldoAnterior - ajustes[i];
    const fim = somarDias(inicio, 6);
    return { inicio, fim, cota, saldoAnterior, ajuste: ajustes[i], saldo, atual: inicio <= hoje && fim >= hoje };
  });
  return { semanas, inicial };
}
