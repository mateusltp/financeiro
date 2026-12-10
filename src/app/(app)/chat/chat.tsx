"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { reais } from "@/lib/dinheiro";
import { hojeSP } from "@/lib/datas";

type Msg = {
  id: number;
  de: "eu" | "app";
  texto: string;
  gasto?: { descricao: string; valor: number; estado: "pergunta" | "gravando" | "feito" | "cancelado" };
};

// Chat de lançamentos: o Gemini lê a frase, a tela mostra o que entendeu
// e só soma na fatura atual depois de "Confirmar" (só compras à vista).
// Sempre no mês atual (fuso de São Paulo), calculado na hora de lançar.
export function ChatGastos() {
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [msgs]);

  const mudar = (id: number, m: Partial<Msg>) => setMsgs((l) => l.map((x) => (x.id === id ? { ...x, ...m } : x)));

  async function enviar() {
    const frase = texto.trim();
    if (!frase || ocupado) return;
    setTexto("");
    setOcupado(true);
    const id = (seq.current += 2); // id - 1 é a frase, id é a resposta
    setMsgs((l) => [...l, { id: id - 1, de: "eu", texto: frase }, { id, de: "app", texto: "Entendendo o gasto..." }]);
    try {
      const resp = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto: frase }),
      });
      const r = (await resp.json()) as { ok: true; descricao: string; valor: number } | { ok: false; mensagem: string };
      if (!r.ok) mudar(id, { texto: r.mensagem });
      else mudar(id, {
        texto: `Entendi: ${r.descricao}, ${reais(r.valor)} à vista. Somar na fatura atual?`,
        gasto: { descricao: r.descricao, valor: r.valor, estado: "pergunta" },
      });
    } catch {
      mudar(id, { texto: "Não consegui falar com o servidor. Tente de novo." });
    } finally {
      setOcupado(false);
    }
  }

  async function confirmar(m: Msg) {
    if (!m.gasto) return;
    const g = m.gasto;
    mudar(m.id, { gasto: { ...g, estado: "gravando" } });
    const { error } = await createClient().rpc("lancar_gasto_cartao", {
      p_mes: hojeSP().slice(0, 7), p_descricao: g.descricao, p_total: g.valor, p_parcelas: 1, p_desconto: "semana", p_origem: "chat",
    });
    if (error) {
      mudar(m.id, { texto: `${error.message} Somar na fatura atual?`, gasto: { ...g, estado: "pergunta" } });
      return;
    }
    mudar(m.id, { texto: `Pronto: ${reais(g.valor)} somado à fatura atual (${g.descricao}).`, gasto: { ...g, estado: "feito" } });
    router.refresh();
  }

  return (
    <div className="panel">
      <span className="muted">Escreva o gasto em uma frase. Só compras à vista: o valor é somado na fatura atual e sai da semana atual.</span>
      {msgs.length > 0 && (
        <div className="chat-log" ref={log} aria-live="polite">
          {msgs.map((m) => (
            <div key={m.id} className={m.de === "eu" ? "chat-msg eu" : "chat-msg"}>
              <div>{m.texto}</div>
              {m.gasto && (m.gasto.estado === "pergunta" || m.gasto.estado === "gravando") && (
                <div className="actions">
                  <button type="button" className="primary" onClick={() => confirmar(m)} disabled={m.gasto.estado === "gravando"}>
                    {m.gasto.estado === "gravando" ? "Lançando..." : "Confirmar"}
                  </button>
                  <button type="button" disabled={m.gasto.estado === "gravando"}
                    onClick={() => mudar(m.id, { texto: "Cancelado. Nada foi lançado.", gasto: { ...m.gasto!, estado: "cancelado" } })}>
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="fields">
        <label>
          Mensagem
          <input maxLength={200} placeholder="Gastei 180 no posto de gasolina" autoComplete="off" value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void enviar(); } }} />
        </label>
        <button type="button" className="primary" onClick={enviar} disabled={ocupado || !texto.trim()}>Enviar</button>
      </div>
    </div>
  );
}
