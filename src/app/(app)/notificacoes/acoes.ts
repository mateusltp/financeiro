"use server";

import { createClient } from "@/lib/supabase/server";
import { hojeSP, somarMeses } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";
import { dataDoDesconto } from "@/lib/nathalia/data-desconto";
import { lerFechamentos } from "@/lib/fatura-aberta";
import { inicioDoCiclo, mesAberto } from "@/lib/semanas";

export type Decisao = { id: string; destino: "dividido" | "nathalia" | "mateus"; parcelas: number; descricao?: string };
type Resposta = { ok: true; lancados: number; descartados: number } | { ok: false; mensagem: string };

// Quem paga cada compra das notificações (os valores vêm do banco, não da tela; o valor é o TOTAL da compra; as
// parcelas, de 1 a 12, e o nome, que pode ser editado, vêm da tela). Mesmo caminho do chat, nas duas pontas:
// Cartão da Nathalia: soma a 1ª parcela na fatura aberta (a do mês, ou a do mês seguinte depois de "Fatura fechou")
// e, se dividido, lança nos gastos do casal do mês seguinte ao da fatura (a metade do Mateus volta na semana).
// Cartão do Mateus (não mexe na fatura): gastos do casal do mês seguinte ao em aberto (o "Fechou" vale para os
// dois cartões, que fecham juntos: depois dele, o que for gravado é do mês novo, qualquer que seja a data); dividido = a metade dela sai
// da semana, só Nathalia = ela paga 100% (cartao_mateus).
// "Só Mateus" não faz nada: só tira da lista, como o ✕. A guia Mateus não recebe nada das notificações: lá ele lança
// à mão qualquer aumento de despesa. Cada compra guarda o que foi lançado (vincular_notificacao):
// excluir o gasto na guia Nathalia devolve a compra para a lista.
// Flash (só o Mateus): mesmas opções do cartão dele, sempre à vista, e o valor total sai do saldo Flash da guia Mateus
// (também no "Só Mateus").
// O desconto semanal conta na semana da DATA DA COMPRA, não na do dia em que foi salva.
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
    // Nome em branco volta para o que veio na notificação.
    const nome = String(d.descricao ?? "").replace(/\s+/g, " ").trim().slice(0, 70);
    return [{ id: n.id as string, cartao: n.cartao as "mateus" | "nathalia" | "flash", data: String(n.data), descricao: nome || (n.descricao as string),
      valor: Number(n.valor), destino: d.destino, parcelas: n.cartao === "flash" ? 1 : parcelas >= 1 && parcelas <= 12 ? parcelas : 0 }];
  });
  const ruim = itens.find((n) => n.destino !== "mateus" && (!n.parcelas || n.valor < n.parcelas));
  if (ruim) return { ok: false, mensagem: `"${ruim.descricao}": parcelas inválidas para ${ruim.valor} centavos. Nada foi gravado.` };

  const hoje = hojeSP();
  const fechamentos = await lerFechamentos(supabase);
  const aberta = mesAberto(fechamentos);
  const inicio = inicioDoCiclo(aberta, fechamentos);
  const total = { lancados: 0, descartados: 0 };
  const feitas: string[] = [];
  // Recalcula as despesas uma vez por data de compra, não a cada compra (é a parte mais demorada).
  let aRegistrar: string | null = null;
  const registrar = async () => {
    if (!aRegistrar) return;
    const data = aRegistrar;
    aRegistrar = null;
    await registrarDespesas(supabase, hoje, data).catch((e) => console.error("Registrar despesas:", e));
  };
  const falha = async (mensagem: string): Promise<Resposta> => {
    await registrar(); // o que já foi lançado precisa entrar no histórico
    return { ok: false, mensagem: feitas.length ? `${mensagem} (${feitas.length} gravada(s) antes e já tirada(s) da lista)` : mensagem };
  };

  // Registra antes o que já estava pendente, para não cair na data de uma compra.
  await registrarDespesas(supabase, hoje).catch((e) => console.error("Registrar despesas:", e));
  for (const n of itens) {
    if (n.destino === "mateus" && n.cartao !== "flash") {
      const r = await supabase.rpc("resolver_notificacoes", { p_ids: [n.id] });
      if (r.error) return falha(r.error.message);
      total.descartados++; feitas.push(n.id);
      continue;
    }
    if (aRegistrar && aRegistrar !== n.data) await registrar();
    let gasto: string | null = null;
    let casal: string | null = null;

    if (n.cartao === "nathalia") {
      if (n.destino === "dividido") {
        const l = await supabase.rpc("lancar_gasto_casal", {
          p_mes: somarMeses(aberta, 1), p_secao: "cartao_nathalia", p_descricao: n.descricao, p_total: n.valor, p_parcelas: n.parcelas,
          p_origem: "notificacao", p_data: n.data,
        });
        if (l.error) return falha(`"${n.descricao}": ${l.error.message}`);
        casal = l.data as string;
      }
      const f = await supabase.rpc("lancar_gasto_cartao", {
        p_mes: aberta, p_descricao: n.descricao, p_total: n.valor, p_parcelas: n.parcelas,
        p_desconto: "semana", p_origem: "notificacao", p_data: n.data,
      });
      if (f.error) {
        if (casal) await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
        return falha(`"${n.descricao}": ${f.error.message}`);
      }
      gasto = (f.data as { id: string }[])[0].id;
      const ligado = await supabase.from("gasto_cartao")
        .update({ data: dataDoDesconto(n.data, hoje, inicio), ...(casal && { lancamento_casal: casal }) }).eq("id", gasto);
      if (ligado.error) console.error("Ajustar data e ligação do gasto:", ligado.error);
    } else if (n.destino !== "mateus") {
      const l = await supabase.rpc("lancar_gasto_casal", {
        p_mes: somarMeses(aberta, 1), p_secao: n.destino === "dividido" ? "compras" : "cartao_mateus",
        p_descricao: n.descricao, p_total: n.valor, p_parcelas: n.parcelas, p_origem: "notificacao", p_data: n.data,
      });
      if (l.error) return falha(`"${n.descricao}": ${l.error.message}`);
      casal = l.data as string;
    }

    if (n.cartao === "flash") {
      const s = await supabase.rpc("descontar_flash", { p_id: n.id, p_mes: aberta, p_data: dataDoDesconto(n.data, hoje, inicio) });
      if (s.error) {
        if (casal) await supabase.rpc("excluir_gasto_casal", { p_lancamento: casal });
        return falha(`"${n.descricao}": ${s.error.message}`);
      }
    }

    aRegistrar = n.data; // já lançada
    const v = await supabase.rpc("vincular_notificacao", { p_id: n.id, p_gasto: gasto, p_lancamento: casal, p_parcelas: n.parcelas });
    if (v.error) return falha(`"${n.descricao}" foi lançada, mas a lista não foi limpa: ${v.error.message}`);
    total.lancados++; feitas.push(n.id);
  }
  await registrar();
  return { ok: true, ...total };
}

// ✕ e "Só Mateus": tira da lista sem gravar nada. A tela só chama depois do prazo do Desfazer.
export async function descartarNotificacoes(ids: string[]): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolver_notificacoes", { p_ids: ids });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}
