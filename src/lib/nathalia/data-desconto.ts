// Data que decide a semana do desconto de uma compra: a da compra, sem sair das semanas do mês (inicio = 1ª segunda;
// compra de antes conta na 1ª semana) e nunca no futuro. Sem data da compra: hoje.
export function dataDoDesconto(dataCompra: string | null | undefined, hoje: string, inicio: string): string {
  if (!dataCompra) return hoje;
  const data = dataCompra < inicio ? inicio : dataCompra;
  return data > hoje ? hoje : data;
}
