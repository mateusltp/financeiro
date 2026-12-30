// Guia Pagamentos: junta as despesas da guia Mateus (mês M) com as despesas da casa (contas de M+1).
import { somarMeses } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";

export type Origem = "mateus" | "casa";
export type Conta = { origem: Origem; chave: string; nome: string; valor: number; pago: { valor: number; data: string } | null; detalhe?: string };

export const quitada = (c: Conta) => c.pago !== null && c.pago.valor === c.valor;
// Mês pago: tem contas e todas estão marcadas com o valor de hoje.
export const tudoPago = (contas: Conta[]) => contas.length > 0 && contas.every(quitada);

// Os gastos do mês M são pagos no dia 30 ou 01 seguinte: a guia abre em M do dia 25 de M até o dia 24 de M+1.
export function mesAPagar(hoje: string): string {
  const mes = hoje.slice(0, 7);
  return Number(hoje.slice(8)) >= 25 ? mes : somarMeses(mes, -1);
}

export const chaveConta = (nome: string) => nome.trim().toLowerCase();

type Linha = { descricao: string; valor: number | string };
type Pago = { origem: string; chave: string; valor_pago: number | string; pago_em: string };

// Linhas de mesmo nome viram uma só (a marcação é pelo nome). Valor zero não é conta a pagar.
function juntar(origem: Origem, linhas: Linha[], pagos: Pago[]): Conta[] {
  const contas = new Map<string, Conta>();
  for (const l of linhas) {
    const chave = chaveConta(l.descricao);
    const conta = contas.get(chave);
    if (conta) conta.valor += Number(l.valor);
    else {
      const p = pagos.find((x) => x.origem === origem && x.chave === chave);
      contas.set(chave, { origem, chave, nome: l.descricao.trim(), valor: Number(l.valor), pago: p ? { valor: Number(p.valor_pago), data: p.pago_em } : null });
    }
  }
  return [...contas.values()].filter((c) => c.valor !== 0);
}

// faturaNathalia: a fatura do mês dela. O cartão dela é da conta C6 do Mateus, então ele paga as duas juntas.
export function montarContas(mateus: Linha[], casa: Linha[], pagos: Pago[], faturaNathalia: number): Conta[] {
  const meuC6 = mateus.filter((l) => chaveConta(l.descricao) === "c6").reduce((t, l) => t + Number(l.valor), 0);
  if (faturaNathalia) mateus = [{ descricao: "C6", valor: faturaNathalia }, ...mateus];
  const daCasa = juntar("casa", casa, pagos);
  // Com as contas da casa na lista, a linha "Aluguel" da guia Mateus (a parte dele nessas mesmas contas) contaria em dobro.
  const doMateus = juntar("mateus", mateus, pagos).filter((c) => !(daCasa.length && c.chave === "aluguel"));
  const c6 = doMateus.find((c) => c.chave === "c6");
  if (c6 && faturaNathalia) c6.detalhe = `meu ${reais(meuC6)} + Nathalia ${reais(faturaNathalia)}`;
  return [...doMateus, ...daCasa];
}
