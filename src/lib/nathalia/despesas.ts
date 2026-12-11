// "Despesas de casa + compras conjuntas" do mês da Nathalia, calculado da planilha de contas de casa.
//
// O bloco de um mês na planilha (aba Casa e abas Gastos AAAA) guarda o que é pago no mês seguinte ao
// dos gastos: as compras de dezembro estão no bloco de janeiro. Por isso o mês M da Nathalia usa o bloco M+1,
// do mesmo jeito que a linha Cartão do Consolidado de janeiro é a fatura atual de dezembro.
//   despesas = parte da Nathalia na casa (água, luz, mercado, aluguel...) + total dos gastos do casal
//   (compras divididas por 2 + gastos dela no cartão do Mateus − metade do cartão dela)
//   + extras do Consolidado (Iphone, Viagem 1/6, C6...), menos a linha "Gastos AAAA", que já são as compras.
// Quando a planilha muda (sincronização ou upload), o valor muda junto e as semanas se reequilibram.
// Sem o bloco na planilha, vale o despesas_casa digitado no resumo_mes.
import type { SupabaseClient } from "@supabase/supabase-js";
import { somarMeses } from "@/lib/datas";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";

export type DespesasCalculadas = { total: number; casa: number; compras: number; extras: number; mesPlanilha: string };

const LINHA_GASTOS = /^gastos\s*20\d{2}$/i;

export async function despesasDaPlanilha(supabase: SupabaseClient, mes: string): Promise<DespesasCalculadas | null> {
  const mesPlanilha = somarMeses(mes, 1);
  const [casaQ, gastosMesQ, itensQ, extrasQ] = await Promise.all([
    supabase.from("casa_mes").select("parte_nathalia").eq("mes", mesPlanilha).maybeSingle(),
    supabase.from("gastos_casal_mes").select("formato").eq("mes", mesPlanilha).maybeSingle(),
    supabase.from("gastos_casal_item").select("secao, ordem, descricao, valor").eq("mes", mesPlanilha),
    supabase.from("casa_consolidado").select("rotulo, valor").eq("mes", mesPlanilha).eq("chave", "extra"),
  ]);
  if (casaQ.error || gastosMesQ.error || itensQ.error || extrasQ.error) return null;
  const casa = casaQ.data?.parte_nathalia ?? null;
  if (casa === null) return null;
  const compras = gastosMesQ.data
    ? secoesGastosCasal(gastosMesQ.data.formato as "secoes" | "antigo", (itensQ.data ?? []) as ItemGastos[]).total
    : 0;
  const extras = (extrasQ.data ?? [])
    .filter((l) => !LINHA_GASTOS.test(l.rotulo.trim()))
    .reduce((t, l) => t + Number(l.valor ?? 0), 0);
  return { total: casa + compras + extras, casa, compras, extras, mesPlanilha };
}
