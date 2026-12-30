import type { Metadata } from "next";
import { Suspense } from "react";
import { PainelFatura } from "./painel";

export const metadata: Metadata = { title: "Fatura" };

export default function FaturaPage({ searchParams }: PageProps<"/fatura">) {
  return (
    <>
      <header className="page-header">
        <h1>Fatura do cartão</h1>
      </header>
      <Suspense fallback={<p className="muted">Carregando as faturas...</p>}>
        <PainelFatura searchParams={searchParams} />
      </Suspense>
    </>
  );
}
