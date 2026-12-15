"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { hojeSP } from "@/lib/datas";

// Todas as tabelas do app, com a ordem que deixa a paginação estável (chave primária).
// O que só existe no app: gasto_cartao, fatura_atual_historico, despesas_historico, fatura, fatura_item e resumo_mes.
// O resto também vai, para o arquivo bastar sozinho.
// aba: nome da aba na planilha .xlsx (até 31 letras).
const TABELAS: { nome: string; ordem: string[]; aba: string }[] = [
  { nome: "resumo_mes", ordem: ["mes"], aba: "Resumo do mês" },
  { nome: "gasto_cartao", ordem: ["id"], aba: "Gastos no cartão" },
  { nome: "fatura_atual_historico", ordem: ["id"], aba: "Histórico da fatura atual" },
  { nome: "despesas_historico", ordem: ["id"], aba: "Histórico das despesas" },
  { nome: "fatura", ordem: ["mes"], aba: "Faturas (PDF)" },
  { nome: "fatura_item", ordem: ["id"], aba: "Itens das faturas (PDF)" },
  { nome: "casa_mes", ordem: ["mes"], aba: "Casa - mês" },
  { nome: "casa_despesa", ordem: ["mes", "ordem"], aba: "Casa - despesas" },
  { nome: "casa_mercado", ordem: ["mes", "ordem"], aba: "Casa - mercado" },
  { nome: "casa_consolidado", ordem: ["mes", "posicao"], aba: "Consolidado (Pix)" },
  { nome: "gastos_casal_mes", ordem: ["mes"], aba: "Gastos do casal - mês" },
  { nome: "gastos_casal_item", ordem: ["mes", "secao", "ordem"], aba: "Gastos do casal" },
  { nome: "importacao", ordem: ["id"], aba: "Importações" },
  { nome: "membro", ordem: ["email"], aba: "Membros" },
];

// Colunas de dinheiro (centavos no banco): na planilha viram reais, com formato R$.
const DINHEIRO = new Set(["valor", "total", "parcela", "salario", "guardado", "fatura_atual", "fatura_planilha", "despesas_casa",
  "renda_mateus", "renda_nathalia", "custo_total", "parte_mateus", "parte_nathalia", "valor_anterior", "valor_novo", "gasto",
  "diferenca", "credito_cartao", "total_planilha"]);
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

function salvarArquivo(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

// Mesmos dados do backup, numa planilha .xlsx: uma aba por tabela, valores em reais. Só para ver e conferir;
// para guardar, o .json é o que vale (a planilha não volta para o banco).
async function gerarPlanilha(tabelas: Record<string, Record<string, unknown>[]>): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  for (const t of TABELAS) {
    const linhas = tabelas[t.nome] ?? [];
    const ws = wb.addWorksheet(t.aba);
    const colunas = [...new Set(linhas.flatMap((l) => Object.keys(l)))];
    ws.columns = colunas.map((c) => ({ header: c, key: c, width: Math.min(40, Math.max(12, c.length + 2)) }));
    for (const l of linhas) {
      const linha: Record<string, unknown> = {};
      for (const c of colunas) {
        const v = l[c];
        linha[c] = DINHEIRO.has(c) && typeof v === "number" ? v / 100
          : v !== null && typeof v === "object" ? JSON.stringify(v) : v;
      }
      ws.addRow(linha);
    }
    colunas.forEach((c, i) => { if (DINHEIRO.has(c)) ws.getColumn(i + 1).numFmt = '"R$" #,##0.00'; });
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// "Baixar backup" (.json) e "Baixar planilha" (.xlsx): leem todas as tabelas e salvam no computador. Não mudam nada no banco.
export function Backup() {
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function baixar(formato: "json" | "xlsx") {
    setOcupado(true);
    setMsg({ texto: "Lendo as tabelas..." });
    try {
      const tabelas: Record<string, Record<string, unknown>[]> = {};
      for (const t of TABELAS) tabelas[t.nome] = await lerTabela(t.nome, t.ordem);
      const total = Object.values(tabelas).reduce((t, l) => t + l.length, 0);
      if (formato === "xlsx") {
        setMsg({ texto: "Montando a planilha..." });
        salvarArquivo(await gerarPlanilha(tabelas), `financeiro-${hojeSP()}.xlsx`);
        setMsg({ texto: `Planilha baixada: ${total} linhas em ${TABELAS.length} abas, valores em reais.` });
        return;
      }
      const arquivo = { app: "financeiro", gerado_em: new Date().toISOString(), valores_em: "centavos", tabelas };
      salvarArquivo(new Blob([JSON.stringify(arquivo, null, 1)], { type: "application/json" }), `financeiro-backup-${hojeSP()}.json`);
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
        faturas do PDF e o resumo do mês. A planilha tem os mesmos dados, uma aba por tabela e valores em reais, para abrir no
        Excel ou no Google Planilhas; ela serve para ver e conferir, não para voltar para o app.
      </p>
      <div className="fields">
        <button type="button" className="primary" onClick={() => baixar("json")} disabled={ocupado}>
          {ocupado ? "Gerando..." : "Baixar backup"}
        </button>
        <button type="button" onClick={() => baixar("xlsx")} disabled={ocupado}>
          Baixar planilha (.xlsx)
        </button>
      </div>
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </div>
  );
}
