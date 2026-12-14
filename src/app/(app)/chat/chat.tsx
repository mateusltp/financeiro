"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import type { Cartao, Divisao } from "@/lib/chat/entender-gasto";
import { desfazerGastoChat, lancarGastoChat, saldoSemanaAtual, type Lancamento } from "./acoes";

type Msg = {
  id: number;
  de: "eu" | "app";
  texto: string;
  hora: string;
  digitando?: boolean;
  gasto?: Gasto & { estado: "pergunta" | "gravando" | "feito" | "cancelado" };
  // Mensagem "Pronto": guarda o gasto lançado para o botão Desfazer.
  lancado?: Gasto & { lancamento: Lancamento; estado: "feito" | "desfazendo" | "desfeito" };
};
type Gasto = { descricao: string; valor: number; parcelas: number; cartao: Cartao; divisao: Divisao };

// A primeira parcela leva o resto da divisão (mesma regra do banco, lancar_gasto_cartao).
const primeiraParcela = (g: Gasto) => g.valor - Math.floor(g.valor / g.parcelas) * (g.parcelas - 1);
const comoPaga = (g: Gasto) => g.parcelas > 1
  ? `${reais(g.valor)} em ${g.parcelas}x (1ª parcela de ${reais(primeiraParcela(g))})`
  : `${reais(g.valor)} à vista`;
const metadeDe = (c: number) => Math.round(c / 2);
const rotulo = (g: Gasto) => `cartão ${g.cartao === "nathalia" ? "da Nathalia" : "do Mateus"}, ${g.divisao === "dividido" ? "dividido" : "só seu"}`;

// O que acontece ao confirmar, conforme o cartão e a divisão.
function comoFica(g: Gasto): string {
  const p = primeiraParcela(g);
  const quanto = g.parcelas > 1 ? `A 1ª parcela (${reais(p)})` : reais(g.valor);
  const cada = g.parcelas > 1 ? " por mês" : "";
  if (g.cartao === "nathalia" && g.divisao === "dela") return `${quanto} entra na fatura atual e sai da semana. Não vai para a planilha.`;
  if (g.cartao === "nathalia") {
    return `${quanto} entra na fatura atual. A metade do Mateus volta, então saem ${reais(p - metadeDe(p))} da semana. ` +
      `Vai para a planilha em "Cartão da Nathalia".`;
  }
  if (g.divisao === "dividido") {
    return `Sua metade (${reais(metadeDe(p))}${cada}) entra nas despesas de casa + compras, repartida nas semanas que faltam. ` +
      `Vai para a planilha em "Compras divididas". A fatura atual não muda.`;
  }
  return `${reais(p)}${cada} entra nas despesas de casa + compras, repartido nas semanas que faltam. ` +
    `Vai para a planilha em "Cartão do Mateus". A fatura atual não muda.`;
}

const textoSaldo = (r: { saldo: number } | null) => !r ? ""
  : r.saldo < 0 ? ` ⚠️ A semana passou ${reais(-r.saldo)} do limite.`
  : ` Sobram ${reais(r.saldo)} na semana.`;

