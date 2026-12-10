"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { reais } from "@/lib/dinheiro";
import { MES_RE } from "@/lib/datas";
import { lerFatura, montarLinhas, type FaturaLida } from "@/lib/fatura/ler-fatura";

type Lida = FaturaLida & { hash: string; arquivo: string };

// Lê o PDF no navegador (nada do arquivo vai para o servidor, só os lançamentos).
async function linhasDoPdf(dados: Uint8Array, senha: string): Promise<string[]> {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs")]);
  // Roda o leitor na própria página (sem arquivo de worker separado): as faturas têm poucas páginas.
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
  const tarefa = pdfjs.getDocument({ data: dados, password: senha || undefined });
  const pdf = await tarefa.promise;
  const linhas: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const conteudo = await (await pdf.getPage(p)).getTextContent();
    const pedacos = conteudo.items.flatMap((i) => ("str" in i ? [{ str: i.str, x: i.transform[4], y: i.transform[5] }] : []));
    linhas.push(...montarLinhas(pedacos));
  }
  await tarefa.destroy();
  return linhas;
}

async function sha256(dados: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", dados);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

const mesCurto = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" });

export function ImportarFatura({ mesesExistentes }: { mesesExistentes: string[] }) {
  const router = useRouter();
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [campo, setCampo] = useState(0); // trocar a key limpa o campo de arquivo
  const [senha, setSenha] = useState("");
  const [lida, setLida] = useState<Lida | null>(null);
  const [mes, setMes] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function ler(f: File | null, s: string) {
    setLida(null);
    setMsg(null);
    if (!f) return;
    setOcupado(true);
    setMsg({ texto: "Lendo o PDF..." });
    try {
      const bytes = await f.arrayBuffer();
      const hash = await sha256(bytes);
      const fatura = lerFatura(await linhasDoPdf(new Uint8Array(bytes), s));
      const { data: ja } = await createClient().from("fatura").select("mes").eq("arquivo_hash", hash).maybeSingle();
      if (ja) {
        setMsg({ texto: `Este PDF já foi importado (fatura de ${mesCurto(ja.mes as string)}).`, erro: true });
        return;
      }
      setLida({ ...fatura, hash, arquivo: f.name });
      setMes(fatura.mes);
      setMsg(null);
    } catch (e) {
      const err = e as { name?: string; message?: string };
      setMsg({
        texto: err.name === "PasswordException"
          ? s ? "Senha incorreta. Confira e tente de novo." : "Este PDF tem senha. Informe a senha e clique em Ler PDF."
          : err.message || String(e),
        erro: true,
      });
    } finally {
      setOcupado(false);
    }
  }

  async function salvar() {
    if (!lida || !MES_RE.test(mes)) return;
    setOcupado(true);
    setMsg({ texto: "Salvando..." });
    const { data, error } = await createClient().rpc("salvar_fatura", {
      p_mes: mes, p_vencimento: lida.vencimento, p_fechamento: lida.fechamento, p_total: lida.total, p_hash: lida.hash,
      p_itens: lida.itens.map((i) => ({
        data: i.data, descricao: i.descricao, categoria: i.categoria, tipo: i.tipo, valor: i.valor,
        cartao: i.cartao, titular: i.titular, parcela: i.parcela,
      })),
    });
    setOcupado(false);
    if (error) {
      setMsg({ texto: error.message, erro: true });
      return;
    }
    const r = (data as { itens: number; substituida: boolean }[])[0];
    setLida(null);
    setArquivo(null);
    setCampo((c) => c + 1);
    setSenha("");
    setMsg({ texto: `${r.itens} lançamentos salvos na fatura de ${mesCurto(mes)}${r.substituida ? " (substituiu a importação anterior)" : ""}.` });
    router.push(`/fatura?mes=${mes}`);
    router.refresh();
  }

  const substitui = lida && mesesExistentes.includes(mes);
  const qtdCartoes = lida ? Object.keys(lida.cartoes).length : 0;
  return (
    <div className="panel">
      <h2>Importar fatura (PDF C6)</h2>
      <div className="fields">
        <label>
          PDF da fatura
          <input
            key={campo} type="file" accept="application/pdf" disabled={ocupado}
            onChange={(e) => { const f = e.target.files?.[0] ?? null; setArquivo(f); void ler(f, senha); }}
          />
        </label>
        <label>
          Senha do PDF (se tiver)
          <input type="password" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </label>
        {arquivo && !lida && (
          <button type="button" onClick={() => ler(arquivo, senha)} disabled={ocupado}>Ler PDF</button>
        )}
      </div>

      {lida && (
        <div>
          <p className={lida.divergentes.length ? "notice" : "muted"} data-error={lida.divergentes.length ? "true" : undefined}>
            <strong>{lida.itens.length} lançamentos</strong> lidos de {lida.arquivo}. Total da fatura {reais(lida.total)},
            vencimento {lida.vencimento.split("-").reverse().join("/")}.{" "}
            {lida.divergentes.length
              ? `Atenção: a soma não confere com o subtotal do(s) cartão(ões) ${lida.divergentes.join(", ")}. Confira antes de salvar.`
              : `Os subtotais dos ${qtdCartoes} cartões conferem.`}
          </p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Cartão</th><th>Titular</th><th className="amount">Subtotal no PDF</th></tr></thead>
              <tbody>
                {Object.entries(lida.cartoes).map(([c, v]) => (
                  <tr key={c}>
                    <td>{c}{lida.divergentes.includes(c) ? " ⚠" : ""}</td><td>{v.titular}</td>
                    <td className="amount">{reais(v.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="fields">
            <label>
              Mês do vencimento
              <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
            </label>
            <button type="button" className="primary" onClick={salvar} disabled={ocupado || !MES_RE.test(mes)}>
              {substitui ? `Substituir fatura de ${mesCurto(mes)}` : "Salvar fatura"}
            </button>
            <button type="button" onClick={() => { setLida(null); setArquivo(null); setCampo((c) => c + 1); setMsg(null); }} disabled={ocupado}>Cancelar</button>
          </div>
          {substitui && (
            <p className="muted">Já existe uma fatura de {mesCurto(mes)}. Salvar troca os lançamentos dela por estes; categorias corrigidas são mantidas.</p>
          )}
        </div>
      )}
      {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
    </div>
  );
}
