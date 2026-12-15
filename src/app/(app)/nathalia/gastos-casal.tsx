import { createClient } from "@/lib/supabase/server";
import { reais } from "@/lib/dinheiro";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";

const mesLongo = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

// Gastos do casal das contas de um mês (o mês M da Nathalia usa as contas de M+1: o que ela paga no Pix).
// Veio da guia Casa em 2026-12-15.
export async function GastosCasal({ mes, mesNathalia }: { mes: string; mesNathalia: string }) {
  const supabase = await createClient();
  const [mesQ, itensQ] = await Promise.all([
    supabase.from("gastos_casal_mes").select("aba, formato, total_planilha").eq("mes", mes).maybeSingle(),
    supabase.from("gastos_casal_item").select("secao, ordem, descricao, valor").eq("mes", mes),
  ]);
  const erro = mesQ.error ?? itensQ.error;
  if (erro) return <Erro texto={erro.message} />;
  if (!mesQ.data) return <div className="panel"><p className="muted">Sem gastos do casal nas contas de {mesLongo(mes)}.</p></div>;

  const { secoes, total } = secoesGastosCasal(mesQ.data.formato as "secoes" | "antigo", (itensQ.data ?? []) as ItemGastos[]);
  const difere = mesQ.data.total_planilha !== null && Math.abs(total - mesQ.data.total_planilha) > 2;
  return (
    <>
      <div className="cards">
        <Card destaque rotulo="Total gastos do casal" valor={reais(total)} nota="Compras ÷ 2 + cartão do Mateus − metade do cartão da Nathalia" />
      </div>
      {difere && <p className="notice">A soma dos subtotais difere do total da planilha ({reais(mesQ.data.total_planilha)}).</p>}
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
