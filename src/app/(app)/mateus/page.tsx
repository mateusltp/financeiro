import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesLongo, somarMeses } from "@/lib/datas";
import { despesasDaPlanilha, despesasDoMes } from "@/lib/nathalia/despesas";
import type { ItemMateus } from "@/lib/mateus/plano";
import { EditorMateus, type DadosMateus } from "./editor";

export const metadata: Metadata = { title: "Mateus" };

export default function MateusPage({ searchParams }: PageProps<"/mateus">) {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Só você</div>
        <h1>Mateus</h1>
        <p className="muted">Receitas, despesas e flash do mês, com as compras do C6 saindo da semana. Mexeu num valor, as semanas se ajustam.</p>
      </header>
      <Suspense fallback={<p className="muted">Carregando...</p>}>
        <Guia searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Modelo do primeiro mês (os nomes da planilha Continhas), sem valores.
const MODELO: ItemMateus[] = [
  ...["Nubank", "C6", "XP", "Pé de meia", "Pais", "Seguro itau", "Aluguel", "Peladas"].map((descricao) => ({ secao: "despesa" as const, descricao, valor: 0 })),
  { secao: "outra", descricao: "Complemento", valor: 0 },
  { secao: "receita", descricao: "GFT", valor: 0 },
  { secao: "receita", descricao: "SYS", valor: 0 },
];

async function Guia({ searchParams }: { searchParams: PageProps<"/mateus">["searchParams"] }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (membro?.papel !== "mateus") redirect("/nathalia");

  const mesesQ = await supabase.from("mateus_mes").select("mes").order("mes");
  if (mesesQ.error) return <p className="notice" data-error="true" role="alert">Não foi possível carregar: {mesesQ.error.message}</p>;
  const salvos = (mesesQ.data ?? []).map((m) => m.mes as string);
  const hoje = hojeSP();
  const atual = hoje.slice(0, 7);
  const meses = [...new Set([...salvos, atual, somarMeses(atual, 1)])].sort().reverse();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = meses.includes(pedido) ? pedido : atual;

  // Mês novo começa com o último mês salvo antes dele (mesmos itens e valores); sem nenhum, com o modelo.
  const existe = salvos.includes(mes);
  const base = existe ? mes : [...salvos].reverse().find((m) => m < mes) ?? null;
  const [mesQ, itensQ, nath, detalhe, histQ, comprasQ, fechadaQ] = await Promise.all([
    supabase.from("mateus_mes").select("flash").eq("mes", base ?? "").maybeSingle(),
    supabase.from("mateus_item").select("secao, descricao, valor").eq("mes", base ?? "").order("secao").order("ordem"),
    despesasDoMes(supabase, mes),
    despesasDaPlanilha(supabase, mes),
    supabase.from("mateus_historico").select("data, disponivel").eq("mes", mes).order("data").order("criado_em"),
    supabase.from("mateus_compra").select("id, data, descricao, valor, desconto").eq("mes", mes).order("data").order("criado_em"),
    supabase.from("fatura_fechada").select("mes").eq("mes", atual).maybeSingle(),
  ]);
  const erro = mesQ.error ?? itensQ.error ?? histQ.error ?? comprasQ.error ?? fechadaQ.error;
  if (erro) return <p className="notice" data-error="true" role="alert">{erro.message}</p>;
  const itens: ItemMateus[] = base
    ? (itensQ.data ?? []).map((i) => ({ secao: i.secao as ItemMateus["secao"], descricao: i.descricao, valor: Number(i.valor) }))
    : MODELO;

  const dados: DadosMateus = {
    mes, existe, copiadoDe: existe || !base ? null : base,
    flash: Number(mesQ.data?.flash ?? 0),
    itens,
    // "Contas de casa (Nath)": o que a Nathalia paga neste mês (guia Nathalia), sem o crédito das compras no cartão.
    nath: nath?.valor ?? null,
    nathDetalhe: detalhe ? { casa: detalhe.casa, compras: detalhe.compras, extras: detalhe.extras } : null,
    hoje,
    historico: (histQ.data ?? []).map((h) => ({ data: String(h.data), valor: Number(h.disponivel) })),
    compras: (comprasQ.data ?? []).map((c) => ({ id: c.id as string, data: String(c.data), descricao: c.descricao as string,
      valor: Number(c.valor), desconto: c.desconto as "semana" | "dividir" })),
    faturaFechou: Boolean(fechadaQ.data),
  };
  const opcoes = meses.map((m) => ({ valor: m, nome: mesLongo(m) + (salvos.includes(m) ? "" : " (novo)") }));
  return <EditorMateus key={`${mes}|${existe}`} dados={dados} meses={opcoes} />;
}
