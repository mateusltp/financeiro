import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { gerarJson } from "@/lib/gemini";
import { hojeSP } from "@/lib/datas";
import { reais } from "@/lib/dinheiro";
import { INSTRUCAO_NOTIFICACAO, cartaoDaNotificacao, interpretarNotificacao, lerNotificacaoFlash } from "@/lib/notificacao/ler-notificacao";

// POST /api/notificacao   Authorization: Bearer <NOTIFICACAO_TOKEN>
// O cartão vem do "final XXXX" do texto (o ?cartao= da URL não é mais usado). Corpo: o texto da notificação (texto puro ou JSON { "texto": "..." }). Chamado pelo Atalhos do iPhone.
// Se for compra aprovada no crédito, fica pendente na guia Notificações para o Mateus escolher quem paga.
export const maxDuration = 30;

function autorizado(request: Request): boolean {
  const token = process.env.NOTIFICACAO_TOKEN;
  const recebido = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token || token.length < 20) return false;
  const a = Buffer.from(recebido), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request): Promise<Response> {
  if (!autorizado(request)) return Response.json({ ok: false, mensagem: "Não autorizado." }, { status: 401 });

  const bruto = (await request.text()).slice(0, 2000);
  let texto = bruto;
  try {
    const j = JSON.parse(bruto) as { texto?: unknown };
    if (j && typeof j.texto === "string") texto = j.texto;
  } catch {}
  texto = texto.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!texto) return Response.json({ ok: false, mensagem: "Notificação vazia." }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave) return Response.json({ ok: false, mensagem: "Servidor sem SUPABASE_SECRET_KEY." }, { status: 500 });
  const db = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });

  // A mesma notificação duas vezes (o Atalhos às vezes repete) entra uma vez.
  const desde = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const repetida = await db.from("notificacao_compra").select("id").eq("texto", texto).gte("recebida_em", desde).limit(1);
  if (repetida.data?.length) return Response.json({ ok: true, mensagem: "Já recebida." });

  // O cartão vem do "final XXXX" do texto. Final desconhecido ou ausente: não faz nada (nem chama o Gemini).
  const flash = lerNotificacaoFlash(texto, hojeSP());
  const cartao = flash ? "flash" : cartaoDaNotificacao(texto);
  if (!cartao) return Response.json({ ok: true, mensagem: "Cartão não reconhecido; ignorada." });

  let compra = flash;
  if (!compra) try {
    compra = interpretarNotificacao(await gerarJson(INSTRUCAO_NOTIFICACAO, [{ text: texto }], 20000), hojeSP());
  } catch (e) {
    return Response.json({ ok: false, mensagem: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
  if (!compra) return Response.json({ ok: true, mensagem: "Não é compra no crédito; ignorada." });

  const { error } = await db.from("notificacao_compra").insert({ cartao, texto, ...compra });
  if (error) return Response.json({ ok: false, mensagem: error.message }, { status: 500 });
  const parcelado = compra.parcelas > 1 ? ` em ${compra.parcelas}x` : "";
  return Response.json({ ok: true, mensagem: `Pendente no app: ${compra.descricao} ${reais(compra.valor)}${parcelado}.` });
}
