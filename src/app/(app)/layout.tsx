import { cache, Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { NavLinks } from "./nav-links";

// Uma consulta só por pedido, usada pelo menu e pelo rodapé.
const usuarioAtual = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
});

async function CurrentUser() {
  await connection();
  const user = await usuarioAtual();
  const name = (user?.user_metadata?.name as string | undefined) ?? user?.email ?? "";
  return <span>{name}</span>;
}

// Contas e Configurações só aparecem para o Mateus.
async function NavDoUsuario() {
  // Sem isto o Next tenta pré-renderizar e acha o Date.now() do Supabase (erro no dev).
  await connection();
  const supabase = await createClient();
  const user = await usuarioAtual();
  // Bolinha verde da guia Notificações: compras esperando decisão (sem a tabela, ou com erro, some).
  const [{ data }, { count }] = await Promise.all([
    supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle(),
    supabase.from("notificacao_compra").select("id", { count: "exact", head: true }).eq("situacao", "pendente"),
  ]);
  const mateus = data?.papel === "mateus";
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
