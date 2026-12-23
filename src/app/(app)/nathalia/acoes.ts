"use server";

import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { hojeSP } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";

type Excluido = { ok: true; reaberta: number } | { ok: false; mensagem: string };

// Gasto que veio de uma notificação volta para a guia Notificações (para salvar de novo, na fatura certa).
async function devolverParaNotificacoes(supabase: Awaited<ReturnType<typeof createClient>>, gasto: string | null, lancamento: string | null): Promise<number> {
  const { data, error } = await supabase.rpc("reabrir_notificacoes", { p_gasto: gasto, p_lancamento: lancamento });
  if (error) { console.error("Reabrir notificação:", error); return 0; }
  return Number(data) || 0;
}

// Exclui um gasto no cartão: sai da fatura atual e, se veio do chat, também dos gastos do casal
// (o banco apaga junto, por gasto_cartao.lancamento_casal). Depois reequilibra as semanas.
export async function excluirGastoCartao(id: string): Promise<Excluido> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !isAllowedEmail(user.email)) return { ok: false, mensagem: "Entre de novo para excluir." };
    const compra = await supabase.from("gasto_cartao").select("data_compra").eq("id", id).maybeSingle();
    const { error } = await supabase.rpc("excluir_gasto_cartao", { p_id: id });
    if (error) return { ok: false, mensagem: error.message };
    const reaberta = await devolverParaNotificacoes(supabase, id, null);
    await registrarDespesas(supabase, hojeSP(), compra.data?.data_compra).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true, reaberta };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}

// Exclui um gasto lançado no chat no cartão do Mateus: todas as parcelas saem das contas e as semanas se reequilibram.
export async function excluirGastoCasal(lancamento: string): Promise<Excluido> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !isAllowedEmail(user.email)) return { ok: false, mensagem: "Entre de novo para excluir." };
    const compra = await supabase.from("gastos_casal_item").select("data")
      .eq("lancamento", lancamento).eq("origem", "notificacao").limit(1).maybeSingle();
    const { error } = await supabase.rpc("excluir_gasto_casal", { p_lancamento: lancamento });
    if (error) return { ok: false, mensagem: error.message };
    const reaberta = await devolverParaNotificacoes(supabase, null, lancamento);
    await registrarDespesas(supabase, hojeSP(), compra.data?.data).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true, reaberta };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}
