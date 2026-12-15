"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import { excluirGastoCartao } from "./acoes";

export type Gasto = {
  id: string;
  data: string;
  descricao: string;
  total: number;
  parcelas: number;
  parcela: number;
  desconto: "semana" | "dividir";
};

// Gastos no cartão lançados no mês (hoje pelo chat da guia +), com Excluir.
// O formulário "Adicionar gasto no cartão" saiu em 2026-12-14: lançar é pelo chat.
export function GastosCartao({ gastos }: { gastos: Gasto[] }) {
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  if (!gastos.length && !msg) return null;
  return (
    <div className="panel">
      <h2>Gastos no cartão do mês</h2>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
      {gastos.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Desconto</th><th className="amount">Nesta fatura</th><th></th></tr>
            </thead>
            <tbody>
              {gastos.map((g) => (
                <LinhaGasto key={g.id} gasto={g} onMsg={setMsg} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LinhaGasto({ gasto, onMsg }: { gasto: Gasto; onMsg: (m: { texto: string; erro?: boolean }) => void }) {
  const router = useRouter();
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function excluir() {
    if (!confirmar) return setConfirmar(true);
    setOcupado(true);
    const r = await excluirGastoCartao(gasto.id).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setOcupado(false);
    if (!r.ok) return onMsg({ texto: r.mensagem, erro: true });
    onMsg({ texto: "Gasto excluído: saiu da fatura atual (e das contas, se veio do chat)." });
    router.refresh();
  }

  return (
    <tr>
      <td>{gasto.data.split("-").reverse().join("/")}</td>
      <td>{gasto.descricao}</td>
      <td>
        {gasto.parcelas > 1 ? (
          <div className="progress" aria-label={`Parcela 1 de ${gasto.parcelas}`}>
            <div style={{ width: `${100 / gasto.parcelas}%` }} />
            <span>1/{gasto.parcelas}</span>
          </div>
        ) : "À vista"}
      </td>
      <td>{gasto.desconto === "dividir" ? "Dividido no mês" : "Na semana"}</td>
      <td className="amount">{reais(gasto.parcela)}</td>
      <td>
        <button type="button" onClick={excluir} disabled={ocupado}>{confirmar ? "Confirmar exclusão" : "Excluir"}</button>
      </td>
    </tr>
  );
}
