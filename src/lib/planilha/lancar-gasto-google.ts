// Escreve e apaga na Planilha Google os gastos lançados pelo chat. Só roda no servidor.
import { PlanilhaGoogle, letra } from "@/lib/google/sheets";
import { normalizar, type Grade } from "./ler";
import { planejarLancamento, type PedidoPlanilha } from "./lancar-gasto";

// O que foi escrito, para o Desfazer achar a linha de volta.
export type Escrito = { aba: string; linha: number; descricao: string; colunas: number[] };

function idPlanilha(): string {
  const id = process.env.DRIVE_ID_PLANILHA_CASA;
  if (!id) throw new Error("Falta a variável DRIVE_ID_PLANILHA_CASA.");
  return id;
}

export async function escreverNaPlanilha(p: PedidoPlanilha): Promise<Escrito[]> {
  const sheets = new PlanilhaGoogle(idPlanilha());
  const ids = await sheets.abas();
  const grades = new Map<string, Grade>();
  // Lê só as abas que o lançamento usa (no máximo duas: o ano e o seguinte, em parcelado longo, até 48x).
  const ano = Number(p.mesPlanilha.slice(0, 4));
  const ultimoMes = Number(p.mesPlanilha.slice(5, 7)) - 1 + p.parcelas - 1;
  for (let a = ano; a <= ano + Math.floor(ultimoMes / 12); a++) {
    const aba = `Gastos ${a}`;
    if (ids.has(aba)) grades.set(aba, await sheets.ler(aba));
  }
  const plano = planejarLancamento((aba) => grades.get(aba), p);
  if (!plano.ok) throw new Error(plano.mensagem);

  const escritos: Escrito[] = [];
  let inserida: { sheetId: number; linha: number } | null = null;
  try {
    for (const a of plano.abas) {
      if (a.inserir) {
        await sheets.inserirLinhaAntes(ids.get(a.aba)!, a.linha - 1);
        inserida = { sheetId: ids.get(a.aba)!, linha: a.linha };
        // A linha do item ainda tem o item antigo (que foi copiado para cima): limpa A..M antes de escrever.
        await sheets.limpar([{ aba: a.aba, intervalo: `A${a.linha}:M${a.linha}` }]);
      }
      await sheets.escrever([
        { aba: a.aba, intervalo: `A${a.linha}`, valores: [[p.descricao]] },
        ...a.colunas.map((c) => ({ aba: a.aba, intervalo: `${letra(c.coluna)}${a.linha}`, valores: [[c.valor / 100]] })),
      ]);
      inserida = null;
      escritos.push({ aba: a.aba, linha: a.linha, descricao: p.descricao, colunas: a.colunas.map((c) => c.coluna) });
    }
  } catch (e) {
    // Desfaz o que já foi escrito; uma linha inserida pela metade é removida (o item antigo ficou na de cima).
    if (inserida) await sheets.excluirLinha(inserida.sheetId, inserida.linha).catch(() => {});
    await apagarDaPlanilha(escritos).catch(() => {});
    throw e;
  }
  return escritos;
}

// Apaga o que foi escrito. Se alguém mexeu na planilha e a linha mudou de lugar, procura a descrição na aba.
export async function apagarDaPlanilha(escritos: Escrito[]): Promise<void> {
  if (!escritos.length) return;
  const sheets = new PlanilhaGoogle(idPlanilha());
  for (const e of escritos) {
    const colunaA = await sheets.ler(e.aba, "A1:A400");
    const igual = (l: number) => normalizar(colunaA[l - 1]?.[0]) === normalizar(e.descricao);
    let linha = e.linha;
    if (!igual(linha)) {
      const achadas = colunaA.flatMap((_, i) => (igual(i + 1) ? [i + 1] : []));
      if (achadas.length !== 1) {
        throw new Error(`Não achei a linha "${e.descricao}" na aba ${e.aba}. Apague na planilha.`);
      }
      linha = achadas[0];
    }
    await sheets.limpar([`A${linha}`, ...e.colunas.map((c) => `${letra(c)}${linha}`)].map((intervalo) => ({ aba: e.aba, intervalo })));
  }
}
