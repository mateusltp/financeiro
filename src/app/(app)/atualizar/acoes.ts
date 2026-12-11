"use server";

import { createClient } from "@/lib/supabase/server";
import { sincronizarDoDrive, type ResultadoSincronizacao } from "@/lib/planilha/sincronizar";

// "Sincronizar agora": a mesma rotina da Vercel Cron, disparada pelo Mateus na tela Atualizar dados.
export async function sincronizarAgora(): Promise<{ ok: true; resultado: ResultadoSincronizacao } | { ok: false; erro: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data } = await supabase.from("membro").select("papel").eq("email", (user?.email ?? "").toLowerCase()).maybeSingle();
  if (data?.papel !== "mateus") return { ok: false, erro: "Só o Mateus sincroniza a planilha." };
  try {
    return { ok: true, resultado: await sincronizarDoDrive() };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
}
