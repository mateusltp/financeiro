import type { SupabaseClient } from "@supabase/supabase-js";
import { somarMeses } from "@/lib/datas";

// "Aluguel" da guia Mateus: a parte do Mateus nas despesas da casa menos o mercado inteiro, nas contas do mês seguinte
// (o mesmo bloco do "Complemento Nathalia"). Sem as contas desse mês, null (a linha continua digitada à mão).
export async function aluguelDaCasa(supabase: SupabaseClient, mes: string): Promise<number | null> {
  const bloco = somarMeses(mes, 1);
  const [casa, despesas] = await Promise.all([
    supabase.from("casa_mes").select("parte_mateus").eq("mes", bloco).maybeSingle(),
    supabase.from("casa_despesa").select("descricao, valor").eq("mes", bloco),
  ]);
  if (casa.error || despesas.error) throw new Error((casa.error ?? despesas.error)!.message);
  return calcularAluguel(casa.data?.parte_mateus, despesas.data ?? []);
}

export function calcularAluguel(parte: number | string | null | undefined, despesas: { descricao: string; valor: number | string }[]): number | null {
  if (parte == null) return null;
  // Com compras lançadas, o banco já grava a soma delas na despesa "Mercado".
  const mercado = despesas
    .filter((d) => d.descricao.trim().toLowerCase() === "mercado")
    .reduce((t, d) => t + Number(d.valor), 0);
  return Number(parte) - mercado;
}
