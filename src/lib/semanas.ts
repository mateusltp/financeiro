// Semanas de cada mês (guias Nathalia e Mateus). O mês fica aberto até apertarem "Fechou" (tabela fatura_fechada):
// - o seguinte começa no próprio dia do fechamento (a 1ª semana vai até o domingo da 1ª segunda a partir desse dia);
// - o fechado termina na véspera, e o que sobrar é só informativo;
// - aberto depois da última segunda do mês, ganha semanas extras, sem cota nova.
// Antes de dezembro/2026 vale o calendário (segundas-feiras do mês).
import { segundaDaSemana, segundasDoMes, somarDias, somarMeses } from "@/lib/datas";

export const PRIMEIRO_MES = "2026-12";

export type Fechamento = { mes: string; fechada_em: string };
export type Semana = { inicio: string; fim: string };
export type Ciclo = {
  semanas: Semana[]; // todas, inclusive as cortadas pelo fechamento (entram na sobra)
  cotas: number; // em quantas das primeiras o orçamento é dividido
  ate: number; // quantas aparecem na tela
  fechado: boolean;
  comecou: boolean; // o mês anterior já fechou (ou é anterior à regra)
  porFechamento: boolean; // começou pelo "Fechou" do anterior (e não pelo calendário)
};

const fechamentoDe = (mes: string, fechamentos: Fechamento[]) =>
  mes < PRIMEIRO_MES ? undefined : fechamentos.find((f) => f.mes === mes);

// Mês em andamento: o primeiro que ainda não fechou.
export function mesAberto(fechamentos: Fechamento[]): string {
  let mes = PRIMEIRO_MES;
  while (fechamentoDe(mes, fechamentos)) mes = somarMeses(mes, 1);
  return mes;
}

export function inicioDoCiclo(mes: string, fechamentos: Fechamento[]): string {
  return fechamentoDe(somarMeses(mes, -1), fechamentos)?.fechada_em ?? segundasDoMes(mes)[0];
}

export function cicloDoMes(mes: string, hoje: string, fechamentos: Fechamento[]): Ciclo {
  const domingo = (dia: string) => somarDias(segundaDaSemana(dia), 6);
  const inicio = inicioDoCiclo(mes, fechamentos);
  const proximo = segundasDoMes(somarMeses(mes, 1))[0];
  // A 1ª semana vai do início até o domingo da 1ª segunda a partir dele; depois, uma por segunda do mês.
  let segunda = segundaDaSemana(inicio);
  if (segunda < inicio) segunda = somarDias(segunda, 7);
  const semanas: Semana[] = [{ inicio, fim: segunda < proximo ? somarDias(segunda, 6) : domingo(inicio) }];
  for (let s = somarDias(segunda, 7); s < proximo; s = somarDias(s, 7)) semanas.push({ inicio: s, fim: somarDias(s, 6) });
  const cotas = semanas.length;
  const fechado = fechamentoDe(mes, fechamentos)?.fechada_em;
  const aberto = mesAberto(fechamentos);

  if (mes >= PRIMEIRO_MES && mes <= aberto) {
    const limite = fechado ? somarDias(fechado, -1) : hoje;
    for (let s = somarDias(semanas[semanas.length - 1].fim, 1); s <= limite; s = somarDias(s, 7)) {
      semanas.push({ inicio: s, fim: somarDias(s, 6) });
    }
  }
  let ate = semanas.length;
  if (fechado) {
    ate = Math.max(1, semanas.filter((s) => s.inicio < fechado).length);
    const vespera = somarDias(fechado, -1);
    const ultima = semanas[ate - 1];
    if (vespera >= ultima.inicio && vespera < ultima.fim) semanas[ate - 1] = { ...ultima, fim: vespera };
  }
  return { semanas, cotas, ate, fechado: Boolean(fechado), comecou: mes <= aberto,
    porFechamento: Boolean(fechamentoDe(somarMeses(mes, -1), fechamentos)) };
}

// O mês acabou: fechado, ou (antes da regra) já passou a última semana.
export const encerrado = (mes: string, hoje: string, c: Ciclo) =>
  c.fechado || (mes < PRIMEIRO_MES && hoje > c.semanas[c.ate - 1].fim);

// Mês em que uma compra conta, pela data: do fechamento em diante é do mês seguinte. Vale para o cartão do Mateus,
// que não tem fatura no app (no da Nathalia a compra vai sempre para o mês em aberto).
export function mesDaData(data: string, fechamentos: Fechamento[]): string {
  if (data.slice(0, 7) < PRIMEIRO_MES) return data.slice(0, 7);
  let mes = mesAberto(fechamentos);
  while (mes > PRIMEIRO_MES && data < inicioDoCiclo(mes, fechamentos)) mes = somarMeses(mes, -1);
  return mes;
}
