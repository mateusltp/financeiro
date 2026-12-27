import type { Metadata } from "next";
import { Suspense } from "react";
import { Painel } from "./painel";

export const metadata: Metadata = { title: "Nathalia" };

export default function NathaliaPage({ searchParams }: PageProps<"/nathalia">) {
  return (
    <>
      <header className="page-header nathalia">
        <div className="eyebrow">Seu dinheiro, com clareza</div>
        <h1>Olá, Nathalia</h1>
        <p className="muted">Seus gastos, suas escolhas e um plano para cada semana.</p>
      </header>
      <Suspense fallback={<p className="muted">Carregando gastos e planejamento...</p>}>
        <Painel searchParams={searchParams} />
      </Suspense>
    </>
  );
}
