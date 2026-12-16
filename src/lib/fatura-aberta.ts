import type { SupabaseClient } from "@supabase/supabase-js";
import { somarMeses } from "@/lib/datas";

// Mês da fatura em que as compras novas do cartão da Nathalia entram: o atual, ou o seguinte depois que o atual
// fechou (tabela fatura_fechada, botão "Fatura fechou" na guia Nathalia). hoje = AAAA-MM-DD.
export async function mesFaturaAberta(supabase: SupabaseClient, hoje: string): Promise<{ mes: string; fechou: boolean }> {
  const atual = hoje.slice(0, 7);
  const { data, error } = await supabase.from("fatura_fechada").select("mes").eq("mes", atual).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { mes: somarMeses(atual, 1), fechou: true } : { mes: atual, fechou: false };
}

// Compra numa fatura de um mês futuro (a seguinte, depois de fechar): divide o valor pelas semanas daquele mês.
export function descontoDaFatura(mesFatura: string, hoje: string): "semana" | "dividir" {
  return mesFatura > hoje.slice(0, 7) ? "dividir" : "semana";
}
