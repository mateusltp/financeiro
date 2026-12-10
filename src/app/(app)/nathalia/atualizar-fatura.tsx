"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { lerValor, reais } from "@/lib/dinheiro";

// "Atualizar fatura atual": a Nathalia informa o valor que aparece no app do banco.
// Pede um segundo clique para confirmar, como no app antigo.
export function AtualizarFatura({ mes }: { mes: string }) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [pendente, setPendente] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function enviar() {
    const valor = lerValor(texto);
    if (valor === null) {
      setMsg({ texto: "Informe um valor válido, por exemplo 4.130,00.", erro: true });
      return;
    }
    if (pendente !== valor) {
      setPendente(valor);
      setMsg({ texto: "Clique de novo para confirmar a nova fatura atual." });
      return;
    }
    setOcupado(true);
    setMsg({ texto: "Atualizando..." });
    const { data, error } = await createClient().rpc("atualizar_fatura_atual", { p_mes: mes, p_valor: valor });
    setOcupado(false);
    if (error) {
      setMsg({ texto: error.message, erro: true });
      return;
    }
    const r = (data as { antes: number; depois: number }[])[0];
    setTexto("");
    setPendente(null);
    setMsg({ texto: `Fatura atual agora em ${reais(r.depois)} (antes ${reais(r.antes)}).` });
    router.refresh();
  }

  return (
    <div className="panel">
      <h2>Atualizar fatura atual</h2>
      <span className="muted">Informe o valor que aparece hoje no app do banco. A diferença fica registrada no histórico.</span>
      <div className="fields">
        <label>
          Valor da fatura agora
          <input
            inputMode="decimal" placeholder="4.130,00" autoComplete="off" value={texto}
            onChange={(e) => { setTexto(e.target.value); setPendente(null); }}
          />
        </label>
        <button type="button" className="primary" onClick={enviar} disabled={ocupado}>
          {pendente !== null ? `Confirmar ${reais(pendente)}?` : "Atualizar fatura"}
        </button>
      </div>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </div>
  );
}
