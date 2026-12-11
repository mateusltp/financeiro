import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, somarMeses } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";
import { SeletorMesCasa } from "./seletor-mes";
import { Barras } from "../barras";

type Visao = "consolidado" | "casal" | "casa";
const VISOES: { chave: Visao; nome: string }[] = [
  { chave: "consolidado", nome: "Consolidado" },
  { chave: "casal", nome: "Gastos do casal" },
  { chave: "casa", nome: "Despesas da casa" },
];

export const mesLongo = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const mesCurto = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" });

export async function PainelCasa({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const visao: Visao = VISOES.some((v) => v.chave === params.visao) ? (params.visao as Visao) : "consolidado";
  const [casaQ, gastosQ] = await Promise.all([
    supabase.from("casa_mes").select("mes").order("mes", { ascending: false }),
    supabase.from("gastos_casal_mes").select("mes").order("mes", { ascending: false }),
  ]);
  const erroMeses = casaQ.error ?? gastosQ.error;
  if (erroMeses) return <Erro texto={erroMeses.message} />;
  const mesesCasa = (casaQ.data ?? []).map((m) => m.mes as string);
  // Os gastos do casal vêm das abas Gastos AAAA, que podem ir além dos meses da aba Casa.
  const meses = visao === "casal" ? (gastosQ.data ?? []).map((m) => m.mes as string) : mesesCasa;
  if (!meses.length) return <p className="notice">Nenhum mês da planilha no banco ainda.</p>;

  // Abre no mês seguinte ao vigente: as compras de agora caem nas contas do mês que vem.
  const atual = hojeSP().slice(0, 7);
  const seguinte = somarMeses(atual, 1);
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = meses.includes(pedido) ? pedido
    : meses.includes(seguinte) ? seguinte
    : meses.includes(atual) ? atual : meses[0];

  const link = (v: Visao) => `/casa?mes=${mes}&visao=${v}`;
  return (
    <>
      <SeletorMesCasa mes={mes} meses={meses.map((m) => ({ valor: m, nome: mesCurto(m) }))} visao={visao} />
      <div className="subtabs" role="group" aria-label="Visões da casa">
        {VISOES.map((v) => (
          <Link key={v.chave} href={link(v.chave)} className={v.chave === visao ? "active" : undefined}
            aria-current={v.chave === visao ? "page" : undefined}>
            {v.nome}
          </Link>
        ))}
      </div>
      {visao === "consolidado" && <Consolidado mes={mes} />}
      {visao === "casal" && <GastosCasal mes={mes} />}
      {visao === "casa" && <DespesasCasa mes={mes} meses={mesesCasa} />}
    </>
  );
}

// ===== Consolidado: o que a Nathalia paga no mês =====
// A linha Cartão de um mês é a fatura do mês anterior (a de dezembro se paga em janeiro).
// Ela acompanha a fatura atual do app (resumo_mes), que a Nathalia mantém em dia; o total muda junto.
async function Consolidado({ mes }: { mes: string }) {
  const supabase = await createClient();
  const mesFatura = somarMeses(mes, -1);
  const [casaQ, linhasQ, faturaQ] = await Promise.all([
    supabase.from("casa_mes").select("parte_mateus, parte_nathalia").eq("mes", mes).maybeSingle(),
    supabase.from("casa_consolidado").select("posicao, chave, rotulo, valor").eq("mes", mes).order("posicao"),
    supabase.from("resumo_mes").select("fatura_atual").eq("mes", mesFatura).maybeSingle(),
  ]);
  const erro = casaQ.error ?? linhasQ.error ?? faturaQ.error;
  if (erro) return <Erro texto={erro.message} />;
  const fatura = faturaQ.data?.fatura_atual ?? null;
  const cartao = (linhasQ.data ?? []).find((l) => l.chave === "cartao");
  const ajuste = cartao && fatura !== null ? fatura - cartao.valor : 0;
  const linhas = (linhasQ.data ?? []).map((l) => (l === cartao && fatura !== null ? { ...l, valor: fatura } : l));
  const pix = linhas.find((l) => l.chave === "pix");
  const itens = linhas.filter((l) => l.chave !== "pix");
  const soma = itens.reduce((t, l) => t + l.valor, 0);
  const total = pix ? pix.valor + ajuste : soma;

  return (
    <div className="panel">
      <h2>Consolidado de {mesLongo(mes)}</h2>
      <div className="cards three">
        <Card rotulo="Casa: Mateus" valor={reais(casaQ.data?.parte_mateus)} nota="Parte dele na casa" />
        <Card rotulo="Casa: Nathalia" valor={reais(casaQ.data?.parte_nathalia)} nota="Parte dela na casa" />
        <Card destaque rotulo="Nathalia paga no total" valor={linhas.length ? reais(total) : "--"} nota="Casa + cartão + gastos" />
      </div>
      {!linhas.length ? (
        <p className="muted">Este mês não tem o consolidado (colunas L e M) na aba Casa da planilha.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Item</th><th className="amount">Valor</th></tr></thead>
              <tbody>
                {itens.map((l) => {
                  let rotulo = l.rotulo;
                  if (l.chave === "casa") rotulo = "Casa (parte da Nathalia)";
                  if (l.chave === "cartao" && fatura !== null) rotulo = `Cartão (fatura atual de ${mesLongo(mesFatura).split(" ")[0]})`;
                  if (l.chave === "extra" && /^gastos\s*20\d{2}$/i.test(l.rotulo)) rotulo += " (gastos do casal)";
                  return <tr key={l.posicao}><td>{rotulo}</td><td className="amount">{l.valor ? reais(l.valor) : "-"}</td></tr>;
                })}
                <tr className="total"><td>Total que a Nathalia paga</td><td className="amount">{reais(total)}</td></tr>
              </tbody>
            </table>
          </div>
          {!pix && <p className="notice">Linha Pix não encontrada; total calculado pela soma das linhas.</p>}
          {pix && Math.abs(pix.valor + ajuste - soma) > 2 && <p className="notice">O total Pix da planilha difere da soma das linhas.</p>}
        </>
      )}
    </div>
  );
}

// ===== Gastos do casal =====
async function GastosCasal({ mes }: { mes: string }) {
  const supabase = await createClient();
  const [mesQ, itensQ] = await Promise.all([
    supabase.from("gastos_casal_mes").select("aba, formato, total_planilha").eq("mes", mes).maybeSingle(),
    supabase.from("gastos_casal_item").select("secao, ordem, descricao, valor").eq("mes", mes),
  ]);
  const erro = mesQ.error ?? itensQ.error;
  if (erro) return <Erro texto={erro.message} />;
  if (!mesQ.data) return <div className="panel"><p className="muted">Aba de gastos de {mes.slice(0, 4)} não encontrada na planilha.</p></div>;

  const { secoes, total } = secoesGastosCasal(mesQ.data.formato as "secoes" | "antigo", (itensQ.data ?? []) as ItemGastos[]);
  const difere = mesQ.data.total_planilha !== null && Math.abs(total - mesQ.data.total_planilha) > 2;
  return (
    <>
      <div className="cards">
        <Card destaque rotulo="Total gastos do casal" valor={reais(total)} nota="Compras ÷ 2 + cartão do Mateus − metade do cartão da Nathalia" />
      </div>
      {difere && <p className="notice">A soma dos subtotais difere do total da planilha ({reais(mesQ.data.total_planilha)}).</p>}
      <p className="muted">Origem: aba {mesQ.data.aba} da planilha, {mesLongo(mes)}. Clique numa modalidade para ver os lançamentos.</p>
      {secoes.map((s, i) => (
        <details className="panel secao" key={s.chave}>
          <summary>
            <span className="secao-titulo">{s.titulo}</span>
            <strong className={s.subtotal < 0 ? "negative" : undefined}>{reais(s.subtotal)}</strong>
          </summary>
          {s.nota && <span className="muted">{s.nota}</span>}
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Item</th><th className="amount">Valor lançado</th><th className="amount">{i === 2 ? "Descontado" : "Nathalia paga"}</th></tr>
              </thead>
              <tbody>
                {s.itens.length ? s.itens.map((it, k) => (
                  <tr key={k}><td>{it.nome}</td><td className="amount">{reais(it.valor)}</td><Valor c={it.parte} /></tr>
                )) : <tr><td>Sem lançamentos neste mês</td><td className="amount">-</td><td className="amount">-</td></tr>}
                <tr className="total"><td>Subtotal</td><td className="amount">{reais(s.bruto)}</td><Valor c={s.subtotal} /></tr>
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </>
  );
}

// ===== Despesas da casa: ranking e detalhamento =====
async function DespesasCasa({ mes, meses }: { mes: string; meses: string[] }) {
  const supabase = await createClient();
  const recentes = meses.filter((m) => m <= mes).slice(0, 6);
  const anterior = somarMeses(mes, -1);
  const [despQ, mercadoQ] = await Promise.all([
    supabase.from("casa_despesa").select("mes, ordem, descricao, valor").in("mes", [...new Set([...recentes, anterior])]),
    supabase.from("casa_mercado").select("ordem, data, valor, local").eq("mes", mes).order("ordem"),
  ]);
  const erro = despQ.error ?? mercadoQ.error;
  if (erro) return <Erro texto={erro.message} />;
  const todas = despQ.data ?? [];
  const doMes = todas.filter((d) => d.mes === mes).sort((a, b) => b.valor - a.valor);
  const total = doMes.reduce((t, d) => t + d.valor, 0);
  const totalAnterior = todas.filter((d) => d.mes === anterior).reduce((t, d) => t + d.valor, 0);
  const variacao = totalAnterior ? ((total - totalAnterior) / Math.abs(totalAnterior)) * 100 : null;
  const evolucao = [...recentes].reverse().map((m) => ({
    rotulo: mesCurto(m), valor: todas.filter((d) => d.mes === m).reduce((t, d) => t + d.valor, 0),
  }));
  const mercado = mercadoQ.data ?? [];

  return (
    <>
      <div className="cards">
        <Card destaque rotulo="Total da casa no mês" valor={reais(total)} nota="Soma das despesas da coluna B" />
        <Card rotulo="Despesas informadas" valor={String(doMes.length)} nota="Itens com valor" />
        <Card rotulo="Maior despesa" valor={doMes.length ? reais(doMes[0].valor) : "--"} nota={doMes[0]?.descricao ?? "Sem despesas"} />
        <Card rotulo="Variação no mês" valor={variacao === null ? "--" : variacao.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"} nota="Comparação com o mês anterior" />
      </div>
      <div className="columns">
        <section className="panel"><h2>Distribuição dos gastos</h2><Barras itens={doMes.map((d) => ({ rotulo: d.descricao, valor: d.valor }))} /></section>
        <section className="panel"><h2>Evolução da casa</h2><Barras itens={evolucao} /></section>
      </div>
{/*       <section className="panel">
        <h2>Detalhamento de {mesLongo(mes)}</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Despesa</th><th className="amount">Valor</th></tr></thead>
            <tbody>
              {doMes.map((d) => <tr key={d.ordem}><td>{d.descricao}</td><td className="amount">{reais(d.valor)}</td></tr>)}
              {!doMes.length && <tr><td colSpan={2} className="muted">Nenhuma despesa preenchida neste mês.</td></tr>}
            </tbody>
          </table>
        </div>
      </section> */}
{/*       {mercado.length > 0 && (
        <section className="panel">
          <h2>Compras de mercado</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Data</th><th>Onde</th><th className="amount">Valor</th></tr></thead>
              <tbody>
                {mercado.map((m) => (
                  <tr key={m.ordem}><td>{m.data ? m.data.split("-").reverse().join("/") : "-"}</td><td>{m.local ?? "-"}</td><td className="amount">{reais(m.valor)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )} */}
    </>
  );
}

// ===== Componentes =====
function Card({ rotulo, valor, nota, destaque }: { rotulo: string; valor: string; nota?: string; destaque?: boolean }) {
  return (
    <div className={destaque ? "card featured" : "card"}>
      <span>{rotulo}</span>
      <strong>{valor}</strong>
      {nota && <small>{nota}</small>}
    </div>
  );
}

function Valor({ c }: { c: number }) {
  return <td className={c < 0 ? "amount negative" : "amount"}>{reais(c)}</td>;
}

function Erro({ texto }: { texto: string }) {
  return <p className="notice" data-error="true" role="alert">Não foi possível carregar os dados: {texto}</p>;
}
