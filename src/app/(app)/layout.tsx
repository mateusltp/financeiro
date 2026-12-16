import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { NavLinks } from "./nav-links";

async function CurrentUser() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const name = (user?.user_metadata?.name as string | undefined) ?? user?.email ?? "";
  return <span>{name}</span>;
}

// Notificações, Contas e Configurações só aparecem para o Mateus.
async function NavDoUsuario() {
  // Sem isto o Next tenta pré-renderizar e acha o Date.now() do Supabase (erro no dev).
  await connection();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  const mateus = data?.papel === "mateus";
  // Bolinha verde da guia Notificações: compras esperando decisão (sem a tabela, ou com erro, some).
  const { count } = mateus
    ? await supabase.from("notificacao_compra").select("id", { count: "exact", head: true }).eq("situacao", "pendente")
    : { count: 0 };
  return <NavLinks mateus={mateus} pendentes={count ?? 0} />;
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">F</div>
          <div>
            Meu financeiro<small>Planejar. Cuidar. Viver.</small>
          </div>
        </div>
        <Suspense fallback={<NavLinks />}>
          <NavDoUsuario />
        </Suspense>
        <div className="sidebar-foot">
          <Suspense>
            <CurrentUser />
          </Suspense>
          <form action="/auth/sair" method="post">
            <button type="submit">Sair</button>
          </form>
        </div>
      </aside>
      <main>{children}</main>
    </>
  );
}
