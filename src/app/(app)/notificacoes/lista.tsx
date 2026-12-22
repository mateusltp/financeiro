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

// "Hoje", "Ontem" ou o dia da semana. Meio-dia UTC evita trocar o dia pelo fuso.
function rotuloDia(data: string, hoje: string) {
  const emDias = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86_400_000;
  const atras = emDias(hoje) - emDias(data);
  if (atras === 0) return "Hoje";
  if (atras === 1) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "UTC" }).format(new Date(`${data}T12:00:00Z`));
}

// Compras que chegaram pelas notificações do banco (Atalhos do iPhone) e esperam decisão: quem paga e em quantas vezes.
// O valor é o total da compra; no cartão da Nathalia a 1ª parcela soma na fatura aberta (fatura.nome).
export function Notificacoes({ pendentes, hoje, fatura }: { pendentes: Pendente[]; hoje: string; fatura: { nome: string; fechou: boolean; fechada: string } }) {
  const router = useRouter();
  const [lista, setLista] = useState(pendentes);
  const [destinos, setDestinos] = useState<Record<string, Destino>>({});
  const [parcelas, setParcelas] = useState<Record<string, number>>({});
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  const destino = (id: string) => destinos[id] ?? "dividido";
  const vezes = (id: string) => parcelas[id] ?? 1;
  const total = lista.reduce((soma, p) => soma + p.valor, 0);
  // A lista já vem da mais recente para a mais antiga: cada data vira um grupo.
  const dias = [...new Set(lista.map((p) => p.data))].map((data) => ({ data, compras: lista.filter((p) => p.data === data) }));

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
    <section className="notificacoes" aria-label="Compras das notificações">
      {lista.length === 0 && !msg && (
        <div className="nf-vazio">
          <span aria-hidden="true">✓</span>
          <strong>Tudo em dia</strong>
          <p className="muted">Nenhuma compra esperando. As notificações do banco aparecem aqui.</p>
        </div>
      )}
      {lista.length > 0 && (
        <>
          <div className="nf-resumo">
            <small>{lista.length === 1 ? "1 compra esperando" : `${lista.length} compras esperando`}</small>
            <strong>{reais(total)}</strong>
            <span>Fatura da Nathalia: <b>{fatura.nome}</b>{fatura.fechou ? ` (${fatura.fechada} fechou)` : " (aberta)"}</span>
          </div>
          {dias.map((dia) => (
            <div key={dia.data}>
              <h2 className="nf-dia">{rotuloDia(dia.data, hoje)} · {dataBR(dia.data).slice(0, 5)}</h2>
              <ul className="nf-lista">
                {dia.compras.map((p) => {
                  const d = destino(p.id), n = vezes(p.id);
                  const opcoes: Destino[] = p.cartao === "nathalia" ? ["dividido", "nathalia"] : ["dividido", "nathalia", "mateus"];
                  return (
                    <li key={p.id} className={`nf-card nf-${p.cartao}`}>
                      <div className="nf-topo">
                        <span className="nf-avatar" aria-hidden="true">{p.descricao.charAt(0).toUpperCase()}</span>
                        <div className="nf-nome" title={p.texto}>
                          <strong>{p.descricao}</strong>
                          <small>Cartão {p.cartao === "nathalia" ? "Nathalia" : "Mateus"}</small>
                        </div>
                        <div className="nf-valor">
                          <b>{reais(p.valor)}</b>
                          {d !== "mateus" && n > 1 && <small>{n}x de {reais(Math.round(p.valor / n))}</small>}
                        </div>
                        <button type="button" className="nf-tirar" aria-label={`Tirar ${p.descricao} da lista`} title="Tirar da lista"
                          onClick={() => descartar(p.id)} disabled={ocupado}>✕</button>
                      </div>
                      <div className="nf-acoes">
                        <div className="nf-quem" role="radiogroup" aria-label={`Quem paga ${p.descricao}`}>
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
            </div>
          ))}
          <div className="nf-barra">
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
