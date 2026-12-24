// Semanas de cada mês (guias Nathalia e Mateus). Sem fechamento, são as segundas-feiras do mês. O botão "Fechou"
// (tabela fatura_fechada) vira o mês: o seguinte começa na primeira segunda a partir do dia do fechamento e o
// fechado termina no domingo anterior. O que o fechado tinha nas semanas cortadas vira sobra, só informativa.
import { segundaDaSemana, segundasDoMes, somarDias, somarMeses } from "@/lib/datas";

export type Fechamento = { mes: string; fechada_em: string };
// segundas: as semanas que dividem o orçamento; ate: quantas delas continuam no mês (o resto foi para o seguinte).
export type Ciclo = { segundas: string[]; ate: number; fechado: boolean };

export function inicioDoCiclo(mes: string, fechamentos: Fechamento[]): string {
  const padrao = segundasDoMes(mes)[0];
  const f = fechamentos.find((x) => x.mes === somarMeses(mes, -1));
  if (!f) return padrao;
  const segunda = segundaDaSemana(f.fechada_em);
  const depois = segunda === f.fechada_em ? segunda : somarDias(segunda, 7);
  return depois < padrao ? depois : padrao; // fechar nunca atrasa o mês seguinte
}

export function cicloDoMes(mes: string, fechamentos: Fechamento[] = []): Ciclo {
  const fim = segundasDoMes(somarMeses(mes, 1))[0];
  const segundas: string[] = [];
  for (let s = inicioDoCiclo(mes, fechamentos); s < fim; s = somarDias(s, 7)) segundas.push(s);
  const proximo = inicioDoCiclo(somarMeses(mes, 1), fechamentos);
  return {
    segundas,
    ate: Math.max(1, segundas.filter((s) => s < proximo).length),
    fechado: fechamentos.some((f) => f.mes === mes),
  };
}

// Mês que a tela abre: o do calendário, ou o seguinte quando as semanas dele já começaram.
export function mesDoCiclo(hoje: string, fechamentos: Fechamento[]): string {
  const mes = hoje.slice(0, 7);
  const proximo = somarMeses(mes, 1);
  return hoje >= inicioDoCiclo(proximo, fechamentos) ? proximo : mes;
}
