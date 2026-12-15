// Peças de tela usadas em mais de uma guia.

export function Card({ rotulo, valor, nota, destaque, alerta, acao }: {
  rotulo: string; valor: string; nota?: string; destaque?: boolean; alerta?: boolean; acao?: React.ReactNode;
}) {
  return (
    <div className={["card", destaque && "featured", alerta && "alerta"].filter(Boolean).join(" ")}>
      <span>{rotulo}</span>
      {acao}
      <strong>{valor}</strong>
      {nota && <small>{nota}</small>}
    </div>
  );
}

export function Erro({ texto }: { texto: string }) {
  return <p className="notice" data-error="true" role="alert">Não foi possível carregar os dados: {texto}</p>;
}
