import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { AtualizarDados } from "./atualizar-dados";
import { SincronizarAgora } from "./sincronizar-agora";

export default function AtualizarPage() {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Só para o Mateus</div>
        <h1>Atualizar dados</h1>
        <p className="muted">
          Suba a planilha de contas de casa e/ou a base do aplicativo (.xlsx). O arquivo é lido aqui no navegador;
          antes de gravar você vê o que muda.
        </p>
      </header>
      <Suspense fallback={<p className="muted">Carregando...</p>}>
        <SoMateus />
      </Suspense>
    </>
  );
}

async function SoMateus() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (data?.papel !== "mateus") {
    return <p className="notice">Só o Mateus atualiza os dados da planilha.</p>;
  }
  return (
    <>
      <SincronizarAgora />
      <AtualizarDados />
    </>
  );
}
