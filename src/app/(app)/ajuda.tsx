// "?" que abre a explicação de uma tela ou bloco, para o texto não ficar sempre à vista.
export function Ajuda({ children }: { children: React.ReactNode }) {
  return (
    <details className="ajuda">
      <summary aria-label="Ajuda" title="Ajuda">?</summary>
      <p>{children}</p>
    </details>
  );
}
