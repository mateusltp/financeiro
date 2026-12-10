// Converte uma pasta do exceljs na Grade que o leitor (ler.ts) entende.
// Usado no navegador (tela Atualizar dados) e no script de importação inicial.
// Sem imports com "@/": o script roda direto no Node.
import type { Workbook, Worksheet, Row, Cell } from "exceljs";
import type { Celula, Grade, Pasta } from "./ler"; // só tipos: o Node apaga, não precisa de .ts

// Fórmulas trazem {formula, result}; texto rico vem em pedaços.
function valor(v: unknown): Celula {
  if (v == null || v instanceof Date || ["number", "string", "boolean"].includes(typeof v)) return v as Celula;
  const o = v as Record<string, unknown>;
  if ("result" in o) return valor(o.result);
  if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join("");
  if ("text" in o) return String(o.text);
  return null;
}

export function pastaDoWorkbook(wb: Workbook): Pasta {
  const pasta: Pasta = {};
  wb.eachSheet((ws: Worksheet) => {
    const grade: Grade = [];
    ws.eachRow({ includeEmpty: true }, (row: Row, n: number) => {
      const linha: Celula[] = [];
      row.eachCell({ includeEmpty: false }, (c: Cell, col: number) => { linha[col - 1] = valor(c.value); });
      grade[n - 1] = linha;
    });
    for (let i = 0; i < grade.length; i++) grade[i] ??= [];
    pasta[ws.name] = grade;
  });
  return pasta;
}
