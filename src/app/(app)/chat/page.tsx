import { ChatGastos } from "./chat";

// Lançar escreve na planilha Google e sincroniza com o banco: pode levar alguns segundos.
export const maxDuration = 60;

export default function ChatPage() {
  return (
    <>
      <header className="page-header compacto">
        <div className="eyebrow">Lançamento rápido</div>
        <h1>Chat de lançamentos</h1>
      </header>
      <ChatGastos />
    </>
  );
}
