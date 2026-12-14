"use server";

import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { hojeSP, somarMeses } from "@/lib/datas";
import { planoSemanal, type GastoLancado } from "@/lib/nathalia/plano";
import { despesasDaPlanilha } from "@/lib/nathalia/despesas";
import type { Cartao, Divisao } from "@/lib/chat/entender-gasto";
import { descricaoPlanilha, type SecaoPlanilha } from "@/lib/planilha/lancar-gasto";
import { apagarDaPlanilha, escreverNaPlanilha, type Escrito } from "@/lib/planilha/lancar-gasto-google";
import { sincronizarDoDrive } from "@/lib/planilha/sincronizar";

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
// O que foi lançado, para o Desfazer: o gasto na fatura atual (id) e as linhas escritas na planilha.
export type Lancamento = { id: string | null; parcela: number | null; planilha: Escrito[] };

// Seção da aba Gastos AAAA. Cartão da Nathalia só dela não vai para a planilha (só fatura atual).
function secaoDe(g: Pick<GastoChat, "cartao" | "divisao">): SecaoPlanilha | null {
  if (g.cartao === "mateus") return g.divisao === "dividido" ? "compras" : "cartao_mateus";
  return g.divisao === "dividido" ? "cartao_nathalia" : null;
}

async function usuarioLiberado() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) throw new Error("Entre de novo para usar o chat.");
  return supabase;
}

// Sincroniza a planilha com o banco na hora, para a semana já refletir o lançamento.
// Se falhar, a sincronização diária (~23h) pega depois.
async function sincronizar(): Promise<boolean> {
  try {
    await sincronizarDoDrive();
    return true;
  } catch (e) {
    console.error("Sincronização depois do chat:", e);
    return false;
  }
}

// Lança um gasto confirmado no chat:
//   1. escreve na planilha (abas Gastos AAAA), se for dividido ou no cartão do Mateus;
//   2. soma na fatura atual, se for no cartão da Nathalia (a parcela sai inteira da semana atual);
//   3. sincroniza: a metade do Mateus volta na semana atual (compras no cartão da Nathalia),
//      e as compras no cartão do Mateus entram nas despesas de casa + compras conjuntas.
// Se o passo 2 falhar, a linha escrita na planilha é apagada.
export async function lancarGastoChat(g: GastoChat): Promise<
  { ok: true; lancamento: Lancamento; sincronizado: boolean } | { ok: false; mensagem: string }
> {
  try {
    const supabase = await usuarioLiberado();
    const valor = Math.round(Number(g.valor));
    const parcelas = Math.round(Number(g.parcelas));
    if (!Number.isSafeInteger(valor) || valor <= 0 || valor > 100000000) return { ok: false, mensagem: "Valor inválido." };
    if (!(parcelas >= 1 && parcelas <= 48) || valor < parcelas) return { ok: false, mensagem: "Parcelas inválidas." };
    if (!["nathalia", "mateus"].includes(g.cartao) || !["dividido", "dela"].includes(g.divisao)) {
      return { ok: false, mensagem: "Cartão ou divisão inválidos." };
    }
    const descricao = String(g.descricao ?? "").trim().slice(0, 80) || "Gasto";
    const hoje = hojeSP();
    const mes = hoje.slice(0, 7);
    const secao = secaoDe(g);

    let planilha: Escrito[] = [];
    if (secao) {
      planilha = await escreverNaPlanilha({
        mesPlanilha: somarMeses(mes, 1), secao, valor, parcelas,
        descricao: descricaoPlanilha(descricao, hoje, parcelas),
      });
    }

    let id: string | null = null;
    let parcela: number | null = null;
    if (g.cartao === "nathalia") {
      const { data, error } = await supabase.rpc("lancar_gasto_cartao", {
        p_mes: mes, p_descricao: descricao, p_total: valor, p_parcelas: parcelas, p_desconto: "semana", p_origem: "chat",
      });
      if (error) {
        await apagarDaPlanilha(planilha).catch((e) => console.error("Apagar da planilha:", e));
        return { ok: false, mensagem: error.message };
      }
      const r = (data as { id: string; parcela: number }[])[0];
      id = r.id;
      parcela = Number(r.parcela);
    }
    const sincronizado = planilha.length ? await sincronizar() : true;
    return { ok: true, lancamento: { id, parcela, planilha }, sincronizado };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}

// Desfaz um lançamento do chat: apaga as linhas da planilha e devolve o valor à fatura atual.
export async function desfazerGastoChat(l: Lancamento): Promise<{ ok: true; sincronizado: boolean } | { ok: false; mensagem: string }> {
  try {
    const supabase = await usuarioLiberado();
    const planilha = Array.isArray(l.planilha) ? l.planilha : [];
    // Só linhas de item nas abas Gastos AAAA, colunas dos meses (B..M).
    const valido = (e: Escrito) => /^Gastos 20\d{2}$/.test(e.aba) && Number.isInteger(e.linha) && e.linha >= 2 && e.linha <= 400
      && typeof e.descricao === "string" && e.descricao.trim() !== ""
      && Array.isArray(e.colunas) && e.colunas.every((c) => Number.isInteger(c) && c >= 1 && c <= 12);
    if (!planilha.every(valido)) return { ok: false, mensagem: "Lançamento inválido." };
    await apagarDaPlanilha(planilha);
    if (l.id) {
      const { error } = await supabase.rpc("excluir_gasto_cartao", { p_id: l.id });
      if (error) return { ok: false, mensagem: `A linha saiu da planilha, mas não consegui tirar da fatura: ${error.message}` };
    }
    const sincronizado = planilha.length ? await sincronizar() : true;
    return { ok: true, sincronizado };
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}
