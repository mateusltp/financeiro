"use server";

import { createClient } from "@/lib/supabase/server";
import { somarMeses } from "@/lib/datas";
import { gravarCompras, type CompraParaImportar } from "@/lib/importar-compras";

export type Decisao = { id: string; destino: "dividido" | "nathalia" | "mateus" };

// Quem paga cada compra das notificações (os valores vêm do banco, não da tela), pelo mesmo caminho do print
// (importar_print), nas contas do mês seguinte ao da compra:
// - "dividido": gastos do casal, metade para cada um (como o chat);
// - "nathalia": cartão do Mateus = seção cartao_mateus (ela paga 100%, sai da semana dela); cartão da Nathalia =
//   nada nos gastos do casal (a compra já está na fatura dela, que entra pelo "Atualizar fatura atual"), só guardada
//   para o print do fim do mês reconhecer;
// - "mateus": não faz absolutamente nada: só tira da lista (como o ✕), sem guardar.
export async function gravarNotificacoes(decisoes: Decisao[]):
  Promise<{ ok: true; lancados: number; ignorados: number; repetidos: number; descartados: number } | { ok: false; mensagem: string }> {
  if (!decisoes.length) return { ok: false, mensagem: "Nada para gravar." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("notificacao_compra")
    .select("id, cartao, data, descricao, valor, parcelas")
    .in("id", decisoes.map((d) => d.id)).eq("situacao", "pendente");
  if (error) return { ok: false, mensagem: error.message };

  // importar_print recebe um cartão e um mês por vez.
  const grupos = new Map<string, { mes: string; cartao: "mateus" | "nathalia"; compras: CompraParaImportar[] }>();
  let descartados = 0;
  for (const n of data ?? []) {
    const destino = decisoes.find((d) => d.id === n.id)?.destino;
    if (!destino) continue;
    if (destino === "mateus") { descartados++; continue; }
    const cartao = n.cartao as "mateus" | "nathalia";
    const mes = somarMeses(String(n.data).slice(0, 7), 1);
    const chave = `${cartao}|${mes}`;
    const g = grupos.get(chave) ?? { mes, cartao, compras: [] };
    g.compras.push({
      data: n.data, descricao: n.descricao, valor: Number(n.valor), parcela: 1, parcelas: n.parcelas,
      destino: destino === "dividido" ? (cartao === "nathalia" ? "cartao_nathalia" : "compras")
        : cartao === "mateus" ? "cartao_mateus" : "ignorar",
    });
    grupos.set(chave, g);
  }

  const total = { lancados: 0, ignorados: 0, repetidos: 0, descartados };
  for (const g of grupos.values()) {
    const r = await gravarCompras(g.mes, g.cartao, g.compras);
    if (!r.ok) return r;
    total.lancados += r.lancados; total.ignorados += r.ignorados; total.repetidos += r.repetidos;
  }
  const resolvidas = await supabase.rpc("resolver_notificacoes", { p_ids: (data ?? []).map((n) => n.id) });
  if (resolvidas.error) return { ok: false, mensagem: `Gravado, mas a lista não foi limpa: ${resolvidas.error.message}` };
  return { ok: true, ...total };
}

// ✕: tira da lista sem gravar nada (se vier no print do fim do mês, aparece como nova).
export async function descartarNotificacao(id: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolver_notificacoes", { p_ids: [id] });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}
