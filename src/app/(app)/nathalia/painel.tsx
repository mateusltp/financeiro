import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { MES_RE, dataBR, hojeSP, mesCurto, mesLongo, somarMeses } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";
import { parcelasProximoMes, planoSemanal } from "@/lib/nathalia/plano";
import { despesasDaPlanilha } from "@/lib/nathalia/despesas";
import { SeletorMes } from "./seletor-mes";
import { AtualizarFatura } from "./atualizar-fatura";
import { FecharFatura } from "./fechar-fatura";
import { GastosCartao, type Gasto, type GastoCasal } from "./gastos-cartao";
import { GastosCasal } from "./gastos-casal";
import { Card } from "../ui";


export async function Painel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  await connection(); // a data de hoje só pode ser lida na hora do pedido (cacheComponents)
  const hoje = hojeSP();
  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = MES_RE.test(pedido) ? pedido : hoje.slice(0, 7);
  if (params.visao === "casal") {
    return (
      <>
        <SeletorMes mes={mes} visao="casal" />
        <GastosCasal mes={somarMeses(mes, 1)} mesNathalia={mes} />
      </>
    );
  }

  const supabase = await createClient();
  const mesContas = somarMeses(mes, 1);
  const [resumoQ, historicoQ, gastosQ, faturaQ, itensQ, despesas, histDespesasQ, casalQ, printQ, pendentesQ, fechadaQ] = await Promise.all([
    supabase.from("resumo_mes").select("salario, guardado, fatura_atual, despesas_casa").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_atual_historico").select("data, valor_novo, gasto, origem").eq("mes", mes).order("id"),
    supabase.from("gasto_cartao").select("id, data, descricao, total, parcelas, parcela, desconto").eq("mes", mes).order("criado_em"),
    supabase.from("fatura").select("mes").eq("mes", mes).maybeSingle(),
    supabase.from("fatura_item").select("tipo, titular, parcela, valor").eq("mes", mes),
    despesasDaPlanilha(supabase, mes),
    supabase.from("despesas_historico").select("data, valor, credito_cartao").eq("mes", mes).order("id"),
    // Lançados pelo chat ou pelo print nas contas do mês seguinte (a 1ª parcela está lá).
    supabase.from("gastos_casal_item").select("lancamento, data, descricao, valor, secao, origem")
      .eq("mes", mesContas).in("origem", ["chat", "print"]).order("data"),
    supabase.from("print_compra").select("lancamento").eq("mes", mesContas).not("lancamento", "is", null),
    // Compras do cartão da Nathalia que chegaram pelas notificações e ainda não foram gravadas (aviso no Atualizar).
    supabase.from("notificacao_compra").select("id", { count: "exact", head: true }).eq("situacao", "pendente").eq("cartao", "nathalia"),
    supabase.from("fatura_fechada").select("mes").eq("mes", mes).maybeSingle(),
  ]);
  const erro = [resumoQ, historicoQ, gastosQ, faturaQ, itensQ, histDespesasQ, casalQ, printQ].find((q) => q.error)?.error;
  if (erro) {
    return (
      <>
        <SeletorMes mes={mes} />
        <p className="notice" data-error="true" role="alert">Não foi possível carregar os dados: {erro.message}</p>
      </>
    );
  }

  const fechada = Boolean(fechadaQ.data); // sem erro de propósito: antes da migration a tela continua abrindo
  const digitado = resumoQ.data ?? { salario: null, guardado: null, fatura_atual: null, despesas_casa: null };
  // Despesas de casa + compras conjuntas vêm das contas da casa (bloco do mês seguinte), quando existir.
  const resumo = { ...digitado, despesas_casa: despesas?.total ?? digitado.despesas_casa };
  const notaDespesas = despesas
    ? `Casa ${reais(despesas.casa)} + compras ${reais(despesas.compras)}` +
      (despesas.extras ? ` + extras ${reais(despesas.extras)}` : "") +
      ` (contas de ${mesCurto(despesas.mesPlanilha)})`
    : "Valor do resumo do mês (este mês ainda não tem contas da casa)";
  const gastos = (gastosQ.data ?? []) as Gasto[];
  // Na lista do mês: do chat, os lançados neste mês no cartão do Mateus (os do cartão dela já estão em gastos);
  // do print, os que começaram nestas contas.
  const doPrint = new Set((printQ.data ?? []).map((p) => p.lancamento as string));
  const doCasal = ((casalQ.data ?? []) as GastoCasal[]).filter((g) => g.origem === "print"
    ? doPrint.has(g.lancamento)
    : g.secao !== "cartao_nathalia" && g.data.slice(0, 7) === mes);
  const plano = planoSemanal(mes, hoje, resumo, historicoQ.data ?? [], gastos, histDespesasQ.data ?? [],
    despesas?.creditoCartao ?? 0);
  const semanaAtual = plano.ok ? plano.semanas.find((s) => s.atual) : undefined;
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

      {(() => {
        const fatura = (
          <Card rotulo="Fatura atual" valor={reais(resumo.fatura_atual)}
            nota={fechada ? `Fechou. Compras novas vão para ${mesLongo(somarMeses(mes, 1))}.` : undefined}
            acao={mes === hoje.slice(0, 7) ? (
              <span className="card-acoes">
                <FecharFatura mes={mes} fechada={fechada} nomeMes={mesLongo(mes)} nomeProximo={mesLongo(somarMeses(mes, 1))} />
                <AtualizarFatura mes={mes} pendentes={pendentesQ.count ?? 0} />
              </span>
            ) : undefined} />
        );
        const casa = <Card rotulo="Casa + compras conjuntas" valor={reais(resumo.despesas_casa)} nota={notaDespesas} />;
        const proximas = <Card rotulo="Parcelas do próximo mês" valor={reais(parcelas)} nota={notaParcelas} />;
        if (!plano.ok) {
          return (
            <>
              <div className="cards three" aria-label="Resumo financeiro">{fatura}{casa}{proximas}</div>
              <p className="notice">{plano.aviso}</p>
            </>
          );
        }
        return (
          <>
            {semanaAtual && <SemanaHero semana={semanaAtual} />}
            <div className="resumo-topo">
              <div className="cards quadrado compacto" aria-label="Resumo do mês">
                <Card rotulo="Orçamento do mês" valor={reais(plano.orcamento)} />
                {casa}
                {fatura}
                {proximas}
              </div>
              <Calculadora composicao={plano.composicao} orcamento={plano.orcamento} semanas={plano.semanas.length} />
            </div>
          </>
        );
      })()}

      {plano.ok && (
        // Com a semana atual no topo, a tabela fica recolhida; em outro mês, aberta.
        <details className="panel semanas" open={!semanaAtual}>
          <summary><h2>{semanaAtual ? "Ver todas as semanas do mês" : "Quanto posso gastar?"}</h2></summary>
          <div className="table-wrap">
            <table aria-label="Planejamento semanal">
              <thead>
                <tr>
                  <th>Segunda a domingo</th>
                  <th className="amount">Cota da semana</th>
                  <th className="amount">Sobra anterior</th>
                  <th className="amount">Gastos e ajustes</th>
                  <th className="amount">Disponível</th>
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
                    <Efeito c={-s.ajuste} />
                    <Valor c={s.saldo} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="calc-rodape">
            <em>Gastos e ajustes</em>: com sinal de menos, saiu da semana (gastos no cartão, aumento da fatura ou das
            despesas da casa); com sinal de mais, voltou para a semana (metade de compra dividida, fatura que baixou).
          </p>
        </details>
      )}

      <GastosCartao gastos={gastos} doCasal={doCasal} />
    </>
  );
}

