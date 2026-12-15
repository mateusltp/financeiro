import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { hojeSP, somarMeses } from "@/lib/datas";
import { ChatGastos } from "./chat";
import { ImportarPrint } from "./importar-print";

// Guia "+": tudo o que adiciona gastos. O chat (texto ou microfone) e a importação de print da fatura.
export default function AdicionarPage() {
  return (
    <>
      <header className="page-header compacto">
        <div className="eyebrow">Lançamento rápido</div>
        <h1>Adicionar</h1>
      </header>
      <Suspense fallback={null}>
        <Print />
      </Suspense>
      <ChatGastos />
    </>
  );
}

const nomeMes = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

// Os meses que o print pode receber: os que já existem nas contas, mais o seguinte ao último
// e o que a Nathalia paga agora (mesma lista da tela Contas). Por padrão, o mês seguinte ao atual.
async function Print() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (!membro) return null;

  const [casaQ, gastosQ] = await Promise.all([
    supabase.from("casa_mes").select("mes").order("mes"),
    supabase.from("gastos_casal_mes").select("mes").order("mes"),
  ]);
  if (casaQ.error || gastosQ.error) return <p className="notice" data-error="true">{(casaQ.error ?? gastosQ.error)!.message}</p>;
  const mesesCasa = (casaQ.data ?? []).map((m) => m.mes as string);
  const atual = hojeSP().slice(0, 7);
  const ultimo = mesesCasa.at(-1) ?? atual;
  const meses = [...new Set([...mesesCasa, ...(gastosQ.data ?? []).map((m) => m.mes as string),
    somarMeses(ultimo, 1), somarMeses(atual, 1)])].sort().reverse();
  const mes = somarMeses(atual, 1);
  const opcoes = meses.map((m) => ({ valor: m, nome: nomeMes(m) + (mesesCasa.includes(m) ? "" : " (novo)") }));
  return <ImportarPrint mes={mes} meses={opcoes} />;
}
