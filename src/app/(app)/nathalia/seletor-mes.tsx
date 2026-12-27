"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

export type VisaoNathalia = "semanas" | "casal";

// Mês com os botões da fatura ao lado e, depois, a troca entre o planejamento das semanas e os gastos do casal.
export function SeletorMes({ mes, visao = "semanas", acoes }: {
  mes: string; visao?: VisaoNathalia; acoes?: React.ReactNode;
}) {
  const router = useRouter();
  const url = (m: string, v: VisaoNathalia) => `/nathalia?mes=${m}${v === "casal" ? "&visao=casal" : ""}`;
  return (
    <div className="actions seletor-mes">
      <div className="mes-linha">
        <input
          type="month"
          aria-label="Mês"
          value={mes}
          onChange={(e) => e.target.value && router.push(url(e.target.value, visao))}
        />
        {acoes}
      </div>
      <div className="subtabs" role="group" aria-label="Visões da Nathalia">
        {([["semanas", "Semanas"], ["casal", "Gastos do casal"]] as const).map(([v, nome]) => (
          <Link key={v} href={url(mes, v)} className={v === visao ? "active" : undefined}
            aria-current={v === visao ? "page" : undefined}>
            {nome}
          </Link>
        ))}
      </div>
    </div>
  );
}
