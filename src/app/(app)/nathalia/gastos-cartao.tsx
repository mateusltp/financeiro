"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import { excluirGastoCartao, excluirGastoCasal } from "./acoes";

export type Gasto = {
  id: string;
  data: string;
  descricao: string;
  total: number;
  parcelas: number;
  parcela: number;
  desconto: "semana" | "dividir";
};

// Lançado no chat no cartão do Mateus (1ª parcela, nas contas do mês seguinte). Não entra na fatura dela.
export type GastoMateus = { lancamento: string; data: string; descricao: string; valor: number; secao: "compras" | "cartao_mateus" };

type Msg = { texto: string; erro?: boolean };

// Gastos lançados no mês (hoje pelo chat da guia +), com Excluir: os do cartão dela e os dela no cartão do Mateus.
// O formulário "Adicionar gasto no cartão" saiu em 2026-12-14: lançar é pelo chat.
export function GastosCartao({ gastos, doMateus = [] }: { gastos: Gasto[]; doMateus?: GastoMateus[] }) {
  const [msg, setMsg] = useState<Msg | null>(null);
  if (!gastos.length && !doMateus.length && !msg) return null;
  return (
    <div className="panel">
      <h2>Gastos no cartão do mês</h2>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
      {(gastos.length > 0 || doMateus.length > 0) && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Desconto</th><th className="amount">Valor</th><th></th></tr>
            </thead>
            <tbody>
              {gastos.map((g) => (
                <LinhaGasto key={g.id} gasto={g} onMsg={setMsg} />
              ))}
              {doMateus.map((g) => (
                <LinhaMateus key={g.lancamento} gasto={g} onMsg={setMsg} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Uma linha do cartão do Mateus: o valor é a parte dela (metade, ou tudo se for só dela); sai da semana em que lançou.
function LinhaMateus({ gasto, onMsg }: { gasto: GastoMateus; onMsg: (m: Msg) => void }) {
  const router = useRouter();
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const parcela = /\((\d+)\/(\d+)\)$/.exec(gasto.descricao);
  const dividido = gasto.secao === "compras";
  const parte = dividido ? Math.round(gasto.valor / 2) : gasto.valor;

  async function excluir() {
    if (!confirmar) return setConfirmar(true);
    setOcupado(true);
    const r = await excluirGastoCasal(gasto.lancamento).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setOcupado(false);
    if (!r.ok) return onMsg({ texto: r.mensagem, erro: true });
    onMsg({ texto: "Gasto excluído: saiu das contas e voltou para a semana." });
    router.refresh();
  }

  return (
    <tr>
      <td>{gasto.data.split("-").reverse().join("/")}</td>
      <td>
        {gasto.descricao}{" "}
        <span className="selo">cartão do Mateus · {dividido ? "dividido" : "só seu"}</span>
      </td>
      <td>{parcela ? `${parcela[1]}/${parcela[2]}` : "À vista"}</td>
      <td>Na semana</td>
      <td className="amount">
        {reais(parte)}
        {dividido && <small className="muted"> (metade de {reais(gasto.valor)})</small>}
      </td>
      <td>
        <button type="button" onClick={excluir} disabled={ocupado}>{confirmar ? "Confirmar exclusão" : "Excluir"}</button>
      </td>
    </tr>
  );
}

function LinhaGasto({ gasto, onMsg }: { gasto: Gasto; onMsg: (m: Msg) => void }) {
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
