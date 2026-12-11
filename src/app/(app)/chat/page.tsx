import { ChatGastos } from "./chat";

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
