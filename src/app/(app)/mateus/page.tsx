import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesLongo, somarMeses } from "@/lib/datas";
import { comAluguel, type ItemMateus } from "@/lib/mateus/plano";
import { aluguelDaCasa } from "@/lib/mateus/aluguel";
import { complementoNathalia } from "@/lib/mateus/complemento-nathalia";
import { lerFechamentos } from "@/lib/fatura-aberta";
import { cicloDoMes, mesAberto } from "@/lib/semanas";
import { EditorMateus, type DadosMateus } from "./editor";

export const metadata: Metadata = { title: "Mateus" };

export default function MateusPage({ searchParams }: PageProps<"/mateus">) {
  return (
    <>
      <header className="page-header enxuto">
        <div className="eyebrow">Só você</div>
        <h1>Mateus</h1>
        <p className="muted">Receitas, despesas e flash do mês, lançados à mão. Mexeu num valor, as semanas se ajustam.</p>
      </header>
      <Suspense fallback={<p className="muted">Carregando...</p>}>
        <Guia searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Despesas padrão: aparecem sempre, nesta ordem, no começo da lista (sem valor, se o mês ainda não tem).
const DESPESAS_PADRAO = ["C6", "Nubank", "XP"];

// Modelo do primeiro mês, sem valores.
const MODELO: ItemMateus[] = [
  ...[...DESPESAS_PADRAO, "Pé de meia", "Pais", "Seguro itau", "Aluguel", "Peladas"].map((descricao) => ({ secao: "despesa" as const, descricao, valor: 0 })),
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
  const fechamentos = await lerFechamentos(supabase);
  const atual = mesAberto(fechamentos);
  const meses = [...new Set([...salvos, hoje.slice(0, 7), atual, somarMeses(atual, 1)])].sort().reverse();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = meses.includes(pedido) ? pedido : atual;

  // Mês novo começa com o último mês salvo antes dele (mesmos itens e valores); sem nenhum, com o modelo.
  const existe = salvos.includes(mes);
  const base = existe ? mes : [...salvos].reverse().find((m) => m < mes) ?? null;
  const [mesQ, itensQ, histQ, complNath, aluguel] = await Promise.all([
    supabase.from("mateus_mes").select("flash").eq("mes", base ?? "").maybeSingle(),
    supabase.from("mateus_item").select("secao, descricao, valor").eq("mes", base ?? "").order("secao").order("ordem"),
    supabase.from("mateus_historico").select("data, disponivel, flash, receitas").eq("mes", mes).order("data").order("criado_em"),
    complementoNathalia(supabase, mes).catch(() => null),
    aluguelDaCasa(supabase, mes).catch(() => null),
  ]);
  const erro = mesQ.error ?? itensQ.error ?? histQ.error;
  if (erro) return <p className="notice" data-error="true" role="alert">{erro.message}</p>;
  const doMes: ItemMateus[] = base
    ? (itensQ.data ?? []).map((i) => ({ secao: i.secao as ItemMateus["secao"], descricao: i.descricao, valor: Number(i.valor) }))
    : MODELO;
  // As despesas padrão vêm primeiro (com o valor que o mês já tem, ou zero); as outras seguem na ordem em que estavam.
  const chave = (d: string) => d.trim().toLowerCase();
  const padrao = DESPESAS_PADRAO.map((descricao) => ({
    secao: "despesa" as const, descricao,
    valor: doMes.find((i) => i.secao === "despesa" && chave(i.descricao) === chave(descricao))?.valor ?? 0,
  }));
  const itens: ItemMateus[] = [
    ...padrao,
    ...doMes.filter((i) => i.secao === "despesa" && !DESPESAS_PADRAO.some((d) => chave(d) === chave(i.descricao))),
    ...doMes.filter((i) => i.secao !== "despesa"),
  ];

  const dados: DadosMateus = {
    mes, existe, copiadoDe: existe || !base ? null : base,
    flash: Number(mesQ.data?.flash ?? 0),
    itens: comAluguel(itens, aluguel),
    hoje,
    ciclo: cicloDoMes(mes, hoje, fechamentos),
    complNath: complNath ?? 0,
    aluguel,
    historico: (histQ.data ?? []).map((h) => ({ data: String(h.data), valor: Number(h.disponivel), flash: h.flash == null ? null : Number(h.flash), receitas: h.receitas == null ? null : Number(h.receitas) })),
  };
  const opcoes = meses.map((m) => ({ valor: m, nome: mesLongo(m) + (salvos.includes(m) ? "" : " (novo)") }));
  return <EditorMateus key={`${mes}|${existe}`} dados={dados} meses={opcoes} />;
}
