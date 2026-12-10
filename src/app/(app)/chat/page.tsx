import { ChatGastos } from "./chat";

export default function ChatPage() {
  return (
    <>
      <header className="page-header">
        <div className="eyebrow">Lançamento rápido</div>
        <h1>Chat de lançamentos</h1>
        <p className="muted">Escreva o gasto em uma frase e ele entra na fatura atual depois que você confirmar.</p>
      </header>
      <ChatGastos />
    </>
  );
}
