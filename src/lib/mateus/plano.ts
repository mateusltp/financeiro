// Cota por semana da guia Mateus: (receitas - despesas + flash) dividido igualmente pelas semanas do mês
// (segundas-feiras, como a guia Nathalia). Sem gastos lançados: mexeu num campo, a cota muda.
import { segundasDoMes, somarDias } from "@/lib/datas";

export type ItemMateus = { secao: "despesa" | "outra" | "receita"; descricao: string; valor: number };
export type SemanaMateus = { inicio: string; fim: string; cota: number; atual: boolean };

export type TotaisMateus = { receitas: number; despesas: number; total: number; disponivel: number };

// natReceber = "Contas de casa (Nath)": entra nas receitas.
export function totaisMateus(itens: ItemMateus[], natReceber: number, flash: number): TotaisMateus {
  const soma = (s: ItemMateus["secao"]) => itens.filter((i) => i.secao === s).reduce((t, i) => t + i.valor, 0);
  const receitas = soma("outra") + soma("receita") + natReceber;
  const despesas = soma("despesa");
  const total = receitas - despesas;
  return { receitas, despesas, total, disponivel: total + flash };
}

// Divide em centavos inteiros, sem perder nem criar centavo (as primeiras semanas ficam com o resto).
export function semanasMateus(mes: string, hoje: string, disponivel: number): SemanaMateus[] {
  const segundas = segundasDoMes(mes);
  const n = segundas.length;
  const resto = ((disponivel % n) + n) % n;
  const base = Math.floor(disponivel / n);
  let atual = -1;
  if (hoje.slice(0, 7) === mes) segundas.forEach((s, i) => { if (hoje >= s) atual = i; });
  if (hoje.slice(0, 7) === mes && atual === -1) atual = 0; // antes da 1ª segunda: conta na 1ª semana (como na Nathalia)
  return segundas.map((s, i) => ({ inicio: s, fim: somarDias(s, 6), cota: base + (i < resto ? 1 : 0), atual: i === atual }));
}
