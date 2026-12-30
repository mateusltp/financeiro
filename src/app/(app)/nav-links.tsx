"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// "+" (Adicionar) fica no meio: no celular vira o botão redondo em destaque na barra de baixo.
type ItemNav = { href: string; icon: string; label: string; curto?: string; classe?: string };
const LINKS: ItemNav[] = [
  { href: "/nathalia", icon: "N", label: "Nathalia" },
  { href: "/casa", icon: "C", label: "Casa" },
  { href: "/chat", icon: "+", label: "Adicionar", classe: "nav-mais" },
  { href: "/notificacoes", icon: "🔔", label: "Notificações", curto: "Avisos" },
  { href: "/fatura", icon: "F", label: "Fatura" },
];
// Mateus, Pagamentos, Contas e Configurações: só o Mateus. A bolinha verde da guia Notificações mostra quantas compras esperam.
const SO_MATEUS: ItemNav[] = [
  { href: "/mateus", icon: "M", label: "Mateus" },
  { href: "/pagamentos", icon: "✓", label: "Pagamentos", curto: "Pagar" },
  { href: "/contas", icon: "$", label: "Contas" },
  { href: "/configuracoes", icon: "⚙", label: "Configurações", curto: "Config." },
];

export function NavLinks({ mateus = false, pendentes = 0 }: { mateus?: boolean; pendentes?: number }) {
  const pathname = usePathname();
  const links = mateus ? [...LINKS, ...SO_MATEUS] : LINKS;
  return (
    <nav aria-label="Painéis financeiros">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={link.classe}
          aria-current={pathname.startsWith(link.href) ? "page" : undefined}
        >
          <span className="nav-icon" aria-hidden="true">
            {link.icon}
            {link.href === "/notificacoes" && pendentes > 0 && <span className="nav-bolinha">{pendentes > 9 ? "9+" : pendentes}</span>}
          </span>
          <span className="nav-label">
            <span className="nav-longo">{link.label}</span>
            <span className="nav-curto">{link.curto ?? link.label}</span>
          </span>
          {link.href === "/notificacoes" && pendentes > 0 && <span className="sr-only">{pendentes} compra(s) esperando</span>}
        </Link>
      ))}
    </nav>
  );
}
