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

// Lançado pelo chat no cartão do Mateus, ou pelo print (1ª parcela, nas contas do mês seguinte). Não entra na fatura dela.
export type GastoCasal = {
  lancamento: string; data: string; descricao: string; valor: number;
  secao: "compras" | "cartao_mateus" | "cartao_nathalia"; origem: "chat" | "print";
};

type Msg = { texto: string; erro?: boolean };

// Gastos lançados no mês (hoje pelo chat da guia +), com Excluir: os do cartão dela e os dela no cartão do Mateus.
// O formulário "Adicionar gasto no cartão" saiu em 2026-12-14: lançar é pelo chat.
export function GastosCartao({ gastos, doCasal = [] }: { gastos: Gasto[]; doCasal?: GastoCasal[] }) {
  const [msg, setMsg] = useState<Msg | null>(null);
  if (!gastos.length && !doCasal.length && !msg) return null;
  return (
    <div className="panel">
      <h2>Gastos no cartão do mês</h2>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
      {(gastos.length > 0 || doCasal.length > 0) && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Desconto</th><th className="amount">Valor</th><th></th></tr>
            </thead>
            <tbody>
              {gastos.map((g) => (
                <LinhaGasto key={g.id} gasto={g} onMsg={setMsg} />
              ))}
              {doCasal.map((g) => (
                <LinhaCasal key={g.lancamento} gasto={g} onMsg={setMsg} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Uma linha dos gastos do casal. Cartão do Mateus: o valor é a parte dela (metade, ou tudo se for só dela), que sai
// da semana em que entrou. Cartão dela (print): a metade do Mateus volta na semana; a compra cheia vem pela fatura.
function LinhaCasal({ gasto, onMsg }: { gasto: GastoCasal; onMsg: (m: Msg) => void }) {
  const router = useRouter();
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const parcela = /\((\d+)\/(\d+)\)$/.exec(gasto.descricao);
  const dividido = gasto.secao !== "cartao_mateus";
  const dela = gasto.secao === "cartao_nathalia";
  const parte = dividido ? Math.round(gasto.valor / 2) : gasto.valor;

  async function excluir() {
    if (!confirmar) return setConfirmar(true);
    setOcupado(true);
    const r = await excluirGastoCasal(gasto.lancamento).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setOcupado(false);
    if (!r.ok) return onMsg({ texto: r.mensagem, erro: true });
    onMsg({ texto: gasto.origem === "print"
      ? "Compra excluída das contas. Ela volta como nova no próximo print."
      : "Gasto excluído: saiu das contas e voltou para a semana." });
    router.refresh();
  }

  return (
    <tr>
      <td>{gasto.data.split("-").reverse().join("/")}</td>
      <td>
        {gasto.descricao}{" "}
        <span className="selo">{gasto.origem} · cartão {dela ? "da Nathalia" : "do Mateus"} · {dividido ? "dividido" : "só seu"}</span>
      </td>
      <td>{parcela ? `${parcela[1]}/${parcela[2]}` : "À vista"}</td>
      <td>{dela ? "Metade volta" : "Na semana"}</td>
      <td className="amount">
        {dela ? "+ " : ""}{reais(parte)}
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
