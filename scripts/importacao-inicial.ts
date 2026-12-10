// Importação inicial: lê as duas planilhas exportadas em dados/, mostra uma prévia
// e gera dados/importacao-inicial.sql para colar no SQL Editor do Supabase.
// Não grava nada no banco sozinho.
//
// Uso (Node 22.6+ roda TypeScript direto):
//   node scripts/importacao-inicial.ts
//
// Dados da base do app que ficam de fora, por decisão do Mateus (2026-12-10):
//   - GastosCartao: só havia um teste ("Posto de gasolina", R$ 1,00).
//   - HistoricoFatura: só os 4 primeiros registros; o resto são pares de teste.
//   - Lancamentos, Cartoes, Planejamento, Configuracao: vazias.
import { createRequire } from "node:module";
import type { Workbook, Worksheet, Row, Cell } from "exceljs";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { lerPlanilhaCasa, lerResumo, totalGastosCasal, type Celula, type Grade, type Pasta } from "../src/lib/planilha/ler.ts";

const require = createRequire(import.meta.url);
const ExcelJS = require("exceljs");

const RAIZ = path.resolve(import.meta.dirname, "..");
const ARQ_CASA = path.join(RAIZ, "dados", "contas de casa.xlsx");
const ARQ_BASE = path.join(RAIZ, "dados", "Meu financeiro - base do aplicativo.xlsx");
const SAIDA = path.join(RAIZ, "dados", "importacao-inicial.sql");
const HISTORICO_MANTIDO = 4;

function valor(v: unknown): Celula {
  if (v == null || v instanceof Date || ["number", "string", "boolean"].includes(typeof v)) return v as Celula;
  const o = v as Record<string, unknown>;
  if ("result" in o) return valor(o.result);
  if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join("");
  if ("text" in o) return String(o.text);
  if ("error" in o) return null;
  return null;
}

async function abrir(arquivo: string): Promise<Pasta> {
  const wb: Workbook = new ExcelJS.Workbook();
  await wb.xlsx.readFile(arquivo);
  const pasta: Pasta = {};
  wb.eachSheet((ws: Worksheet) => {
    const grade: Grade = [];
    ws.eachRow({ includeEmpty: true }, (row: Row, n: number) => {
      const linha: Celula[] = [];
      row.eachCell({ includeEmpty: false }, (c: Cell, col: number) => { linha[col - 1] = valor(c.value); });
      grade[n - 1] = linha;
    });
    for (let i = 0; i < grade.length; i++) grade[i] ??= [];
    pasta[ws.name] = grade;
  });
  return pasta;
}

