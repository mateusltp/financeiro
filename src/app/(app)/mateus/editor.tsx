"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { lerConta, paraEditar, reais } from "@/lib/dinheiro";
import { dataBR, mesLongo } from "@/lib/datas";
import { planoMateus, totaisMateus, type ItemMateus, type RegistroMateus } from "@/lib/mateus/plano";
import { SemanaHero } from "../semana-hero";
import { excluirCompraMateus, salvarMateus } from "./acoes";

export type DadosMateus = {
  mes: string;
  existe: boolean;
  copiadoDe: string | null;
  flash: number;
  itens: ItemMateus[];
  hoje: string;
  historico: RegistroMateus[];
  compras: { id: string; data: string; descricao: string; valor: number; desconto: "semana" | "dividir" }[];
  faturaFechou: boolean;
};

type Linha = { k: number; descricao: string; valor: string };
type Secao = ItemMateus["secao"];
const SECOES: { chave: Secao; titulo: string; novo: string; ex: string }[] = [
  { chave: "despesa", titulo: "Despesas", novo: "+ Despesa", ex: "Ex.: Aluguel" },
  { chave: "outra", titulo: "Complementos", novo: "+ Complemento", ex: "Ex.: Pix do Danilo" },
  { chave: "receita", titulo: "Receitas", novo: "+ Receita", ex: "Ex.: Salário" },
];

// Esconde a lista de compras do C6 (as compras continuam descontando da semana). Voltar para true para mostrar.
const MOSTRAR_COMPRAS = false;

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

  // A tabela de semanas desce junto com a rolagem, logo abaixo do topo fixo (cuja altura muda com a tela).
  useEffect(() => {
    const el = topo.current, alvo = grade.current;
    if (!el || !alvo) return;
    const medir = () => alvo.style.setProperty("--topo-h", `${el.offsetHeight}px`);
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    return () => o.disconnect();
  }, []);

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
  const t = totaisMateus(itens, fl ?? 0);
  const { semanas } = planoMateus(dados.mes, dados.hoje, t.disponivel, fl ?? 0, dados.historico,
    dados.compras.map((c) => ({ data: c.data, parcela: c.valor, desconto: c.desconto })));
  const semanaAtual = semanas.find((s) => s.atual);
  const totalCompras = dados.compras.reduce((v, c) => v + c.valor, 0);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const topo = useRef<HTMLDivElement>(null);
  const grade = useRef<HTMLDivElement>(null);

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

      <div className="mateus-topo" ref={topo}>
        <SemanaHero semana={semanaAtual ?? semanas[0]} />
        <div className="cards three">
          <div className="card"><span>Despesas</span><strong>{reais(t.despesas)}</strong></div>
          <div className="card"><span>Receitas</span><strong>{reais(t.receitas)}</strong></div>
          <div className={t.total < 0 ? "card alerta" : "card"}><span>Total</span><strong>{reais(t.total)}</strong><small>receitas − despesas</small></div>
        </div>
      </div>

      <div className="mateus-grid" ref={grade}>
        <div className="mateus-col">
      {SECOES.map((s) => (
        <section className="panel" key={s.chave}>
          <h2>{s.titulo}</h2>
          <div className="table-wrap">
            <table className="editavel">
              <tbody>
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
          {s.chave === "outra" && (
            <p className="muted">
              Não entram na semana nem no total: costumam ser gastos no seu cartão que outra pessoa devolveu por Pix. Soma: <strong>{reais(t.complementos)}</strong>.
            </p>
          )}
        </section>
      ))}

      <section className="panel">
        <h2>Flash</h2>
        <div className="fields">
          <label>Saldo do Flash <Valor valor={flash} onChange={(v) => { setFlash(v); setSujo(true); setMsg(null); }} /></label>
          <p className="muted">Soma ao total. Mudar o saldo só mexe na semana atual. Disponível no mês: <strong>{reais(t.disponivel)}</strong> (total {reais(t.total)} + flash {reais(fl ?? 0)}).</p>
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
          Disponível no mês (receitas − despesas + flash) dividido pelas semanas, valor do início do mês. Mudança depois, em qualquer campo,
          sai só da semana em que aconteceu e das que faltam.
        </p>
      </section>

      {MOSTRAR_COMPRAS && <section className="panel">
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
          Cada compra desconta a 1ª parcela inteira da semana .
          {dados.faturaFechou && " A fatura deste mês fechou: as compras novas vão para o mês seguinte, divididas pelas semanas."}
          {" "}As parcelas seguintes entram na fatura inicial do C6 dos próximos meses (digite lá).
        </p>
      </section>}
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
