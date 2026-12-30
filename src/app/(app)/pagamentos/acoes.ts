"use server";

import { createClient } from "@/lib/supabase/server";
import { MES_RE } from "@/lib/datas";
import type { Origem } from "@/lib/mateus/pagamentos";

// Marca (valor em centavos) ou desmarca (null) uma conta do mês. Só o Mateus: o banco confere eh_mateus().
export async function marcarPagamento(mes: string, origem: Origem, chave: string, valor: number | null): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  if (!MES_RE.test(mes) || (origem !== "mateus" && origem !== "casa") || !chave) return { ok: false, mensagem: "Dados inválidos." };
  if (valor !== null && !Number.isSafeInteger(valor)) return { ok: false, mensagem: "Valor inválido." };
  const supabase = await createClient();
  const { error } = valor === null
    ? await supabase.from("pagamento").delete().match({ mes, origem, chave })
    // pago_em fica por conta do banco (hoje, em São Paulo).
    : await supabase.from("pagamento").upsert({ mes, origem, chave, valor_pago: valor }, { onConflict: "mes,origem,chave" });
  return error ? { ok: false, mensagem: error.message } : { ok: true };
}
