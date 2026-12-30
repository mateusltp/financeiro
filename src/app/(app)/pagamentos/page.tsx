import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesLongo, somarMeses } from "@/lib/datas";
import { calcularAluguel } from "@/lib/mateus/aluguel";
import { montarContas, tudoPago } from "@/lib/mateus/pagamentos";
import { lerFechamentos } from "@/lib/fatura-aberta";
import { mesAberto } from "@/lib/semanas";
import { ListaPagamentos } from "./lista";

export const metadata: Metadata = { title: "Pagamentos" };

export default function PagamentosPage({ searchParams }: PageProps<"/pagamentos">) {
  return (
    <>
      <header className="page-header enxuto">
        <div className="eyebrow">Só você</div>
        <h1>Pagamentos</h1>
        <p className="muted">Suas despesas do mês e as da casa. Marque o que já foi pago.</p>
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
  const atual = mesAberto(await lerFechamentos(supabase));
  const meses = [...new Set([...salvos, atual])].sort().reverse();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = meses.includes(pedido) ? pedido : atual;

  // Lê todos os meses de uma vez, para marcar no seletor os que já estão pagos.
  // As despesas da casa do mês M ficam nas contas de M+1 (a mesma regra do Aluguel da guia Mateus).
  const [itensQ, casaQ, parteQ, pagosQ, faturaQ] = await Promise.all([
    supabase.from("mateus_item").select("mes, descricao, valor").eq("secao", "despesa").in("mes", meses).order("ordem"),
    supabase.from("casa_despesa").select("mes, descricao, valor").in("mes", meses.map((m) => somarMeses(m, 1))).order("ordem"),
    supabase.from("casa_mes").select("mes, parte_mateus").in("mes", meses.map((m) => somarMeses(m, 1))),
    supabase.from("pagamento").select("mes, origem, chave, valor_pago, pago_em").in("mes", meses),
    supabase.from("resumo_mes").select("mes, fatura_atual").in("mes", meses),
  ]);
  const erro = itensQ.error ?? casaQ.error ?? parteQ.error ?? pagosQ.error ?? faturaQ.error;
  if (erro) return <p className="notice" data-error="true" role="alert">Não foi possível carregar: {erro.message}</p>;

  function contasDo(m: string) {
    const casa = (casaQ.data ?? []).filter((d) => d.mes === somarMeses(m, 1));
    const aluguel = calcularAluguel(parteQ.data?.find((c) => c.mes === somarMeses(m, 1))?.parte_mateus, casa);
    // O Aluguel da guia Mateus é automático: vale o calculado, mesmo que o mês tenha sido salvo antes de ele mudar.
    const itens = (itensQ.data ?? []).filter((i) => i.mes === m).map((i) =>
      aluguel != null && i.descricao.trim().toLowerCase() === "aluguel" ? { ...i, valor: aluguel } : i);
    const fatura = Number(faturaQ.data?.find((r) => r.mes === m)?.fatura_atual ?? 0);
    return montarContas(itens, casa, (pagosQ.data ?? []).filter((p) => p.mes === m), fatura);
  }

  const contas = contasDo(mes);
  const opcoes = meses.map((m) => ({ valor: m, nome: mesLongo(m), pago: salvos.includes(m) && tudoPago(contasDo(m)) }));
  const temCasa = (casaQ.data ?? []).some((d) => d.mes === somarMeses(mes, 1));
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
