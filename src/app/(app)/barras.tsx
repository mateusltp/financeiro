import { reais } from "@/lib/dinheiro";

// Barras horizontais proporcionais ao maior valor (Casa e Fatura).
export function Barras({ itens }: { itens: { rotulo: string; valor: number }[] }) {
  const maximo = Math.max(1, ...itens.map((i) => Math.abs(i.valor)));
  return (
    <div>
      {itens.map((i, k) => (
        <div className="bar-row" key={k}>
          <span>{i.rotulo}</span>
          <div className="track" aria-hidden="true"><div className="bar" style={{ width: `${(Math.abs(i.valor) / maximo) * 100}%` }} /></div>
          <span className="bar-value">{reais(i.valor)}</span>
        </div>
      ))}
    </div>
  );
}
