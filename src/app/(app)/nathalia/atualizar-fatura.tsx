"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { lerValor, reais } from "@/lib/dinheiro";

// Botão "Atualizar" no cartão Fatura atual: abre uma modal pequena com o valor.
// A Nathalia informa o valor que aparece no app do banco; salvar substitui a fatura do mês.
export function AtualizarFatura({ mes, pendentes = 0 }: { mes: string; pendentes?: number }) {
  const router = useRouter();
  const modal = useRef<HTMLDialogElement>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");

  function abrir() {
    setTexto("");
    setErro("");
    modal.current?.showModal();
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const valor = lerValor(texto);
    if (valor === null) {
      setErro("Informe um valor válido, por exemplo 4.130,00.");
      return;
    }
    setOcupado(true);
    setErro("");
    const { error } = await createClient().rpc("atualizar_fatura_atual", { p_mes: mes, p_valor: valor });
    setOcupado(false);
    if (error) {
      setErro(error.message);
      return;
    }
    modal.current?.close();
    router.refresh();
  }

  const valor = lerValor(texto);
  return (
    <>
      <button type="button" className="card-acao" onClick={abrir}>Atualizar</button>
      <dialog ref={modal} className="modal" aria-labelledby="titulo-atualizar-fatura">
        <form onSubmit={salvar}>
          <h2 id="titulo-atualizar-fatura">Atualizar fatura atual</h2>
          {pendentes > 0 && (
            <p className="notice" data-error="true" role="alert">
              Há {pendentes} compra(s) do cartão da Nathalia esperando na guia <a href="/chat">+</a>. Grave antes de atualizar:
              o valor do banco já inclui essas compras, e gravar depois as somaria de novo.
            </p>
          )}
          <label>
            Valor que aparece hoje no app do banco
            <input
              inputMode="decimal" placeholder="4.130,00" autoComplete="off" autoFocus value={texto}
              onChange={(e) => { setTexto(e.target.value); setErro(""); }}
            />
          </label>
          {erro && <p className="notice" data-error="true" role="alert">{erro}</p>}
          <div className="actions">
            <button type="button" onClick={() => modal.current?.close()} disabled={ocupado}>Cancelar</button>
            <button type="submit" className="primary" disabled={ocupado}>
              {ocupado ? "Salvando..." : valor !== null ? `Salvar ${reais(valor)}` : "Salvar"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
