"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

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
  // No celular o menu do Mateus não cabe: o que passa de Nathalia, Casa, + e Avisos vai para o "Mais".
  const noMais = (href: string) => mateus && !["/nathalia", "/casa", "/chat", "/notificacoes"].includes(href);
  const [aberto, setAberto] = useState(false);
  return (
    <nav aria-label="Painéis financeiros">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={[link.classe, noMais(link.href) && "nav-extra", aberto && "aberto"].filter(Boolean).join(" ") || undefined}
          onClick={() => setAberto(false)}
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
      {/* Tocar fora fecha o "Mais". */}
      {aberto && <div className="nav-fundo" aria-hidden="true" onClick={() => setAberto(false)} />}
      {mateus && (
        <button type="button" className="nav-mais-menu" aria-expanded={aberto} onClick={() => setAberto(!aberto)}
          aria-current={links.some((l) => noMais(l.href) && pathname.startsWith(l.href)) ? "page" : undefined}>
          <span className="nav-icon" aria-hidden="true">⋯</span>
          <span className="nav-label">Mais</span>
        </button>
      )}
    </nav>
  );
}
