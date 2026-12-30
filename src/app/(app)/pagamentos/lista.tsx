"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { dataBR } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";
import { quitada, tudoPago, type Conta, type Origem } from "@/lib/mateus/pagamentos";
import { marcarPagamento } from "./acoes";

const GRUPOS: { origem: Origem; titulo: string }[] = [
  { origem: "mateus", titulo: "Minhas despesas" },
  { origem: "casa", titulo: "Despesas da casa" },
];

type Marca = { origem: Origem; chave: string; pago: Conta["pago"] };

export function ListaPagamentos({ mes, meses, contas, salvo, hoje }: { mes: string; meses: { valor: string; nome: string; pago: boolean }[]; contas: Conta[]; salvo: boolean; hoje: string }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [, iniciar] = useTransition();
  // O check aparece na hora; se o banco recusar, a lista volta ao que está gravado.
  const [lista, marcar] = useOptimistic(contas, (atual, m: Marca) =>
    atual.map((c) => (c.origem === m.origem && c.chave === m.chave ? { ...c, pago: m.pago } : c)));

  function alternar(c: Conta, pagar: boolean) {
    setErro(null);
    iniciar(async () => {
      marcar({ origem: c.origem, chave: c.chave, pago: pagar ? { valor: c.valor, data: hoje } : null });
      try {
        const r = await marcarPagamento(mes, c.origem, c.chave, pagar ? c.valor : null);
        if (!r.ok) setErro(r.mensagem);
      } catch {
        setErro("Não consegui gravar. Confira a internet e tente de novo.");
      }
      router.refresh();
    });
  }

  const soma = (l: Conta[]) => l.reduce((t, c) => t + c.valor, 0);
  // Pago é o valor marcado: se a conta aumentou depois, a diferença continua faltando.
  const pago = lista.reduce((t, c) => t + (c.pago?.valor ?? 0), 0);
  const total = soma(lista);
  const abertas = lista.filter((c) => !quitada(c));
  const pagas = lista.filter(quitada);

  const linha = (c: Conta) => (
    <li key={`${c.origem}|${c.chave}`} className={quitada(c) ? "pago" : undefined}>
      <label>
        <input type="checkbox" checked={c.pago !== null} onChange={(e) => alternar(c, e.target.checked)} />
        <span className="pag-nome">
          {c.nome}
          {c.detalhe && <small>{c.detalhe}</small>}
          {c.pago && quitada(c) && <small>{c.origem === "casa" ? "casa · " : ""}pago em {dataBR(c.pago.data)}</small>}
          {c.pago && !quitada(c) && (
            <small className="negative">o valor mudou: você marcou {reais(c.pago.valor)}. Desmarque e marque de novo depois de acertar.</small>
          )}
        </span>
        <span className="pag-valor">{reais(c.valor)}</span>
      </label>
    </li>
  );

  return (
    <div className="pagamentos">
      <div className="actions">
        <label>
          <span>Gastos de</span>
          <select value={mes} onChange={(e) => router.push(`/pagamentos?mes=${e.target.value}`)}>
            {meses.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.nome}{(m.valor === mes ? salvo && tudoPago(lista) : m.pago) ? " (pago)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="card featured pag-resumo">
        <span>Falta pagar</span>
        <strong>{reais(total - pago)}</strong>
        <progress value={Math.max(0, Math.min(pago, total))} max={total || 1} aria-label="Quanto já foi pago" />
        <small>pago {reais(pago)} de {reais(total)}</small>
      </div>

      {erro && <p className="notice" data-error="true" role="alert">{erro}</p>}

      {GRUPOS.map((g) => {
        const itens = abertas.filter((c) => c.origem === g.origem);
        if (!itens.length) return null;
        return (
          <section className="panel" key={g.origem}>
            <div className="pag-titulo"><h2>{g.titulo}</h2><b>{reais(soma(itens))}</b></div>
            <ul className="pag-lista">{itens.map(linha)}</ul>
          </section>
        );
      })}

      {pagas.length > 0 && (
        <details className="panel pag-pagas">
          <summary><h2>Pagas ({pagas.length})</h2></summary>
          <ul className="pag-lista">{pagas.map(linha)}</ul>
        </details>
      )}
    </div>
  );
}
