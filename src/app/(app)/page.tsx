import { redirect } from "next/navigation";

// A guia da Nathalia é a padrão ao abrir, como no app antigo.
export default function Home() {
  redirect("/nathalia");
}
