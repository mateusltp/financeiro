"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { sincronizarAgora } from "./acoes";

// Botão que roda na hora a sincronização diária do contas de casa.xlsx (Drive → banco).
export function SincronizarAgora() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function rodar() {
    setOcupado(true);
    setMsg({ texto: "Baixando a planilha do Drive e comparando com o banco..." });
    const r = await sincronizarAgora();
    if (!r.ok) setMsg({ texto: r.erro, erro: true });
    else if (!r.resultado.gravado) setMsg({ texto: `${r.resultado.arquivo}: nada mudou, o banco já está igual à planilha.` });
    else {
      setMsg({ texto: `${r.resultado.arquivo}: gravado ${r.resultado.gravado.casa} mês(es) da Casa e ${r.resultado.gravado.gastos} de Gastos do casal.` });
      router.refresh();
    }
    setOcupado(false);
  }

  return (
    <div className="panel">
      <h2>Sincronização com o Drive</h2>
      <p className="muted">
        Todo dia, por volta das 23h, o app lê sozinho o contas de casa.xlsx do Drive e grava o que mudou nas abas Casa e Gastos.
        Use o botão para fazer isso agora. Salário, guardado, fatura atual e despesas de casa ficam no Supabase (tabela resumo_mes).
      </p>
      <div className="fields">
        <button type="button" className="primary" onClick={rodar} disabled={ocupado}>Sincronizar agora</button>
      </div>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </div>
  );
}
