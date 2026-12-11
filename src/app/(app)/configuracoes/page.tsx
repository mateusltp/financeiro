import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { AtualizarDados } from "./atualizar-dados";
import { SincronizarAgora } from "./sincronizar-agora";
import { Backup } from "./backup";

export default function ConfiguracoesPage() {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Só para o Mateus</div>
        <h1>Configurações</h1>
        <p className="muted">Atualizar os dados da planilha de contas de casa e baixar um backup do banco.</p>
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
    return <p className="notice">Só o Mateus mexe nas configurações.</p>;
  }
  return (
    <>
      <h2 className="secao-config">Atualizar dados</h2>
      <p className="muted">
        Suba a planilha de contas de casa (.xlsx). O arquivo é lido aqui no navegador; antes de gravar você vê o que muda.
      </p>
      <SincronizarAgora />
      <AtualizarDados />
      <h2 className="secao-config">Backup</h2>
      <Backup />
    </>
  );
}
