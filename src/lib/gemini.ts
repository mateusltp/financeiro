// Chamada ao Gemini que devolve JSON (texto). Só roda no servidor: usa a chave GEMINI_API_KEY.
// Tenta de novo quando a API está com fila ou instável.

export type ParteGemini = { text: string } | { inlineData: { mimeType: string; data: string } };

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function gerarJson(instrucao: string, partes: ParteGemini[], timeoutMs = 20000): Promise<string> {
  const chave = process.env.GEMINI_API_KEY;
  if (!chave) throw new Error("A chave do Gemini não está configurada no servidor.");
  const modelo = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
  const chamar = () =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instrucao }] },
        contents: [{ role: "user", parts: partes }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

  let resp = await chamar();
  for (let t = 0; t < 3 && [429, 500, 503].includes(resp.status); t++) {
    await espera(1500 * (t + 1));
    resp = await chamar();
  }
  if (!resp.ok) {
    let detalhe = "";
    try {
      detalhe = " " + String(((await resp.json()) as { error?: { message?: string } }).error?.message ?? "").slice(0, 120);
    } catch {}
    throw new Error(`Gemini indisponível agora (código ${resp.status}).${detalhe}`);
  }
  const corpo = (await resp.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return corpo.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}
