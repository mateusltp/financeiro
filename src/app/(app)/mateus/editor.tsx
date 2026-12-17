"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { lerConta, paraEditar, reais } from "@/lib/dinheiro";
import { dataBR, mesLongo } from "@/lib/datas";
import { planoMateus, totaisMateus, type ItemMateus, type RegistroMateus } from "@/lib/mateus/plano";
import { excluirCompraMateus, salvarMateus } from "./acoes";

export type DadosMateus = {
  mes: string;
  existe: boolean;
  copiadoDe: string | null;
  flash: number;
  itens: ItemMateus[];
  nath: number | null;
  nathDetalhe: { casa: number; compras: number; extras: number } | null;
  hoje: string;
  historico: RegistroMateus[];
  compras: { id: string; data: string; descricao: string; valor: number; desconto: "semana" | "dividir" }[];
  faturaFechou: boolean;
};

type Linha = { k: number; descricao: string; valor: string };
type Secao = ItemMateus["secao"];
const SECOES: { chave: Secao; titulo: string; novo: string; ex: string }[] = [
  { chave: "despesa", titulo: "Despesas", novo: "+ Despesa", ex: "Ex.: Aluguel" },
  { chave: "outra", titulo: "Outras receitas", novo: "+ Receita", ex: "Ex.: Complemento" },
  { chave: "receita", titulo: "Receitas", novo: "+ Receita", ex: "Ex.: Salário" },
];

let ultimaChave = 0;
const k = () => ++ultimaChave;

