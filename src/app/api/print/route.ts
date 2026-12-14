import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { gerarJson, type ParteGemini } from "@/lib/gemini";
import { INSTRUCAO_PRINT, interpretarPrint, mesmaDescricao, type CompraPrint } from "@/lib/print/ler-print";
import { hojeSP, somarMeses } from "@/lib/datas";

// Ler vários prints com imagem pode demorar.
export const maxDuration = 60;

export type CompraLida = CompraPrint & {
  // Já classificada num print anterior: o destino escolhido e em que contas entrou.
  conhecida: { destino: string; mes: string } | null;
  // Gasto do casal com o mesmo valor nas contas do mês (talvez lançado pelo chat).
  parecida: string | null;
};
export type RespostaPrint =
  | { ok: true; mesFatura: string | null; compras: CompraLida[]; avisos: string[] }
  | { ok: false; mensagem: string };

const MAX_IMAGENS = 8;
const MAX_BYTES = 2_500_000; // por imagem, já em base64 (a tela reduz antes de enviar)

// POST /api/print  { imagens: ["data:image/jpeg;base64,..."], cartao, mes }  →  compras lidas. Não grava nada.
export async function POST(request: Request): Promise<Response> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) return json({ ok: false, mensagem: "Entre de novo." }, 401);
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user.email ?? "").toLowerCase()).maybeSingle();
  if (membro?.papel !== "mateus") return json({ ok: false, mensagem: "Só o Mateus importa prints." }, 403);

  let corpo: { imagens?: unknown; cartao?: unknown; mes?: unknown };
  try {
    corpo = await request.json();
  } catch {
    return json({ ok: false, mensagem: "Pedido inválido." }, 400);
  }
  const cartao = corpo.cartao === "nathalia" ? "nathalia" : "mateus";
  const mesPadrao = typeof corpo.mes === "string" && /^20\d{2}-\d{2}$/.test(corpo.mes) ? corpo.mes : somarMeses(hojeSP().slice(0, 7), 1);
  const imagens = Array.isArray(corpo.imagens) ? corpo.imagens : [];
  if (!imagens.length) return json({ ok: false, mensagem: "Escolha pelo menos um print." }, 400);
  if (imagens.length > MAX_IMAGENS) return json({ ok: false, mensagem: `No máximo ${MAX_IMAGENS} prints por vez.` }, 400);
  const partes: ParteGemini[] = [];
  for (const img of imagens) {
    const m = typeof img === "string" ? img.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!m || m[2].length > MAX_BYTES) return json({ ok: false, mensagem: "Imagem inválida ou grande demais." }, 400);
    partes.push({ inlineData: { mimeType: m[1], data: m[2] } });
  }
  partes.push({ text: "Leia as compras destes prints da fatura." });

  let leitura;
  try {
    leitura = interpretarPrint(await gerarJson(INSTRUCAO_PRINT, partes, 55000), mesPadrao);
  } catch (e) {
    return json({ ok: false, mensagem: e instanceof Error ? e.message : String(e) }, 502);
  }
  if (!leitura.compras.length) {
    return json({ ok: false, mensagem: leitura.avisos[0] ?? "Não achei compras nesses prints." }, 200);
  }

  // Compras já vistas (mesma regra do banco) e gastos parecidos nas contas do mês.
  const mes = leitura.mesFatura ?? mesPadrao;
  const datas = [...new Set(leitura.compras.map((c) => c.data))];
  const [vistasQ, gastosQ] = await Promise.all([
    supabase.from("print_compra").select("data, descricao, valor, parcelas, destino, mes").eq("cartao", cartao).in("data", datas),
    supabase.from("gastos_casal_item").select("descricao, valor, origem").eq("mes", mes),
  ]);
  if (vistasQ.error || gastosQ.error) return json({ ok: false, mensagem: (vistasQ.error ?? gastosQ.error)!.message }, 500);
  const compras: CompraLida[] = leitura.compras.map((c) => {
    const vista = (vistasQ.data ?? []).find((v) => v.data === c.data && Number(v.valor) === c.valor
      && v.parcelas === c.parcelas && mesmaDescricao(v.descricao, c.descricao));
    const parecida = (gastosQ.data ?? []).find((g) => Number(g.valor) === c.valor && g.origem !== "print");
    return {
      ...c,
      conhecida: vista ? { destino: vista.destino, mes: vista.mes } : null,
      parecida: !vista && parecida ? parecida.descricao : null,
    };
  });
  return json({ ok: true, mesFatura: leitura.mesFatura, compras, avisos: leitura.avisos }, 200);
}

const json = (corpo: RespostaPrint, status: number) => Response.json(corpo, { status });
