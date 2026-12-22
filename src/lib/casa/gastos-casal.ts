// Seções de "Gastos do casal" de um mês. Porte de houseGastos_ (legacy/Codigo.gs).
//   1. Compras divididas por 2
//   2. Gastos da Nathalia no cartão do Mateus: ela paga 100%
//   3. Gastos no cartão da Nathalia: subtrai-se a metade
// Total = 1 + 2 − metade do 3.
// Formato antigo (2026): extras positivos = 100% dela (seção 2); negativos = já divididos (seção 3).

export type ItemGastos = { secao: "compras" | "cartao_mateus" | "cartao_nathalia" | "extra"; ordem: number; descricao: string; valor: number; data?: string | null };

export type Secao = {
  chave: "compras" | "cartaoMateus" | "cartaoNathalia";
  titulo: string;
  nota: string;
  bruto: number;
  subtotal: number;
  itens: { nome: string; valor: number; parte: number; data: string | null }[];
};

const metade = (c: number) => Math.round(Math.abs(c) / 2) * Math.sign(c);
const soma = (itens: { valor: number }[]) => itens.reduce((t, i) => t + i.valor, 0);

const TITULOS = {
  compras: { titulo: "Gastos no cartão do Mateus", nota: "" },
  cartaoNathalia: { titulo: "Gastos no cartão da Nathalia", nota: "" },
  cartaoMateus: { titulo: "Gastos da Nathalia no cartão do Mateus", nota: "" }

};

export function secoesGastosCasal(formato: "secoes" | "antigo", itens: ItemGastos[]): { secoes: Secao[]; total: number } {
  const ordenar = (s: ItemGastos["secao"]) => itens.filter((i) => i.secao === s).sort((a, b) => a.ordem - b.ordem);
  const compras = ordenar("compras");
  let secoes: Secao[];
  if (formato === "secoes") {
    const mateus = ordenar("cartao_mateus");
    const nathalia = ordenar("cartao_nathalia");
    secoes = [
      { chave: "compras", ...TITULOS.compras, bruto: soma(compras), subtotal: metade(soma(compras)),
        itens: compras.map((i) => ({ nome: i.descricao, valor: i.valor, parte: metade(i.valor), data: i.data ?? null })) },
      { chave: "cartaoMateus", ...TITULOS.cartaoMateus, bruto: soma(mateus), subtotal: soma(mateus),
        itens: mateus.map((i) => ({ nome: i.descricao, valor: i.valor, parte: i.valor, data: i.data ?? null })) },
      { chave: "cartaoNathalia", ...TITULOS.cartaoNathalia, bruto: soma(nathalia), subtotal: -metade(soma(nathalia)),
        itens: nathalia.map((i) => ({ nome: i.descricao, valor: i.valor, parte: -metade(i.valor), data: i.data ?? null })) },
    ];
  } else {
    const extras = ordenar("extra");
    const pagos = extras.filter((i) => i.valor > 0);
    const divididos = extras.filter((i) => i.valor < 0);
    secoes = [
      { chave: "compras", ...TITULOS.compras, bruto: soma(compras), subtotal: metade(soma(compras)),
        itens: compras.map((i) => ({ nome: i.descricao, valor: i.valor, parte: metade(i.valor), data: i.data ?? null })) },
      { chave: "cartaoMateus", ...TITULOS.cartaoMateus, bruto: soma(pagos), subtotal: soma(pagos),
        itens: pagos.map((i) => ({ nome: i.descricao, valor: i.valor, parte: i.valor, data: i.data ?? null })) },
      { chave: "cartaoNathalia", ...TITULOS.cartaoNathalia, bruto: soma(divididos), subtotal: soma(divididos),
        itens: divididos.map((i) => ({ nome: i.descricao, valor: i.valor, parte: i.valor, data: i.data ?? null })) },
    ];
  }
  return { secoes, total: secoes.reduce((t, s) => t + s.subtotal, 0) };
}