// Reconhecimento de voz do próprio navegador (Chrome, Edge, Safari). Não há tipos no lib.dom.
type Reconhecimento = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type ConstrutorReconhecimento = new () => Reconhecimento;
function construtorVoz(): ConstrutorReconhecimento | null {
  const w = window as unknown as { SpeechRecognition?: ConstrutorReconhecimento; webkitSpeechRecognition?: ConstrutorReconhecimento };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
const useTemVoz = () => useSyncExternalStore(() => () => {}, () => construtorVoz() !== null, () => false);

const textoPergunta = (g: Gasto) => `Entendi: ${g.descricao}, ${comoPaga(g)}, ${rotulo(g)}. ${comoFica(g)} Confirma?`;

const agora = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

const BOAS_VINDAS = "Oi! Me conta o que você gastou, por escrito ou pelo microfone. Por exemplo: \"gastei 180 no posto\", " +
  "\"tênis 600 em 3x\" ou \"presente de 100 no cartão do Mateus, só meu\". Sem dizer nada, entendo cartão da Nathalia, dividido. " +
  "Eu mostro o que entendi e só lanço (na fatura atual e na planilha) depois que você confirmar. " +
  "Nas compras parceladas, entra na fatura atual só a 1ª parcela.";

// Chat de lançamentos no estilo WhatsApp: o Gemini lê a frase, a tela mostra o que entendeu
// e só soma na fatura atual depois de "Confirmar". Parcelado: entra só a 1ª parcela, descontada da semana atual.
// Sempre no mês atual (fuso de São Paulo), calculado na hora de lançar.
export function ChatGastos() {
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>(() => [{ id: 0, de: "app", texto: BOAS_VINDAS, hora: "" }]);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [ouvindo, setOuvindo] = useState(false);
  const [avisoVoz, setAvisoVoz] = useState("");
  const voz = useTemVoz();
  const log = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const rec = useRef<Reconhecimento | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [msgs]);

  useEffect(() => () => rec.current?.stop(), []);

  const mudar = (id: number, m: Partial<Msg>) => setMsgs((l) => l.map((x) => (x.id === id ? { ...x, ...m } : x)));
  const responder = (id: number, m: Partial<Msg>) => mudar(id, { digitando: false, hora: agora(), ...m });

  async function enviar(frase = texto.trim()) {
    if (!frase || ocupado) return;
    setTexto("");
    setOcupado(true);
    const id = (seq.current += 2); // id - 1 é a frase, id é a resposta
    setMsgs((l) => [...l, { id: id - 1, de: "eu", texto: frase, hora: agora() }, { id, de: "app", texto: "", hora: "", digitando: true }]);
    try {
      const resp = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto: frase }),
      });
      const r = (await resp.json()) as ({ ok: true } & Gasto) | { ok: false; mensagem: string };
      if (!r.ok) responder(id, { texto: r.mensagem });
      else {
        const g: Gasto = { descricao: r.descricao, valor: r.valor, parcelas: r.parcelas || 1,
          cartao: r.cartao === "mateus" ? "mateus" : "nathalia", divisao: r.divisao === "dela" ? "dela" : "dividido" };
        responder(id, { texto: textoPergunta(g), gasto: { ...g, estado: "pergunta" } });
      }
    } catch {
      responder(id, { texto: "Não consegui falar com o servidor. Tente de novo." });
    } finally {
      setOcupado(false);
    }
  }

  async function confirmar(m: Msg) {
    if (!m.gasto) return;
    const g = m.gasto;
    mudar(m.id, { gasto: { ...g, estado: "gravando" } });
    const r = await lancarGastoChat({ descricao: g.descricao, valor: g.valor, parcelas: g.parcelas, cartao: g.cartao, divisao: g.divisao })
      .catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    if (!r.ok) {
      mudar(m.id, { texto: `${r.mensagem} Tento de novo?`, gasto: { ...g, estado: "pergunta" } });
      return;
    }
    const l = r.lancamento;
    mudar(m.id, { texto: `Entendi: ${g.descricao}, ${comoPaga(g)}, ${rotulo(g)}.`, gasto: { ...g, estado: "feito" } });
    const saldo = await saldoSemanaAtual().catch(() => null);
    const partes: string[] = [];
    if (l.id) partes.push(`${g.parcelas > 1 ? `1ª parcela de ${reais(l.parcela ?? 0)}` : reais(g.valor)} somado à fatura atual`);
    if (l.planilha.length) partes.push("lançado na planilha");
    const aviso = l.planilha.length && !r.sincronizado ? " A planilha entra nas contas do app na sincronização da noite." : "";
    acrescentar(`Pronto ✅ ${g.descricao}: ${partes.join(" e ")}.${aviso}${textoSaldo(saldo)}`,
      { lancado: { ...g, lancamento: l, estado: "feito" } });
    router.refresh();
  }

  // Desfazer: apaga a linha da planilha e devolve o valor à fatura atual.
  async function desfazer(m: Msg) {
    if (!m.lancado) return;
    const l = m.lancado;
    mudar(m.id, { lancado: { ...l, estado: "desfazendo" } });
    const r = await desfazerGastoChat(l.lancamento).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    if (!r.ok) {
      mudar(m.id, { lancado: { ...l, estado: "feito" } });
      acrescentar(`Não consegui desfazer: ${r.mensagem}`);
      return;
    }
    mudar(m.id, { lancado: { ...l, estado: "desfeito" } });
    const saldo = await saldoSemanaAtual().catch(() => null);
    const onde = [l.lancamento.id && "da fatura atual", l.lancamento.planilha.length && "da planilha"].filter(Boolean).join(" e ");
    acrescentar(`Desfeito ↩️ ${l.descricao} saiu ${onde}.${textoSaldo(saldo)}`);
    router.refresh();
  }

  // Troca o cartão ou a divisão antes de confirmar.
  function ajustar(m: Msg, mudanca: Partial<Gasto>) {
    if (!m.gasto || m.gasto.estado !== "pergunta") return;
    const g = { ...m.gasto, ...mudanca };
    mudar(m.id, { texto: textoPergunta(g), gasto: g });
  }

  function cancelar(m: Msg) {
    if (!m.gasto) return;
    mudar(m.id, { gasto: { ...m.gasto, estado: "cancelado" } });
    acrescentar("Cancelado. Nada foi lançado.");
  }

  function acrescentar(t: string, extra: Partial<Msg> = {}) {
    const id = (seq.current += 2);
    setMsgs((l) => [...l, { id, de: "app", texto: t, hora: agora(), ...extra }]);
  }

  // Microfone: transcreve no campo enquanto fala e envia sozinho quando a fala termina.
  function microfone() {
    if (ouvindo) {
      rec.current?.stop();
      return;
    }
    const C = construtorVoz();
    if (!C) return;
    const r = new C();
    r.lang = "pt-BR";
    r.interimResults = true;
    r.continuous = false;
    let final = "";
    r.onresult = (e) => {
      let parcial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else parcial += t;
      }
      setTexto((final + parcial).trim());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setAvisoVoz("Permita o uso do microfone no navegador para falar o gasto.");
      else if (e.error !== "no-speech" && e.error !== "aborted") setAvisoVoz("Não consegui ouvir. Tente de novo ou escreva.");
    };
    r.onend = () => {
      setOuvindo(false);
      rec.current = null;
      if (final.trim()) void enviar(final.trim());
    };
    setAvisoVoz("");
    setTexto("");
    rec.current = r;
    setOuvindo(true);
    r.start();
  }

  const mostrarMic = (voz && !texto.trim()) || ouvindo;
  return (
    <div className="wpp">
      <div className="wpp-topo">
        <div className="wpp-avatar" aria-hidden="true">F</div>
        <div>
          <strong>Financeiro</strong>
          <small>{ocupado ? "digitando..." : ouvindo ? "ouvindo você..." : "lança gastos na fatura e na planilha"}</small>
        </div>
      </div>

      <div className="wpp-log" ref={log} aria-live="polite">
        {msgs.map((m) => (
          <div key={m.id} className={m.de === "eu" ? "wpp-msg eu" : "wpp-msg"}>
            {m.digitando ? (
              <span className="wpp-digitando" aria-label="digitando"><i /><i /><i /></span>
            ) : (
              <>
                <span className="wpp-texto">{m.texto}</span>
                {m.gasto && (m.gasto.estado === "pergunta" || m.gasto.estado === "gravando") && (
                  <div className="wpp-opcoes">
                    <Opcoes rotulo="Cartão" valor={m.gasto.cartao} desativado={m.gasto.estado === "gravando"}
                      opcoes={[["nathalia", "Nathalia"], ["mateus", "Mateus"]]} onEscolher={(cartao) => ajustar(m, { cartao })} />
                    <Opcoes rotulo="Divisão" valor={m.gasto.divisao} desativado={m.gasto.estado === "gravando"}
                      opcoes={[["dividido", "Dividido"], ["dela", "Só meu"]]} onEscolher={(divisao) => ajustar(m, { divisao })} />
                  </div>
                )}
                {m.gasto && (m.gasto.estado === "pergunta" || m.gasto.estado === "gravando") && (
                  <div className="wpp-acoes">
                    <button type="button" onClick={() => cancelar(m)} disabled={m.gasto.estado === "gravando"}>Cancelar</button>
                    <button type="button" className="primary" onClick={() => confirmar(m)} disabled={m.gasto.estado === "gravando"}>
                      {m.gasto.estado === "gravando" ? "Lançando..." : "Confirmar"}
                    </button>
                  </div>
                )}
                {m.lancado && m.lancado.estado !== "desfeito" && (
                  <div className="wpp-acoes">
                    <button type="button" onClick={() => desfazer(m)} disabled={m.lancado.estado === "desfazendo"}>
                      {m.lancado.estado === "desfazendo" ? "Desfazendo..." : "Desfazer"}
                    </button>
                  </div>
                )}
                {m.hora && <span className="wpp-hora">{m.hora}{m.de === "eu" && " ✓✓"}</span>}
              </>
            )}
          </div>
        ))}
      </div>

      {avisoVoz && <p className="wpp-aviso" role="alert">{avisoVoz}</p>}

      <form className="wpp-barra" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        <textarea
          ref={campo} rows={1} maxLength={200} placeholder={ouvindo ? "Pode falar..." : "Mensagem"} aria-label="Mensagem"
          autoComplete="off" value={texto} readOnly={ouvindo}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(); } }}
        />
        {mostrarMic ? (
          <button type="button" className={ouvindo ? "wpp-botao ouvindo" : "wpp-botao"} onClick={microfone}
            aria-label={ouvindo ? "Parar de ouvir" : "Falar o gasto"} title={ouvindo ? "Parar" : "Falar"}>
            {ouvindo ? <IconeParar /> : <IconeMic />}
          </button>
        ) : (
          <button type="submit" className="wpp-botao" disabled={ocupado || !texto.trim()} aria-label="Enviar" title="Enviar">
            <IconeEnviar />
          </button>
        )}
      </form>
    </div>
  );
}

function Opcoes<T extends string>({ rotulo, valor, opcoes, onEscolher, desativado }: {
  rotulo: string; valor: T; opcoes: [T, string][]; onEscolher: (v: T) => void; desativado?: boolean;
}) {
  return (
    <div className="wpp-opcao" role="group" aria-label={rotulo}>
      <span>{rotulo}</span>
      {opcoes.map(([v, nome]) => (
        <button key={v} type="button" aria-pressed={valor === v} className={valor === v ? "ativo" : ""}
          disabled={desativado} onClick={() => onEscolher(v)}>{nome}</button>
      ))}
    </div>
  );
}

function IconeMic() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path fill="currentColor" d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 1 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.91V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.59a6 6 0 0 0 5-5.91Z" />
    </svg>
  );
}

function IconeEnviar() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
    </svg>
  );
}

function IconeParar() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <rect fill="currentColor" x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}
