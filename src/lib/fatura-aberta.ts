import type { SupabaseClient } from "@supabase/supabase-js";
import { mesAberto, type Fechamento } from "@/lib/semanas";

// Meses em que apertaram "Fechou". Se não der para ler, as semanas seguem o calendário.
export async function lerFechamentos(supabase: SupabaseClient): Promise<Fechamento[]> {
  const { data, error } = await supabase.from("fatura_fechada").select("mes, fechada_em");
  if (error) console.error("Ler faturas fechadas:", error);
  return (data ?? []) as Fechamento[];
}

// Mês da fatura em que as compras novas do cartão da Nathalia entram: o mês em aberto (o primeiro sem "Fechou").
export async function mesFaturaAberta(supabase: SupabaseClient): Promise<string> {
  return mesAberto(await lerFechamentos(supabase));
}
