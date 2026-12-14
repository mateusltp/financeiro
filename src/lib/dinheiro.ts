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

// Como lerValor, mas aceita somas e subtrações simples, como numa célula do Excel: "32+112", "3.934,91 - 59,10".
// Vazio vale 0. Retorna null se algum pedaço não for um valor.
export function lerConta(texto: string): number | null {
  const limpo = texto.replace(/R\$|\s/g, "").replace(/^=/, "");
  if (!limpo) return 0;
  const termos = limpo.match(/[+-]?[^+-]+/g);
  if (!termos || termos.join("") !== limpo) return null;
  let total = 0;
  for (const t of termos) {
    const negativo = t.startsWith("-");
    const v = lerValor(t.replace(/^[+-]/, ""));
    if (v === null) return null;
    total += negativo ? -v : v;
  }
  return Number.isSafeInteger(total) ? total : null;
}

// Centavos -> texto para editar ("1234,56"); 0 vira vazio.
export function paraEditar(centavos: number | null | undefined): string {
  if (!centavos) return "";
  const s = (Math.abs(centavos) / 100).toFixed(2).replace(".", ",");
  return (centavos < 0 ? "-" : "") + s.replace(/,00$/, "");
}
