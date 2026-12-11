// Sincronização automática (Vercel Cron, uma vez por dia): baixa a planilha de contas de casa do Drive,
// compara com o banco e grava só os meses novos ou alterados (abas Casa e Gastos AAAA), pela mesma
// função do upload (aplicar_planilha). Sem prévia: cada gravação fica registrada na tabela importacao.
// A base do aplicativo (aba Resumo) não é mais usada: o resumo_mes é editado direto no Supabase.
// Só roda no servidor: usa a chave secreta do Supabase (SUPABASE_SECRET_KEY).
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { baixarComoXlsx } from "@/lib/google/drive";
import { hojeSP } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";
import { pastaDoWorkbook } from "./excel";
import { lerPlanilhaCasa } from "./ler";
import { compararCasa, compararGastos, casaDoBanco, gastosDoBanco, SELECT_CASA, SELECT_GASTOS, type Mudanca } from "./comparar";

type Linha = Record<string, unknown>;
export type ResultadoSincronizacao = {
  arquivo: string;
  mudancas: number;
  gravado: { casa: number; gastos: number } | null;
  avisos: string[];
};

function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave) throw new Error("Faltam NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SECRET_KEY.");
  return createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
}

const mudou = <T,>(l: Mudanca<T>[]) => l.filter((m) => m.situacao !== "igual").map((m) => m.dado);

export async function sincronizarDoDrive(): Promise<ResultadoSincronizacao> {
  const id = process.env.DRIVE_ID_PLANILHA_CASA;
  if (!id) throw new Error("Falta a variável DRIVE_ID_PLANILHA_CASA.");
  const { nome, bytes } = await baixarComoXlsx(id);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const lida = lerPlanilhaCasa(pastaDoWorkbook(wb));

  const db = supabaseAdmin();
  const [c, g] = await Promise.all([db.from("casa_mes").select(SELECT_CASA), db.from("gastos_casal_mes").select(SELECT_GASTOS)]);
  if (c.error || g.error) throw new Error((c.error ?? g.error)!.message);
  const casa = mudou(compararCasa(lida.casa, casaDoBanco(c.data as unknown as Linha[])));
  const gastos = mudou(compararGastos(lida.gastos, gastosDoBanco(g.data as unknown as Linha[])));

  const mudancas = casa.length + gastos.length;
  // Mesmo sem mudança na planilha, registra as despesas: pega também edições feitas direto no resumo_mes.
  if (!mudancas) {
    await registrarDespesas(db, hojeSP());
    return { arquivo: nome, mudancas, gravado: null, avisos: lida.avisos };
  }
  const { data, error } = await db.rpc("aplicar_planilha", {
    p_tipo: "planilha_casa", p_arquivo: `Drive (automático): ${nome}`,
    p_hash: createHash("sha256").update(Buffer.from(bytes)).digest("hex"),
    p_casa: casa, p_gastos: gastos, p_resumo: [],
  });
  if (error) throw new Error(`${nome}: ${error.message}`);
  const r = (data as { casa: number; gastos: number }[])[0];
  await registrarDespesas(db, hojeSP());
  return { arquivo: nome, mudancas, gravado: { casa: r.casa, gastos: r.gastos }, avisos: lida.avisos };
}
