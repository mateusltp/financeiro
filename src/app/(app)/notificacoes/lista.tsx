"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import { dataBR } from "@/lib/datas";
import { descartarNotificacao, gravarNotificacoes, type Decisao } from "./acoes";

export type Pendente = {
  id: string; cartao: "mateus" | "nathalia"; data: string; descricao: string; valor: number; texto: string;
};

type Destino = Decisao["destino"];
const ROTULOS: Record<Destino, { curto: string; longo: string }> = {
  dividido: { curto: "Dividir ÷2", longo: "Dividir por 2" },
  nathalia: { curto: "Só Nathalia", longo: "Só Nathalia" },
  mateus: { curto: "Só Mateus", longo: "Só Mateus (não faz nada)" },
};

// Compras que chegaram pelas notificações do banco (Atalhos do iPhone) e esperam decisão: quem paga e em quantas vezes.
// O valor é o total da compra; no cartão da Nathalia a 1ª parcela soma na fatura aberta (fatura.nome).
export function Notificacoes({ pendentes, fatura }: { pendentes: Pendente[]; fatura: { nome: string; fechou: boolean; fechada: string } }) {
  const router = useRouter();
  const [lista, setLista] = useState(pendentes);
  const [destinos, setDestinos] = useState<Record<string, Destino>>({});
  const [parcelas, setParcelas] = useState<Record<string, number>>({});
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  const destino = (id: string) => destinos[id] ?? "dividido";
  const vezes = (id: string) => parcelas[id] ?? 1;

  async function gravar() {
    setOcupado(true);
    setMsg(null);
    const r = await gravarNotificacoes(lista.map((p) => ({ id: p.id, destino: destino(p.id), parcelas: vezes(p.id) })));
    setOcupado(false);
    if (!r.ok) return setMsg({ texto: r.mensagem, erro: true });
    setLista([]);
    setMsg({ texto: `${r.lancados} lançada(s)` + (r.descartados ? `, ${r.descartados} descartada(s).` : ".") });
    router.refresh();
  }

  async function descartar(id: string) {
    const r = await descartarNotificacao(id);
    if (!r.ok) return setMsg({ texto: r.mensagem, erro: true });
    setLista((l) => l.filter((p) => p.id !== id));
  }

  return (
    <section className="panel notificacoes" aria-label="Compras das notificações">
      <h2>Compras esperando {lista.length > 0 && <span className="pill">{lista.length}</span>}</h2>
      {lista.length === 0 && !msg && <p className="muted">Nenhuma compra esperando. As notificações do banco aparecem aqui.</p>}
      {lista.length > 0 && (
        <>
          <p className="muted notif-fatura">
            Fatura da Nathalia: <b>{fatura.nome}</b>{fatura.fechou ? ` (${fatura.fechada} fechou)` : " (aberta)"}
          </p>
          <ul className="notif-lista">
            {lista.map((p) => {
              const d = destino(p.id), n = vezes(p.id);
              const opcoes: Destino[] = p.cartao === "nathalia" ? ["dividido", "nathalia"] : ["dividido", "nathalia", "mateus"];
              return (
                <li key={p.id}>
                  <div className="notif-topo">
                    <strong>{p.descricao}</strong>
                    <b>{reais(p.valor)}</b>
                    <button type="button" className="tirar" aria-label={`Tirar ${p.descricao} da lista`} title="Tirar da lista"
                      onClick={() => descartar(p.id)} disabled={ocupado}>✕</button>
                  </div>
                  <small className="notif-meta" title={p.texto}>
                    {dataBR(p.data)} · <span className={`tag tag-${p.cartao}`}>{p.cartao === "nathalia" ? "Nathalia" : "Mateus"}</span>
                    {d !== "mateus" && n > 1 && ` · ${n}x de ${reais(Math.round(p.valor / n))}`}
                  </small>
                  <div className="notif-acoes">
                    <div className="segmento" role="radiogroup" aria-label={`Quem paga ${p.descricao}`}>
                      {opcoes.map((o) => (
                        <button key={o} type="button" role="radio" aria-checked={d === o} title={ROTULOS[o].longo}
                          className={d === o ? "ativo" : undefined}
                          onClick={() => setDestinos((x) => ({ ...x, [p.id]: o }))}>
                          {ROTULOS[o].curto}
                        </button>
                      ))}
                    </div>
                    {d !== "mateus" && (
                      <select aria-label={`Parcelas de ${p.descricao}`} value={n} disabled={ocupado}
                        onChange={(e) => setParcelas((x) => ({ ...x, [p.id]: Number(e.target.value) }))}>
                        {Array.from({ length: 12 }, (_, i) => i + 1).map((v) => (
                          <option key={v} value={v}>{v === 1 ? "À vista" : `${v}x`}</option>
                        ))}
                      </select>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <button type="button" className="primary notif-gravar" onClick={gravar} disabled={ocupado}>
            {ocupado ? "Gravando..." : `Gravar ${lista.length} compra(s)`}
          </button>
        </>
      )}
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </section>
  );
}
