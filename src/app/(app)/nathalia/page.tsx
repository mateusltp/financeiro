import type { Metadata } from "next";
import { Suspense } from "react";
import { Painel } from "./painel";

export const metadata: Metadata = { title: "Nathalia" };

export default function NathaliaPage({ searchParams }: PageProps<"/nathalia">) {
  return (
    <>
      <header className="page-header">
        <h1>Olá, Nathalia</h1>
      </header>
      <Suspense fallback={<p className="muted">Carregando gastos e planejamento...</p>}>
        <Painel searchParams={searchParams} />
      </Suspense>
    </>
  );
}
