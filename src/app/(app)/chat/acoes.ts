"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP } from "@/lib/datas";
import { planoSemanal, type GastoLancado } from "@/lib/nathalia/plano";
import { despesasDaPlanilha } from "@/lib/nathalia/despesas";

// Quanto sobra na semana atual, com o mesmo cálculo da tela da Nathalia.
// Usado pelo chat logo depois de lançar ou desfazer um gasto.
export async function saldoSemanaAtual(): Promise<{ saldo: number } | null> {
  const hoje = hojeSP();
  const mes = hoje.slice(0, 7);
  const supabase = await createClient();
  const [resumoQ, historicoQ, gastosQ, despesas, histDespesasQ] = await Promise.all([
    supabase.from("resumo_mes").select("salario, guardado, fatura_atual, despesas_casa").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_atual_historico").select("data, valor_novo, gasto").eq("mes", mes).order("id"),
    supabase.from("gasto_cartao").select("data, parcela, desconto").eq("mes", mes).order("criado_em"),
    despesasDaPlanilha(supabase, mes),
    supabase.from("despesas_historico").select("data, valor, credito_cartao").eq("mes", mes).order("id"),
  ]);
  if (resumoQ.error || historicoQ.error || gastosQ.error || !resumoQ.data) return null;
  const resumo = { ...resumoQ.data, despesas_casa: despesas?.total ?? resumoQ.data.despesas_casa };
  const plano = planoSemanal(mes, hoje, resumo, historicoQ.data ?? [], (gastosQ.data ?? []) as GastoLancado[],
    histDespesasQ.data ?? [], despesas?.creditoCartao ?? 0);
  const semana = plano.ok ? plano.semanas.find((s) => s.atual) : undefined;
  return semana ? { saldo: semana.saldo } : null;
}
