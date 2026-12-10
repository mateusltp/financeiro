"use client";

import { useRouter } from "next/navigation";

export function SeletorMesCasa({ mes, meses, visao }: { mes: string; meses: { valor: string; nome: string }[]; visao: string }) {
  const router = useRouter();
  return (
    <div className="actions">
      <label>
        Mês
        <select value={mes} onChange={(e) => router.push(`/casa?mes=${e.target.value}&visao=${visao}`)}>
          {meses.map((m) => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
        </select>
      </label>
      <button type="button" onClick={() => router.refresh()}>Atualizar</button>
    </div>
  );
}
