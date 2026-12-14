"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/nathalia", icon: "N", label: "Nathalia" },
  { href: "/chat", icon: "✎", label: "Chat" },
  { href: "/casa", icon: "C", label: "Casa" },
  { href: "/fatura", icon: "F", label: "Fatura" },
];
const SO_MATEUS = [
  { href: "/contas", icon: "$", label: "Contas" },
  { href: "/configuracoes", icon: "⚙", label: "Configurações" },
];

export function NavLinks({ mateus = false }: { mateus?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Painéis financeiros">
      {[...LINKS, ...(mateus ? SO_MATEUS : [])].map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={pathname.startsWith(link.href) ? "page" : undefined}
        >
          <span className="nav-icon" aria-hidden="true">{link.icon}</span>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
