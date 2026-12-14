import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesCurto, MES_RE } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";
import { parcelasProximoMes, planoSemanal } from "@/lib/nathalia/plano";
import { despesasDaPlanilha } from "@/lib/nathalia/despesas";
import { SeletorMes } from "./seletor-mes";
import { AtualizarFatura } from "./atualizar-fatura";
import { GastosCartao, type Gasto } from "./gastos-cartao";

const dataBR = (d: string) => d.split("-").reverse().join("/");

export async function Painel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection(); // a data de hoje só pode ser lida na hora do pedido (cacheComponents)
  const hoje = hojeSP();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = MES_RE.test(pedido) ? pedido : hoje.slice(0, 7);

  const supabase = await createClient();
  const [resumoQ, historicoQ, gastosQ, faturaQ, itensQ, despesas, histDespesasQ] = await Promise.all([
    supabase.from("resumo_mes").select("salario, guardado, fatura_atual, despesas_casa").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_atual_historico").select("data, valor_novo, gasto, origem").eq("mes", mes).order("id"),
    supabase.from("gasto_cartao").select("id, data, descricao, total, parcelas, parcela, desconto").eq("mes", mes).order("criado_em"),
    supabase.from("fatura").select("mes").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_item").select("tipo, titular, parcela, valor").eq("mes", mes),
    despesasDaPlanilha(supabase, mes),
    supabase.from("despesas_historico").select("data, valor, credito_cartao").eq("mes", mes).order("id"),
  ]);
  const erro = [resumoQ, historicoQ, gastosQ, faturaQ, itensQ, histDespesasQ].find((q) => q.error)?.error;
  if (erro) {
    return (
      <>
        <SeletorMes mes={mes} />
        <p className="notice" data-error="true" role="alert">Não foi possível carregar os dados: {erro.message}</p>
      </>
    );
  }

  const digitado = resumoQ.data ?? { salario: null, guardado: null, fatura_atual: null, despesas_casa: null };
  // Despesas de casa + compras conjuntas vêm da planilha de contas de casa (bloco do mês seguinte), quando existir.
  const resumo = { ...digitado, despesas_casa: despesas?.total ?? digitado.despesas_casa };
  const notaDespesas = despesas
    ? `Casa ${reais(despesas.casa)} + compras ${reais(despesas.compras)}` +
      (despesas.extras ? ` + extras ${reais(despesas.extras)}` : "") +
      ` (planilha, bloco de ${mesCurto(despesas.mesPlanilha)})`
    : "Valor digitado no Supabase (sem bloco na planilha)";
  const gastos = (gastosQ.data ?? []) as Gasto[];
  const plano = planoSemanal(mes, hoje, resumo, historicoQ.data ?? [], gastos, histDespesasQ.data ?? [],
    despesas?.creditoCartao ?? 0);
  const semanaAtual = plano.ok ? plano.semanas.find((s) => s.atual) : undefined;
  const estourou = semanaAtual ? semanaAtual.saldo < 0 : false;
  // Lembrete: no mês corrente, enquanto a fatura não foi atualizada pelo botão (histórico "manual").
  const faltaAtualizar = mes === hoje.slice(0, 7) && resumo.fatura_atual !== null &&
    !(historicoQ.data ?? []).some((h) => h.origem === "manual");
  const nomeMes = new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });

  const temFatura = Boolean(faturaQ.data);
  const parceladosApp = gastos.filter((g) => g.parcelas > 1);
  const parcelas = temFatura || parceladosApp.length ? parcelasProximoMes(temFatura ? itensQ.data ?? [] : [], gastos) : null;
  const notaParcelas = temFatura ? "" : (parceladosApp.length ? `${parceladosApp.length} lançada(s) no app. ` : "") + "Sem fatura importada neste mês";

  return (
    <>
      <SeletorMes mes={mes} />

      {faltaAtualizar && (
        <p className="notice lembrete" role="status">
          Atualize a fatura de {nomeMes} com o valor do app do banco: toque em <strong>Atualizar</strong> no cartão Fatura atual.
          Até lá, o orçamento usa {reais(resumo.fatura_atual)}.
        </p>
      )}

      {/* Salário e guardado saíram da tela por enquanto; para voltar, descomente e troque "three" por "five".
        <Card rotulo="Salário" valor={reais(resumo.salario)} />
        <Card rotulo="Quanto está sendo guardado" valor={reais(resumo.guardado)} />
      */}
      <div className="cards three" aria-label="Resumo financeiro">
        <Card rotulo="Fatura atual" valor={reais(resumo.fatura_atual)}
          acao={mes === hoje.slice(0, 7) ? <AtualizarFatura mes={mes} /> : undefined} />
        <Card rotulo="Despesas de casa + compras conjuntas" valor={reais(resumo.despesas_casa)} nota={notaDespesas} />
        <Card rotulo="Parcelas do próximo mês" valor={reais(parcelas)} nota={notaParcelas} />
      </div>

      {!plano.ok ? (
        <p className="notice">{plano.aviso}</p>
      ) : (
        <>
          <div className="cards">
            <Card destaque alerta={estourou} rotulo={estourou ? "Semana estourada" : "Disponível na semana atual"}
              valor={semanaAtual ? reais(semanaAtual.saldo) : "--"}
              nota={!semanaAtual ? "Semana atual fora deste mês"
                : (estourou ? `Passou ${reais(-semanaAtual.saldo)} do limite e sai das próximas semanas. ` : "") +
                  `${dataBR(semanaAtual.inicio)} a ${dataBR(semanaAtual.fim)}`} />
            <Card rotulo="Orçamento do mês" valor={reais(plano.orcamento)} nota="Salário − guardado − fatura inicial − casa" />
          </div>

          <section className="panel">
            <h2>Quanto posso gastar?</h2>
            <p className="muted">
              Salário ***** − guardado **** − fatura inicial{" "}
              {reais(plano.composicao.faturaInicial)} − casa {reais(plano.composicao.casa)} = {reais(plano.orcamento)}.
              {plano.composicao.casaAtual !== plano.composicao.casa &&
                ` A casa + compras mudou para ${reais(plano.composicao.casaAtual)} durante o mês; a diferença saiu da semana da mudança e das seguintes, e a metade das compras divididas no cartão dela voltou inteira na semana em que entrou (coluna Ajustes).`}
            </p>
            <div className="table-wrap">
              <table aria-label="Planejamento semanal">
                <thead>
                  <tr>
                    <th>Segunda a domingo</th>
                    <th className="amount">Cota da semana</th>
                    <th className="amount">Saldo anterior</th>
                    <th className="amount">Ajustes</th>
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

function Card({ rotulo, valor, nota, destaque, alerta, acao }: {
  rotulo: string; valor: string; nota?: string; destaque?: boolean; alerta?: boolean; acao?: React.ReactNode;
}) {
  return (
    <div className={["card", destaque && "featured", alerta && "alerta"].filter(Boolean).join(" ")}>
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
