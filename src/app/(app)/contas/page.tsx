import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesLongo, somarMeses } from "@/lib/datas";
import { carregarPagamentos } from "@/lib/mateus/contas-do-mes";
import { mesAPagar } from "@/lib/mateus/pagamentos";
import { EditorContas, type DadosMes } from "./editor";

export const metadata: Metadata = { title: "Contas" };

export default function ContasPage({ searchParams }: PageProps<"/contas">) {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Mateus e Nathalia</div>
        <h1>Contas da casa</h1>
        <p className="muted">
          Renda, despesas, mercado, extras e gastos do casal de cada mês. A parte de cada um, os gastos do casal
          e o Pix são calculados ao salvar.
        </p>
      </header>
      <Suspense fallback={<p className="muted">Carregando as contas...</p>}>
        <Contas searchParams={searchParams} />
      </Suspense>
    </>
  );
}


async function Contas({ searchParams }: { searchParams: PageProps<"/contas">["searchParams"] }) {
  const params = await searchParams;
  const supabase = await createClient();
  // Escondida da Nathalia no menu e fechada aqui (2026-12-16). O banco ainda deixa os dois editarem (interno.pode_editar_contas).
  const { data: { user } } = await supabase.auth.getUser();
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (!membro) return <p className="notice">Sem acesso às contas da casa.</p>;
  if (membro.papel !== "mateus") redirect("/nathalia");

  const [casaQ, gastosQ] = await Promise.all([
    supabase.from("casa_mes").select("mes").order("mes"),
    supabase.from("gastos_casal_mes").select("mes").order("mes"),
  ]);
  if (casaQ.error || gastosQ.error) return <p className="notice" data-error="true">{(casaQ.error ?? gastosQ.error)!.message}</p>;
  const mesesCasa = (casaQ.data ?? []).map((m) => m.mes as string);
  const atual = hojeSP().slice(0, 7);
  // Meses que existem, mais o seguinte ao último (para criar) e o que a Nathalia paga agora.
  const ultimo = mesesCasa.at(-1) ?? atual;
  const meses = [...new Set([...mesesCasa, ...(gastosQ.data ?? []).map((m) => m.mes as string),
    somarMeses(ultimo, 1), somarMeses(atual, 1)])];
  const pedido = typeof params.mes === "string" ? params.mes : "";
  // Abre nas contas do mês que vem. Com os gastos já pagos (guia Pagamentos), passa para as seguintes:
  // pagos os de dezembro, abre em fevereiro, onde entram os gastos de janeiro.
  // Só os meses com algum check podem estar pagos. As contas do mês B são os gastos de B-1.
  const marcadosQ = await supabase.from("pagamento").select("mes");
  const marcados = [...new Set((marcadosQ.data ?? []).map((p) => p.mes as string))];
  const pagos = new Set(await carregarPagamentos(supabase, marcados)
    .then((l) => l.filter((m) => m.pago).map((m) => m.mes))
    .catch(() => []));
  const aPagar = mesAPagar(hojeSP());
  const pago = pagos.has(aPagar);
  const depoisDoPago = somarMeses(aPagar, 2);
  const padrao = pago && depoisDoPago > somarMeses(atual, 1) ? depoisDoPago : somarMeses(atual, 1);
  if (!meses.includes(padrao)) meses.push(padrao);
  meses.sort().reverse();
  const mes = meses.includes(pedido) ? pedido : padrao;

  const dados = await carregarMes(supabase, mes, mesesCasa);
  if ("erro" in dados) return <p className="notice" data-error="true">{dados.erro}</p>;
  const opcoes = meses.map((m) => ({ valor: m, nome: mesLongo(m) + (mesesCasa.includes(m) ? "" : " (novo)") + (pagos.has(somarMeses(m, -1)) ? " (pago)" : "") }));
  return <EditorContas key={`${mes}|${dados.versao}`} dados={dados} meses={opcoes} />;
}

type Supa = Awaited<ReturnType<typeof createClient>>;

