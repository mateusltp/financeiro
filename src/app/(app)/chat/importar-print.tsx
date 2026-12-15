"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import type { CompraLida, RespostaPrint } from "@/app/api/print/route";
import { importarPrint, type CompraParaImportar } from "./print-acoes";

type Destino = CompraParaImportar["destino"];
type Linha = CompraLida & { k: number; destino: Destino };

const DESTINOS: Record<"mateus" | "nathalia", { valor: Destino; nome: string }[]> = {
  mateus: [
    { valor: "ignorar", nome: "Não entra (não é dividida)" },
    { valor: "compras", nome: "Cartão Mateus, dividido" },
  ],
  nathalia: [
    { valor: "ignorar", nome: "Não entra (não é dividida)" },
    { valor: "cartao_nathalia", nome: "Cartão Nathalia, dividido" },
  ],
};
const NOME_DESTINO: Record<string, string> = {
  ignorar: "ignorada", compras: "dividida", cartao_mateus: "100% Nathalia", cartao_nathalia: "dividida",
};
const nomeMes = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

// Reduz o print para caber no envio (e gastar menos do Gemini): até 1000 px de largura, JPEG.
async function reduzir(arquivo: File): Promise<string> {
  const bmp = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1000 / bmp.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

// Importar print da fatura: o Gemini lê, o Mateus decide o destino de cada compra nova, e só então grava.
export function ImportarPrint({ mes, meses }: { mes: string; meses: { valor: string; nome: string }[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [cartao, setCartao] = useState<"mateus" | "nathalia">("nathalia");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [lendo, setLendo] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [mesDestino, setMesDestino] = useState(mes);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function ler() {
    if (!arquivos.length) return;
    setLendo(true);
    setMsg(null);
    setLinhas(null);
    try {
      const imagens = await Promise.all(arquivos.map(reduzir));
      const resp = await fetch("/api/print", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ imagens, cartao, mes }),
      });
      const r = (await resp.json()) as RespostaPrint;
      if (!r.ok) { setMsg({ texto: r.mensagem, erro: true }); return; }
      setMesDestino(r.mesFatura ?? mes);
      setAvisos(r.avisos);
      let k = 0;
      setLinhas(r.compras.map((c) => ({ ...c, k: ++k, destino: (c.conhecida?.destino as Destino | undefined) ?? "ignorar" })));
    } catch {
      setMsg({ texto: "Não consegui ler os prints. Tente de novo.", erro: true });
    } finally {
      setLendo(false);
    }
  }

  const novas = (linhas ?? []).filter((l) => !l.conhecida);
  const mudar = (k: number, m: Partial<Linha>) => setLinhas((ls) => ls && ls.map((l) => (l.k === k ? { ...l, ...m } : l)));

  async function gravar() {
    if (!novas.length) return;
    setGravando(true);
    setMsg(null);
    const r = await importarPrint(mesDestino, cartao, novas.map((l) => ({
      data: l.data, descricao: l.descricao.trim() || "Compra", valor: l.valor, parcela: l.parcela, parcelas: l.parcelas, destino: l.destino,
    }))).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setGravando(false);
    if (!r.ok) { setMsg({ texto: r.mensagem, erro: true }); return; }
    setMsg({ texto: `Pronto ✅ ${r.lancados} lançada(s) nos gastos do casal, ${r.ignorados} ignorada(s)` +
      (r.repetidos ? `, ${r.repetidos} já estava(m) gravada(s)` : "") + "." });
    setLinhas(null);
    setArquivos([]);
    router.refresh();
  }

  if (!aberto) {
    return (
      <div className="actions">
        <button type="button" className="secundario" onClick={() => setAberto(true)}>📷 Importar print da fatura</button>
      </div>
    );
  }
  return (
    <section className="panel importar-print">
      <h2>Importar print da fatura</h2>
      <p className="muted">
        Tire prints da fatura no app do banco (pode rolar e tirar vários). O Gemini lê as compras e você escolhe as que são
        divididas; as outras ficam como “Não entra” (compra só da Nathalia vai pelo Atualizar fatura atual). Nada é gravado antes de você confirmar. Salve as mudanças do mês antes de importar.
      </p>
      <div className="fields">
        <label>
          Cartão
          <select value={cartao} onChange={(e) => { setCartao(e.target.value as "mateus" | "nathalia"); setLinhas(null); }}>
            <option value="nathalia">Nathalia</option>
            <option value="mateus">Mateus</option>
          </select>
        </label>
        <label>
          Prints
          <input type="file" accept="image/*" multiple onChange={(e) => { setArquivos([...(e.target.files ?? [])].slice(0, 8)); setLinhas(null); }} />
        </label>
        <button type="button" className="primary" onClick={ler} disabled={lendo || !arquivos.length}>
          {lendo ? "Lendo..." : `Ler ${arquivos.length || ""} print${arquivos.length === 1 ? "" : "s"}`}
        </button>
        <button type="button" onClick={() => { setAberto(false); setLinhas(null); setMsg(null); }}>Fechar</button>
      </div>

      {msg && <p className={msg.erro ? "notice" : "muted"} data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
      {avisos.map((a) => <p key={a} className="muted">⚠️ {a}</p>)}

      {linhas && (
        <>
          <div className="fields">
            <label>
              Entra nas contas de
              <select value={mesDestino} onChange={(e) => setMesDestino(e.target.value)}>
                {[...new Set([mesDestino, ...meses.map((m) => m.valor)])].sort().reverse()
                  .map((m) => <option key={m} value={m}>{meses.find((x) => x.valor === m)?.nome ?? nomeMes(m)}</option>)}
              </select>
            </label>
            <p className="muted">
              {linhas.length} compra(s) na lista, {novas.length} nova(s). Parceladas entram da parcela do print até a última,
              uma por mês. O ✕ tira a compra da lista sem gravar nada (num próximo print ela aparece de novo).
            </p>
          </div>
          {novas.length > 1 && (
            <div className="actions">
              {DESTINOS[cartao].map((d) => (
                <button key={d.valor} type="button" className="secundario"
                  onClick={() => setLinhas((ls) => ls && ls.map((l) => (l.conhecida ? l : { ...l, destino: d.valor })))}>
                  Todas as novas: {d.nome}
                </button>
              ))}
            </div>
          )}
          <div className="table-wrap">
            <table className="editavel">
              <thead><tr><th>Data</th><th>Compra</th><th className="amount">Valor</th><th>Parcela</th><th>Destino</th><th></th></tr></thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.k} className={l.conhecida ? "muted" : undefined}>
                    <td>{ddmm(l.data)}</td>
                    <td>
                      {l.conhecida ? l.descricao : (
                        <input value={l.descricao} aria-label="Descrição" onChange={(e) => mudar(l.k, { descricao: e.target.value })} />
                      )}
                      {l.parecida && <small className="selo alerta">parecido com “{l.parecida}” nas contas</small>}
                    </td>
                    <td className="amount">{reais(l.valor)}</td>
                    <td>{l.parcelas > 1 ? `${l.parcela} de ${l.parcelas}` : "à vista"}</td>
                    <td>
                      {l.conhecida ? (
                        <small className="selo">já vista: {NOME_DESTINO[l.conhecida.destino]} ({nomeMes(l.conhecida.mes)})</small>
                      ) : (
                        <select value={l.destino} aria-label="Destino" onChange={(e) => mudar(l.k, { destino: e.target.value as Destino })}>
                          {DESTINOS[cartao].map((d) => <option key={d.valor} value={d.valor}>{d.nome}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      <button type="button" className="tirar" aria-label={`Tirar ${l.descricao} da lista`} title="Tirar da lista"
                        onClick={() => setLinhas((ls) => ls && ls.filter((x) => x.k !== l.k))}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button type="button" className="primary" onClick={gravar} disabled={gravando || !novas.length}>
              {gravando ? "Gravando..." : novas.length ? `Gravar ${novas.length} compra(s) nova(s)` : "Nada novo para gravar"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
