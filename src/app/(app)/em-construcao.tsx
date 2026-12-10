export function EmConstrucao({ title, description }: { title: string; description: string }) {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Seu dinheiro, com clareza</div>
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </header>
      <section className="panel">
        <p className="muted">
          Esta tela ainda está sendo migrada do app antigo. Por enquanto, use o app do Apps Script.
        </p>
      </section>
    </>
  );
}
