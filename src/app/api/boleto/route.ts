import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { gerarJson } from "@/lib/gemini";
import { INSTRUCAO_BOLETO, interpretarBoleto, type Boleto } from "@/lib/boleto/ler-boleto";

export const maxDuration = 60;

export type RespostaBoleto = ({ ok: true } & Boleto) | { ok: false; mensagem: string };

const MAX_BYTES = 2_500_000; // já em base64 (a tela reduz antes de enviar)

// POST /api/boleto  { imagem: "data:image/jpeg;base64,..." }  →  linhas do boleto. Não grava nada.
export async function POST(request: Request): Promise<Response> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) return json({ ok: false, mensagem: "Entre de novo." }, 401);
  const { data: membro } = await supabase.from("membro").select("papel").eq("email", (user.email ?? "").toLowerCase()).maybeSingle();
  if (membro?.papel !== "mateus") return json({ ok: false, mensagem: "Sem acesso às contas." }, 403);

  const corpo = (await request.json().catch(() => null)) as { imagem?: unknown } | null;
  const m = typeof corpo?.imagem === "string" ? corpo.imagem.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!m || m[2].length > MAX_BYTES) return json({ ok: false, mensagem: "Imagem inválida ou grande demais." }, 400);

  try {
    const boleto = interpretarBoleto(await gerarJson(
      INSTRUCAO_BOLETO, [{ inlineData: { mimeType: m[1], data: m[2] } }, { text: "Leia os lançamentos deste boleto." }], 55000));
    if (!boleto) return json({ ok: false, mensagem: "Não consegui ler os lançamentos. Tente um print mais nítido." }, 200);
    return json({ ok: true, ...boleto }, 200);
  } catch (e) {
    return json({ ok: false, mensagem: e instanceof Error ? e.message : String(e) }, 502);
  }
}

const json = (corpo: RespostaBoleto, status: number) => Response.json(corpo, { status });
