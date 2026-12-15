import type { Metadata } from "next";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { Backup } from "./backup";

export const metadata: Metadata = { title: "Configurações" };

export default function ConfiguracoesPage() {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Só para o Mateus</div>
        <h1>Configurações</h1>
        <p className="muted">Baixar um backup do banco. As contas da casa são editadas na tela Contas.</p>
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
      <h2 className="secao-config">Backup</h2>
      <Backup />
    </>
  );
}
