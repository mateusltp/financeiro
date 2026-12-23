import { segundasDoMes } from "@/lib/datas";

// Data que decide a semana do desconto de uma compra: a da compra, sem sair do mês corrente (compra de antes da
// 1ª segunda conta na 1ª semana) e nunca no futuro. Sem data da compra: hoje.
export function dataDoDesconto(dataCompra: string | null | undefined, hoje: string): string {
  if (!dataCompra) return hoje;
  const primeira = segundasDoMes(hoje.slice(0, 7))[0];
  const data = dataCompra < primeira ? primeira : dataCompra;
  return data > hoje ? hoje : data;
}
