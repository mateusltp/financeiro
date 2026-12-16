import type { Metadata } from "next";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
// import { mesLongo, somarMeses } from "@/lib/datas";
import { hojeSP, mesLongo } from "@/lib/datas";
import { mesFaturaAberta } from "@/lib/fatura-aberta";
import { ChatGastos } from "./chat";
// import { ImportarPrint } from "./importar-print"; // importar print escondido por enquanto
import { Notificacoes, type Pendente } from "./notificacoes";

export const metadata: Metadata = { title: "Adicionar" };

// Guia "+": tudo o que adiciona gastos. Compras das notificações do iPhone, print da fatura e o chat (texto ou microfone).
export default function AdicionarPage() {
  return (
    <>
      <header className="page-header compacto">
        <div className="eyebrow">Lançamento rápido</div>
        <h1>Adicionar</h1>
      </header>
      <Suspense fallback={null}>
        <PendentesDasNotificacoes />
      </Suspense>
      {/* Importar print da fatura escondido por enquanto (as compras chegam pelas notificações). Para voltar:
          descomente o import acima, a função Print comentada abaixo (com os imports de datas) e a linha abaixo.
      <Suspense fallback={null}><Print /></Suspense> */}
      <ChatGastos />
    </>
  );
}


/* // Os meses que o print pode receber: os que já existem nas contas, mais o seguinte ao último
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
  const opcoes = meses.map((m) => ({ valor: m, nome: mesLongo(m) + (mesesCasa.includes(m) ? "" : " (novo)") }));
  return <ImportarPrint mes={mes} meses={opcoes} />;
} */

// Compras que chegaram pelas notificações do banco e ainda esperam decisão (mais antigas primeiro).
async function PendentesDasNotificacoes() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("notificacao_compra")
    .select("id, cartao, data, descricao, valor, texto")
    .eq("situacao", "pendente").order("recebida_em").limit(50);
  if (error) return null; // tabela ainda não criada ou sem acesso: a guia continua funcionando
  const pendentes = (data ?? []).map((n) => ({ ...n, valor: Number(n.valor) })) as Pendente[];
  const hoje = hojeSP();
  const aberta = await mesFaturaAberta(supabase, hoje).catch(() => ({ mes: hoje.slice(0, 7), fechou: false }));
  return <Notificacoes pendentes={pendentes} fatura={{ nome: mesLongo(aberta.mes), fechou: aberta.fechou, fechada: mesLongo(hoje.slice(0, 7)) }} />;
}
