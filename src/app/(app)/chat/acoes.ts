"use server";

import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { hojeSP, somarMeses } from "@/lib/datas";
import { planoSemanal, type GastoLancado } from "@/lib/nathalia/plano";
import { despesasDaPlanilha, registrarDespesas } from "@/lib/nathalia/despesas";
import { descontoDaFatura, lerFechamentos, mesFaturaAberta } from "@/lib/fatura-aberta";
import { cicloDoMes, inicioDoCiclo, mesDoCiclo } from "@/lib/semanas";
import { CATEGORIAS, type Categoria } from "@/lib/chat/entender-gasto";

// Quanto sobra na semana atual, com o mesmo cálculo da tela da Nathalia.
// Usado pelo chat logo depois de lançar ou desfazer um gasto.
export async function saldoSemanaAtual(): Promise<{ saldo: number } | null> {
  const hoje = hojeSP();
  const supabase = await createClient();
  const fechamentos = await lerFechamentos(supabase);
  const mes = mesDoCiclo(hoje, fechamentos);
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
    histDespesasQ.data ?? [], despesas?.creditoCartao ?? 0, cicloDoMes(mes, fechamentos));
  const semana = plano.ok ? plano.semanas.find((s) => s.atual) : undefined;
  return semana ? { saldo: semana.saldo } : null;
}

export type GastoChat = { descricao: string; valor: number; parcelas: number; categoria: Categoria };
// O que foi lançado, para o Desfazer: o gasto na fatura atual (id) e o lançamento nos gastos do casal.
export type Lancamento = { id: string | null; parcela: number | null; casal: string | null };


async function usuarioLiberado() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) throw new Error("Entre de novo para usar o chat.");
  return supabase;
}

// Lança um gasto confirmado no chat:
//   1. gastos do casal do mês seguinte (o bloco que a Nathalia paga), sempre numa das 3 categorias;
//   2. fatura atual, se for no cartão da Nathalia (a parcela sai inteira da semana atual), ligada ao
//      lançamento do passo 1 (gasto_cartao.lancamento_casal): excluir da fatura tira também dos gastos do casal;
//   3. registra a mudança das despesas: a metade do Mateus volta na semana atual (cartão da Nathalia),
//      e a parte dela nas compras no cartão do Mateus sai da semana atual (ver despesas.ts, creditoCartao).
// Se o passo 2 falhar, o passo 1 é desfeito.
export async function lancarGastoChat(g: GastoChat): Promise<{ ok: true; lancamento: Lancamento } | { ok: false; mensagem: string }> {
  try {
    const supabase = await usuarioLiberado();
    const valor = Math.round(Number(g.valor));
    const parcelas = Math.round(Number(g.parcelas));
    if (!CATEGORIAS.includes(g.categoria)) return { ok: false, mensagem: "Categoria inválida." };
    const descricao = String(g.descricao ?? "").trim().slice(0, 70) || "Gasto";
    const hoje = hojeSP();
    // Cartão da Nathalia: fatura aberta (a do mês, ou a do seguinte depois de "Fatura fechou"); gastos do casal um mês depois.
    const mes = (await mesFaturaAberta(supabase, hoje)).mes;

    const lancado = await supabase.rpc("lancar_gasto_casal", {
      p_mes: somarMeses(g.categoria === "cartao_nathalia" ? mes : hoje.slice(0, 7), 1), p_secao: g.categoria, p_descricao: descricao, p_total: valor, p_parcelas: parcelas,
    });
    if (lancado.error) return { ok: false, mensagem: lancado.error.message };
    const casal = lancado.data as string;

    let id: string | null = null;
    let parcela: number | null = null;
    if (g.categoria === "cartao_nathalia") {
      const { data, error } = await supabase.rpc("lancar_gasto_cartao", {
        p_mes: mes, p_descricao: descricao, p_total: valor, p_parcelas: parcelas, p_desconto: descontoDaFatura(mes, hoje, inicioDoCiclo(mes, await lerFechamentos(supabase))), p_origem: "chat",
      });
      if (error) {
        await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
        return { ok: false, mensagem: error.message };
      }
      const r = (data as { id: string; parcela: number }[])[0];
      id = r.id;
      parcela = Number(r.parcela);
      const ligado = await supabase.from("gasto_cartao").update({ lancamento_casal: casal }).eq("id", id);
      if (ligado.error) console.error("Ligar gasto ao lançamento do casal:", ligado.error);
    }
    await registrarDespesas(supabase, hoje).catch((e) => console.error("Registrar despesas:", e));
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
    await registrarDespesas(supabase, hojeSP()).catch((e) => console.error("Registrar despesas:", e));
    return { ok: true };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}
