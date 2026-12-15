import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Meu financeiro", template: "%s · Meu financeiro" },
  description: "Planejar. Cuidar. Viver.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // a barra de baixo respeita a área do gesto no iPhone
  themeColor: "#087c66",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
