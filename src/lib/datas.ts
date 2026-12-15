// Datas como texto ISO ('AAAA-MM-DD') e meses como 'AAAA-MM', sempre em UTC,
// para não depender do fuso do servidor. Porte de legacy/Codigo.gs.

export const MES_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;

export function hojeSP(agora = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

function valorData(data: string): Date {
  const d = new Date(data + "T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== data) {
    throw new Error("Data inválida: " + data);
  }
  return d;
}

export function somarDias(data: string, dias: number): string {
  const d = valorData(data);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function segundaDaSemana(data: string): string {
  const dia = valorData(data).getUTCDay();
  return somarDias(data, -((dia + 6) % 7));
}

// Segundas-feiras que caem dentro do mês.
export function segundasDoMes(mes: string): string[] {
  if (!MES_RE.test(mes)) throw new Error("Mês inválido: " + mes);
  const r: string[] = [];
  let dia = mes + "-01";
  while (valorData(dia).getUTCDay() !== 1) dia = somarDias(dia, 1);
  while (dia.slice(0, 7) === mes) {
    r.push(dia);
    dia = somarDias(dia, 7);
  }
  return r;
}

export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 15));
  return d.toISOString().slice(0, 7);
}

// "dez. de 2026"
export function mesCurto(mes: string): string {
  return new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" });
}

// "dezembro de 2026"
export function mesLongo(mes: string): string {
  return new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
}

// "2026-12-15" -> "15/12/2026"
export const dataBR = (d: string) => d.split("-").reverse().join("/");
