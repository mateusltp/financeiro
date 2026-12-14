"use server";

import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { hojeSP, somarMeses } from "@/lib/datas";
import { planoSemanal, type GastoLancado } from "@/lib/nathalia/plano";
import { despesasDaPlanilha, registrarDespesas } from "@/lib/nathalia/despesas";
import type { Cartao, Divisao } from "@/lib/chat/entender-gasto";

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

export type GastoChat = { descricao: string; valor: number; parcelas: number; cartao: Cartao; divisao: Divisao };
// O que foi lançado, para o Desfazer: o gasto na fatura atual (id) e o lançamento nos gastos do casal.
export type Lancamento = { id: string | null; parcela: number | null; casal: string | null };

type SecaoCasal = "compras" | "cartao_mateus" | "cartao_nathalia";
// Seção dos gastos do casal. Cartão da Nathalia só dela não entra (só fatura atual).
function secaoDe(g: Pick<GastoChat, "cartao" | "divisao">): SecaoCasal | null {
  if (g.cartao === "mateus") return g.divisao === "dividido" ? "compras" : "cartao_mateus";
  return g.divisao === "dividido" ? "cartao_nathalia" : null;
}

async function usuarioLiberado() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) throw new Error("Entre de novo para usar o chat.");
  return supabase;
}

// Lança um gasto confirmado no chat:
//   1. gastos do casal do mês seguinte (o bloco que a Nathalia paga), se for dividido ou no cartão do Mateus;
//   2. fatura atual, se for no cartão da Nathalia (a parcela sai inteira da semana atual);
//   3. registra a mudança das despesas: a metade do Mateus volta na semana atual (cartão da Nathalia),
//      e as compras no cartão do Mateus entram nas semanas que faltam.
// Se o passo 2 falhar, o passo 1 é desfeito.
export async function lancarGastoChat(g: GastoChat): Promise<{ ok: true; lancamento: Lancamento } | { ok: false; mensagem: string }> {
  try {
    const supabase = await usuarioLiberado();
    const valor = Math.round(Number(g.valor));
    const parcelas = Math.round(Number(g.parcelas));
    if (!["nathalia", "mateus"].includes(g.cartao) || !["dividido", "dela"].includes(g.divisao)) {
      return { ok: false, mensagem: "Cartão ou divisão inválidos." };
    }
    const descricao = String(g.descricao ?? "").trim().slice(0, 70) || "Gasto";
    const hoje = hojeSP();
    const mes = hoje.slice(0, 7);
    const secao = secaoDe(g);

    let casal: string | null = null;
    if (secao) {
      const { data, error } = await supabase.rpc("lancar_gasto_casal", {
        p_mes: somarMeses(mes, 1), p_secao: secao, p_descricao: descricao, p_total: valor, p_parcelas: parcelas,
      });
      if (error) return { ok: false, mensagem: error.message };
      casal = data as string;
    }

    let id: string | null = null;
    let parcela: number | null = null;
    if (g.cartao === "nathalia") {
      const { data, error } = await supabase.rpc("lancar_gasto_cartao", {
        p_mes: mes, p_descricao: descricao, p_total: valor, p_parcelas: parcelas, p_desconto: "semana", p_origem: "chat",
      });
      if (error) {
        if (casal) await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
        return { ok: false, mensagem: error.message };
      }
      const r = (data as { id: string; parcela: number }[])[0];
      id = r.id;
      parcela = Number(r.parcela);
    }
    if (casal) await registrarDespesas(supabase, hoje).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true, lancamento: { id, parcela, casal } };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}

// Desfaz um lançamento do chat: tira dos gastos do casal e devolve o valor à fatura atual.
export async function desfazerGastoChat(l: Lancamento): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  try {
    const supabase = await usuarioLiberado();
    if (l.casal) {
      const { error } = await supabase.rpc("excluir_gasto_casal", { p_lancamento: l.casal });
      if (error) return { ok: false, mensagem: error.message };
    }
    if (l.id) {
      const { error } = await supabase.rpc("excluir_gasto_cartao", { p_id: l.id });
      if (error) {
        return { ok: false, mensagem: `${l.casal ? "Saiu dos gastos do casal, mas não" : "Não"} consegui tirar da fatura: ${error.message}` };
      }
    }
    if (l.casal) await registrarDespesas(supabase, hojeSP()).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}
