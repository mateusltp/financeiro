"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, somarMeses } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";
import { descontoDaFatura, mesFaturaAberta } from "@/lib/fatura-aberta";

export type Decisao = { id: string; destino: "dividido" | "nathalia" | "mateus"; parcelas: number };
type Resposta = { ok: true; lancados: number; descartados: number } | { ok: false; mensagem: string };

// Quem paga cada compra das notificações (os valores vêm do banco, não da tela; o valor é o TOTAL da compra e as
// parcelas, de 1 a 12, são escolhidas na tela). Mesmo caminho do chat, nas duas pontas:
// Cartão da Nathalia: soma a 1ª parcela na fatura aberta (a do mês, ou a do mês seguinte depois de "Fatura fechou")
// e, se dividido, lança nos gastos do casal do mês seguinte ao da fatura (a metade do Mateus volta na semana).
// Cartão do Mateus (não mexe na fatura): gastos do casal do mês seguinte ao da compra; dividido = a metade dela sai
// da semana, só Nathalia = ela paga 100% (cartao_mateus).
// Cartão do Mateus (C6) também desconta a 1ª parcela, inteira, da semana da compra na guia Mateus (ou divide pelas semanas
// do mês seguinte, se a fatura fechou); o que a Nathalia paga de volta entra pelas contas de casa da guia Mateus.
// "Só Mateus" só desconta da semana dele (não vai para os gastos do casal). Cada compra guarda o que foi lançado (vincular_notificacao):
// excluir o gasto na guia Nathalia devolve a compra para a lista.
export async function gravarNotificacoes(decisoes: Decisao[]): Promise<Resposta> {
  if (!decisoes.length) return { ok: false, mensagem: "Nada para gravar." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("notificacao_compra")
    .select("id, cartao, data, descricao, valor")
    .in("id", decisoes.map((d) => d.id)).eq("situacao", "pendente").order("recebida_em");
  if (error) return { ok: false, mensagem: error.message };

  const itens = (data ?? []).flatMap((n) => {
    const d = decisoes.find((x) => x.id === n.id);
    if (!d) return [];
    const parcelas = Math.round(Number(d.parcelas));
    return [{ id: n.id as string, cartao: n.cartao as "mateus" | "nathalia", data: String(n.data), descricao: n.descricao as string,
      valor: Number(n.valor), destino: d.destino, parcelas: parcelas >= 1 && parcelas <= 12 ? parcelas : 0 }];
  });
  const ruim = itens.find((n) => !n.parcelas || n.valor < n.parcelas);
  if (ruim) return { ok: false, mensagem: `"${ruim.descricao}": parcelas inválidas para ${ruim.valor} centavos. Nada foi gravado.` };

  const hoje = hojeSP();
  let aberta;
  try {
    aberta = await mesFaturaAberta(supabase, hoje);
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
  const total = { lancados: 0, descartados: 0 };
  const feitas: string[] = [];
  const falha = async (mensagem: string): Promise<Resposta> => {
    if (total.lancados) await registrarDespesas(supabase, hoje).catch((e) => console.error("Registrar despesas:", e));
    return { ok: false, mensagem: feitas.length ? `${mensagem} (${feitas.length} gravada(s) antes e já tirada(s) da lista)` : mensagem };
  };

  for (const n of itens) {
    let gasto: string | null = null;
    let casal: string | null = null;

    if (n.cartao === "nathalia") {
      if (n.destino === "dividido") {
        const l = await supabase.rpc("lancar_gasto_casal", {
          p_mes: somarMeses(aberta.mes, 1), p_secao: "cartao_nathalia", p_descricao: n.descricao, p_total: n.valor, p_parcelas: n.parcelas,
        });
        if (l.error) return falha(`"${n.descricao}": ${l.error.message}`);
        casal = l.data as string;
      }
      const f = await supabase.rpc("lancar_gasto_cartao", {
        p_mes: aberta.mes, p_descricao: n.descricao, p_total: n.valor, p_parcelas: n.parcelas,
        p_desconto: descontoDaFatura(aberta.mes, hoje), p_origem: "chat",
      });
      if (f.error) {
        if (casal) await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
        return falha(`"${n.descricao}": ${f.error.message}`);
      }
      gasto = (f.data as { id: string }[])[0].id;
      if (casal) {
        const ligado = await supabase.from("gasto_cartao").update({ lancamento_casal: casal }).eq("id", gasto);
        if (ligado.error) console.error("Ligar gasto ao lançamento do casal:", ligado.error);
      }
    } else {
      if (n.destino !== "mateus") {
        const l = await supabase.rpc("lancar_gasto_casal", {
          p_mes: somarMeses(n.data.slice(0, 7), 1), p_secao: n.destino === "dividido" ? "compras" : "cartao_mateus",
          p_descricao: n.descricao, p_total: n.valor, p_parcelas: n.parcelas,
        });
        if (l.error) return falha(`"${n.descricao}": ${l.error.message}`);
        casal = l.data as string;
      }
      // 1ª parcela inteira na semana do Mateus (a mesma conta do banco: total - parcela cheia * (parcelas - 1)).
      const primeira = n.valor - Math.floor(n.valor / n.parcelas) * (n.parcelas - 1);
      const c = await supabase.rpc("registrar_compra_mateus", {
        p_notificacao: n.id, p_mes: aberta.mes, p_data: n.data, p_descricao: n.descricao, p_valor: primeira,
        p_desconto: descontoDaFatura(aberta.mes, hoje),
      });
      if (c.error) {
        if (casal) await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
        return falha(`"${n.descricao}": ${c.error.message}`);
      }
    }

    const v = await supabase.rpc("vincular_notificacao", { p_id: n.id, p_gasto: gasto, p_lancamento: casal, p_parcelas: n.parcelas });
    if (v.error) return falha(`"${n.descricao}" foi lançada, mas a lista não foi limpa: ${v.error.message}`);
    total.lancados++; feitas.push(n.id);
  }
  if (total.lancados) await registrarDespesas(supabase, hoje).catch((e) => console.error("Registrar despesas:", e));
  return { ok: true, ...total };
}

// ✕: tira da lista sem gravar nada.
export async function descartarNotificacao(id: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolver_notificacoes", { p_ids: [id] });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}