// O mês na planilha Continhas: o que entra, o que sai, e a cota de cada semana. Mexeu num campo, a cota muda na hora.
export function EditorMateus({ dados, meses }: { dados: DadosMateus; meses: { valor: string; nome: string }[] }) {
  const router = useRouter();
  const [linhas, setLinhas] = useState<Record<Secao, Linha[]>>(() => {
    const r: Record<Secao, Linha[]> = { despesa: [], outra: [], receita: [] };
    dados.itens.forEach((i) => r[i.secao].push({ k: k(), descricao: i.descricao, valor: paraEditar(i.valor) }));
    return r;
  });
  const [flash, setFlash] = useState(paraEditar(dados.flash));
  const [sujo, setSujo] = useState(!dados.existe);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);

  useEffect(() => {
    if (!sujo) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [sujo]);

  function mexer(secao: Secao, f: (l: Linha[]) => Linha[]) {
    setLinhas((x) => ({ ...x, [secao]: f(x[secao]) }));
    setSujo(true);
    setMsg(null);
  }

  const itens: ItemMateus[] = SECOES.flatMap((s) => linhas[s.chave]
    .filter((l) => l.descricao.trim() || lerConta(l.valor))
    .map((l) => ({ secao: s.chave, descricao: l.descricao.trim(), valor: lerConta(l.valor) ?? 0 })));
  const fl = lerConta(flash);
  const invalidos = [flash, ...SECOES.flatMap((s) => linhas[s.chave].map((l) => l.valor))].filter((v) => lerConta(v) === null).length;
  const t = totaisMateus(itens, dados.nath ?? 0, fl ?? 0);
  const { semanas } = planoMateus(dados.mes, dados.hoje, t.disponivel, dados.historico,
    dados.compras.map((c) => ({ data: c.data, parcela: c.valor, desconto: c.desconto })));
  const semanaAtual = semanas.find((s) => s.atual);
  const totalCompras = dados.compras.reduce((v, c) => v + c.valor, 0);
  const [excluindo, setExcluindo] = useState<string | null>(null);

  async function excluirCompra(id: string) {
    if (!confirm("Excluir esta compra? Ela volta para a guia Notificações.")) return;
    setExcluindo(id);
    const r = await excluirCompraMateus(id).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setExcluindo(null);
    if (!r.ok) { setMsg({ texto: r.mensagem, erro: true }); return; }
    router.refresh();
  }

  async function salvar() {
    if (invalidos) { setMsg({ texto: "Há valores que não consegui ler (em vermelho). Use 1.234,56 ou contas como 32+112.", erro: true }); return; }
    if (itens.some((i) => !i.descricao)) { setMsg({ texto: "Há valores sem descrição.", erro: true }); return; }
    setSalvando(true);
    setMsg(null);
    const r = await salvarMateus(dados.mes, fl ?? 0, itens).catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setSalvando(false);
    if (!r.ok) { setMsg({ texto: r.mensagem, erro: true }); return; }
    setSujo(false);
    setMsg({ texto: "Salvo ✅" });
    router.refresh();
  }

  function trocarMes(m: string) {
    if (sujo && !confirm("Há mudanças não salvas neste mês. Trocar mesmo assim?")) return;
    router.push(`/mateus?mes=${m}`);
  }

  const estourou = (semanaAtual ?? semanas[0]).saldo < 0;
  return (
    <div className="contas">
      <div className="actions">
        <label>
          Mês
          <select value={dados.mes} onChange={(e) => trocarMes(e.target.value)}>
            {meses.map((m) => <option key={m.valor} value={m.valor}>{m.nome}</option>)}
          </select>
        </label>
      </div>
      {!dados.existe && (
        <p className="notice">
          Mês novo. {dados.copiadoDe ? `Comecei com os itens e valores de ${mesLongo(dados.copiadoDe)}; confira.` : "Comecei com os nomes da planilha; preencha os valores."} Ele só passa a existir quando você salvar.
        </p>
      )}

      <section className={estourou ? "semana-hero alerta" : "semana-hero"} aria-label="Cota da semana">
        <span>{estourou ? "Semana estourada" : semanaAtual ? "Disponível na semana atual" : "Cota da 1ª semana"}</span>
        <strong>{reais((semanaAtual ?? semanas[0]).saldo)}</strong>
        <small>
          {semanaAtual ? `${dataBR(semanaAtual.inicio)} a ${dataBR(semanaAtual.fim)} · ` : ""}
          {mesLongo(dados.mes)}: {semanas.length} semanas{estourou ? " · o que passou sai das próximas semanas" : ""}
        </small>
      </section>

      <div className="cards three">
        <div className="card"><span>Receitas</span><strong>{reais(t.receitas)}</strong></div>
        <div className="card"><span>Despesas</span><strong>{reais(t.despesas)}</strong></div>
        <div className={t.total < 0 ? "card alerta" : "card"}><span>Total</span><strong>{reais(t.total)}</strong><small>receitas − despesas</small></div>
      </div>

      <div className="mateus-grid">
        <div className="mateus-col">
      {SECOES.map((s) => (
        <section className="panel" key={s.chave}>
          <h2>{s.titulo}</h2>
          <div className="table-wrap">
            <table className="editavel">
              <tbody>
                {s.chave === "outra" && (
                  <tr>
                    <td>Contas de casa (Nath) <small>automático, da guia Nathalia</small></td>
                    <td className="amount">{dados.nath === null ? "--" : reais(dados.nath)}</td>
                    <td />
                  </tr>
                )}
                {linhas[s.chave].map((l) => (
                  <tr key={l.k}>
                    <td><input value={l.descricao} aria-label={s.titulo} placeholder={s.ex}
                      onChange={(e) => mexer(s.chave, (x) => x.map((y) => (y.k === l.k ? { ...y, descricao: e.target.value } : y)))} /></td>
                    <td className="amount"><Valor valor={l.valor} onChange={(v) => mexer(s.chave, (x) => x.map((y) => (y.k === l.k ? { ...y, valor: v } : y)))} /></td>
                    <td><button type="button" className="remover" aria-label="Remover linha" title="Remover"
                      onClick={() => mexer(s.chave, (x) => x.filter((y) => y.k !== l.k))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="secundario" onClick={() => mexer(s.chave, (x) => [...x, { k: k(), descricao: "", valor: "" }])}>{s.novo}</button>
          {s.chave === "outra" && dados.nathDetalhe && (
            <p className="muted">
              Contas de casa (Nath) = o que a Nathalia paga em {mesLongo(dados.mes)}: casa {reais(dados.nathDetalhe.casa)} + gastos do casal {reais(dados.nathDetalhe.compras)}
              {dados.nathDetalhe.extras ? ` + extras ${reais(dados.nathDetalhe.extras)}` : ""}.
            </p>
          )}
          {s.chave === "outra" && dados.nath === null && <p className="muted">Ainda não há contas da casa lançadas para este mês (tela Contas).</p>}
        </section>
      ))}

      <section className="panel">
        <h2>Flash</h2>
        <div className="fields">
          <label>Saldo do Flash <Valor valor={flash} onChange={(v) => { setFlash(v); setSujo(true); setMsg(null); }} /></label>
          <p className="muted">Soma ao total. Disponível no mês: <strong>{reais(t.disponivel)}</strong> (total {reais(t.total)} + flash {reais(fl ?? 0)}).</p>
        </div>
      </section>

        </div>
        <div className="mateus-col">
      <section className="panel">
        <h2>Semanas</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Semana</th><th className="amount">Cota</th><th className="amount">Sobra</th><th className="amount">Gastos e ajustes</th><th className="amount">Saldo</th></tr></thead>
            <tbody>
              {semanas.map((s) => (
                <tr key={s.inicio} className={s.atual ? "atual" : undefined}>
                  <td>{dataBR(s.inicio)} a {dataBR(s.fim)}{s.atual && <small> · atual</small>}</td>
                  <td className="amount">{reais(s.cota)}</td>
                  <td className="amount">{reais(s.saldoAnterior)}</td>
                  <td className={s.ajuste > 0 ? "amount negative" : s.ajuste < 0 ? "amount positive" : "amount"}>
                    {s.ajuste === 0 ? reais(0) : `${s.ajuste > 0 ? "−" : "+"} ${reais(Math.abs(s.ajuste))}`}
                  </td>
                  <td className={s.saldo < 0 ? "amount negative" : "amount"}>{reais(s.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Disponível no mês (receitas − despesas + flash) dividido pelas semanas, valor do início do mês. Mudança depois, em qualquer campo
          ou no que a Nathalia paga, sai só da semana em que aconteceu e das que faltam.
        </p>
      </section>

      <section className="panel">
        <h2>Compras no C6 <small className="muted">{mesLongo(dados.mes)}</small></h2>
        {dados.compras.length === 0 ? (
          <p className="muted">Nenhuma compra. As do C6 (finais 1684 e 8695) entram pela guia Notificações e saem da semana da compra.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <tbody>
                {dados.compras.map((c) => (
                  <tr key={c.id}>
                    <td>{dataBR(c.data)}</td>
                    <td>{c.descricao}{c.desconto === "dividir" && <small> · dividida nas semanas</small>}</td>
                    <td className="amount">{reais(c.valor)}</td>
                    <td><button type="button" className="remover" aria-label={`Excluir ${c.descricao}`} title="Excluir (volta para as notificações)"
                      disabled={excluindo === c.id} onClick={() => excluirCompra(c.id)}>×</button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th colSpan={2}>Total (1ª parcela de cada)</th><th className="amount">{reais(totalCompras)}</th><th /></tr></tfoot>
            </table>
          </div>
        )}
        <p className="muted">
          Cada compra desconta a 1ª parcela inteira da semana; o que a Nathalia paga de volta (dividida ou só dela) entra em Contas de casa (Nath).
          {dados.faturaFechou && " A fatura deste mês fechou: as compras novas vão para o mês seguinte, divididas pelas semanas."}
          {" "}As parcelas seguintes entram na fatura inicial do C6 dos próximos meses (digite lá).
        </p>
      </section>
        </div>
      </div>

      <div className="barra-salvar">
        <span className={msg?.erro ? "negative" : "muted"} role="status">{msg?.texto ?? (sujo ? "Alterações não salvas." : "Tudo salvo.")}</span>
        <button type="button" className="primary" onClick={salvar} disabled={salvando || (!sujo && dados.existe)}>
          {salvando ? "Salvando..." : "Salvar mês"}
        </button>
      </div>
    </div>
  );
}

// Campo de valor: aceita 1.234,56 e contas simples (32+112). Ao sair do campo, vira "R$ 1.234,56". Vermelho se não der para ler.
function Valor({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  const lido = lerConta(valor);
  return (
    <input className="valor" inputMode="decimal" value={valor} aria-invalid={lido === null} placeholder="R$ 0,00"
      title={lido === null ? "Não consegui ler este valor" : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => { if (lido !== null && valor.trim() && paraEditar(lido) !== valor) onChange(paraEditar(lido)); }} />
  );
}
