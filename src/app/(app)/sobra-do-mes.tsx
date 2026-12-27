import { mesLongo } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";

// Quanto sobrou (ou faltou) no mês encerrado. Só informa: não passa para o mês seguinte.
export function SobraDoMes({ mes, sobra }: { mes: string; sobra: number }) {
  return (
    <p className="notice" role="status">
      Em {mesLongo(mes)} {sobra < 0 ? "faltaram" : "sobraram"} <strong>{reais(Math.abs(sobra))}</strong>.
      {" "}Esse valor não passa para o mês seguinte.
    </p>
  );
}
