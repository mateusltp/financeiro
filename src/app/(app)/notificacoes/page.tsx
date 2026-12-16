import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, mesLongo } from "@/lib/datas";
import { mesFaturaAberta } from "@/lib/fatura-aberta";
import { Notificacoes, type Pendente } from "./lista";

export const metadata: Metadata = { title: "Notificações" };

// Compras que chegaram pelas notificações do banco no iPhone do Mateus e esperam decisão (só o Mateus vê esta guia).
export default function NotificacoesPage() {
  return (
    <>
      <header className="page-header compacto">
        <div className="eyebrow">Compras do banco</div>
        <h1>Notificações</h1>
      </header>
      <Suspense fallback={<p className="muted">Carregando...</p>}>
        <Pendentes />
      </Suspense>
    </>
  );
}

async function Pendentes() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (membro?.papel !== "mateus") redirect("/nathalia");

  const { data, error } = await supabase.from("notificacao_compra")
    .select("id, cartao, data, descricao, valor, texto")
    .eq("situacao", "pendente").order("recebida_em").limit(50);
  if (error) return <p className="notice" data-error="true" role="alert">Não foi possível carregar: {error.message}</p>;
  const pendentes = (data ?? []).map((n) => ({ ...n, valor: Number(n.valor) })) as Pendente[];
  const hoje = hojeSP();
  const aberta = await mesFaturaAberta(supabase, hoje).catch(() => ({ mes: hoje.slice(0, 7), fechou: false }));
  return <Notificacoes pendentes={pendentes} fatura={{ nome: mesLongo(aberta.mes), fechou: aberta.fechou, fechada: mesLongo(hoje.slice(0, 7)) }} />;
}
