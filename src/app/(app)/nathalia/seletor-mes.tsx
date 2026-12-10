"use client";

import { useRouter } from "next/navigation";

export function SeletorMes({ mes }: { mes: string }) {
  const router = useRouter();
  return (
    <div className="actions">
      <label>
        Mês
        <input
          type="month"
          value={mes}
          onChange={(e) => e.target.value && router.push(`/nathalia?mes=${e.target.value}`)}
        />
      </label>
      <button type="button" onClick={() => router.refresh()}>Atualizar</button>
    </div>
  );
}
