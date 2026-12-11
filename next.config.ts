import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // A tela "Atualizar dados" virou parte de Configurações.
  async redirects() {
    return [{ source: "/atualizar", destination: "/configuracoes", permanent: true }];
  },
};

export default nextConfig;
