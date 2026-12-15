"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// "+" (Adicionar) fica no meio: no celular vira o botão redondo em destaque na barra de baixo.
type ItemNav = { href: string; icon: string; label: string; classe?: string };
const LINKS: ItemNav[] = [
  { href: "/nathalia", icon: "N", label: "Nathalia" },
  { href: "/casa", icon: "C", label: "Casa" },
  { href: "/chat", icon: "+", label: "Adicionar", classe: "nav-mais" },
  { href: "/fatura", icon: "F", label: "Fatura" },
  { href: "/contas", icon: "$", label: "Contas" },
];
const SO_MATEUS: ItemNav[] = [{ href: "/configuracoes", icon: "⚙", label: "Configurações" }];

export function NavLinks({ mateus = false }: { mateus?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Painéis financeiros">
      {[...LINKS, ...(mateus ? SO_MATEUS : [])].map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={link.classe}
          aria-current={pathname.startsWith(link.href) ? "page" : undefined}
        >
          <span className="nav-icon" aria-hidden="true">{link.icon}</span>
          <span className="nav-label">{link.label}</span>
        </Link>
      ))}
    </nav>
  );
}
