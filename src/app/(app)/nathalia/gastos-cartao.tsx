"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import { excluirGastoCartao, excluirGastoCasal } from "./acoes";

export type Gasto = {
  id: string;
  data: string; // dia em que foi salvo (decide a semana do desconto)
  data_compra?: string | null; // data da compra, só para mostrar (notificações)
  lancamento_casal?: string | null; // preenchido = a compra foi dividida (também está nos gastos do casal)
  descricao: string;
  total: number;
  parcelas: number;
  parcela: number;
  desconto: "semana" | "dividir";
};

// Lançado pelo chat no cartão do Mateus, ou pelo print (1ª parcela, nas contas do mês seguinte). Não entra na fatura dela.
export type GastoCasal = {
  lancamento: string; data: string; descricao: string; valor: number;
  secao: "compras" | "cartao_mateus" | "cartao_nathalia"; origem: "chat" | "print" | "notificacao";
};

type Msg = { texto: string; erro?: boolean };
type Resultado = { ok: true; reaberta?: number } | { ok: false; mensagem: string };
// Exclusão esperando o prazo do Desfazer.
type Pendente = { chave: string; texto: string; executar: () => Promise<Resultado>; timer: ReturnType<typeof setTimeout> };
const PRAZO_DESFAZER = 6000;

// Gastos lançados no mês (hoje pelo chat da guia +), com Excluir: os do cartão dela e os dela no cartão do Mateus.
// O formulário "Adicionar gasto no cartão" saiu em 2026-12-14: lançar é pelo chat.
// Excluir some com a linha na hora e mostra "Desfazer" por alguns segundos; só depois apaga no banco
// (ou antes, se outra exclusão começar ou a tela for trocada).
export function GastosCartao({ gastos, doCasal = [] }: { gastos: Gasto[]; doCasal?: GastoCasal[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg | null>(null);
  const [escondidos, setEscondidos] = useState<string[]>([]);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const pendenteRef = useRef<Pendente | null>(null);

  async function confirmar(p: Pendente) {
    clearTimeout(p.timer);
    if (pendenteRef.current === p) { pendenteRef.current = null; setPendente(null); }
    const r = await p.executar().catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    if (!r.ok) {
      setEscondidos((l) => l.filter((c) => c !== p.chave));
      setMsg({ texto: `Não excluí: ${r.mensagem}`, erro: true });
      return;
    }
    if (r.reaberta) setMsg({ texto: "Voltou para a guia Notificações, para salvar de novo na fatura certa." });
    router.refresh();
  }

  function excluir(chave: string, texto: string, executar: () => Promise<Resultado>) {
    if (pendenteRef.current) void confirmar(pendenteRef.current);
    const p: Pendente = { chave, texto, executar, timer: setTimeout(() => void confirmar(p), PRAZO_DESFAZER) };
    pendenteRef.current = p;
    setPendente(p);
    setEscondidos((l) => [...l, chave]);
    setMsg(null);
  }

  function desfazer() {
    const p = pendenteRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendenteRef.current = null;
    setPendente(null);
    setEscondidos((l) => l.filter((c) => c !== p.chave));
  }

  // Saindo da tela no meio do prazo: apaga já.
  useEffect(() => () => { if (pendenteRef.current) void confirmar(pendenteRef.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const visiveis = gastos.filter((g) => !escondidos.includes(g.id));
  const casalVisiveis = doCasal.filter((g) => !escondidos.includes(g.lancamento));
  if (!visiveis.length && !casalVisiveis.length && !msg && !pendente) return null;
  // Uma lista só, da data mais recente para a mais antiga (no mesmo dia, o lançado por último primeiro).
  const linhas = [
    ...visiveis.map((g) => ({
      data: g.data_compra ?? g.data, el: (
        <LinhaGasto key={g.id} gasto={g}
          onExcluir={() => excluir(g.id, `"${g.descricao}" excluído: saiu da fatura atual.`, () => excluirGastoCartao(g.id))} />
      ),
    })),
    ...casalVisiveis.map((g) => ({
      data: g.data, el: (
        <LinhaCasal key={g.lancamento} gasto={g}
          onExcluir={() => excluir(g.lancamento, g.origem === "print"
            ? `"${g.descricao}" excluído das contas. Volta como nova no próximo print.`
            : `"${g.descricao}" excluído: saiu das contas e voltou para a semana.`, () => excluirGastoCasal(g.lancamento))} />
      ),
    })),
  ].map((l, i) => ({ ...l, i })).sort((a, b) => b.data.localeCompare(a.data) || b.i - a.i);
  return (
    <div className="panel">
      <h2>Gastos no cartão do mês</h2>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
      {pendente && (
        <div className="desfazer" role="status">
          <span>{pendente.texto}</span>
          <button type="button" onClick={desfazer}>Desfazer</button>
        </div>
      )}
      {(visiveis.length > 0 || casalVisiveis.length > 0) && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Desconto</th><th className="amount">Valor</th><th></th></tr>
            </thead>
            <tbody>
              {linhas.map((l) => l.el)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Uma linha dos gastos do casal. Cartão do Mateus: o valor é a parte dela (metade, ou tudo se for só dela), que sai
// da semana em que entrou. Cartão dela (print): a metade do Mateus volta na semana; a compra cheia vem pela fatura.
function LinhaCasal({ gasto, onExcluir }: { gasto: GastoCasal; onExcluir: () => void }) {
  const parcela = /\((\d+)\/(\d+)\)$/.exec(gasto.descricao);
  const dividido = gasto.secao !== "cartao_mateus";
  const dela = gasto.secao === "cartao_nathalia";
  const parte = dividido ? Math.round(gasto.valor / 2) : gasto.valor;

  return (
    <tr>
      <td>{gasto.data.split("-").reverse().join("/")}</td>
      <td>
        {gasto.descricao}{" "}
        <span className="selo">cartão {dela ? "da Nathalia" : "do Mateus"}{dividido ? " · dividido" : ""}</span>
      </td>
      <td>{parcela ? `${parcela[1]}/${parcela[2]}` : "À vista"}</td>
      <td>{dela ? "Metade volta" : "Na semana"}</td>
      <td className="amount">
        {dela ? "+ " : ""}{reais(parte)}
        {dividido && <small className="muted"> (metade de {reais(gasto.valor)})</small>}
      </td>
      <td>
        <button type="button" onClick={onExcluir}>Excluir</button>
      </td>
    </tr>
  );
}

function LinhaGasto({ gasto, onExcluir }: { gasto: Gasto; onExcluir: () => void }) {
  return (
    <tr>
      <td>{(gasto.data_compra ?? gasto.data).split("-").reverse().join("/")}</td>
      <td>
        {gasto.descricao}
        {" "}<span className="selo">cartão da Nathalia{gasto.lancamento_casal ? " · dividido" : ""}</span>
      </td>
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
        <button type="button" onClick={onExcluir}>Excluir</button>
      </td>
    </tr>
  );
}
