import type { SupabaseClient } from "@supabase/supabase-js";
import { somarMeses } from "@/lib/datas";
import type { Fechamento } from "@/lib/semanas";

// Meses em que apertaram "Fechou". Se não der para ler, as semanas seguem o calendário.
export async function lerFechamentos(supabase: SupabaseClient): Promise<Fechamento[]> {
  const { data, error } = await supabase.from("fatura_fechada").select("mes, fechada_em");
  if (error) console.error("Ler faturas fechadas:", error);
  return (data ?? []) as Fechamento[];
}

// Mês da fatura em que as compras novas do cartão da Nathalia entram: o atual, ou o seguinte depois que o atual
// fechou (tabela fatura_fechada, botão "Fatura fechou" na guia Nathalia). hoje = AAAA-MM-DD.
export async function mesFaturaAberta(supabase: SupabaseClient, hoje: string): Promise<{ mes: string; fechou: boolean }> {
  const atual = hoje.slice(0, 7);
  const { data, error } = await supabase.from("fatura_fechada").select("mes").eq("mes", atual).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { mes: somarMeses(atual, 1), fechou: true } : { mes: atual, fechou: false };
}

// Compra numa fatura cujas semanas ainda não começaram (inicio = 1ª segunda dela): divide pelas semanas daquele mês.
export function descontoDaFatura(mesFatura: string, hoje: string, inicio: string): "semana" | "dividir" {
  return mesFatura > hoje.slice(0, 7) && hoje < inicio ? "dividir" : "semana";
}
