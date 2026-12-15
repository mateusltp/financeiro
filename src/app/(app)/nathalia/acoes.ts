"use server";

import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { hojeSP } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";

// Exclui um gasto no cartão: sai da fatura atual e, se veio do chat, também dos gastos do casal
// (o banco apaga junto, por gasto_cartao.lancamento_casal). Depois reequilibra as semanas.
export async function excluirGastoCartao(id: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !isAllowedEmail(user.email)) return { ok: false, mensagem: "Entre de novo para excluir." };
    const { error } = await supabase.rpc("excluir_gasto_cartao", { p_id: id });
    if (error) return { ok: false, mensagem: error.message };
    await registrarDespesas(supabase, hojeSP()).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}

// Exclui um gasto lançado no chat no cartão do Mateus: todas as parcelas saem das contas e as semanas se reequilibram.
export async function excluirGastoCasal(lancamento: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !isAllowedEmail(user.email)) return { ok: false, mensagem: "Entre de novo para excluir." };
    const { error } = await supabase.rpc("excluir_gasto_casal", { p_lancamento: lancamento });
    if (error) return { ok: false, mensagem: error.message };
    await registrarDespesas(supabase, hojeSP()).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}
