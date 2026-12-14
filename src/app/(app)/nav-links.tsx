"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type ItemNav = { href: string; icon: string; label: string; nome?: string };
const LINKS: ItemNav[] = [
  { href: "/nathalia", icon: "N", label: "Nathalia" },
  { href: "/chat", icon: "+", label: "+", nome: "Adicionar" },
  { href: "/casa", icon: "C", label: "Casa" },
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
          aria-current={pathname.startsWith(link.href) ? "page" : undefined}
          aria-label={link.nome}
        >
          <span className="nav-icon" aria-hidden="true">{link.icon}</span>
          {link.label !== link.icon && link.label}
        </Link>
      ))}
    </nav>
  );
}
