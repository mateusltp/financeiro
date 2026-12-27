import { createClient } from "@/lib/supabase/server";
import { reais } from "@/lib/dinheiro";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";
import { mesLongo, somarMeses } from "@/lib/datas";
import { Card, Erro } from "../ui";


// Gastos do casal das contas de um mês (o mês M da Nathalia usa as contas de M+1: o que ela paga no Pix).
// Veio da guia Casa em 2026-12-15.
export async function GastosCasal({ mes, mesNathalia }: { mes: string; mesNathalia: string }) {
  const supabase = await createClient();
  const [mesQ, itensQ, todosQ] = await Promise.all([
    supabase.from("gastos_casal_mes").select("formato").eq("mes", mes).maybeSingle(),
    supabase.from("gastos_casal_item").select("secao, ordem, descricao, valor, data").eq("mes", mes),
    supabase.from("gastos_casal_item").select("mes, descricao, valor"),
  ]);
  const erro = mesQ.error ?? itensQ.error ?? todosQ.error;
  if (erro) return <Erro texto={erro.message} />;
  if (!mesQ.data) return <div className="panel"><p className="muted">Sem gastos do casal nas contas de {mesLongo(mes)}.</p></div>;

  const { secoes, total } = secoesGastosCasal(mesQ.data.formato as "secoes" | "antigo", (itensQ.data ?? []) as ItemGastos[]);
  const serie = parcelaPelaSerie(mes, todosQ.data ?? []);
  return (
    <>
      <div className="cards">
        <Card destaque rotulo="Total gastos do casal" valor={reais(total)} nota="Compras ÷ 2 + cartão do Mateus − metade do cartão da Nathalia" />
      </div>
      <p className="muted">Compras de {mesLongo(mesNathalia)}, que entram nas contas de {mesLongo(mes)}. Toque numa modalidade para ver os lançamentos.</p>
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
                <tr><th>Data</th><th>Item</th><th>Parcela</th><th className="amount">Valor lançado</th><th className="amount">{i === 2 ? "Descontado" : "Nathalia paga"}</th></tr>
              </thead>
              <tbody>
                {s.itens.length ? porData(s.itens).map((it, k) => (
                  <LinhaItem key={k} nome={it.nome} valor={it.valor} parte={it.parte} data={it.data} serie={serie} />
                )) : <tr><td /><td>Sem lançamentos neste mês</td><td /><td className="amount">-</td><td className="amount">-</td></tr>}
                <tr className="total"><td /><td>Subtotal</td><td /><td className="amount">{reais(s.bruto)}</td><Valor c={s.subtotal} /></tr>
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </>
  );
}

// Ordem da data da compra, a mais recente por último; no mesmo dia, na ordem em que foi lançada. Sem data, no começo.
function porData<T extends { data: string | null }>(itens: T[]): T[] {
  return itens.map((it, i) => ({ it, i }))
    .sort((a, b) => (a.it.data ?? "").localeCompare(b.it.data ?? "") || a.i - b.i)
    .map((x) => x.it);
}

// Parcela no fim da descrição: "Tênis (2/3)" (chat e print) ou "Iphone 3/10". Vira a barrinha, como na lista do cartão.
const PARCELA = /\s*\(?(\d{1,2})\/(\d{1,2})\)?\s*$/;
type Serie = (descricao: string, valor: number) => { i: number; n: number } | null;

// Sem "(2/3)" no nome (ex.: compras que vieram da planilha), a parcela sai da sequência de meses:
// mesma descrição, valor parecido (até R$ 1 de diferença) em meses seguidos. "Firstclass" em jan, fev e mar
// vira 1/3, 2/3 e 3/3. Uma assinatura que se repete todo mês também ganharia a barrinha.
const normal = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
function parcelaPelaSerie(mes: string, todos: { mes: string; descricao: string; valor: number }[]): Serie {
  return (descricao, valor) => {
    const d = normal(descricao);
    const meses = new Set(todos.filter((t) => normal(t.descricao) === d && Math.abs(t.valor - valor) <= 100).map((t) => t.mes));
    let inicio = mes, fim = mes;
    while (meses.has(somarMeses(inicio, -1))) inicio = somarMeses(inicio, -1);
    while (meses.has(somarMeses(fim, 1))) fim = somarMeses(fim, 1);
    let i = 1, n = 1;
    for (let m = inicio; m < mes; m = somarMeses(m, 1)) i++;
    for (let m = inicio; m < fim; m = somarMeses(m, 1)) n++;
    return n >= 2 ? { i, n } : null;
  };
}

function LinhaItem({ nome, valor, parte, data, serie }: { nome: string; valor: number; parte: number; data: string | null; serie: Serie }) {
  const m = PARCELA.exec(nome);
  const pelaSerie = m ? null : serie(nome, valor);
  const i = m ? Number(m[1]) : pelaSerie?.i ?? 0, n = m ? Number(m[2]) : pelaSerie?.n ?? 0;
  const ok = i >= 1 && n >= 2 && i <= n;
  return (
    <tr>
      <td>{data ? `${data.slice(8, 10)}/${data.slice(5, 7)}` : ""}</td>
      <td>{ok && m ? nome.slice(0, m.index) : nome}</td>
      <td>
        {ok ? (
          <div className="progress" aria-label={`Parcela ${i} de ${n}`}>
            <div style={{ width: `${(100 * i) / n}%` }} />
            <span>{i}/{n}</span>
          </div>
        ) : "À vista"}
      </td>
      <td className="amount">{reais(valor)}</td>
      <Valor c={parte} />
    </tr>
  );
}

function Valor({ c }: { c: number }) {
  return <td className={c < 0 ? "amount negative" : "amount"}>{reais(c)}</td>;
}

