import type { SupabaseClient } from "@supabase/supabase-js";
import { totaisMateus, type ItemMateus } from "./plano";

// Chamado por registrarDespesas quando o que a Nathalia paga no mês pode ter mudado: grava o novo "disponível" do Mateus
// no histórico (só se o mês já tem histórico e o valor mudou). Nunca derruba quem chamou; se quem salvou foi a Nathalia,
// o banco ignora (só o Mateus lê e grava estas tabelas).
export async function registrarMateus(supabase: SupabaseClient, mes: string, nath: number, hoje: string): Promise<void> {
  try {
    const [mesQ, itensQ] = await Promise.all([
      supabase.from("mateus_mes").select("flash").eq("mes", mes).maybeSingle(),
      supabase.from("mateus_item").select("secao, descricao, valor").eq("mes", mes),
    ]);
    if (mesQ.error || itensQ.error || !mesQ.data) return;
    const itens = (itensQ.data ?? []).map((i) => ({ secao: i.secao, descricao: i.descricao, valor: Number(i.valor) })) as ItemMateus[];
    const { disponivel } = totaisMateus(itens, nath, Number(mesQ.data.flash));
    const r = await supabase.rpc("registrar_disponivel_mateus", { p_mes: mes, p_disponivel: disponivel, p_hoje: hoje });
    if (r.error) console.error("Registrar disponível do Mateus:", r.error.message);
  } catch (e) {
    console.error("Registrar disponível do Mateus:", e);
  }
}
