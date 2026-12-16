"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import { dataBR } from "@/lib/datas";
import { descartarNotificacao, gravarNotificacoes, type Decisao } from "./notificacao-acoes";

export type Pendente = {
  id: string; cartao: "mateus" | "nathalia"; data: string; descricao: string; valor: number; parcelas: number; texto: string;
};

// Compras que chegaram pelas notificações do banco (Atalhos do iPhone) e esperam decisão: quem paga (dividir por 2, só Nathalia ou só Mateus).
export function Notificacoes({ pendentes }: { pendentes: Pendente[] }) {
  const router = useRouter();
  const [lista, setLista] = useState(pendentes);
  const [destinos, setDestinos] = useState<Record<string, Decisao["destino"]>>({});
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  if (!lista.length && !msg) return null;

  const destino = (id: string) => destinos[id] ?? "dividido";

  async function gravar() {
    setOcupado(true);
    setMsg(null);
    const r = await gravarNotificacoes(lista.map((p) => ({ id: p.id, destino: destino(p.id) })));
    setOcupado(false);
    if (!r.ok) return setMsg({ texto: r.mensagem, erro: true });
    setLista([]);
    setMsg({ texto: `${r.lancados} lançada(s) nas contas, ${r.ignorados + r.descartados} sem lançamento` +
      (r.repetidos ? `, ${r.repetidos} já estavam lançadas.` : ".") });
    router.refresh();
  }

  async function descartar(id: string) {
    const r = await descartarNotificacao(id);
    if (!r.ok) return setMsg({ texto: r.mensagem, erro: true });
    setLista((l) => l.filter((p) => p.id !== id));
  }

  return (
    <section className="panel notificacoes" aria-label="Compras das notificações">
      <h2>Compras das notificações {lista.length > 0 && <span className="pill">{lista.length}</span>}</h2>
      {lista.length > 0 && (
        <>
          <p className="muted">Chegaram pelo iPhone. Quem paga cada uma? No cartão da Nathalia a compra soma na fatura dela. <b>Só Mateus</b> (cartão do Mateus) não lança nada; o ✕ tira da lista sem gravar.</p>
          <ul className="notif-lista">
            {lista.map((p) => (
              <li key={p.id}>
                <div className="notif-linha">
                  <div>
                    <strong>{p.descricao}</strong>
                    <small>
                      {dataBR(p.data)} · cartão {p.cartao === "nathalia" ? "da Nathalia" : "do Mateus"}
                      {p.parcelas > 1 && ` · ${p.parcelas}x`}
                    </small>
                  </div>
                  <b>{reais(p.valor)}</b>
                  <button type="button" className="tirar" aria-label={`Tirar ${p.descricao} da lista`} title="Tirar da lista"
                    onClick={() => descartar(p.id)} disabled={ocupado}>✕</button>
                </div>
                <div className="segmento" role="radiogroup" aria-label={`Quem paga ${p.descricao}`}>
                  {(p.cartao === "nathalia" ? (["dividido", "nathalia"] as const) : (["dividido", "nathalia", "mateus"] as const)).map((d) => (
                    <button key={d} type="button" role="radio" aria-checked={destino(p.id) === d}
                      className={destino(p.id) === d ? "ativo" : undefined}
                      onClick={() => setDestinos((x) => ({ ...x, [p.id]: d }))}>
                      {d === "dividido" ? "Dividir por 2" : d === "nathalia" ? "Só Nathalia" : "Só Mateus"}
                    </button>
                  ))}
                </div>
                <details><summary>Notificação</summary><small>{p.texto}</small></details>
              </li>
            ))}
          </ul>
          <div className="fields">
            <button type="button" className="primary" onClick={gravar} disabled={ocupado}>
              {ocupado ? "Gravando..." : `Gravar ${lista.length} compra(s)`}
            </button>
          </div>
        </>
      )}
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </section>
  );
}
