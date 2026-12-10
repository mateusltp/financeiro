import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";
import { entenderGasto } from "@/lib/chat/entender-gasto";

// POST /api/chat  { texto }  →  o que o Gemini entendeu. Não grava nada.
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedEmail(user.email)) {
    return Response.json({ ok: false, mensagem: "Entre de novo para usar o chat." }, { status: 401 });
  }
  let texto = "";
  try {
    texto = String(((await request.json()) as { texto?: unknown }).texto ?? "");
  } catch {
    return Response.json({ ok: false, mensagem: "Mensagem inválida." }, { status: 400 });
  }
  try {
    return Response.json(await entenderGasto(texto));
  } catch (e) {
    return Response.json({ ok: false, mensagem: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
