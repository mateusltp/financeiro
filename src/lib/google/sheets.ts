// Lê e escreve numa Planilha Google pela API do Sheets, com a mesma conta de serviço do Drive.
// A conta de serviço precisa ser Editora da planilha, e a Google Sheets API ativada no projeto do Google Cloud.
// Só roda no servidor.
import { tokenGoogle } from "./drive";
import type { Grade } from "@/lib/planilha/ler";

const ESCOPO_SHEETS = "https://www.googleapis.com/auth/spreadsheets";
const API = "https://sheets.googleapis.com/v4/spreadsheets";

// Coluna 0-based -> letra (0 = A). As abas Gastos vão até a coluna N.
export const letra = (coluna: number) => String.fromCharCode(65 + coluna);
const intervalo = (aba: string, r: string) => `'${aba.replace(/'/g, "''")}'!${r}`;

export class PlanilhaGoogle {
  private token: Promise<string> | null = null;
  private id: string;
  constructor(id: string) {
    this.id = id;
  }

  private async chamar<T>(caminho: string, init: RequestInit = {}): Promise<T> {
    this.token ??= tokenGoogle(ESCOPO_SHEETS);
    const r = await fetch(`${API}/${encodeURIComponent(this.id)}${caminho}`, {
      ...init,
      headers: { authorization: `Bearer ${await this.token}`, "content-type": "application/json" },
      cache: "no-store",
    });
    if (!r.ok) {
      let detalhe = "";
      try {
        detalhe = String(((await r.json()) as { error?: { message?: string } }).error?.message ?? "").slice(0, 160);
      } catch {}
      if (r.status === 403) throw new Error(`Sem permissão para editar a planilha. A conta de serviço é Editora dela? ${detalhe}`);
      throw new Error(`Planilha Google: erro ${r.status}. ${detalhe}`);
    }
    return (await r.json()) as T;
  }

  // Nome da aba -> sheetId (necessário para inserir linha).
  async abas(): Promise<Map<string, number>> {
    const r = await this.chamar<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
      `?fields=${encodeURIComponent("sheets.properties(sheetId,title)")}`);
    return new Map((r.sheets ?? []).map((s) => [s.properties.title, s.properties.sheetId]));
  }

  // Valores já calculados (resultado das fórmulas), linhas e colunas a partir de A1.
  async ler(aba: string, r = "A1:N400"): Promise<Grade> {
    const q = await this.chamar<{ values?: Grade }>(
      `/values/${encodeURIComponent(intervalo(aba, r))}?valueRenderOption=UNFORMATTED_VALUE`);
    return q.values ?? [];
  }

  // Grava valores como estão (RAW): texto nunca vira fórmula.
  async escrever(dados: { aba: string; intervalo: string; valores: (string | number)[][] }[]): Promise<void> {
    if (!dados.length) return;
    await this.chamar(`/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "RAW",
        data: dados.map((d) => ({ range: intervalo(d.aba, d.intervalo), values: d.valores })),
      }),
    });
  }

  async limpar(faixas: { aba: string; intervalo: string }[]): Promise<void> {
    if (!faixas.length) return;
    await this.chamar(`/values:batchClear`, {
      method: "POST",
      body: JSON.stringify({ ranges: faixas.map((f) => intervalo(f.aba, f.intervalo)) }),
    });
  }

  async excluirLinha(sheetId: number, linha: number): Promise<void> {
    await this.chamar(`:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: [{ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: linha - 1, endIndex: linha } } }],
      }),
    });
  }

  // Insere uma linha vazia antes da linha `linha` (1-based), com a formatação da linha de cima,
  // e copia para ela a linha que foi empurrada para baixo (fórmulas ajustadas pelo próprio Sheets).
  // Usado quando a seção não tem linha vazia: a soma do Subtotal cresce porque a linha entra dentro do intervalo.
  async inserirLinhaAntes(sheetId: number, linha: number): Promise<void> {
    const i = linha - 1; // 0-based
    await this.chamar(`:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: [
          { insertDimension: { range: { sheetId, dimension: "ROWS", startIndex: i, endIndex: i + 1 }, inheritFromBefore: i > 0 } },
          { copyPaste: {
            source: { sheetId, startRowIndex: i + 1, endRowIndex: i + 2, startColumnIndex: 0, endColumnIndex: 14 },
            destination: { sheetId, startRowIndex: i, endRowIndex: i + 1, startColumnIndex: 0, endColumnIndex: 14 },
            pasteType: "PASTE_NORMAL",
          } },
        ],
      }),
    });
  }
}
