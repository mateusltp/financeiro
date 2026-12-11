"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { hojeSP } from "@/lib/datas";

// Todas as tabelas do app, com a ordem que deixa a paginação estável (chave primária).
// O que só existe no app: gasto_cartao, fatura_atual_historico, despesas_historico, fatura, fatura_item e resumo_mes.
// O resto também vai, para o arquivo bastar sozinho.
const TABELAS: { nome: string; ordem: string[] }[] = [
  { nome: "resumo_mes", ordem: ["mes"] },
  { nome: "gasto_cartao", ordem: ["id"] },
  { nome: "fatura_atual_historico", ordem: ["id"] },
  { nome: "despesas_historico", ordem: ["id"] },
  { nome: "fatura", ordem: ["mes"] },
  { nome: "fatura_item", ordem: ["id"] },
  { nome: "casa_mes", ordem: ["mes"] },
  { nome: "casa_despesa", ordem: ["mes", "ordem"] },
  { nome: "casa_mercado", ordem: ["mes", "ordem"] },
  { nome: "casa_consolidado", ordem: ["mes", "posicao"] },
  { nome: "gastos_casal_mes", ordem: ["mes"] },
  { nome: "gastos_casal_item", ordem: ["mes", "secao", "ordem"] },
  { nome: "importacao", ordem: ["id"] },
  { nome: "membro", ordem: ["email"] },
];
const PAGINA = 1000;

async function lerTabela(nome: string, ordem: string[]) {
  const supabase = createClient();
  const linhas: Record<string, unknown>[] = [];
  for (let de = 0; ; de += PAGINA) {
    let q = supabase.from(nome).select("*");
    for (const c of ordem) q = q.order(c);
    const { data, error } = await q.range(de, de + PAGINA - 1);
    if (error) throw new Error(`${nome}: ${error.message}`);
    linhas.push(...(data ?? []));
    if (!data || data.length < PAGINA) return linhas;
  }
}

// "Baixar backup": lê todas as tabelas e salva um .json no computador. Não muda nada no banco.
export function Backup() {
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function baixar() {
    setOcupado(true);
    setMsg({ texto: "Lendo as tabelas..." });
    try {
      const tabelas: Record<string, Record<string, unknown>[]> = {};
      for (const t of TABELAS) tabelas[t.nome] = await lerTabela(t.nome, t.ordem);
      const arquivo = { app: "financeiro", gerado_em: new Date().toISOString(), valores_em: "centavos", tabelas };
      const blob = new Blob([JSON.stringify(arquivo, null, 1)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `financeiro-backup-${hojeSP()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      const total = Object.values(tabelas).reduce((t, l) => t + l.length, 0);
      setMsg({ texto: `Backup baixado: ${total} linhas de ${TABELAS.length} tabelas. Guarde o arquivo no Drive.` });
    } catch (e) {
      setMsg({ texto: e instanceof Error ? e.message : String(e), erro: true });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="panel">
      <p className="muted">
        O plano gratuito do Supabase não guarda cópias para restaurar. Baixe um backup de vez em quando (uma vez por mês, por exemplo)
        e guarde no Drive. O arquivo tem todas as tabelas, inclusive o que só existe no app: gastos lançados, histórico da fatura atual,
        faturas do PDF e o resumo do mês.
      </p>
      <div className="fields">
        <button type="button" className="primary" onClick={baixar} disabled={ocupado}>
          {ocupado ? "Gerando..." : "Baixar backup"}
        </button>
      </div>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </div>
  );
}
