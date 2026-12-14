// Baixa arquivos do Google Drive com uma conta de serviço, sem biblioteca extra.
// A conta de serviço só enxerga os arquivos compartilhados com o e-mail dela.
// Variável GOOGLE_SERVICE_ACCOUNT_JSON: o conteúdo inteiro do .json da chave (só no servidor).
import { createSign } from "node:crypto";

type ContaServico = { client_email: string; private_key: string; token_uri?: string };

const ESCOPO_DRIVE = "https://www.googleapis.com/auth/drive.readonly";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function conta(): ContaServico {
  const bruto = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!bruto) throw new Error("Falta a variável GOOGLE_SERVICE_ACCOUNT_JSON.");
  try {
    const c = JSON.parse(bruto) as ContaServico;
    if (!c.client_email || !c.private_key) throw new Error();
    return c;
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON não é o .json da chave da conta de serviço.");
  }
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

// Token de acesso da conta de serviço para um escopo (Drive só leitura, ou Sheets para escrever).
export async function tokenGoogle(escopo: string): Promise<string> {
  const c = conta();
  const uri = c.token_uri ?? "https://oauth2.googleapis.com/token";
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: c.client_email, scope: escopo, aud: uri, iat: agora, exp: agora + 600,
  }))}`;
  const assinatura = createSign("RSA-SHA256").update(corpo).sign(c.private_key);
  const r = await fetch(uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${corpo}.${b64url(assinatura)}`,
    }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Google recusou a conta de serviço (${r.status}).`);
  return ((await r.json()) as { access_token: string }).access_token;
}

export type ArquivoDrive = { nome: string; bytes: ArrayBuffer; modificado: string };

// Planilha Google é exportada como .xlsx; arquivo .xlsx é baixado como está.
export async function baixarComoXlsx(id: string): Promise<ArquivoDrive> {
  const auth = { authorization: `Bearer ${await tokenGoogle(ESCOPO_DRIVE)}` };
  const api = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`;
  const meta = await fetch(`${api}?fields=name,mimeType,modifiedTime&supportsAllDrives=true`, { headers: auth, cache: "no-store" });
  if (meta.status === 404) throw new Error(`Arquivo ${id} não encontrado. Ele foi compartilhado com a conta de serviço?`);
  if (!meta.ok) throw new Error(`Drive: erro ${meta.status} ao ler o arquivo ${id}.`);
  const m = (await meta.json()) as { name: string; mimeType: string; modifiedTime: string };
  const url = m.mimeType === "application/vnd.google-apps.spreadsheet"
    ? `${api}/export?mimeType=${encodeURIComponent(XLSX)}`
    : `${api}?alt=media&supportsAllDrives=true`;
  const r = await fetch(url, { headers: auth, cache: "no-store" });
  if (!r.ok) throw new Error(`Drive: erro ${r.status} ao baixar "${m.name}".`);
  const nome = m.name.toLowerCase().endsWith(".xlsx") ? m.name : `${m.name}.xlsx`;
  return { nome, bytes: await r.arrayBuffer(), modificado: m.modifiedTime };
}
