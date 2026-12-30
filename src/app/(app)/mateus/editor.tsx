"use client";

import { Ajuda } from "../ajuda";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { lerConta, paraEditar, reais } from "@/lib/dinheiro";
import { dataBR, mesLongo } from "@/lib/datas";
import { SobraDoMes } from "../sobra-do-mes";
import { encerrado, type Ciclo } from "@/lib/semanas";
import { comAluguel, ehAluguel, planoMateus, totaisMateus, type ItemMateus, type RegistroMateus } from "@/lib/mateus/plano";
import { SemanaHero } from "../semana-hero";
import { salvarMateus } from "./acoes";

export type DadosMateus = {
  mes: string;
  existe: boolean;
  copiadoDe: string | null;
  flash: number;
  itens: ItemMateus[];
  hoje: string;
  complNath: number; // Complemento Nathalia: total dos gastos do casal (automático)
  aluguel: number | null; // parte do Mateus na casa − mercado (automático); null = sem contas, digitado
  historico: RegistroMateus[];
  ciclo: Ciclo; // semanas do mês, conforme o botão Fechou
};

type Linha = { k: number; descricao: string; valor: string };
type Secao = ItemMateus["secao"];
const SECOES: { chave: Secao; titulo: string; novo: string; ex: string }[] = [
  { chave: "despesa", titulo: "Despesas", novo: "+ Despesa", ex: "Ex.: Aluguel" },
  { chave: "outra", titulo: "Complementos", novo: "+ Complemento", ex: "Ex.: Pix do Danilo" },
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
  // Semanas: abertas no computador, recolhidas no celular (como na guia Nathalia).
  const semanasRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (semanasRef.current && window.matchMedia("(min-width: 1101px)").matches) semanasRef.current.open = true;
  }, []);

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

  const auto = (secao: Secao, l: Linha) => dados.aluguel !== null && ehAluguel({ secao, descricao: l.descricao });
  const itens: ItemMateus[] = comAluguel(SECOES.flatMap((s) => linhas[s.chave]
    .filter((l) => l.descricao.trim() || lerConta(l.valor))
    .map((l) => ({ secao: s.chave, descricao: l.descricao.trim(), valor: lerConta(l.valor) ?? 0 }))), dados.aluguel);
  const fl = lerConta(flash);
  const invalidos = [flash, ...SECOES.flatMap((s) => linhas[s.chave].map((l) => l.valor))].filter((v) => lerConta(v) === null).length;
  const t = totaisMateus(itens, fl ?? 0, dados.complNath);
  const { semanas, sobraDoMes } = planoMateus(dados.mes, dados.hoje, t.disponivel, fl ?? 0, t.salarios, dados.historico, [], dados.ciclo);
  const semanaAtual = semanas.find((s) => s.atual);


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
      <div className="actions mateus-mes">
        <label>
          <span>Mês</span>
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

      <div className="mateus-grid">
        <div className="mateus-col">
      {SECOES.map((s) => (
        <details className="panel mateus-bloco" key={s.chave} open>
          <summary><h2>{s.titulo}</h2><b>{reais(s.chave === "despesa" ? t.despesas : linhas[s.chave].reduce((v, l) => v + (lerConta(l.valor) ?? 0), 0) + (s.chave === "outra" ? dados.complNath : 0))}</b></summary>
          <div className="table-wrap">
            <table className="editavel">
              <tbody>
                {s.chave === "outra" && (
                  <tr>
                    <td>Complemento Nathalia <small>automático: total dos gastos do casal</small></td>
                    <td className="amount">{reais(dados.complNath)}</td>
                    <td />
                  </tr>
                )}
                {linhas[s.chave].map((l) => auto(s.chave, l) ? (
                  <tr key={l.k}>
                    <td>Aluguel <small>automático: sua parte na casa − mercado</small></td>
                    <td className="amount">{reais(dados.aluguel)}</td>
                    <td />
                  </tr>
                ) : (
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
        </details>
      ))}

      <details className="panel mateus-bloco" open>
        <summary><h2>Flash</h2><b>{reais(fl ?? 0)}</b></summary>
        <div className="fields">
          <label>Saldo do Flash <Valor valor={flash} onChange={(v) => { setFlash(v); setSujo(true); setMsg(null); }} /></label>
          <p className="muted">Disponível no mês: <strong>{reais(t.disponivel)}</strong></p>
          <Ajuda>O Flash soma ao total (total {reais(t.total)} + flash {reais(fl ?? 0)}). Mudar o saldo só mexe na semana atual.</Ajuda>
        </div>
      </details>

        </div>
        <div className="mateus-col mateus-resumo">
          <SemanaHero semana={semanaAtual ?? semanas[semanas.length - 1]} />
          {encerrado(dados.mes, dados.hoje, dados.ciclo) && <SobraDoMes mes={dados.mes} sobra={sobraDoMes} />}
          <div className="cards three">
            <div className="card"><span>Receitas + Complementos</span><strong>{reais(t.receitas)}</strong></div>
            <div className="card"><span>Despesas</span><strong>{reais(t.despesas)}</strong></div>
            <div className={t.total < 0 ? "card alerta" : "card"}><span>Total</span><strong>{reais(t.total)}</strong><small>receitas − despesas</small></div>
          </div>
      <details className="panel semanas" ref={semanasRef}>
        <summary><h2>Ver todas as semanas do mês</h2></summary>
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
        <Ajuda>
          Disponível no mês (receitas − despesas + flash) dividido pelas semanas, valor do início do mês. Mudança depois em despesas,
          complementos ou flash sai só da semana em que aconteceu; mudança nas receitas é repartida da semana em diante.
        </Ajuda>
      </details>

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
