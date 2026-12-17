"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, MES_RE } from "@/lib/datas";
import { despesasDoMes, registrarDespesas } from "@/lib/nathalia/despesas";
import { totaisMateus, type ItemMateus } from "@/lib/mateus/plano";

// Grava o mês inteiro da guia Mateus (só o Mateus: o banco confere eh_mateus()). O "disponível" que vai para o histórico
// é calculado aqui, com o que a Nathalia paga hoje, e não vem da tela.
export async function salvarMateus(mes: string, flash: number, itens: ItemMateus[]): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  if (!MES_RE.test(mes)) return { ok: false, mensagem: "Mês inválido." };
  if (!Number.isSafeInteger(flash) || itens.some((i) => !Number.isSafeInteger(i.valor))) return { ok: false, mensagem: "Valor inválido." };
  const supabase = await createClient();
  const nath = (await despesasDoMes(supabase, mes))?.valor ?? 0;
  const { disponivel } = totaisMateus(itens, nath, flash);
  const { error } = await supabase.rpc("salvar_mateus_mes", { p_mes: mes, p_flash: flash, p_itens: itens, p_disponivel: disponivel, p_hoje: hojeSP() });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}

// Exclui uma compra do C6: sai da semana e volta para a guia Notificações (se tinha ido para os gastos do casal, sai de lá também).
export async function excluirCompraMateus(id: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("excluir_compra_mateus", { p_id: id });
  if (error) return { ok: false, mensagem: error.message };
  await registrarDespesas(supabase, hojeSP()).catch((e) => console.error("Registrar despesas:", e));
  return { ok: true };
}
