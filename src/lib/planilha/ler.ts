// Leitura das planilhas do Mateus, seguindo as regras de legacy/Codigo.gs.
// Não depende de biblioteca: recebe cada aba como uma grade de valores já calculados
// (o resultado das fórmulas), para rodar igual no navegador e no Node.
// Dinheiro sai sempre em centavos inteiros.

export type Celula = number | string | Date | boolean | null | undefined;
export type Grade = Celula[][]; // grade[linha][coluna], começando em 0
export type Pasta = Record<string, Grade>;

export const MESES = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

export function normalizar(valor: Celula): string {
  return String(valor ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .trim().toLowerCase();
}

// Reais (número, possivelmente com dízima de fórmula) -> centavos inteiros.
export function centavos(valor: Celula): number | null {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return null;
  const c = Math.round((valor + Math.sign(valor) * Number.EPSILON) * 100);
  return Number.isSafeInteger(c) ? c : null;
}

function texto(valor: Celula): string {
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor ?? "").trim();
}

function dataIso(valor: Celula): string | null {
  return valor instanceof Date ? valor.toISOString().slice(0, 10) : null;
}

const metade = (c: number) => Math.round(Math.abs(c) / 2) * Math.sign(c);
const cel = (g: Grade, l: number, c: number): Celula => g[l]?.[c];

// ===================== Aba Casa =====================

export type CasaMes = {
  mes: string;
  renda_mateus: number | null;
  renda_nathalia: number | null;
  custo_total: number | null;
  parte_mateus: number | null;
  parte_nathalia: number | null;
  linha_planilha: number;
  despesas: { ordem: number; descricao: string; valor: number }[];
  mercado: { ordem: number; data: string | null; valor: number; local: string | null }[];
  consolidado: { posicao: number; chave: "casa" | "cartao" | "extra" | "pix"; rotulo: string; valor: number }[];
};

