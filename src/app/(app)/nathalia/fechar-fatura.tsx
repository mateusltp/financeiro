"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Botão no cartão "Fatura atual": confirma que a fatura do banco fechou. Depois disso, as compras novas do cartão
// da Nathalia (guia Notificações) entram na fatura do mês seguinte. "Reabrir" desfaz, se foi apertado sem querer.
export function FecharFatura({ mes, fechada, nomeMes, nomeProximo, rotulo }: {
  mes: string; fechada: boolean; nomeMes: string; nomeProximo: string; rotulo?: string;
}) {
  const router = useRouter();
  const modal = useRef<HTMLDialogElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  async function confirmar() {
    setOcupado(true);
    setErro("");
    const { error } = await createClient().rpc(fechada ? "reabrir_fatura" : "fechar_fatura", { p_mes: mes });
    setOcupado(false);
    if (error) return setErro(error.message);
    modal.current?.close();
    router.refresh();
  }

  return (
    <>
      <button type="button" className="card-acao" onClick={() => { setErro(""); modal.current?.showModal(); }}>
        {rotulo ?? (fechada ? "Reabrir" : "Fechou")}
      </button>
      <dialog ref={modal} className="modal" aria-labelledby="titulo-fechar-fatura">
        <form method="dialog" onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
          <h2 id="titulo-fechar-fatura">{fechada ? `Reabrir a fatura de ${nomeMes}?` : `A fatura de ${nomeMes} fechou?`}</h2>
          <p className="muted">
            {fechada
              ? `Use se apertou "Fechou" sem querer. As semanas e as compras novas voltam para ${nomeMes}.`
              : `As semanas de ${nomeProximo} começam hoje, nas guias Nathalia e Mateus, e as compras do cartão da Nathalia vão para a fatura de ${nomeProximo}. Se algo foi gravado na fatura errada, exclua na lista e a compra volta para a guia Notificações.`}
          </p>
          {erro && <p className="notice" data-error="true" role="alert">{erro}</p>}
          <div className="actions">
            <button type="button" onClick={() => modal.current?.close()} disabled={ocupado}>Cancelar</button>
            <button type="submit" className="primary" disabled={ocupado}>
              {ocupado ? "Salvando..." : fechada ? "Reabrir" : "Sim, fechou"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
