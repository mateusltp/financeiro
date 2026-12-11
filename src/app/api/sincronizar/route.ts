import { sincronizarDoDrive } from "@/lib/planilha/sincronizar";

// GET /api/sincronizar: chamado pela Vercel Cron (vercel.json) uma vez por dia.
// Sincroniza só a planilha de contas de casa. A Vercel manda "Authorization: Bearer <CRON_SECRET>";
// sem isso, ninguém roda.
export const maxDuration = 60;

export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return Response.json({ ok: false }, { status: 401 });
  }
  try {
    const resultado = await sincronizarDoDrive();
    console.log("sincronizar", JSON.stringify(resultado));
    return Response.json({ ok: true, resultado });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error("sincronizar", erro);
    return Response.json({ ok: false, erro }, { status: 500 });
  }
}
