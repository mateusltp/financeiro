// Onde um gasto lançado pelo chat entra na planilha de contas de casa (abas Gastos AAAA).
// Sem dependências: recebe as grades das abas e devolve o que escrever, para poder ser testado sem o Google.
//
// Layout da aba: linha 1 com os meses (janeiro..dezembro) a partir da coluna B; três seções, cada uma
// terminando numa linha "Subtotal": 1) compras divididas por 2, 2) gastos da Nathalia no cartão do Mateus,
// 3) gastos no cartão da Nathalia. O gasto entra na primeira linha vazia depois do último item da seção.
// Sem linha vazia, uma linha nova é inserida antes do último item (dentro do intervalo da soma do Subtotal),
// e o item vai para a última linha. Parcelado: o valor de cada parcela nos meses seguintes, na mesma linha;
// passando de dezembro, continua na aba do ano seguinte.
import { MESES, normalizar, type Celula, type Grade } from "./ler";

export type SecaoPlanilha = "compras" | "cartao_mateus" | "cartao_nathalia";
export const ORDEM_SECOES: SecaoPlanilha[] = ["compras", "cartao_mateus", "cartao_nathalia"];

export type PedidoPlanilha = {
  mesPlanilha: string; // AAAA-MM da coluna da 1ª parcela
  secao: SecaoPlanilha;
  descricao: string;   // texto da coluna A, já com a data
  valor: number;       // total em centavos
  parcelas: number;
};

// linha: 1-based, onde o item fica. inserir: antes de escrever, inserir uma linha antes da linha `linha - 1`
// (o último item da seção desce para `linha` e é copiado para a linha nova; o item sobrescreve `linha`).
export type PlanoAba = {
  aba: string;
  linha: number;
  inserir: boolean;
  colunas: { coluna: number; valor: number }[]; // coluna 0-based, valor em centavos
};

// Mesma regra do banco (lancar_gasto_cartao): a 1ª parcela leva o resto da divisão.
export function valoresParcelas(total: number, parcelas: number): number[] {
  const base = Math.floor(total / parcelas);
  return Array.from({ length: parcelas }, (_, i) => (i === 0 ? total - base * (parcelas - 1) : base));
}

const vazia = (c: Celula) => c === null || c === undefined || (typeof c === "string" && c.trim() === "");

export function planejarLancamento(
  lerAba: (aba: string) => Grade | undefined,
  p: PedidoPlanilha,
): { ok: true; abas: PlanoAba[] } | { ok: false; mensagem: string } {
  const [ano, mes] = p.mesPlanilha.split("-").map(Number);
  const valores = valoresParcelas(p.valor, p.parcelas);
  // Parcelas agrupadas por ano (aba).
  const porAba = new Map<string, { mes: number; valor: number }[]>();
  valores.forEach((valor, i) => {
    const m = mes - 1 + i;
    const aba = `Gastos ${ano + Math.floor(m / 12)}`;
    porAba.set(aba, [...(porAba.get(aba) ?? []), { mes: m % 12, valor }]);
  });

  const abas: PlanoAba[] = [];
  for (const [aba, itens] of porAba) {
    const grade = lerAba(aba);
    if (!grade) return { ok: false, mensagem: `A aba "${aba}" não existe na planilha. Crie a aba antes de lançar.` };
    const subtotais = grade.flatMap((l, i) => (normalizar(l?.[0]) === "subtotal" ? [i] : []));
    if (subtotais.length < 3) return { ok: false, mensagem: `A aba "${aba}" não tem as três seções com "Subtotal".` };
    const s = ORDEM_SECOES.indexOf(p.secao);
    const de = s === 0 ? 0 : subtotais[s - 1]; // linha (0-based) antes da 1ª linha da seção
    const ate = subtotais[s];                   // linha do Subtotal
    const colunas = itens.map((it) => {
      const coluna = (grade[0] ?? []).findIndex((v, c) => c > 0 && normalizar(v) === MESES[it.mes]);
      return { coluna, valor: it.valor };
    });
    const faltando = colunas.findIndex((c) => c.coluna < 0);
    if (faltando >= 0) return { ok: false, mensagem: `A aba "${aba}" não tem a coluna de ${MESES[itens[faltando].mes]}.` };
    const ultimaColuna = Math.max(13, ...colunas.map((c) => c.coluna));
    const linhaVazia = (l: number) => Array.from({ length: ultimaColuna + 1 }, (_, c) => grade[l]?.[c]).every(vazia);

    let ultimoItem = de;
    for (let l = de + 1; l < ate; l++) if (!linhaVazia(l)) ultimoItem = l;
    if (ultimoItem + 1 < ate) {
      abas.push({ aba, linha: ultimoItem + 2, inserir: false, colunas }); // 0-based -> 1-based
    } else {
      if (ate - 1 <= de) return { ok: false, mensagem: `A seção da aba "${aba}" não tem nenhuma linha.` };
      // Insere antes da última linha da seção (ate - 1, 0-based = linha `ate` 1-based); o item fica em ate + 1.
      abas.push({ aba, linha: ate + 1, inserir: true, colunas });
    }
  }
  return { ok: true, abas };
}

// Texto da coluna A: "Presente 14/12", "Tênis 14/12 (3x)".
export function descricaoPlanilha(descricao: string, hoje: string, parcelas: number): string {
  const [, m, d] = hoje.split("-");
  const limpa = descricao.trim().replace(/^[=+\-@]+/, "").trim() || "Gasto";
  return `${limpa} ${d}/${m}${parcelas > 1 ? ` (${parcelas}x)` : ""}`;
}
