"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { hojeSP, mesCurto } from "@/lib/datas";
import { registrarDespesas } from "@/lib/nathalia/despesas";
import { lerPlanilhaCasa, type CasaMes, type GastosCasalMes } from "@/lib/planilha/ler";
import { pastaDoWorkbook } from "@/lib/planilha/excel";
import {
  compararCasa, compararGastos, soNoBanco, casaDoBanco, gastosDoBanco,
  SELECT_CASA, SELECT_GASTOS, type Mudanca,
} from "@/lib/planilha/comparar";

// Só a planilha de contas de casa. A base do aplicativo (aba Resumo) não é mais usada:
// salário, guardado, fatura atual e despesas de casa são editados direto no Supabase (tabela resumo_mes).
type Previa = {
  arquivo: string;
  hash: string;
  avisos: string[];
  casa: Mudanca<CasaMes>[];
  gastos: Mudanca<GastosCasalMes>[];
  soNoBanco: { secao: string; meses: string[] }[];
};

async function sha256(dados: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", dados);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

// O que o banco tem hoje, no formato do leitor da planilha.
async function bancoCasa() {
  const supabase = createClient();
  const [casaQ, gastosQ] = await Promise.all([
    supabase.from("casa_mes").select(SELECT_CASA),
    supabase.from("gastos_casal_mes").select(SELECT_GASTOS),
  ]);
  const erro = casaQ.error ?? gastosQ.error;
  if (erro) throw new Error(erro.message);
  return {
    casa: casaDoBanco(casaQ.data as unknown as Record<string, unknown>[]),
    gastos: gastosDoBanco(gastosQ.data as unknown as Record<string, unknown>[]),
  };
}

async function lerArquivo(f: File): Promise<Previa> {
  const bytes = await f.arrayBuffer();
  const hash = await sha256(bytes);
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes);
  } catch {
    throw new Error(`${f.name}: não consegui abrir. Exporte a planilha como .xlsx.`);
  }
  const pasta = pastaDoWorkbook(wb);
  if (pasta.Casa) {
    const lida = lerPlanilhaCasa(pasta);
    const banco = await bancoCasa();
    return {
      arquivo: f.name, hash, avisos: lida.avisos,
      casa: compararCasa(lida.casa, banco.casa), gastos: compararGastos(lida.gastos, banco.gastos),
      soNoBanco: [
        { secao: "Casa", meses: soNoBanco(banco.casa, lida.casa) },
        { secao: "Gastos do casal", meses: soNoBanco(banco.gastos, lida.gastos) },
      ],
    };
  }
  if (pasta.Resumo) {
    throw new Error(`${f.name}: a base do aplicativo não é mais usada. Salário, guardado, fatura atual e despesas de casa ` +
      "agora são editados direto no Supabase (tabela resumo_mes).");
  }
  throw new Error(`${f.name}: não achei a aba "Casa". Suba a planilha de contas de casa.`);
}

const mudou = <T,>(l: Mudanca<T>[]) => l.filter((m) => m.situacao !== "igual");
const totalMudancas = (p: Previa) => mudou(p.casa).length + mudou(p.gastos).length;