// Cabeçalho do bloco: data formatada como mmmm/d ("janeiro/27"): o dia faz papel de ano.
function mesDoCabecalho(valor: Celula): string | null {
  if (valor instanceof Date) {
    const ano = 2000 + valor.getUTCDate();
    return `${ano}-${String(valor.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  const m = normalizar(valor).match(/^([a-z]+)\s*\/\s*(\d{2}|\d{4})$/);
  const i = m ? MESES.indexOf(m[1]) : -1;
  if (!m || i < 0) return null;
  const ano = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return `${ano}-${String(i + 1).padStart(2, "0")}`;
}

export function lerCasa(grade: Grade): { meses: CasaMes[]; avisos: string[] } {
  const avisos: string[] = [];
  const inicios: { linha: number; mes: string }[] = [];
  grade.forEach((_, l) => {
    const mes = mesDoCabecalho(cel(grade, l, 0));
    if (!mes) return;
    const anterior = inicios[inicios.length - 1];
    if (anterior && anterior.mes === mes && anterior.linha === l - 1) return; // cabeçalho em 2 linhas
    if (inicios.some((i) => i.mes === mes)) {
      avisos.push(`Casa: mês ${mes} repetido na linha ${l + 1}; ignorado.`);
      return;
    }
    inicios.push({ linha: l, mes });
  });
  if (!inicios.length) throw new Error("Casa: nenhum bloco mensal (como janeiro/27) encontrado na coluna A.");

  const meses = inicios.map((inicio, b) => {
    const fim = b + 1 < inicios.length ? inicios[b + 1].linha : grade.length;
    const r: CasaMes = {
      mes: inicio.mes, renda_mateus: null, renda_nathalia: null, custo_total: null,
      parte_mateus: null, parte_nathalia: null, linha_planilha: inicio.linha + 1,
      despesas: [], mercado: [], consolidado: [],
    };
    let fechado = false;
    let soma = 0;
    let comoE: [number | null, number | null] | null = null;
    for (let l = inicio.linha; l < fim; l++) {
      const a = normalizar(cel(grade, l, 0));
      const b2 = normalizar(cel(grade, l, 1));
      if (a === "renda") {
        r.renda_mateus = centavos(cel(grade, l, 2));
        r.renda_nathalia = centavos(cel(grade, l, 3));
      } else if (a === "custo total") {
        fechado = true;
        r.custo_total = centavos(cel(grade, l, 1));
      } else if (!fechado && a && a !== "%" && !mesDoCabecalho(cel(grade, l, 0))) {
        const v = centavos(cel(grade, l, 1));
        if (v) {
          soma += v;
          r.despesas.push({ ordem: r.despesas.length + 1, descricao: texto(cel(grade, l, 0)), valor: v });
        }
      }
      if (b2 === "como deveria ser") {
        r.parte_mateus = centavos(cel(grade, l, 2));
        r.parte_nathalia = centavos(cel(grade, l, 3));
      } else if (b2 === "como e") {
        comoE = [centavos(cel(grade, l, 2)), centavos(cel(grade, l, 3))];
      }
      // Compras de mercado: colunas H (data), I (valor), J (local).
      const vm = centavos(cel(grade, l, 8));
      if (vm && l > inicio.linha) {
        r.mercado.push({
          ordem: r.mercado.length + 1, data: dataIso(cel(grade, l, 7)), valor: vm,
          local: texto(cel(grade, l, 9)) || null,
        });
      }
      // Consolidado: colunas L (rótulo) e M (valor), identificado pela posição.
      const rotulo = texto(cel(grade, l, 11));
      const posicao = l - inicio.linha;
      const valor = centavos(cel(grade, l, 12)) ?? 0;
      if (normalizar(rotulo) === "pix") r.consolidado.push({ posicao, chave: "pix", rotulo, valor });
      else if (posicao === 2 && rotulo) r.consolidado.push({ posicao, chave: "casa", rotulo, valor });
      else if (posicao === 3 && rotulo) r.consolidado.push({ posicao, chave: "cartao", rotulo, valor });
      else if (posicao > 3 && rotulo) r.consolidado.push({ posicao, chave: "extra", rotulo, valor });
    }
    if (r.parte_mateus === null && comoE) [r.parte_mateus, r.parte_nathalia] = comoE;
    if (!fechado) avisos.push(`Casa ${r.mes}: bloco sem linha "Custo total".`);
    else if (r.custo_total !== null && Math.abs(r.custo_total - soma) > 2) {
      avisos.push(`Casa ${r.mes}: soma das despesas (${soma}) difere do Custo total (${r.custo_total}).`);
    }
    const pix = r.consolidado.find((c) => c.chave === "pix");
    const linhas = r.consolidado.filter((c) => c.chave !== "pix").reduce((t, c) => t + c.valor, 0);
    if (pix && Math.abs(pix.valor - linhas) > 2) {
      avisos.push(`Casa ${r.mes}: total Pix (${pix.valor}) difere da soma das linhas (${linhas}).`);
    }
    return r;
  });
  return { meses, avisos };
}

// ===================== Abas Gastos AAAA =====================

export type GastosCasalMes = {
  mes: string;
  aba: string;
  formato: "secoes" | "antigo";
  total_planilha: number | null;
  itens: { secao: "compras" | "cartao_mateus" | "cartao_nathalia" | "extra"; ordem: number; descricao: string; valor: number }[];
};

// Total que a Nathalia paga, pela regra do app antigo.
export function totalGastosCasal(m: GastosCasalMes): number {
  const soma = (secao: string) => m.itens.filter((i) => i.secao === secao).reduce((t, i) => t + i.valor, 0);
  if (m.formato === "secoes") {
    return metade(soma("compras")) + soma("cartao_mateus") - metade(soma("cartao_nathalia"));
  }
  return metade(soma("compras")) + soma("extra");
}

export function lerGastos(nome: string, grade: Grade): { meses: GastosCasalMes[]; avisos: string[] } {
  const ano = nome.match(/^Gastos (20\d{2})$/)?.[1];
  if (!ano) throw new Error(`Aba ${nome}: nome fora do padrão "Gastos AAAA".`);
  const avisos: string[] = [];
  const achar = (t: string) => grade.findIndex((linha) => normalizar(linha?.[0]) === t);
  const subtotais = grade.flatMap((linha, l) => (normalizar(linha?.[0]) === "subtotal" ? [l] : []));
  const formato = subtotais.length >= 3 ? "secoes" : "antigo";
  let blocos: { secao: GastosCasalMes["itens"][number]["secao"]; de: number; ate: number }[];
  let linhaTotal: number;
  if (formato === "secoes") {
    const limites = [0, ...subtotais];
    const secoes = ["compras", "cartao_mateus", "cartao_nathalia"] as const;
    blocos = secoes.map((secao, s) => ({ secao, de: limites[s] + 1, ate: limites[s + 1] }));
    linhaTotal = achar("total");
  } else {
    const total = achar("total"), sub = achar("nath (subtotal)"), fim = achar("nath (total)");
    if (total < 0 || sub < 0 || fim < 0) throw new Error(`Aba ${nome}: estrutura não reconhecida.`);
    blocos = [{ secao: "compras", de: 1, ate: total }, { secao: "extra", de: sub + 1, ate: fim }];
    linhaTotal = fim;
  }

  const meses: GastosCasalMes[] = [];
  MESES.forEach((nomeMes, i) => {
    const coluna = (grade[0] ?? []).findIndex((v, c) => c > 0 && normalizar(v) === nomeMes);
    if (coluna < 0) {
      avisos.push(`Aba ${nome}: coluna de ${nomeMes} não encontrada.`);
      return;
    }
    const m: GastosCasalMes = {
      mes: `${ano}-${String(i + 1).padStart(2, "0")}`, aba: nome, formato,
      total_planilha: linhaTotal >= 0 ? centavos(cel(grade, linhaTotal, coluna)) : null, itens: [],
    };
    for (const bloco of blocos) {
      let ordem = 0;
      for (let l = bloco.de; l < bloco.ate; l++) {
        const descricao = texto(cel(grade, l, 0));
        const valor = centavos(cel(grade, l, coluna));
        if (descricao && valor) m.itens.push({ secao: bloco.secao, ordem: ++ordem, descricao, valor });
      }
    }
    const calculado = totalGastosCasal(m);
    if (m.total_planilha !== null && Math.abs(calculado - m.total_planilha) > 2) {
      avisos.push(`${nome}, ${nomeMes}: total calculado (${calculado}) difere do total da planilha (${m.total_planilha}).`);
    }
    meses.push(m);
  });
  return { meses, avisos };
}

// ===================== Aba Resumo (base do app) =====================

export type ResumoMes = {
  mes: string; salario: number | null; guardado: number | null;
  fatura_atual: number | null; despesas_casa: number | null;
};

export function lerResumo(grade: Grade): { meses: ResumoMes[]; avisos: string[] } {
  const esperado = ["competencia", "salario", "guardado", "faturaatual", "despesascasa"];
  if (esperado.some((h, c) => normalizar(cel(grade, 0, c)) !== h)) {
    throw new Error("Resumo: cabeçalho diferente do esperado (Competencia, Salario, Guardado, FaturaAtual, DespesasCasa).");
  }
  const avisos: string[] = [];
  const meses: ResumoMes[] = [];
  for (let l = 1; l < grade.length; l++) {
    const a = cel(grade, l, 0);
    const mes = a instanceof Date ? a.toISOString().slice(0, 7) : texto(a);
    if (!mes) continue;
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) {
      avisos.push(`Resumo, linha ${l + 1}: competência "${mes}" inválida; ignorada.`);
      continue;
    }
    if (meses.some((m) => m.mes === mes)) throw new Error(`Resumo: mais de uma linha para ${mes}.`);
    meses.push({
      mes, salario: centavos(cel(grade, l, 1)), guardado: centavos(cel(grade, l, 2)),
      fatura_atual: centavos(cel(grade, l, 3)), despesas_casa: centavos(cel(grade, l, 4)),
    });
  }
  return { meses, avisos };
}

// ===================== Planilha de contas de casa =====================

export function lerPlanilhaCasa(pasta: Pasta) {
  if (!pasta.Casa) throw new Error('Aba "Casa" não encontrada. Confira se é a planilha de contas de casa.');
  const casa = lerCasa(pasta.Casa);
  const avisos = [...casa.avisos];
  const gastos: GastosCasalMes[] = [];
  // Só as abas no formato atual (2026 em diante); Gastos 2025 fica só na planilha.
  for (const nome of Object.keys(pasta).filter((n) => /^Gastos 20\d{2}$/.test(n) && n >= "Gastos 2026").sort()) {
    const r = lerGastos(nome, pasta[nome]);
    gastos.push(...r.meses);
    avisos.push(...r.avisos);
  }
  return { casa: casa.meses, gastos, avisos };
}
