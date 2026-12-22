"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, MES_RE, somarMeses } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";

export type CasaParaSalvar = {
  renda_mateus: number | null;
  renda_nathalia: number | null;
  despesas: { descricao: string; valor: number }[];
  mercado: { data: string | null; valor: number; local: string | null }[];
  extras: { rotulo: string; valor: number }[];
};
export type GastoParaSalvar = { id?: string; secao: string; descricao: string; valor: number; data?: string | null };
// Resumo do mês da Nathalia (o mês antes das contas). despesas: casa + compras conjuntas (Pix − Cartão).
export type ResumoParaSalvar = { salario: number | null; guardado: number | null; fatura: number | null; despesas: number };

// Grava o resumo do mês da Nathalia (quando mudou) e depois o mês inteiro (casa e gastos do casal) numa
// transação; o resumo vem antes porque a linha Cartão do Pix usa a fatura dele. Por fim registra a mudança
// das despesas para a semana da Nathalia (a diferença sai da semana atual e das que faltam).
export async function salvarContas(mes: string, casa: CasaParaSalvar, gastos: GastoParaSalvar[],
  resumo: ResumoParaSalvar | null): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  if (!MES_RE.test(mes)) return { ok: false, mensagem: "Mês inválido." };
  const supabase = await createClient();
  if (resumo) {
    const { error: e } = await supabase.rpc("salvar_resumo_mes", { p_mes: somarMeses(mes, -1), p_salario: resumo.salario,
      p_guardado: resumo.guardado, p_fatura: resumo.fatura, p_despesas: resumo.despesas });
    if (e) return { ok: false, mensagem: e.message };
  }
  const { error } = await supabase.rpc("salvar_contas_mes", { p_mes: mes, p_casa: casa, p_gastos: gastos });
  if (error) return { ok: false, mensagem: error.message };
  try {
    await registrarDespesas(supabase, hojeSP());
  } catch (e) {
    return { ok: false, mensagem: `Salvo, mas não consegui registrar a mudança para a semana da Nathalia: ${e instanceof Error ? e.message : e}` };
  }
  return { ok: true };
}
