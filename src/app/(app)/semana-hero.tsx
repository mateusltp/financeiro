import { reais } from "@/lib/dinheiro";
import { dataBR } from "@/lib/datas";

// Barra verde da semana atual (guias Nathalia e Mateus).
export type SemanaDoHero = { inicio: string; fim: string; cota: number; saldoAnterior: number; ajuste: number; saldo: number };

// O número que a Nathalia procura primeiro: quanto ainda pode gastar nesta semana, e de onde ele vem.
export function SemanaHero({ semana }: { semana: SemanaDoHero }) {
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
