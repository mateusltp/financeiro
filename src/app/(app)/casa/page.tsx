import type { Metadata } from "next";
import { Suspense } from "react";
import { PainelCasa } from "./painel";

export const metadata: Metadata = { title: "Casa" };

export default function CasaPage({ searchParams }: PageProps<"/casa">) {
  return (
    <>
      <header className="page-header">
        <h1>Casa</h1>
      </header>
      <Suspense fallback={<p className="muted">Carregando a casa...</p>}>
        <PainelCasa searchParams={searchParams} />
      </Suspense>
    </>
  );
}
