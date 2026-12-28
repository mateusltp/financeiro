// "Despesas de casa + compras conjuntas" do mês da Nathalia, calculado da planilha de contas de casa.
//
// O bloco de um mês na planilha (aba Casa e abas Gastos AAAA) guarda o que é pago no mês seguinte ao
// dos gastos: as compras de dezembro estão no bloco de janeiro. Por isso o mês M da Nathalia usa o bloco M+1,
// do mesmo jeito que a linha Cartão do Consolidado de janeiro é a fatura atual de dezembro.
//   despesas = parte da Nathalia na casa (água, luz, mercado, aluguel...) + total dos gastos do casal
//   (compras divididas por 2 + gastos dela no cartão do Mateus − metade do cartão dela)
//   + extras do Consolidado (Iphone, Viagem 1/6, C6...), menos a linha "Gastos AAAA", que já são as compras.
// Quando a planilha muda (sincronização ou upload), o valor muda junto e as semanas se reequilibram.
// Sem o bloco na planilha, vale o despesas_casa digitado no resumo_mes.
import { dataDoDesconto } from "@/lib/nathalia/data-desconto";
import { lerFechamentos } from "@/lib/fatura-aberta";
import { inicioDoCiclo, mesAberto } from "@/lib/semanas";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarMateus } from "@/lib/mateus/complemento-nathalia";
import { somarMeses } from "@/lib/datas";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";

// creditoCartao: a parte das despesas que muda a semana em que entra, inteira, em vez de se espalhar:
//   + metade das compras divididas no cartão da Nathalia (volta para ela; já descontada de "compras");
//   − o que entrou pelo chat ou pelo print no cartão do Mateus (metade se dividido, tudo se for só dela), que sai da semana.
// Fica em despesas_historico.credito_cartao; o plano semanal aplica a diferença na semana do registro.
export type DespesasCalculadas = {
  total: number; casa: number; compras: number; extras: number; creditoCartao: number; mesPlanilha: string;
};

const LINHA_GASTOS = /^gastos\s*20\d{2}$/i;

export async function despesasDaPlanilha(supabase: SupabaseClient, mes: string): Promise<DespesasCalculadas | null> {
  const mesPlanilha = somarMeses(mes, 1);
  const [casaQ, gastosMesQ, itensQ, extrasQ] = await Promise.all([
    supabase.from("casa_mes").select("parte_nathalia").eq("mes", mesPlanilha).maybeSingle(),
    supabase.from("gastos_casal_mes").select("formato").eq("mes", mesPlanilha).maybeSingle(),
    supabase.from("gastos_casal_item").select("secao, ordem, descricao, valor, origem").eq("mes", mesPlanilha),
    supabase.from("casa_consolidado").select("rotulo, valor").eq("mes", mesPlanilha).eq("chave", "extra"),
  ]);
  if (casaQ.error || gastosMesQ.error || itensQ.error || extrasQ.error) return null;
  const casa = casaQ.data?.parte_nathalia ?? null;
  if (casa === null) return null;
  const secoes = gastosMesQ.data
    ? secoesGastosCasal(gastosMesQ.data.formato as "secoes" | "antigo", (itensQ.data ?? []) as ItemGastos[])
    : null;
  const compras = secoes?.total ?? 0;
  const doChat = gastosMesQ.data?.formato === "secoes" ? (itensQ.data ?? []).filter((i) => i.origem === "chat" || i.origem === "print" || i.origem === "notificacao") : [];
  const chatCartaoMateus = doChat.reduce((t, i) =>
    t + (i.secao === "compras" ? Math.round(Number(i.valor) / 2) : i.secao === "cartao_mateus" ? Number(i.valor) : 0), 0);
  const creditoCartao = -(secoes?.secoes.find((s) => s.chave === "cartaoNathalia")?.subtotal ?? 0) - chatCartaoMateus;
  const extras = (extrasQ.data ?? [])
    .filter((l) => !LINHA_GASTOS.test(l.rotulo.trim()))
    .reduce((t, l) => t + Number(l.valor ?? 0), 0);
  return { total: casa + compras + extras, casa, compras, extras, creditoCartao, mesPlanilha };
}

// Valor que vale para o mês: o da planilha ou, sem bloco, o digitado no resumo_mes (sem crédito do cartão).
export async function despesasDoMes(supabase: SupabaseClient, mes: string): Promise<{ valor: number; credito: number } | null> {
  const calculado = await despesasDaPlanilha(supabase, mes);
  if (calculado) return { valor: calculado.total, credito: calculado.creditoCartao };
  const { data } = await supabase.from("resumo_mes").select("despesas_casa").eq("mes", mes).maybeSingle();
  return data?.despesas_casa == null ? null : { valor: Number(data.despesas_casa), credito: 0 };
}

// Grava no histórico o valor do mês atual e do seguinte, quando mudou desde o último registro.
// Chamado depois de cada sincronização e de cada upload da planilha. Devolve os meses gravados.
// dataCompra: compra de notificação (salva ou excluída): no mês corrente a mudança vale na semana da compra.
export async function registrarDespesas(supabase: SupabaseClient, hoje: string, dataCompra?: string | null): Promise<string[]> {
  const mesAtual = hoje.slice(0, 7);
  const fechamentos = await lerFechamentos(supabase);
  // O do calendário (onde caem as contas das compras do cartão dele), o em aberto e o seguinte.
  const aberto = mesAberto(fechamentos);
  // Cada mês é independente dos outros: todos ao mesmo tempo. allSettled espera todos terminarem antes de acusar erro.
  const meses = [...new Set([mesAtual, aberto, somarMeses(aberto, 1)])];
  const resultados = await Promise.allSettled(meses.map(async (mes) => {
    const data = dataDoDesconto(dataCompra, hoje, inicioDoCiclo(mes, fechamentos));
    const [atual, ultimoQ] = await Promise.all([
      despesasDoMes(supabase, mes),
      supabase.from("despesas_historico").select("valor, credito_cartao")
        .eq("mes", mes).order("id", { ascending: false }).limit(1).maybeSingle(),
      registrarMateus(supabase, mes, hoje),
    ]);
    if (atual === null) return null;
    const { data: ultimo, error } = ultimoQ;
    if (error) throw new Error(`Histórico de despesas: ${error.message}`);
    if (ultimo && Number(ultimo.valor) === atual.valor && Number(ultimo.credito_cartao) === atual.credito) return null;
    const ins = await supabase.from("despesas_historico").insert({ mes, data, valor: atual.valor, credito_cartao: atual.credito });
    if (ins.error) throw new Error(`Histórico de despesas: ${ins.error.message}`);
    return mes;
  }));
  return resultados.flatMap((r) => {
    if (r.status === "rejected") throw r.reason;
    return r.value ? [r.value] : [];
  });
}
