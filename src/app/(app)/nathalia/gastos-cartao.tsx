"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { lerValor, reais } from "@/lib/dinheiro";
import { somarMeses } from "@/lib/datas";

export type Gasto = {
  id: string;
  data: string;
  descricao: string;
  total: number;
  parcelas: number;
  parcela: number;
  desconto: "semana" | "dividir";
};

const mesCurto = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" });

// "Adicionar gasto no cartão": à vista ou parcelado; na fatura atual entra a primeira parcela.
export function GastosCartao({ mes, gastos }: { mes: string; gastos: Gasto[] }) {
  const router = useRouter();
  const [descricao, setDescricao] = useState("");
  const [pagamento, setPagamento] = useState<"vista" | "parcelado">("vista");
  const [totalTexto, setTotalTexto] = useState("");
  const [vezes, setVezes] = useState(2);
  const [desconto, setDesconto] = useState<"dividir" | "semana">("dividir");
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  const total = lerValor(totalTexto);
  const parcelas = pagamento === "parcelado" ? vezes : 1;
  let previa = "";
  if (pagamento === "parcelado" && total && parcelas > 1) {
    const resto = Math.floor(total / parcelas);
    const primeira = total - resto * (parcelas - 1);
    previa = (primeira === resto ? `${parcelas}x de ${reais(resto)}` : `Primeira de ${reais(primeira)} e mais ${parcelas - 1}x de ${reais(resto)}`) +
      `: ${mesCurto(mes)} a ${mesCurto(somarMeses(mes, parcelas - 1))}. Nesta fatura entra ${reais(primeira)}.`;
  }

  async function lancar() {
    if (!descricao.trim()) return setMsg({ texto: "Informe a descrição.", erro: true });
    if (!total) return setMsg({ texto: "Informe um valor válido, por exemplo 1.500,00.", erro: true });
    if (pagamento === "parcelado" && !(parcelas > 1)) return setMsg({ texto: "Informe o número de parcelas (2 ou mais).", erro: true });
    setOcupado(true);
    setMsg({ texto: "Lançando..." });
    const { data, error } = await createClient().rpc("lancar_gasto_cartao", {
      p_mes: mes, p_descricao: descricao, p_total: total, p_parcelas: parcelas, p_desconto: desconto,
    });
    setOcupado(false);
    if (error) return setMsg({ texto: error.message, erro: true });
    const r = (data as { parcela: number }[])[0];
    setDescricao("");
    setTotalTexto("");
    setPagamento("vista");
    setMsg({ texto: `${reais(r.parcela)} somado à fatura atual.` });
    router.refresh();
  }

  return (
    <div className="panel">
      <h2>Adicionar gasto no cartão</h2>
      <div className="fields">
        <label>Descrição<input maxLength={80} placeholder="Dentista" value={descricao} onChange={(e) => setDescricao(e.target.value)} /></label>
        <label>
          Pagamento
          <select value={pagamento} onChange={(e) => setPagamento(e.target.value as "vista" | "parcelado")}>
            <option value="vista">À vista</option>
            <option value="parcelado">Parcelado</option>
          </select>
        </label>
        <label>Valor total<input inputMode="decimal" placeholder="1.500,00" value={totalTexto} onChange={(e) => setTotalTexto(e.target.value)} /></label>
        {pagamento === "parcelado" && (
          <label>Parcelas<input type="number" min={2} max={48} value={vezes} onChange={(e) => setVezes(Number(e.target.value))} /></label>
        )}
        <label>
          Como descontar
          <select value={desconto} onChange={(e) => setDesconto(e.target.value as "dividir" | "semana")}>
            <option value="dividir">Dividir nas semanas do mês</option>
            <option value="semana">Só desta semana</option>
          </select>
        </label>
        <button type="button" className="primary" onClick={lancar} disabled={ocupado}>Lançar gasto</button>
      </div>
      {previa && <p className="muted">{previa}</p>}
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}

      {gastos.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Data</th><th>Descrição</th><th>Parcela</th><th>Desconto</th><th className="amount">Nesta fatura</th><th></th></tr>
            </thead>
            <tbody>
              {gastos.map((g) => (
                <LinhaGasto key={g.id} gasto={g} onMsg={setMsg} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LinhaGasto({ gasto, onMsg }: { gasto: Gasto; onMsg: (m: { texto: string; erro?: boolean }) => void }) {
  const router = useRouter();
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function excluir() {
    if (!confirmar) return setConfirmar(true);
    setOcupado(true);
    const { error } = await createClient().rpc("excluir_gasto_cartao", { p_id: gasto.id });
    setOcupado(false);
    if (error) return onMsg({ texto: error.message, erro: true });
    onMsg({ texto: "Gasto excluído e retirado da fatura atual." });
    router.refresh();
  }

  return (
    <tr>
      <td>{gasto.data.split("-").reverse().join("/")}</td>
      <td>{gasto.descricao}</td>
      <td>
        {gasto.parcelas > 1 ? (
          <div className="progress" aria-label={`Parcela 1 de ${gasto.parcelas}`}>
            <div style={{ width: `${100 / gasto.parcelas}%` }} />
            <span>1/{gasto.parcelas}</span>
          </div>
        ) : "À vista"}
      </td>
      <td>{gasto.desconto === "dividir" ? "Dividido no mês" : "Na semana"}</td>
      <td className="amount">{reais(gasto.parcela)}</td>
      <td>
        <button type="button" onClick={excluir} disabled={ocupado}>{confirmar ? "Confirmar exclusão" : "Excluir"}</button>
      </td>
    </tr>
  );
}
