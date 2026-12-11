// Sincronização automática (Vercel Cron, uma vez por dia): baixa as duas planilhas do Drive,
// compara com o banco e grava só os meses novos ou alterados, pela mesma função do upload
// (aplicar_planilha). Sem prévia: o histórico fica na tabela importacao e na fatura_atual_historico.
// Só roda no servidor: usa a chave secreta do Supabase (SUPABASE_SECRET_KEY).
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { baixarComoXlsx } from "@/lib/google/drive";
import { pastaDoWorkbook } from "./excel";
import { lerPlanilhaCasa, lerResumo } from "./ler";
import {
  compararCasa, compararGastos, compararResumo, casaDoBanco, gastosDoBanco, resumoDoBanco,
  SELECT_CASA, SELECT_GASTOS, SELECT_RESUMO, type Mudanca,
} from "./comparar";

type Linha = Record<string, unknown>;
export type ResultadoArquivo = {
  arquivo: string;
  tipo: "planilha_casa" | "planilha_base";
  mudancas: number;
  gravado: { casa: number; gastos: number; resumo: number; faturas_trocadas: number } | null;
  avisos: string[];
};

function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave) throw new Error("Faltam NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SECRET_KEY.");
  return createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
}

const mudou = <T,>(l: Mudanca<T>[]) => l.filter((m) => m.situacao !== "igual");

async function sincronizarArquivo(id: string, esperado: ResultadoArquivo["tipo"]): Promise<ResultadoArquivo> {
  const { nome, bytes } = await baixarComoXlsx(id);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const pasta = pastaDoWorkbook(wb);
  const db = supabaseAdmin();
  const hash = createHash("sha256").update(Buffer.from(bytes)).digest("hex");

  let casa: unknown[] = [], gastos: unknown[] = [], resumo: unknown[] = [];
  let avisos: string[];
  if (esperado === "planilha_casa") {
    const lida = lerPlanilhaCasa(pasta);
    const [c, g] = await Promise.all([db.from("casa_mes").select(SELECT_CASA), db.from("gastos_casal_mes").select(SELECT_GASTOS)]);
    if (c.error || g.error) throw new Error((c.error ?? g.error)!.message);
    casa = mudou(compararCasa(lida.casa, casaDoBanco(c.data as unknown as Linha[]))).map((m) => m.dado);
    gastos = mudou(compararGastos(lida.gastos, gastosDoBanco(g.data as unknown as Linha[]))).map((m) => m.dado);
    avisos = lida.avisos;
  } else {
    if (!pasta.Resumo) throw new Error(`${nome}: não achei a aba "Resumo".`);
    const lida = lerResumo(pasta.Resumo);
    const r = await db.from("resumo_mes").select(SELECT_RESUMO);
    if (r.error) throw new Error(r.error.message);
    resumo = mudou(compararResumo(lida.meses, resumoDoBanco(r.data ?? []))).map((m) => m.dado);
    avisos = lida.avisos;
  }

  const mudancas = casa.length + gastos.length + resumo.length;
  if (!mudancas) return { arquivo: nome, tipo: esperado, mudancas, gravado: null, avisos };
  const { data, error } = await db.rpc("aplicar_planilha", {
    p_tipo: esperado, p_arquivo: `Drive (automático): ${nome}`, p_hash: hash,
    p_casa: casa, p_gastos: gastos, p_resumo: resumo,
  });
  if (error) throw new Error(`${nome}: ${error.message}`);
  return { arquivo: nome, tipo: esperado, mudancas, gravado: (data as ResultadoArquivo["gravado"][])[0], avisos };
}

// Cada arquivo grava numa transação própria; um erro num não impede o outro.
export async function sincronizarDoDrive() {
  const alvos = [
    { id: process.env.DRIVE_ID_PLANILHA_CASA, tipo: "planilha_casa" as const, variavel: "DRIVE_ID_PLANILHA_CASA" },
    { id: process.env.DRIVE_ID_PLANILHA_BASE, tipo: "planilha_base" as const, variavel: "DRIVE_ID_PLANILHA_BASE" },
  ];
  const resultados: (ResultadoArquivo | { tipo: string; erro: string })[] = [];
  for (const a of alvos) {
    try {
      if (!a.id) throw new Error(`Falta a variável ${a.variavel}.`);
      resultados.push(await sincronizarArquivo(a.id, a.tipo));
    } catch (e) {
      resultados.push({ tipo: a.tipo, erro: e instanceof Error ? e.message : String(e) });
    }
  }
  return resultados;
}