async function carregarMes(supabase: Supa, mes: string, mesesCasa: string[]): Promise<DadosMes | { erro: string }> {
  const existe = mesesCasa.includes(mes);
  // Mês novo: começa com renda, despesas e extras do último mês antes dele (o mercado começa vazio).
  const base = existe ? mes : [...mesesCasa].reverse().find((m) => m < mes) ?? null;
  const mesNathalia = somarMeses(mes, -1);
  const [casaQ, despQ, mercQ, consQ, gMesQ, itensQ, faturaQ, resumoAntesQ] = await Promise.all([
    supabase.from("casa_mes").select("renda_mateus, renda_nathalia, atualizado_em").eq("mes", base ?? "").maybeSingle(),
    supabase.from("casa_despesa").select("descricao, valor").eq("mes", base ?? "").order("ordem"),
    supabase.from("casa_mercado").select("data, valor, local").eq("mes", mes).order("ordem"),
    supabase.from("casa_consolidado").select("chave, rotulo, valor").eq("mes", base ?? "").order("posicao"),
    supabase.from("gastos_casal_mes").select("formato").eq("mes", mes).maybeSingle(),
    supabase.from("gastos_casal_item").select("id, secao, descricao, valor, origem, data").eq("mes", mes).order("secao").order("ordem"),
    supabase.from("resumo_mes").select("salario, guardado, fatura_atual").eq("mes", mesNathalia).maybeSingle(),
    // Sem resumo do mês dela ainda: começa com salário e guardado do último mês preenchido.
    supabase.from("resumo_mes").select("mes, salario, guardado").lt("mes", mesNathalia)
      .not("salario", "is", null).order("mes", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const erro = casaQ.error ?? despQ.error ?? mercQ.error ?? consQ.error ?? gMesQ.error ?? itensQ.error ?? faturaQ.error ?? resumoAntesQ.error;
  if (erro) return { erro: erro.message };
  const mercadoTambem = (d: string) => !existe && d.trim().toLowerCase() === "mercado";
  return {
    mes,
    existe,
    // Muda a cada gravação: o editor recomeça com os dados salvos (ids novos dos gastos, recálculos).
    versao: existe ? String(casaQ.data?.atualizado_em ?? "") + (itensQ.data ?? []).length : "novo",
    copiadoDe: existe ? null : base,
    renda_mateus: casaQ.data?.renda_mateus ?? null,
    renda_nathalia: casaQ.data?.renda_nathalia ?? null,
    despesas: (despQ.data ?? []).map((d) => ({ descricao: d.descricao, valor: mercadoTambem(d.descricao) ? 0 : Number(d.valor) })),
    mercado: existe ? (mercQ.data ?? []).map((m) => ({ data: m.data, valor: Number(m.valor), local: m.local })) : [],
    extras: (consQ.data ?? [])
      .filter((l) => l.chave === "extra" && !/^\s*gastos\s*20\d{2}\s*$/i.test(l.rotulo))
      .map((l) => ({ rotulo: l.rotulo, valor: Number(l.valor) })),
    formato: (gMesQ.data?.formato as "secoes" | "antigo" | undefined) ?? "secoes",
    gastos: (itensQ.data ?? []).map((i) => ({
      id: i.id, secao: i.secao, descricao: i.descricao, valor: Number(i.valor), origem: i.origem, data: i.data,
    })),
    fatura: faturaQ.data?.fatura_atual == null ? null : Number(faturaQ.data.fatura_atual),
    resumo: {
      mes: mesNathalia,
      existe: Boolean(faturaQ.data),
      copiadoDe: faturaQ.data ? null : resumoAntesQ.data?.mes ?? null,
      salario: num(faturaQ.data ? faturaQ.data.salario : resumoAntesQ.data?.salario),
      guardado: num(faturaQ.data ? faturaQ.data.guardado : resumoAntesQ.data?.guardado),
      // A fatura de um mês que já começou só muda pelo Atualizar da guia Nathalia (grava o histórico).
      faturaEditavel: faturaQ.data?.fatura_atual == null || mesNathalia > hojeSP().slice(0, 7),
    },
  };
}

const num = (v: number | string | null | undefined) => (v == null ? null : Number(v));
