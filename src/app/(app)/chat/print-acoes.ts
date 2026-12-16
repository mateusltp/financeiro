"use server";

import { gravarCompras, type CompraParaImportar } from "@/lib/importar-compras";

export type { CompraParaImportar };

// Print da fatura: só compras divididas; compra só da Nathalia vai pelo "Atualizar fatura atual".
export async function importarPrint(mes: string, cartao: "mateus" | "nathalia", compras: CompraParaImportar[]):
  Promise<{ ok: true; lancados: number; ignorados: number; repetidos: number } | { ok: false; mensagem: string }> {
  if (compras.some((c) => c.destino === "cartao_mateus")) return { ok: false, mensagem: "O print aceita só compras divididas." };
  return gravarCompras(mes, cartao, compras);
}