type Semana = { inicio: string; fim: string; cota: number; saldoAnterior: number; ajuste: number; saldo: number };

// O número que a Nathalia procura primeiro: quanto ainda pode gastar nesta semana, e de onde ele vem.
function SemanaHero({ semana }: { semana: Semana }) {
  const estourou = semana.saldo < 0;
  const efeito = -semana.ajuste;
  // Barra: quanto do que havia no começo da semana (cota + sobra) já saiu.
  const inicio = semana.cota + semana.saldoAnterior;
  const usado = Math.max(0, semana.ajuste);
  const fracao = inicio > 0 ? Math.min(1, usado / inicio) : 1;
  return (
    <section className={estourou ? "semana-hero alerta" : "semana-hero"} aria-label="Semana atual">
      <span>{estourou ? "Semana estourada" : "Disponível na semana atual"}</span>
      <strong>{reais(semana.saldo)}</strong>
      <small>
        {dataBR(semana.inicio)} a {dataBR(semana.fim)}
        {estourou && ` · passou ${reais(-semana.saldo)} do limite e sai das próximas semanas`}
      </small>
      {inicio > 0 && (
        <div className="semana-barra">
          <div role="progressbar" aria-label="Quanto da semana já foi usado" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round(fracao * 100)}>
            <i style={{ width: `${fracao * 100}%` }} />
          </div>
          <small>Usou {reais(usado)} de {reais(inicio)}</small>
        </div>
      )}
      <dl>
        <div><dt>Cota da semana</dt><dd>{reais(semana.cota)}</dd></div>
        <div><dt>Sobra anterior</dt><dd>{semana.saldoAnterior < 0 ? "−" : "+"} {reais(Math.abs(semana.saldoAnterior))}</dd></div>
        <div><dt>Gastos e ajustes</dt><dd>{efeito < 0 ? "−" : "+"} {reais(Math.abs(efeito))}</dd></div>
      </dl>
    </section>
  );
}


