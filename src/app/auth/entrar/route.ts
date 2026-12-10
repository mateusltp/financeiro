import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAllowedEmail } from "@/lib/auth";

// Login com e-mail e senha (conta criada pelo Mateus no painel do Supabase).
// Mesma regra do login com Google: só entra quem está em ALLOWED_EMAILS.
export async function POST(request: NextRequest) {
  const { origin } = request.nextUrl;
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const senha = String(form.get("senha") ?? "");
  const voltar = (erro: string) => NextResponse.redirect(`${origin}/login?erro=${erro}`, 303);

  if (!email || !senha) return voltar("senha-invalida");
  // Confere a lista antes de falar com o Supabase: e-mail de fora nem tenta.
  if (!isAllowedEmail(email)) return voltar("senha-invalida");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) return voltar("senha-invalida");
  if (!isAllowedEmail(data.user?.email)) {
    await supabase.auth.signOut();
    return voltar("nao-autorizado");
  }
  return NextResponse.redirect(`${origin}/`, 303);
}
