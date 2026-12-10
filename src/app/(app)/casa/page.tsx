import { Suspense } from "react";
import { PainelCasa } from "./painel";

export default function CasaPage({ searchParams }: PageProps<"/casa">) {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Seu dinheiro, com clareza</div>
        <h1>Painel da casa</h1>
        <p className="muted">Uma visão dos gastos compartilhados, direto da sua planilha.</p>
      </header>
      <Suspense fallback={<p className="muted">Carregando a casa...</p>}>
        <PainelCasa searchParams={searchParams} />
      </Suspense>
    </>
  );
}
