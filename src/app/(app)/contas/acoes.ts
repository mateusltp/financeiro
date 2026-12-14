"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, MES_RE } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";

export type CasaParaSalvar = {
  renda_mateus: number | null;
  renda_nathalia: number | null;
  despesas: { descricao: string; valor: number }[];
  mercado: { data: string | null; valor: number; local: string | null }[];
  extras: { rotulo: string; valor: number }[];
};
export type GastoParaSalvar = { id?: string; secao: string; descricao: string; valor: number };

// Grava o mês inteiro (casa e gastos do casal) numa transação e registra a mudança das despesas,
// para a semana da Nathalia (a diferença sai da semana atual e das que faltam).
export async function salvarContas(mes: string, casa: CasaParaSalvar, gastos: GastoParaSalvar[]):
  Promise<{ ok: true } | { ok: false; mensagem: string }> {
  if (!MES_RE.test(mes)) return { ok: false, mensagem: "Mês inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("salvar_contas_mes", { p_mes: mes, p_casa: casa, p_gastos: gastos });
  if (error) return { ok: false, mensagem: error.message };
  try {
    await registrarDespesas(supabase, hojeSP());
  } catch (e) {
    return { ok: false, mensagem: `Salvo, mas não consegui registrar a mudança para a semana da Nathalia: ${e instanceof Error ? e.message : e}` };
  }
  return { ok: true };
}

export type CompraParaImportar = {
  data: string; descricao: string; valor: number; parcela: number; parcelas: number;
  destino: "ignorar" | "compras" | "cartao_mateus" | "cartao_nathalia";
};

// Grava as decisões sobre as compras de um print: lança nos gastos do casal (da parcela atual até a última,
// a partir de `mes`) e guarda todas, inclusive as ignoradas, para o próximo print mostrar só as novas.
export async function importarPrint(mes: string, cartao: "mateus" | "nathalia", compras: CompraParaImportar[]):
  Promise<{ ok: true; lancados: number; ignorados: number; repetidos: number } | { ok: false; mensagem: string }> {
  if (!MES_RE.test(mes)) return { ok: false, mensagem: "Mês inválido." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("importar_print", { p_mes: mes, p_cartao: cartao, p_itens: compras });
  if (error) return { ok: false, mensagem: error.message };
  const r = (data as { lancados: number; ignorados: number; repetidos: number }[])[0];
  if (r.lancados) {
    try {
      await registrarDespesas(supabase, hojeSP());
    } catch (e) {
      return { ok: false, mensagem: `Gravado, mas não consegui registrar a mudança para a semana da Nathalia: ${e instanceof Error ? e.message : e}` };
    }
  }
  return { ok: true, ...r };
}