// A conta do orçamento do mês, linha a linha, como numa calculadora.
function Calculadora({ composicao, orcamento, semanas }: {
  composicao: { faturaInicial: number; casa: number; casaAtual: number }; orcamento: number; semanas: number;
}) {
  const diferenca = composicao.casaAtual - composicao.casa;
  return (
    <section className="panel calculadora" aria-label="Como o orçamento do mês é calculado">
      <h2>Como chegamos no orçamento</h2>
      <div className="calc-visor">
        <div className="calc-linha"><span><i /> Salário</span><b>*****</b></div>
        <div className="calc-linha"><span><i>−</i> Guardado</span><b>****</b></div>
        <div className="calc-linha"><span><i>−</i> Fatura inicial<small>valor no começo do mês</small></span><b>{reais(composicao.faturaInicial)}</b></div>
        <div className="calc-linha"><span><i>−</i> Casa + compras<small>valor no começo do mês</small></span><b>{reais(composicao.casa)}</b></div>
        <div className="calc-linha total"><span><i>=</i> Orçamento do mês</span><b>{reais(orcamento)}</b></div>
        <div className="calc-linha divide"><span><i>÷</i> {semanas} semanas</span><b>≈ {reais(Math.floor(orcamento / semanas))}</b></div>
      </div>
      {diferenca !== 0 && (
        <div className="calc-nota">
          <strong>Mudou durante o mês</strong>
          Casa + compras {diferenca > 0 ? "subiu" : "caiu"} para {reais(composicao.casaAtual)} ({diferenca > 0 ? "+" : "−"}
          {reais(Math.abs(diferenca))}). O orçamento não muda: a diferença entra em <em>Gastos e ajustes</em>, repartida da
          semana da mudança em diante. A metade das compras divididas no cartão dela volta inteira na semana em que entrou,
          e o que ela lança no chat no cartão do Mateus sai inteiro da semana do lançamento.
        </div>
      )}
      <p className="calc-rodape">Gastos da semana e mudanças na fatura também entram em <em>Gastos e ajustes</em>.</p>
    </section>
  );
}

// Efeito na semana: negativo = saiu (vermelho), positivo = voltou (verde), com o sinal escrito.
function Efeito({ c }: { c: number }) {
  if (c === 0) return <td className="amount">{reais(0)}</td>;
  return <td className={c < 0 ? "amount negative" : "amount positive"}>{c < 0 ? "−" : "+"} {reais(Math.abs(c))}</td>;
}

function Valor({ c }: { c: number }) {
  return <td className={c < 0 ? "amount negative" : "amount"}>{reais(c)}</td>;
}