const sql = (v: unknown): string => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") return String(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
};
const reais = (c: number | null) =>
  c === null ? "--" : (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const insert = (tabela: string, colunas: string[], linhas: unknown[][]) =>
  linhas.length
    ? `insert into ${tabela} (${colunas.join(", ")}) values\n` + linhas.map((l) => "  (" + l.map(sql).join(", ") + ")").join(",\n") + ";\n"
    : `-- ${tabela}: nada a importar\n`;
const texto = (v: Celula) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").trim());

const casa = lerPlanilhaCasa(await abrir(ARQ_CASA));
const base = await abrir(ARQ_BASE);
const resumo = lerResumo(base.Resumo);

// Faturas e itens (importadas do PDF pelo app antigo).
const faturas = base.Faturas.slice(1).filter((l) => texto(l[0])).map((l) => ({
  mes: texto(l[0]), vencimento: texto(l[1]), fechamento: texto(l[2]), total: Number(l[3]), itens: Number(l[4]),
}));
const itens = base.FaturaItens.slice(1).filter((l) => texto(l[0])).map((l) => ({
  mes: texto(l[0]), data_compra: texto(l[1]), descricao: texto(l[2]), categoria: texto(l[3]), tipo: texto(l[4]),
  valor: Number(l[5]), cartao_final: texto(l[6]).padStart(4, "0"), titular: texto(l[7]), parcela: texto(l[8]) || null,
}));

// Histórico da fatura atual: valor anterior = registro anterior do mesmo mês.
const ultimo: Record<string, number> = {};
const historico = base.HistoricoFatura.slice(1).filter((l) => texto(l[0])).slice(0, HISTORICO_MANTIDO).map((l) => {
  const mes = texto(l[0]);
  const novo = Number(l[2]);
  const anterior = mes in ultimo ? ultimo[mes] : null;
  ultimo[mes] = novo;
  return { mes, data: texto(l[1]), valor_anterior: anterior, valor_novo: novo };
});
const historicoIgnorado = base.HistoricoFatura.slice(1).filter((l) => texto(l[0])).length - historico.length;

// ===================== Prévia =====================
const p = console.log;
p("PRÉVIA DA IMPORTAÇÃO INICIAL (nada foi gravado)\n");
p("== Casa (aba Casa) ==");
p("mês      custo total   parte Mateus  parte Nathalia  despesas mercado  consolidado (Nathalia paga)");
for (const m of casa.casa) {
  const pix = m.consolidado.find((c) => c.chave === "pix");
  p(`${m.mes}  ${reais(m.custo_total).padStart(12)}  ${reais(m.parte_mateus).padStart(12)}  ${reais(m.parte_nathalia).padStart(14)}  ${String(m.despesas.length).padStart(8)} ${String(m.mercado.length).padStart(7)}  ${pix ? reais(pix.valor) : "-"}`);
}
p("\n== Gastos do casal (abas Gastos 2026/2027) ==");
p("mês      formato  itens  total calculado  total planilha");
for (const g of casa.gastos) {
  p(`${g.mes}  ${g.formato.padEnd(7)}  ${String(g.itens.length).padStart(5)}  ${reais(totalGastosCasal(g)).padStart(15)}  ${reais(g.total_planilha).padStart(14)}`);
}
p("\n== Resumo (base do app) ==");
for (const r of resumo.meses) {
  p(`${r.mes}  salário ${reais(r.salario)}  guardado ${reais(r.guardado)}  fatura atual ${reais(r.fatura_atual)}  casa ${reais(r.despesas_casa)}`);
}
p("\n== Faturas do PDF ==");
for (const f of faturas) {
  const doMes = itens.filter((i) => i.mes === f.mes);
  p(`${f.mes}  vencimento ${f.vencimento}  total ${reais(f.total)}  itens ${doMes.length} (cabeçalho diz ${f.itens})`);
}
p("\n== Histórico da fatura atual ==");
for (const h of historico) p(`${h.mes}  ${h.data}  ${reais(h.valor_anterior)} -> ${reais(h.valor_novo)}`);
p(`(${historicoIgnorado} registros de teste ficam de fora; GastosCartao fica de fora)`);
const avisos = [...casa.avisos, ...resumo.avisos];
p(`\n== Avisos (${avisos.length}) ==`);
avisos.forEach((a) => p("- " + a));

// ===================== SQL =====================
const casaMes = casa.casa.map((m) => [m.mes, m.renda_mateus, m.renda_nathalia, m.custo_total, m.parte_mateus, m.parte_nathalia, m.linha_planilha]);
const saida =
`-- Importação inicial gerada por scripts/importacao-inicial.ts em ${new Date().toISOString()}
-- Contém dados financeiros: não versionar. Rode uma vez no SQL Editor do Supabase.
-- Tudo numa transação: se der erro, nada é gravado.
begin;

${insert("casa_mes", ["mes", "renda_mateus", "renda_nathalia", "custo_total", "parte_mateus", "parte_nathalia", "linha_planilha"], casaMes)}
${insert("casa_despesa", ["mes", "ordem", "descricao", "valor"], casa.casa.flatMap((m) => m.despesas.map((d) => [m.mes, d.ordem, d.descricao, d.valor])))}
${insert("casa_mercado", ["mes", "ordem", "data", "valor", "local"], casa.casa.flatMap((m) => m.mercado.map((d) => [m.mes, d.ordem, d.data, d.valor, d.local])))}
${insert("casa_consolidado", ["mes", "posicao", "chave", "rotulo", "valor"], casa.casa.flatMap((m) => m.consolidado.map((c) => [m.mes, c.posicao, c.chave, c.rotulo, c.valor])))}
${insert("gastos_casal_mes", ["mes", "aba", "formato", "total_planilha"], casa.gastos.map((g) => [g.mes, g.aba, g.formato, g.total_planilha]))}
${insert("gastos_casal_item", ["mes", "secao", "ordem", "descricao", "valor"], casa.gastos.flatMap((g) => g.itens.map((i) => [g.mes, i.secao, i.ordem, i.descricao, i.valor])))}
${insert("resumo_mes", ["mes", "salario", "guardado", "fatura_atual", "despesas_casa"], resumo.meses.map((r) => [r.mes, r.salario, r.guardado, r.fatura_atual, r.despesas_casa]))}
${insert("fatura", ["mes", "vencimento", "fechamento", "total", "itens"], faturas.map((f) => [f.mes, f.vencimento, f.fechamento, f.total, f.itens]))}
${insert("fatura_item", ["mes", "data_compra", "descricao", "categoria", "tipo", "valor", "cartao_final", "titular", "parcela"], itens.map((i) => [i.mes, i.data_compra, i.descricao, i.categoria, i.tipo, i.valor, i.cartao_final, i.titular, i.parcela]))}
${insert("fatura_atual_historico", ["mes", "data", "valor_anterior", "valor_novo", "origem"], historico.map((h) => [h.mes, h.data, h.valor_anterior, h.valor_novo, "legado"]))}
${insert("importacao", ["tipo", "arquivo", "hash", "resumo"], [
  ["planilha_casa", path.basename(ARQ_CASA), "importacao-inicial", JSON.stringify({ meses_casa: casa.casa.length, meses_gastos: casa.gastos.length })],
  ["planilha_base", path.basename(ARQ_BASE), "importacao-inicial", JSON.stringify({ resumo: resumo.meses.length, faturas: faturas.length, itens: itens.length, historico: historico.length })],
])}
commit;
`;
writeFileSync(SAIDA, saida, "utf8");
p(`\nSQL gerado em ${SAIDA} (${(saida.length / 1024).toFixed(0)} KB).`);
