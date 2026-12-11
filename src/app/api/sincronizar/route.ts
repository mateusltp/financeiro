import { sincronizarDoDrive } from "@/lib/planilha/sincronizar";

// GET /api/sincronizar: chamado pela Vercel Cron (vercel.json) uma vez por dia.
// A Vercel manda "Authorization: Bearer <CRON_SECRET>"; sem isso, ninguém roda.
export const maxDuration = 60;

export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const resultados = await sincronizarDoDrive();
  const ok = resultados.every((r) => !("erro" in r));
  console.log("sincronizar", JSON.stringify(resultados));
  return Response.json({ ok, resultados }, { status: ok ? 200 : 500 });
}
