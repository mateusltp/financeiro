"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, MES_RE } from "@/lib/datas";
import { aluguelDaCasa } from "@/lib/mateus/aluguel";
import { comAluguel, totaisMateus, type ItemMateus } from "@/lib/mateus/plano";
import { complementoNathalia } from "@/lib/mateus/complemento-nathalia";

// Grava o mês inteiro da guia Mateus (só o Mateus: o banco confere eh_mateus()). O "disponível" que vai para o histórico
// é calculado aqui, e não vem da tela.
export async function salvarMateus(mes: string, flash: number, itens: ItemMateus[]): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  if (!MES_RE.test(mes)) return { ok: false, mensagem: "Mês inválido." };
  if (!Number.isSafeInteger(flash) || itens.some((i) => !Number.isSafeInteger(i.valor))) return { ok: false, mensagem: "Valor inválido." };
  const supabase = await createClient();
  // O Aluguel vem das contas da casa, e não da tela.
  let gravar: ItemMateus[];
  try {
    gravar = comAluguel(itens, await aluguelDaCasa(supabase, mes));
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
  const { disponivel, salarios } = totaisMateus(gravar, flash, await complementoNathalia(supabase, mes).catch(() => 0));
  const { error } = await supabase.rpc("salvar_mateus_mes", { p_mes: mes, p_flash: flash, p_itens: gravar, p_disponivel: disponivel, p_receitas: salarios, p_hoje: hojeSP() });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}
