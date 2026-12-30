// Carrega o que a guia Pagamentos mostra em cada mês. Também usado pela tela Contas, para saber se o mês já foi pago.
import type { SupabaseClient } from "@supabase/supabase-js";
import { somarMeses } from "@/lib/datas";
import { calcularAluguel } from "@/lib/mateus/aluguel";
import { montarContas, tudoPago, type Conta } from "@/lib/mateus/pagamentos";

export type MesDePagamento = { mes: string; contas: Conta[]; temCasa: boolean; salvo: boolean; pago: boolean };

// Lê todos os meses de uma vez. As despesas da casa do mês M ficam nas contas de M+1 (a mesma regra do Aluguel da guia Mateus).
export async function carregarPagamentos(supabase: SupabaseClient, meses: string[]): Promise<MesDePagamento[]> {
  const blocos = meses.map((m) => somarMeses(m, 1));
  const [mesesQ, itensQ, casaQ, parteQ, pagosQ, faturaQ] = await Promise.all([
    supabase.from("mateus_mes").select("mes").in("mes", meses),
    supabase.from("mateus_item").select("mes, descricao, valor").eq("secao", "despesa").in("mes", meses).order("ordem"),
    supabase.from("casa_despesa").select("mes, descricao, valor").in("mes", blocos).order("ordem"),
    supabase.from("casa_mes").select("mes, parte_mateus").in("mes", blocos),
    supabase.from("pagamento").select("mes, origem, chave, valor_pago, pago_em").in("mes", meses),
    supabase.from("resumo_mes").select("mes, fatura_atual").in("mes", meses),
  ]);
  const erro = mesesQ.error ?? itensQ.error ?? casaQ.error ?? parteQ.error ?? pagosQ.error ?? faturaQ.error;
  if (erro) throw new Error(erro.message);

  return meses.map((mes) => {
    const bloco = somarMeses(mes, 1);
    const casa = (casaQ.data ?? []).filter((d) => d.mes === bloco);
    const aluguel = calcularAluguel(parteQ.data?.find((c) => c.mes === bloco)?.parte_mateus, casa);
    // O Aluguel da guia Mateus é automático: vale o calculado, mesmo que o mês tenha sido salvo antes de ele mudar.
    const itens = (itensQ.data ?? []).filter((i) => i.mes === mes).map((i) =>
      aluguel != null && i.descricao.trim().toLowerCase() === "aluguel" ? { ...i, valor: aluguel } : i);
    const fatura = Number(faturaQ.data?.find((r) => r.mes === mes)?.fatura_atual ?? 0);
    const contas = montarContas(itens, casa, (pagosQ.data ?? []).filter((p) => p.mes === mes), fatura);
    const salvo = (mesesQ.data ?? []).some((m) => m.mes === mes);
    return { mes, contas, temCasa: casa.length > 0, salvo, pago: salvo && tudoPago(contas) };
  });
}
