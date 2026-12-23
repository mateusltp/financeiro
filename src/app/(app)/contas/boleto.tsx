"use client";

import { useState } from "react";
import { reais } from "@/lib/dinheiro";
import { dataBR, mesLongo } from "@/lib/datas";
import type { RespostaBoleto } from "@/app/api/boleto/route";
import type { Boleto, Grupo } from "@/lib/boleto/ler-boleto";

export const GRUPOS: Record<Grupo, string> = { aluguel: "Aluguel", condominio: "Condomínio", outros: "Outros" };

// Reduz o print no navegador antes de enviar.
async function reduzir(arquivo: File): Promise<string> {
  const bmp = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white"; // print com fundo transparente não pode virar preto no JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

// Botão "Subir boleto": lê o print e preenche as despesas na tela (só vai para o banco no Salvar mês).
export function SubirBoleto({ mes, onLido }: { mes: string; onLido: (b: Boleto) => void }) {
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");
  const [boleto, setBoleto] = useState<Boleto | null>(null);

  async function ler(arquivo: File) {
    setLendo(true);
    setErro("");
    setBoleto(null);
    try {
      const resp = await fetch("/api/boleto", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ imagem: await reduzir(arquivo) }),
      });
      const r = (await resp.json()) as RespostaBoleto;
      if (!r.ok) setErro(r.mensagem);
      else { setBoleto(r); onLido(r); }
    } catch {
      setErro("Não consegui enviar o print.");
    }
    setLendo(false);
  }

  const vence = boleto?.vencimento?.slice(0, 7);
  return (
    <div className="boleto">
      <label className="boleto-botao">
        {lendo ? "Lendo o boleto..." : "📄 Subir print do boleto"}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={lendo}
          onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) void ler(a); }} />
      </label>
      {erro && <p className="notice" data-error="true" role="alert">{erro}</p>}
      {boleto && (
        <div className="notice" role="status">
          {vence && vence !== mes && (
            <p><strong>Atenção:</strong> este boleto vence em {dataBR(boleto.vencimento!)}, e você está nas contas de {mesLongo(mes)}.</p>
          )}
          <p>Preenchi abaixo. Confira com o boleto e toque em <strong>Salvar mês</strong>.</p>
          <ul>
            {boleto.linhas.map((l, i) => <li key={i}>{l.descricao}: {reais(l.valor)} → <strong>{GRUPOS[l.grupo]}</strong></li>)}
          </ul>
          <p>Total lido: <strong>{reais(boleto.linhas.reduce((t, l) => t + l.valor, 0))}</strong></p>
        </div>
      )}
    </div>
  );
}
