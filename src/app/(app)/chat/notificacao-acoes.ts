"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, somarMeses } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";
import { gravarCompras, type CompraParaImportar } from "@/lib/importar-compras";

export type Decisao = { id: string; destino: "dividido" | "nathalia" | "mateus" };

// Quem paga cada compra das notificações (os valores vêm do banco, não da tela):
// Cartão da Nathalia (mesmo caminho do chat: lancarGastoChat):
// - "dividido": soma na fatura atual (a parcela sai da semana) e entra nos gastos do casal do mês seguinte; a
//   metade do Mateus volta para a semana. Excluir na guia Nathalia tira dos dois;
// - "nathalia": soma só na fatura atual (sem gastos do casal). Excluir na guia Nathalia desfaz.
// Cartão do Mateus (importar_print, contas do mês seguinte ao da compra; não mexe na fatura):
// - "dividido": gastos do casal, a metade dela sai da semana; "nathalia": seção cartao_mateus, ela paga 100%.
// "mateus": não faz nada, só tira da lista (como o ✕). Parcelado no cartão da Nathalia fica para a v2.
export async function gravarNotificacoes(decisoes: Decisao[]):
  Promise<{ ok: true; lancados: number; ignorados: number; repetidos: number; descartados: number } | { ok: false; mensagem: string }> {
  if (!decisoes.length) return { ok: false, mensagem: "Nada para gravar." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("notificacao_compra")
    .select("id, cartao, data, descricao, valor, parcelas")
    .in("id", decisoes.map((d) => d.id)).eq("situacao", "pendente");
  if (error) return { ok: false, mensagem: error.message };

  const itens = (data ?? []).flatMap((n) => {
    const destino = decisoes.find((d) => d.id === n.id)?.destino;
    return destino ? [{ ...n, valor: Number(n.valor), cartao: n.cartao as "mateus" | "nathalia", destino }] : [];
  });
  const parcelado = itens.find((n) => n.cartao === "nathalia" && n.destino !== "mateus" && n.parcelas > 1);
  if (parcelado) {
    return { ok: false, mensagem: `"${parcelado.descricao}" é parcelada (${parcelado.parcelas}x): no cartão da Nathalia, por enquanto lance pelo chat e tire daqui com o ✕. Nada foi gravado.` };
  }

  const total = { lancados: 0, ignorados: 0, repetidos: 0, descartados: 0 };
  const resolvidas: string[] = [];
  const falha = async (mensagem: string) => {
    if (resolvidas.length) await supabase.rpc("resolver_notificacoes", { p_ids: resolvidas });
    return { ok: false as const, mensagem: `${mensagem}${resolvidas.length ? ` (${resolvidas.length} já gravada(s) e tirada(s) da lista)` : ""}` };
  };

  // Cartão do Mateus: importar_print recebe um cartão e um mês por vez.
  const grupos = new Map<string, { mes: string; compras: CompraParaImportar[]; ids: string[] }>();
  for (const n of itens) {
    if (n.destino === "mateus") { total.descartados++; resolvidas.push(n.id); continue; }
    if (n.cartao !== "mateus") continue;
    const mes = somarMeses(String(n.data).slice(0, 7), 1);
    const g = grupos.get(mes) ?? { mes, compras: [], ids: [] };
    g.compras.push({
      data: n.data, descricao: n.descricao, valor: n.valor, parcela: 1, parcelas: n.parcelas,
      destino: n.destino === "dividido" ? "compras" : "cartao_mateus",
    });
    g.ids.push(n.id);
    grupos.set(mes, g);
  }
  for (const g of grupos.values()) {
    const r = await gravarCompras(g.mes, "mateus", g.compras);
    if (!r.ok) return falha(r.mensagem);
    total.lancados += r.lancados; total.ignorados += r.ignorados; total.repetidos += r.repetidos;
    resolvidas.push(...g.ids);
  }

  // Cartão da Nathalia: um por vez, como o chat.
  const hoje = hojeSP();
  for (const n of itens.filter((i) => i.cartao === "nathalia" && i.destino !== "mateus")) {
    const r = await lancarNoCartaoDaNathalia(supabase, n.descricao, n.valor, String(n.data).slice(0, 7), n.destino === "dividido");
    if (!r.ok) return falha(`"${n.descricao}": ${r.mensagem}`);
    total.lancados++;
    resolvidas.push(n.id);
  }
  if (itens.some((n) => n.cartao === "nathalia" && n.destino !== "mateus") || total.lancados) {
    await registrarDespesas(supabase, hoje).catch((e) => console.error("Registrar despesas:", e));
  }

  const r = await supabase.rpc("resolver_notificacoes", { p_ids: resolvidas });
  if (r.error) return { ok: false, mensagem: `Gravado, mas a lista não foi limpa: ${r.error.message}` };
  return { ok: true, ...total };
}

// À vista no cartão da Nathalia: fatura atual do mês corrente (a parcela sai da semana) e, se dividido, os gastos do
// casal do mês seguinte ao da compra, ligados ao gasto da fatura (excluir um tira o outro).
async function lancarNoCartaoDaNathalia(supabase: Awaited<ReturnType<typeof createClient>>, descricao: string, valor: number,
  mesCompra: string, dividido: boolean): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  let casal: string | null = null;
  if (dividido) {
    const l = await supabase.rpc("lancar_gasto_casal", {
      p_mes: somarMeses(mesCompra, 1), p_secao: "cartao_nathalia", p_descricao: descricao, p_total: valor, p_parcelas: 1,
    });
    if (l.error) return { ok: false, mensagem: l.error.message };
    casal = l.data as string;
  }
  const f = await supabase.rpc("lancar_gasto_cartao", {
    p_mes: hojeSP().slice(0, 7), p_descricao: descricao, p_total: valor, p_parcelas: 1, p_desconto: "semana", p_origem: "chat",
  });
  if (f.error) {
    if (casal) await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
    return { ok: false, mensagem: f.error.message };
  }
  if (casal) {
    const id = (f.data as { id: string }[])[0].id;
    const ligado = await supabase.from("gasto_cartao").update({ lancamento_casal: casal }).eq("id", id);
    if (ligado.error) console.error("Ligar gasto ao lançamento do casal:", ligado.error);
  }
  return { ok: true };
}

// ✕: tira da lista sem gravar nada (se vier no print do fim do mês, aparece como nova).
export async function descartarNotificacao(id: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolver_notificacoes", { p_ids: [id] });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}
