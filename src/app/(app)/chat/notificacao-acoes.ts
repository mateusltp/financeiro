"use server";

import { createClient } from "@/lib/supabase/server";
import { somarMeses } from "@/lib/datas";
import { importarPrint, type CompraParaImportar } from "./print-acoes";

export type Decisao = { id: string; destino: "dividido" | "ignorar" };

// Grava as compras das notificações pelo mesmo caminho do print (importar_print): "dividido" entra nos
// gastos do casal das contas do mês seguinte ao da compra (como o chat), "ignorar" só fica guardado para o
// print do fim do mês reconhecer. Os valores vêm do banco, não da tela.
export async function gravarNotificacoes(decisoes: Decisao[]):
  Promise<{ ok: true; lancados: number; ignorados: number; repetidos: number } | { ok: false; mensagem: string }> {
  if (!decisoes.length) return { ok: false, mensagem: "Nada para gravar." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("notificacao_compra")
    .select("id, cartao, data, descricao, valor, parcelas")
    .in("id", decisoes.map((d) => d.id)).eq("situacao", "pendente");
  if (error) return { ok: false, mensagem: error.message };

  // importar_print recebe um cartão e um mês por vez.
  const grupos = new Map<string, { mes: string; cartao: "mateus" | "nathalia"; compras: CompraParaImportar[] }>();
  for (const n of data ?? []) {
    const destino = decisoes.find((d) => d.id === n.id)?.destino;
    if (!destino) continue;
    const cartao = n.cartao as "mateus" | "nathalia";
    const mes = somarMeses(String(n.data).slice(0, 7), 1);
    const chave = `${cartao}|${mes}`;
    const g = grupos.get(chave) ?? { mes, cartao, compras: [] };
    g.compras.push({
      data: n.data, descricao: n.descricao, valor: Number(n.valor), parcela: 1, parcelas: n.parcelas,
      destino: destino === "ignorar" ? "ignorar" : cartao === "nathalia" ? "cartao_nathalia" : "compras",
    });
    grupos.set(chave, g);
  }

  const total = { lancados: 0, ignorados: 0, repetidos: 0 };
  for (const g of grupos.values()) {
    const r = await importarPrint(g.mes, g.cartao, g.compras);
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
