import type { SupabaseClient } from "@supabase/supabase-js";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";
import { somarMeses } from "@/lib/datas";
import { aluguelDaCasa } from "./aluguel";
import { comAluguel, totaisMateus, type ItemMateus } from "./plano";

// "Complemento Nathalia" da guia Mateus: o "Total dos gastos do casal" do mês (os gastos de um mês ficam no bloco do
// mês seguinte, como na guia Nathalia). Sem gastos lançados, zero. Lança erro se o banco falhar.
export async function complementoNathalia(supabase: SupabaseClient, mes: string): Promise<number> {
  const bloco = somarMeses(mes, 1);
  const [gMes, itens] = await Promise.all([
    supabase.from("gastos_casal_mes").select("formato").eq("mes", bloco).maybeSingle(),
    supabase.from("gastos_casal_item").select("secao, ordem, descricao, valor").eq("mes", bloco),
  ]);
  if (gMes.error || itens.error) throw new Error((gMes.error ?? itens.error)!.message);
  if (!gMes.data) return 0;
  const lista = (itens.data ?? []).map((i) => ({ ...i, valor: Number(i.valor) })) as ItemGastos[];
  return secoesGastosCasal(gMes.data.formato as "secoes" | "antigo", lista).total;
}

// Depois que os gastos do casal mudam (contas, chat, notificações): grava o novo "disponível" do Mateus no histórico,
// se o mês já tem histórico e o valor mudou. Nunca derruba quem chamou; se quem salvou foi a Nathalia, o banco ignora
// (só o Mateus lê e grava estas tabelas).
export async function registrarMateus(supabase: SupabaseClient, mes: string, hoje: string): Promise<void> {
  try {
    const [mesQ, itensQ] = await Promise.all([
      supabase.from("mateus_mes").select("flash").eq("mes", mes).maybeSingle(),
      supabase.from("mateus_item").select("secao, descricao, valor").eq("mes", mes),
    ]);
    if (mesQ.error || itensQ.error || !mesQ.data) return;
    const itens = (itensQ.data ?? []).map((i) => ({ secao: i.secao, descricao: i.descricao, valor: Number(i.valor) })) as ItemMateus[];
    const flash = Number(mesQ.data.flash);
    const { disponivel, salarios } = totaisMateus(comAluguel(itens, await aluguelDaCasa(supabase, mes)), flash, await complementoNathalia(supabase, mes));
    const r = await supabase.rpc("registrar_disponivel_mateus", { p_mes: mes, p_disponivel: disponivel, p_flash: flash, p_receitas: salarios, p_hoje: hoje });
    if (r.error) console.error("Registrar disponível do Mateus:", r.error.message);
  } catch (e) {
    console.error("Registrar disponível do Mateus:", e);
  }
}
