import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesLongo, somarMeses } from "@/lib/datas";
import { carregarPagamentos, type MesDePagamento } from "@/lib/mateus/contas-do-mes";
import { mesAPagar } from "@/lib/mateus/pagamentos";
import { ListaPagamentos } from "./lista";

export const metadata: Metadata = { title: "Pagamentos" };

export default function PagamentosPage({ searchParams }: PageProps<"/pagamentos">) {
  return (
    <>
      <header className="page-header enxuto">
        <div className="eyebrow">Só você</div>
        <h1>Pagamentos</h1>
        <p className="muted">Gastos do mês, suas despesas e as da casa, pagos na virada para o mês seguinte.</p>
      </header>
      <Suspense fallback={<p className="muted">Carregando...</p>}>
        <Guia searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Guia({ searchParams }: { searchParams: PageProps<"/pagamentos">["searchParams"] }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (membro?.papel !== "mateus") redirect("/nathalia");

  const mesesQ = await supabase.from("mateus_mes").select("mes").order("mes");
  if (mesesQ.error) return <p className="notice" data-error="true" role="alert">Não foi possível carregar: {mesesQ.error.message}</p>;
  const salvos = (mesesQ.data ?? []).map((m) => m.mes as string);
  const atual = mesAPagar(hojeSP());
  const meses = [...new Set([...salvos, atual])].sort().reverse();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = meses.includes(pedido) ? pedido : atual;

  let dados: MesDePagamento[];
  try {
    dados = await carregarPagamentos(supabase, meses);
  } catch (e) {
    return <p className="notice" data-error="true" role="alert">Não foi possível carregar: {e instanceof Error ? e.message : String(e)}</p>;
  }
  const { contas, temCasa } = dados.find((d) => d.mes === mes)!;
  const opcoes = dados.map((d) => ({ valor: d.mes, nome: mesLongo(d.mes), pago: d.pago }));
  return (
    <>
      {!salvos.includes(mes) && (
        <p className="notice">
          {mesLongo(mes)} ainda não foi salvo na <Link href={`/mateus?mes=${mes}`}>guia Mateus</Link>: salve lá para suas despesas aparecerem aqui.
        </p>
      )}
      {!temCasa && (
        <p className="notice">
          Sem despesas da casa para este mês. Elas vêm das <Link href={`/contas?mes=${somarMeses(mes, 1)}`}>contas de {mesLongo(somarMeses(mes, 1))}</Link>.
        </p>
      )}
      <ListaPagamentos key={mes} mes={mes} meses={opcoes} contas={contas} salvo={salvos.includes(mes)} hoje={hojeSP()} />
    </>
  );
}
