"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { reais } from "@/lib/dinheiro";
import { hojeSP } from "@/lib/datas";
import { saldoSemanaAtual } from "./acoes";

type Msg = {
  id: number;
  de: "eu" | "app";
  texto: string;
  hora: string;
  digitando?: boolean;
  gasto?: Gasto & { estado: "pergunta" | "gravando" | "feito" | "cancelado" };
  // Mensagem "Pronto": guarda o gasto lançado para o botão Desfazer.
  lancado?: Gasto & { id: string; estado: "feito" | "desfazendo" | "desfeito" };
};
type Gasto = { descricao: string; valor: number; parcelas: number };

// A primeira parcela leva o resto da divisão (mesma regra do banco, lancar_gasto_cartao).
const primeiraParcela = (g: Gasto) => g.valor - Math.floor(g.valor / g.parcelas) * (g.parcelas - 1);
const comoPaga = (g: Gasto) => g.parcelas > 1
  ? `${reais(g.valor)} em ${g.parcelas}x (1ª parcela de ${reais(primeiraParcela(g))})`
  : `${reais(g.valor)} à vista`;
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

const agora = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

const BOAS_VINDAS = "Oi! Me conta o que você gastou, por escrito ou pelo microfone. Por exemplo: \"gastei 180 no posto\" " +
  "ou \"tênis 600 em 3x\". Eu mostro o que entendi e só somo na fatura atual depois que você confirmar. " +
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
        const g = { descricao: r.descricao, valor: r.valor, parcelas: r.parcelas || 1 };
        responder(id, { texto: `Entendi: ${g.descricao}, ${comoPaga(g)}. Somo na fatura atual?`, gasto: { ...g, estado: "pergunta" } });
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
    const { data, error } = await createClient().rpc("lancar_gasto_cartao", {
      p_mes: hojeSP().slice(0, 7), p_descricao: g.descricao, p_total: g.valor, p_parcelas: g.parcelas,
      p_desconto: "semana", p_origem: "chat",
    });
    if (error) {
      mudar(m.id, { texto: `${error.message} Somo na fatura atual?`, gasto: { ...g, estado: "pergunta" } });
      return;
    }
    const lancado = (data as { id: string; parcela: number }[])[0];
    mudar(m.id, { texto: `Entendi: ${g.descricao}, ${comoPaga(g)}.`, gasto: { ...g, estado: "feito" } });
    const saldo = await saldoSemanaAtual().catch(() => null);
    const quanto = g.parcelas > 1 ? `1ª parcela de ${reais(lancado.parcela)}` : reais(g.valor);
    acrescentar(`Pronto ✅ ${quanto} somado à fatura atual (${g.descricao}).${textoSaldo(saldo)}`,
      { lancado: { descricao: g.descricao, valor: g.valor, parcelas: g.parcelas, id: lancado.id, estado: "feito" } });
    router.refresh();
  }

  // Desfazer: apaga o gasto lançado e devolve o valor à fatura atual (excluir_gasto_cartao).
  async function desfazer(m: Msg) {
    if (!m.lancado) return;
    const l = m.lancado;
    mudar(m.id, { lancado: { ...l, estado: "desfazendo" } });
    const { error } = await createClient().rpc("excluir_gasto_cartao", { p_id: l.id });
    if (error) {
      mudar(m.id, { lancado: { ...l, estado: "feito" } });
      acrescentar(`Não consegui desfazer: ${error.message}`);
      return;
    }
    mudar(m.id, { lancado: { ...l, estado: "desfeito" } });
    const saldo = await saldoSemanaAtual().catch(() => null);
    acrescentar(`Desfeito ↩️ ${l.descricao} saiu da fatura atual.${textoSaldo(saldo)}`);
    router.refresh();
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
          <small>{ocupado ? "digitando..." : ouvindo ? "ouvindo você..." : "lança gastos na fatura atual"}</small>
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
