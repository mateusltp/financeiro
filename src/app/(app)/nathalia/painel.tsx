import { createClient } from "@/lib/supabase/server";
import { hojeSP, MES_RE } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";
import { parcelasProximoMes, planoSemanal } from "@/lib/nathalia/plano";
import { SeletorMes } from "./seletor-mes";
import { AtualizarFatura } from "./atualizar-fatura";
import { GastosCartao, type Gasto } from "./gastos-cartao";

const dataBR = (d: string) => d.split("-").reverse().join("/");

export async function Painel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const hoje = hojeSP();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = MES_RE.test(pedido) ? pedido : hoje.slice(0, 7);

  const supabase = await createClient();
  const [resumoQ, historicoQ, gastosQ, faturaQ, itensQ] = await Promise.all([
    supabase.from("resumo_mes").select("salario, guardado, fatura_atual, despesas_casa").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_atual_historico").select("data, valor_novo, gasto").eq("mes", mes).order("id"),
    supabase.from("gasto_cartao").select("id, data, descricao, total, parcelas, parcela, desconto").eq("mes", mes).order("criado_em"),
    supabase.from("fatura").select("mes").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_item").select("tipo, titular, parcela, valor").eq("mes", mes),
  ]);
  const erro = [resumoQ, historicoQ, gastosQ, faturaQ, itensQ].find((q) => q.error)?.error;
  if (erro) {
    return (
      <>
        <SeletorMes mes={mes} />
        <p className="notice" data-error="true" role="alert">Não foi possível carregar os dados: {erro.message}</p>
      </>
    );
  }

  const resumo = resumoQ.data ?? { salario: null, guardado: null, fatura_atual: null, despesas_casa: null };
  const gastos = (gastosQ.data ?? []) as Gasto[];
  const plano = planoSemanal(mes, hoje, resumo, historicoQ.data ?? [], gastos);
  const semanaAtual = plano.ok ? plano.semanas.find((s) => s.atual) : undefined;

  const temFatura = Boolean(faturaQ.data);
  const parceladosApp = gastos.filter((g) => g.parcelas > 1);
  const parcelas = temFatura || parceladosApp.length ? parcelasProximoMes(temFatura ? itensQ.data ?? [] : [], gastos) : null;
  const notaParcelas = temFatura ? "" : (parceladosApp.length ? `${parceladosApp.length} lançada(s) no app. ` : "") + "Sem fatura importada neste mês";

  return (
    <>
      <SeletorMes mes={mes} />

      {/* Salário e guardado saíram da tela por enquanto; para voltar, descomente e troque "three" por "five".
        <Card rotulo="Salário" valor={reais(resumo.salario)} />
        <Card rotulo="Quanto está sendo guardado" valor={reais(resumo.guardado)} />
      */}
      <div className="cards three" aria-label="Resumo financeiro">
        <Card rotulo="Fatura atual" valor={reais(resumo.fatura_atual)}
          acao={mes === hoje.slice(0, 7) ? <AtualizarFatura mes={mes} /> : undefined} />
        <Card rotulo="Despesas de casa + compras conjuntas" valor={reais(resumo.despesas_casa)} />
        <Card rotulo="Parcelas do próximo mês" valor={reais(parcelas)} nota={notaParcelas} />
      </div>

      {!plano.ok ? (
        <p className="notice">{plano.aviso}</p>
      ) : (
        <>
          <div className="cards">
            <Card destaque rotulo="Disponível na semana atual" valor={semanaAtual ? reais(semanaAtual.saldo) : "--"}
              nota={semanaAtual ? `${dataBR(semanaAtual.inicio)} a ${dataBR(semanaAtual.fim)}` : "Semana atual fora deste mês"} />
            <Card rotulo="Orçamento do mês" valor={reais(plano.orcamento)} nota="Salário − guardado − fatura inicial − casa" />
          </div>

          <section className="panel">
            <h2>Quanto posso gastar?</h2>
            <p className="muted">
              Salário {reais(plano.composicao.salario)} − guardado {reais(plano.composicao.guardado)} − fatura inicial{" "}
              {reais(plano.composicao.faturaInicial)} − casa {reais(plano.composicao.casa)} = {reais(plano.orcamento)}.
            </p>
            <div className="table-wrap">
              <table aria-label="Planejamento semanal">
                <thead>
                  <tr>
                    <th>Segunda a domingo</th>
                    <th className="amount">Cota da semana</th>
                    <th className="amount">Saldo anterior</th>
                    <th className="amount">Ajuste da fatura</th>
                    <th className="amount">Saldo da semana</th>
                  </tr>
                </thead>
                <tbody>
                  {plano.semanas.map((s) => (
                    <tr key={s.inicio} className={s.atual ? "current-week" : undefined}>
                      <td className="week-label">
                        {dataBR(s.inicio)} a {dataBR(s.fim)}
                        {s.atual && <small>Semana atual</small>}
                      </td>
                      <Valor c={s.cota} />
                      <Valor c={s.saldoAnterior} />
                      <Valor c={s.ajuste} />
                      <Valor c={s.saldo} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <GastosCartao mes={mes} gastos={gastos} />
    </>
  );
}

function Card({ rotulo, valor, nota, destaque, acao }: {
  rotulo: string; valor: string; nota?: string; destaque?: boolean; acao?: React.ReactNode;
}) {
  return (
    <div className={destaque ? "card featured" : "card"}>
      <span>{rotulo}</span>
      {acao}
      <strong>{valor}</strong>
      {nota && <small>{nota}</small>}
    </div>
  );
}

function Valor({ c }: { c: number }) {
  return <td className={c < 0 ? "amount negative" : "amount"}>{reais(c)}</td>;
}
