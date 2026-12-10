import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { NavLinks } from "./nav-links";

async function CurrentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const name = (user?.user_metadata?.name as string | undefined) ?? user?.email ?? "";
  return <span>{name}</span>;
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
        <NavLinks />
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
