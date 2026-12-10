// Compara o que veio da planilha com o que está no banco, mês a mês, para a prévia do upload.
// Só os meses novos ou alterados são mandados para gravar; subir o mesmo arquivo de novo não muda nada.
import type { CasaMes, GastosCasalMes, ResumoMes } from "./ler";

export type Situacao = "novo" | "alterado" | "igual";
export type Mudanca<T> = { mes: string; situacao: Situacao; detalhes: string[]; dado: T };

// O que o banco tem, no mesmo formato do leitor (vem dos selects com tabelas filhas).
export type ResumoBanco = ResumoMes & { fatura_planilha: number | null };

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const r$ = (c: number | null | undefined) => (c == null ? "vazio" : brl.format(c / 100));

function campo(detalhes: string[], nome: string, antes: number | null | undefined, depois: number | null | undefined) {
  if ((antes ?? null) !== (depois ?? null)) detalhes.push(`${nome}: ${r$(antes)} → ${r$(depois)}`);
}

// Compara listas pela forma canônica (a chave inclui a ordem/posição); descreve quantos itens mudaram.
function lista<T>(detalhes: string[], nome: string, antes: T[], depois: T[], chave: (x: T) => string) {
  const a = antes.map(chave).sort();
  const d = depois.map(chave).sort();
  if (JSON.stringify(a) === JSON.stringify(d)) return;
  const setA = new Set(a);
  const setD = new Set(d);
  const novos = d.filter((x) => !setA.has(x)).length;
  const saiu = a.filter((x) => !setD.has(x)).length;
  const alterados = Math.min(novos, saiu); // um item que mudou aparece como "saiu um, entrou outro"
  const partes = [alterados && `${alterados} alterado(s)`, novos - alterados && `${novos - alterados} novo(s)`,
    saiu - alterados && `${saiu - alterados} removido(s)`].filter(Boolean);
  detalhes.push(`${nome}: ${a.length} → ${d.length} itens${partes.length ? ` (${partes.join(", ")})` : " (itens repetidos mudaram)"}`);
}

function porMes<T extends { mes: string }>(l: T[]) {
  return new Map(l.map((x) => [x.mes, x]));
}

// Meses que estão no banco mas não vieram no arquivo: ficam como estão.
export function soNoBanco(banco: { mes: string }[], arquivo: { mes: string }[]): string[] {
  const doArquivo = new Set(arquivo.map((m) => m.mes));
  return banco.map((m) => m.mes).filter((m) => !doArquivo.has(m)).sort();
}

export function compararCasa(arquivo: CasaMes[], banco: CasaMes[]): Mudanca<CasaMes>[] {
  const b = porMes(banco);
  return arquivo.map((m) => {
    const antes = b.get(m.mes);
    if (!antes) return { mes: m.mes, situacao: "novo", detalhes: [`custo total ${r$(m.custo_total)}`], dado: m };
    const det: string[] = [];
    campo(det, "Renda Mateus", antes.renda_mateus, m.renda_mateus);
    campo(det, "Renda Nathalia", antes.renda_nathalia, m.renda_nathalia);
    campo(det, "Custo total", antes.custo_total, m.custo_total);
    campo(det, "Parte Mateus", antes.parte_mateus, m.parte_mateus);
    campo(det, "Parte Nathalia", antes.parte_nathalia, m.parte_nathalia);
    lista(det, "Despesas", antes.despesas, m.despesas, (x) => `${x.ordem}|${x.descricao}|${x.valor}`);
    lista(det, "Mercado", antes.mercado, m.mercado, (x) => `${x.ordem}|${x.data ?? ""}|${x.valor}|${x.local ?? ""}`);
    lista(det, "Consolidado", antes.consolidado, m.consolidado, (x) => `${x.posicao}|${x.chave}|${x.rotulo}|${x.valor}`);
    return { mes: m.mes, situacao: det.length ? "alterado" : "igual", detalhes: det, dado: m };
  });
}

export function compararGastos(arquivo: GastosCasalMes[], banco: GastosCasalMes[]): Mudanca<GastosCasalMes>[] {
  const b = porMes(banco);
  return arquivo.map((m) => {
    const antes = b.get(m.mes);
    if (!antes) return { mes: m.mes, situacao: "novo", detalhes: [`${m.itens.length} itens (${m.aba})`], dado: m };
    const det: string[] = [];
    if (antes.formato !== m.formato || antes.aba !== m.aba) det.push(`Formato: ${antes.aba} ${antes.formato} → ${m.aba} ${m.formato}`);
    campo(det, "Total da planilha", antes.total_planilha, m.total_planilha);
    lista(det, "Itens", antes.itens, m.itens, (x) => `${x.secao}|${x.ordem}|${x.descricao}|${x.valor}`);
    return { mes: m.mes, situacao: det.length ? "alterado" : "igual", detalhes: det, dado: m };
  });
}

