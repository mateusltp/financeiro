import { dataBR, mesLongo } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";

// Quanto sobrou (ou faltou) no mês encerrado ou com a fatura fechada. Só informa: não passa para o mês seguinte.
export function SobraDoMes({ mes, sobra, encerrado, fechado, ultimoDia }: {
  mes: string; sobra: number; encerrado: boolean; fechado: boolean; ultimoDia: string;
}) {
  if (!encerrado && !fechado) return null;
  const nome = mesLongo(mes);
  return (
    <p className="notice" role="status">
      {encerrado
        ? <>Em {nome} {sobra < 0 ? "faltaram" : "sobraram"} <strong>{reais(Math.abs(sobra))}</strong>.</>
        : <>A fatura fechou: {nome} vai até {dataBR(ultimoDia)}. Por enquanto, {sobra < 0 ? "faltam" : "sobram"}{" "}
          <strong>{reais(Math.abs(sobra))}</strong> no mês.</>}
      {" "}Esse valor não passa para o mês seguinte.
    </p>
  );
}
