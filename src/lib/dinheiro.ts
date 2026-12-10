// Dinheiro sempre em centavos inteiros; só vira reais na hora de mostrar.

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function reais(centavos: number | null | undefined): string {
  return centavos == null ? "--" : BRL.format(centavos / 100);
}

// Lê o que a pessoa digitou ("1.500,00", "180", "12,5", "R$ 4.130") e devolve centavos.
// Retorna null se não for um valor reconhecível.
export function lerValor(texto: string): number | null {
  const limpo = texto.replace(/R\$|\s/g, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(limpo)) return null;
  const [inteiro, decimal = ""] = limpo.replace(/\./g, "").split(",");
  const c = Number(inteiro) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(c) ? c : null;
}