// Resumo: a fatura atual só é trocada se a planilha mudou desde o último upload (mesma regra do banco).
export type MudancaResumo = Mudanca<ResumoMes> & {
  fatura: { troca: boolean; antes: number | null; depois: number | null; doApp: number } | null;
};

export function compararResumo(arquivo: ResumoMes[], banco: ResumoBanco[]): MudancaResumo[] {
  const b = porMes(banco);
  return arquivo.map((m) => {
    const antes = b.get(m.mes);
    if (!antes) return { mes: m.mes, situacao: "novo", detalhes: [`fatura atual ${r$(m.fatura_atual)}`], dado: m, fatura: null };
    const det: string[] = [];
    campo(det, "Salário", antes.salario, m.salario);
    campo(det, "Guardado", antes.guardado, m.guardado);
    campo(det, "Despesas de casa", antes.despesas_casa, m.despesas_casa);
    let fatura: MudancaResumo["fatura"] = null;
    if ((m.fatura_atual ?? null) !== (antes.fatura_planilha ?? null)) {
      // O que o app mudou desde o último upload e vai ser substituído.
      const doApp = (antes.fatura_atual ?? 0) - (antes.fatura_planilha ?? antes.fatura_atual ?? 0);
      fatura = { troca: true, antes: antes.fatura_atual, depois: m.fatura_atual, doApp };
      if ((antes.fatura_atual ?? null) !== (m.fatura_atual ?? null)) {
        det.push(`Fatura atual: ${r$(antes.fatura_atual)} → ${r$(m.fatura_atual)}` +
          (doApp ? ` (substitui ${r$(doApp)} lançados no app desde o último upload)` : ""));
      } else {
        det.push("Fatura atual: mesmo valor do app (só marca como vindo da planilha)");
      }
    }
    return { mes: m.mes, situacao: det.length ? "alterado" : "igual", detalhes: det, dado: m, fatura };
  });
}

// ===== Do banco para o formato do leitor (linhas do select com as tabelas filhas embutidas) =====
type Linha = Record<string, unknown>;
const n = (v: unknown) => (v == null ? null : Number(v));
const filhos = (l: Linha, k: string) => (l[k] as Linha[] | null) ?? [];

export function casaDoBanco(linhas: Linha[]): CasaMes[] {
  return linhas.map((m) => ({
    mes: m.mes as string, renda_mateus: n(m.renda_mateus), renda_nathalia: n(m.renda_nathalia), custo_total: n(m.custo_total),
    parte_mateus: n(m.parte_mateus), parte_nathalia: n(m.parte_nathalia), linha_planilha: Number(m.linha_planilha),
    despesas: filhos(m, "casa_despesa").map((d) => ({ ordem: Number(d.ordem), descricao: d.descricao as string, valor: Number(d.valor) })),
    mercado: filhos(m, "casa_mercado").map((d) => ({
      ordem: Number(d.ordem), data: (d.data as string | null) ?? null, valor: Number(d.valor), local: (d.local as string | null) ?? null,
    })),
    consolidado: filhos(m, "casa_consolidado").map((d) => ({
      posicao: Number(d.posicao), chave: d.chave as CasaMes["consolidado"][number]["chave"], rotulo: d.rotulo as string, valor: Number(d.valor),
    })),
  }));
}

export function gastosDoBanco(linhas: Linha[]): GastosCasalMes[] {
  return linhas.map((m) => ({
    mes: m.mes as string, aba: m.aba as string, formato: m.formato as GastosCasalMes["formato"], total_planilha: n(m.total_planilha),
    itens: filhos(m, "gastos_casal_item").map((i) => ({
      secao: i.secao as GastosCasalMes["itens"][number]["secao"], ordem: Number(i.ordem), descricao: i.descricao as string, valor: Number(i.valor),
    })),
  }));
}

export function resumoDoBanco(linhas: Linha[]): ResumoBanco[] {
  return linhas.map((r) => ({
    mes: r.mes as string, salario: n(r.salario), guardado: n(r.guardado), fatura_atual: n(r.fatura_atual),
    despesas_casa: n(r.despesas_casa), fatura_planilha: n(r.fatura_planilha),
  }));
}

export const SELECT_CASA = "mes, renda_mateus, renda_nathalia, custo_total, parte_mateus, parte_nathalia, linha_planilha, " +
  "casa_despesa(ordem, descricao, valor), casa_mercado(ordem, data, valor, local), casa_consolidado(posicao, chave, rotulo, valor)";
export const SELECT_GASTOS = "mes, aba, formato, total_planilha, gastos_casal_item(secao, ordem, descricao, valor)";
export const SELECT_RESUMO = "mes, salario, guardado, fatura_atual, despesas_casa, fatura_planilha";