export function AtualizarDados() {
  const router = useRouter();
  const [previas, setPrevias] = useState<Previa[]>([]);
  const [campo, setCampo] = useState(0);
  const [conferi, setConferi] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  async function escolher(arquivos: FileList | null) {
    setPrevias([]);
    setConferi(false);
    if (!arquivos?.length) return;
    setOcupado(true);
    setMsg({ texto: "Lendo e comparando com o banco..." });
    try {
      const lidas: Previa[] = [];
      for (const f of Array.from(arquivos)) lidas.push(await lerArquivo(f));
      if (lidas.length > 1) throw new Error("Escolha só a planilha de contas de casa.");
      setPrevias(lidas);
      const total = lidas.reduce((t, p) => t + totalMudancas(p), 0);
      setMsg(total ? null : { texto: "Nada mudou: o banco já está igual a estes arquivos." });
    } catch (e) {
      setMsg({ texto: e instanceof Error ? e.message : String(e), erro: true });
    } finally {
      setOcupado(false);
    }
  }

  async function gravar() {
    setOcupado(true);
    setMsg({ texto: "Gravando..." });
    const feitos: string[] = [];
    try {
      for (const p of previas) {
        if (!totalMudancas(p)) continue;
        const { data, error } = await createClient().rpc("aplicar_planilha", {
          p_tipo: "planilha_casa", p_arquivo: p.arquivo, p_hash: p.hash,
          p_casa: mudou(p.casa).map((m) => m.dado), p_gastos: mudou(p.gastos).map((m) => m.dado),
          p_resumo: [],
        });
        if (error) throw new Error(`${p.arquivo}: ${error.message}`);
        const r = (data as { casa: number; gastos: number }[])[0];
        feitos.push(`${r.casa} mês(es) da Casa e ${r.gastos} de Gastos do casal`);
      }
      // Guarda quando as despesas da Nathalia mudaram, para descontar só das semanas que faltam.
      if (feitos.length) await registrarDespesas(createClient(), hojeSP());
      setPrevias([]);
      setCampo((c) => c + 1);
      setConferi(false);
      setMsg({ texto: `Gravado: ${feitos.join("; ")}.` });
      router.refresh();
    } catch (e) {
      // Cada arquivo grava numa transação: o que foi listado em "feitos" já está no banco.
      setMsg({ texto: (feitos.length ? `Gravado: ${feitos.join("; ")}. ` : "") + (e instanceof Error ? e.message : String(e)), erro: true });
    } finally {
      setOcupado(false);
    }
  }

  const total = previas.reduce((t, p) => t + totalMudancas(p), 0);
  return (
    <>
      <div className="panel">
        <h2>Escolher planilha</h2>
        <div className="fields">
          <label>
            Planilha de contas de casa (.xlsx)
            <input key={campo} type="file" disabled={ocupado}
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => escolher(e.target.files)} />
          </label>
        </div>
        <p className="muted">
          Atualiza as abas Casa e Gastos do casal. Salário, guardado, fatura atual e despesas de casa são editados direto no
          Supabase (tabela resumo_mes). Nada que nasce no app (gastos no cartão, histórico, faturas do PDF) é apagado.
        </p>
        {msg && <p className="notice" data-error={msg.erro ? "true" : undefined} role="status">{msg.texto}</p>}
      </div>

      {previas.map((p) => <PreviaArquivo key={p.hash} p={p} />)}

      {total > 0 && (
        <div className="panel">
          <label className="confirmation">
            <input type="checkbox" checked={conferi} onChange={(e) => setConferi(e.target.checked)} />
            Conferi a prévia. Gravar os {total} mês(es) novos ou alterados.
          </label>
          <div className="fields">
            <button type="button" className="primary" onClick={gravar} disabled={!conferi || ocupado}>Gravar no banco</button>
            <button type="button" onClick={() => { setPrevias([]); setCampo((c) => c + 1); setMsg(null); }} disabled={ocupado}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function PreviaArquivo({ p }: { p: Previa }) {
  const secoes: { titulo: string; lista: Mudanca<unknown>[] }[] =
    [{ titulo: "Casa", lista: p.casa }, { titulo: "Gastos do casal", lista: p.gastos }];
  return (
    <section className="panel">
      <h2>{p.arquivo}</h2>
      {secoes.map((s) => {
        const novos = s.lista.filter((m) => m.situacao === "novo").length;
        const alterados = s.lista.filter((m) => m.situacao === "alterado").length;
        const iguais = s.lista.length - novos - alterados;
        return (
          <div key={s.titulo}>
            <h3>{s.titulo}</h3>
            <p className="muted">{novos} novo(s), {alterados} alterado(s), {iguais} igual(is).</p>
            {novos + alterados > 0 && (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Mês</th><th>Situação</th><th>O que muda</th></tr></thead>
                  <tbody>
                    {s.lista.filter((m) => m.situacao !== "igual").map((m) => (
                      <tr key={m.mes}>
                        <td>{mesCurto(m.mes)}</td>
                        <td>{m.situacao === "novo" ? "Novo" : "Alterado"}</td>
                        <td>{m.detalhes.map((d, k) => <div key={k}>{d}</div>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
      {p.soNoBanco.filter((s) => s.meses.length).map((s) => (
        <p key={s.secao} className="muted">
          {s.secao}: {s.meses.map(mesCurto).join(", ")} está(ão) no banco mas não no arquivo; fica(m) como está(ão).
        </p>
      ))}
      {p.avisos.length > 0 && (
        <details>
          <summary>{p.avisos.length} aviso(s) da leitura</summary>
          <ul>{p.avisos.map((a, k) => <li key={k}>{a}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
