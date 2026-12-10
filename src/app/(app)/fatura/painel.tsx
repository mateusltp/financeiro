import { createClient } from "@/lib/supabase/server";
import type { ItemFatura, TipoItem } from "@/lib/fatura/ler-fatura";
import { ImportarFatura } from "./importar";
import { Lancamentos } from "./lancamentos";

export async function PainelFatura({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const faturasQ = await supabase.from("fatura").select("mes, vencimento, total, itens").order("mes", { ascending: false });
  if (faturasQ.error) return <Erro texto={faturasQ.error.message} />;
  const faturas = (faturasQ.data ?? []).map((f) => ({ mes: f.mes as string, vencimento: f.vencimento as string, total: Number(f.total) }));

  const pedido = typeof params.mes === "string" ? params.mes : "";
  const mes = faturas.some((f) => f.mes === pedido) ? pedido : faturas[0]?.mes ?? "";

  let itens: ItemFatura[] = [];
  if (mes) {
    const itensQ = await supabase.from("fatura_item")
      .select("data_compra, descricao, categoria, tipo, valor, cartao_final, titular, parcela")
      .eq("mes", mes).order("data_compra", { ascending: false }).order("id");
    if (itensQ.error) return <Erro texto={itensQ.error.message} />;
    itens = (itensQ.data ?? []).map((i) => ({
      data: i.data_compra as string, descricao: i.descricao as string, categoria: i.categoria as string,
      tipo: i.tipo as TipoItem, valor: Number(i.valor), cartao: i.cartao_final as string,
      titular: i.titular as string, parcela: (i.parcela as string | null) ?? "",
    }));
  }

  return (
    <>
      <ImportarFatura mesesExistentes={faturas.map((f) => f.mes)} />
      {mes ? (
        // key: ao trocar de mês os filtros recomeçam vazios.
        <Lancamentos key={mes} mes={mes} faturas={faturas} itens={itens} />
      ) : (
        <p className="notice">Nenhuma fatura importada ainda. Escolha o PDF acima.</p>
      )}
    </>
  );
}

function Erro({ texto }: { texto: string }) {
  return <p className="notice" data-error="true" role="alert">Não foi possível carregar os dados: {texto}</p>;
}
