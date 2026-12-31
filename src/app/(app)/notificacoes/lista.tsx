"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import { dataBR } from "@/lib/datas";
import { descartarNotificacoes, gravarNotificacoes, type Decisao } from "./acoes";

export type Pendente = {
  id: string; cartao: "mateus" | "nathalia" | "flash"; data: string; descricao: string; valor: number; texto: string;
};

type Destino = Decisao["destino"];
const CARTOES = { mateus: "Cartão Mateus", nathalia: "Cartão Nathalia", flash: "Flash" };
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

// Compras tiradas da lista (✕ ou "Só Mateus") esperando o prazo do Desfazer.
type Saindo = { compras: Pendente[]; texto: string; timer: ReturnType<typeof setTimeout> };
const PRAZO_DESFAZER = 6000;

// Compras que chegaram pelas notificações do banco (Atalhos do iPhone) e esperam decisão: quem paga e em quantas vezes.
// O valor é o total da compra; no cartão da Nathalia a 1ª parcela soma na fatura aberta.
export function Notificacoes({ pendentes, hoje }: { pendentes: Pendente[]; hoje: string }) {
  const router = useRouter();
  const [lista, setLista] = useState(pendentes);
  const [nomes, setNomes] = useState<Record<string, string>>({}); // nome editado na tela
  const [destinos, setDestinos] = useState<Record<string, Destino>>({});
  const [parcelas, setParcelas] = useState<Record<string, number>>({});
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [saindo, setSaindo] = useState<Saindo | null>(null);
  const saindoRef = useRef<Saindo | null>(null);

  const destino = (id: string): Destino | undefined => destinos[id]; // sem escolha: não grava
  const vezes = (id: string) => parcelas[id] ?? 1;
  const total = lista.reduce((soma, p) => soma + p.valor, 0);
  const marcadas = lista.filter((p) => destino(p.id)).length;
  // A lista já vem da mais recente para a mais antiga: cada data vira um grupo.
  const dias = [...new Set(lista.map((p) => p.data))].map((data) => ({ data, compras: lista.filter((p) => p.data === data) }));

  // Devolve compras à lista, mantendo a ordem (mais recente primeiro).
  const devolver = (compras: Pendente[]) =>
    setLista((l) => [...l, ...compras].sort((a, b) => b.data.localeCompare(a.data)));

  // Fim do prazo: só agora tira do banco. Se o app for fechado antes, a compra continua esperando.
  async function confirmar(s: Saindo) {
    clearTimeout(s.timer);
    if (saindoRef.current === s) { saindoRef.current = null; setSaindo(null); }
    const r = await descartarNotificacoes(s.compras.map((p) => p.id))
      .catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    if (!r.ok) {
      devolver(s.compras);
      return setMsg({ texto: r.mensagem, erro: true });
    }
    router.refresh();
  }

  function tirar(compras: Pendente[], texto: string) {
    if (saindoRef.current) void confirmar(saindoRef.current);
    const s: Saindo = { compras, texto, timer: setTimeout(() => void confirmar(s), PRAZO_DESFAZER) };
    saindoRef.current = s;
    setSaindo(s);
    setLista((l) => l.filter((p) => !compras.includes(p)));
  }

  function desfazer() {
    const s = saindoRef.current;
    if (!s) return;
    clearTimeout(s.timer);
    saindoRef.current = null;
    setSaindo(null);
    devolver(s.compras);
    setMsg(null);
  }

  // Saindo da tela no meio do prazo: tira já.
  useEffect(() => () => { if (saindoRef.current) void confirmar(saindoRef.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function gravar() {
    setMsg(null);
    // No Flash, "Só Mateus" também grava: o valor sai do saldo.
    const soTira = (p: Pendente) => p.cartao !== "flash" && destino(p.id) === "mateus";
    const soMateus = lista.filter(soTira);
    const lancar = lista.flatMap((p) => {
      const d = destino(p.id);
      return d && !soTira(p) ? [{ id: p.id, destino: d, parcelas: vezes(p.id), descricao: nomes[p.id] ?? p.descricao }] : [];
    });
    if (lancar.length) {
      setOcupado(true);
      const r = await gravarNotificacoes(lancar);
      setOcupado(false);
      if (!r.ok) return setMsg({ texto: r.mensagem, erro: true });
      setLista((l) => l.filter((p) => !lancar.some((x) => x.id === p.id)));
      setMsg({ texto: `${r.lancados} lançada(s).` });
      router.refresh();
    }
    if (soMateus.length) {
      tirar(soMateus, soMateus.length === 1 ? `"${soMateus[0].descricao}" marcada como Só Mateus.` : `${soMateus.length} compras marcadas como Só Mateus.`);
    }
  }

  return (
    <section className="notificacoes" aria-label="Compras das notificações">
      {lista.length === 0 && !msg && !saindo && (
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
                          <textarea rows={2} maxLength={70} enterKeyHint="done" aria-label={`Nome da compra ${p.descricao}`}
                            value={nomes[p.id] ?? p.descricao} disabled={ocupado}
                            onChange={(e) => setNomes((x) => ({ ...x, [p.id]: e.target.value.replace(/[\r\n]+/g, " ") }))}
                            // Enter só fecha o teclado.
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
                          <small>{CARTOES[p.cartao]}</small>
                        </div>
                        <div className="nf-valor">
                          <b>{reais(p.valor)}</b>
                          {d !== "mateus" && n > 1 && <small>{n}x de {reais(Math.round(p.valor / n))}</small>}
                        </div>
                        <button type="button" className="nf-tirar" aria-label={`Tirar ${p.descricao} da lista`} title="Tirar da lista"
                          onClick={() => tirar([p], `"${p.descricao}" tirada da lista.`)} disabled={ocupado}>✕</button>
                      </div>
                      <div className="nf-acoes">
                        <div className="nf-quem" role="radiogroup" aria-label={`Quem paga ${p.descricao}`}>
                          {opcoes.map((o) => (
                            <button key={o} type="button" role="radio" aria-checked={d === o}
                              title={p.cartao === "flash" && o === "mateus" ? "Só Mateus (só desconta do Flash)" : ROTULOS[o].longo}
                              className={d === o ? "ativo" : undefined}
                              // Tocar de novo na opção marcada desmarca.
                              onClick={() => setDestinos(({ [p.id]: atual, ...resto }) => (atual === o ? resto : { ...resto, [p.id]: o }))}>
                              {ROTULOS[o].curto}
                            </button>
                          ))}
                        </div>
                        {d !== "mateus" && p.cartao !== "flash" && (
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
            <button type="button" className="primary" onClick={gravar} disabled={ocupado || !marcadas}>
              {ocupado ? "Gravando..." : marcadas ? `Gravar ${marcadas} de ${lista.length} compra(s)` : "Marque quem paga para gravar"}
            </button>
          </div>
        </>
      )}
      {saindo && (
        <div className="desfazer nf-desfazer" role="status">
          <span>{saindo.texto}</span>
          <button type="button" onClick={desfazer}>Desfazer</button>
        </div>
      )}
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </section>
  );
}
