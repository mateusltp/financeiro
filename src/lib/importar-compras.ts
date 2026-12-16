import { createClient } from "@/lib/supabase/server";
import { hojeSP, MES_RE } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";

export type CompraParaImportar = {
  data: string; descricao: string; valor: number; parcela: number; parcelas: number;
  destino: "ignorar" | "compras" | "cartao_mateus" | "cartao_nathalia";
};

// Grava as decisões (RPC importar_print): lança nos gastos do casal (da parcela atual até a última, a partir
// de `mes`) e guarda todas, inclusive as ignoradas, para o próximo print mostrar só as novas.
// Sem as checagens de regra de quem chama: print-acoes.ts e notificacao-acoes.ts decidem o que aceitam.
export async function gravarCompras(mes: string, cartao: "mateus" | "nathalia", compras: CompraParaImportar[]):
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
