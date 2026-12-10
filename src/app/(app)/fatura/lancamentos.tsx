"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { reais } from "@/lib/dinheiro";
import type { ItemFatura } from "@/lib/fatura/ler-fatura";
import { Barras } from "../barras";

type Fatura = { mes: string; vencimento: string; total: number };

const mesCurto = (mes: string) =>
  new Date(mes + "-15T12:00:00Z").toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" });
const dataBR = (d: string) => d.split("-").reverse().join("/");
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const soma = (l: ItemFatura[]) => l.reduce((t, i) => t + i.valor, 0);
const unicos = (l: string[]) => Array.from(new Set(l)).sort();

const TIPOS: Record<string, string> = { compra: "Compra", estorno: "Estorno", pagamento: "Pagamento", encargo: "Encargo" };

// Filtros e visões da fatura escolhida. Regras de legacy/Index.html (renderInvoices, renderPending).
export function Lancamentos({ mes, faturas, itens }: { mes: string; faturas: Fatura[]; itens: ItemFatura[] }) {
  const router = useRouter();
  // A tela sempre abre no cartão da Nathalia (se a fatura tiver um).
  const [cartao, setCartao] = useState(() => itens.find((i) => /nathalia/i.test(i.titular))?.cartao ?? "");
  const [cat, setCat] = useState("");
  const [tipo, setTipo] = useState("");
  const [parcelado, setParcelado] = useState("");
  const [busca, setBusca] = useState("");

  const titularDe = useMemo(() => Object.fromEntries(itens.map((i) => [i.cartao, i.titular])), [itens]);
  const filtrados = useMemo(() => {
    const q = semAcento(busca.trim());
    return itens.filter((i) => (!cartao || i.cartao === cartao) && (!cat || i.categoria === cat) &&
      (!tipo || i.tipo === tipo) && (!parcelado || (parcelado === "sim") === Boolean(i.parcela)) &&
      semAcento(i.descricao).includes(q));
  }, [itens, cartao, cat, tipo, parcelado, busca]);

  const gastos = filtrados.filter((i) => i.tipo !== "pagamento");
  const agrupar = (chave: (i: ItemFatura) => string, rotulo: (v: string) => string) =>
    unicos(gastos.map(chave)).map((v) => ({ rotulo: rotulo(v), valor: soma(gastos.filter((i) => chave(i) === v)) }))
      .filter((g) => g.valor !== 0).sort((a, b) => b.valor - a.valor);
  const fatura = faturas.find((f) => f.mes === mes);

  function limpar() {
    setCartao(""); setCat(""); setTipo(""); setParcelado(""); setBusca("");
  }

  return (
    <>
      <div className="panel">
        <div className="fields">
          <label>
            Fatura
            <select value={mes} onChange={(e) => router.push(`/fatura?mes=${e.target.value}`)}>
              {faturas.map((f) => <option key={f.mes} value={f.mes}>{mesCurto(f.mes)}</option>)}
            </select>
          </label>
          <label>
            Cartão
            <select value={cartao} onChange={(e) => setCartao(e.target.value)}>
              <option value="">Todos</option>
              {unicos(itens.map((i) => i.cartao)).map((c) => <option key={c} value={c}>{c} - {titularDe[c]}</option>)}
            </select>
          </label>
          <label>
            Categoria
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Todas</option>
              {unicos(itens.map((i) => i.categoria)).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="">Todos</option>
              {unicos(itens.map((i) => i.tipo)).map((t) => <option key={t} value={t}>{TIPOS[t] ?? t}</option>)}
            </select>
          </label>
          <label>
            Parcelamento
            <select value={parcelado} onChange={(e) => setParcelado(e.target.value)}>
              <option value="">Todos</option>
              <option value="sim">Somente parcelados</option>
              <option value="nao">Somente à vista</option>
            </select>
          </label>
          <label>
            Buscar
            <input type="search" placeholder="Uber, mercado..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          </label>
          <button type="button" onClick={limpar}>Limpar filtros</button>
        </div>
      </div>

      <div className="cards">
        <div className="card featured">
          <span>Total da fatura</span><strong>{reais(fatura?.total)}</strong>
          {fatura && <small>Vencimento {dataBR(fatura.vencimento)}</small>}
        </div>
        <div className="card"><span>Gastos no filtro</span><strong>{reais(soma(gastos))}</strong><small>Compras e encargos menos estornos</small></div>
        <div className="card"><span>Lançamentos no filtro</span><strong>{filtrados.length}</strong></div>
        <div className="card">
          <span>Pagamentos no filtro</span><strong>{reais(-soma(filtrados.filter((i) => i.tipo === "pagamento")))}</strong>
          <small>Não entram nos gastos</small>
        </div>
      </div>

      <div className="columns">
        <section className="panel"><h2>Por categoria</h2><Barras itens={agrupar((i) => i.categoria, (v) => v)} /></section>
        {cartao ? (
          <ParcelasPendentes itens={itens.filter((i) => i.cartao === cartao)} />
        ) : (
          <section className="panel">
            <h2>Por cartão</h2>
            <Barras itens={agrupar((i) => i.cartao, (v) => `${v} - ${titularDe[v]?.split(" ")[0] ?? ""}`)} />
            <p className="muted">Escolha um cartão no filtro para ver as parcelas pendentes dele.</p>
          </section>
        )}
      </div>

      <section className="panel">
        <h2>Lançamentos</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Cartão</th><th>Parcela</th><th className="amount">Valor</th></tr>
            </thead>
            <tbody>
              {filtrados.map((i, k) => (
                <tr key={k}>
                  <td>{dataBR(i.data)}</td><td>{i.descricao}</td><td>{i.categoria}</td><td>{i.cartao}</td>
                  <td>{i.parcela || "-"}</td>
                  <td className={i.valor < 0 ? "amount negative" : "amount"}>{reais(i.valor)}</td>
                </tr>
              ))}
              {!filtrados.length && <tr><td colSpan={6} className="muted">Nenhum lançamento neste filtro.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// Parcelas que continuam depois desta fatura, com barra de progresso.
function ParcelasPendentes({ itens }: { itens: ItemFatura[] }) {
  const lista = itens.filter((i) => i.parcela && i.valor > 0).map((i) => {
    const [paga, total] = i.parcela.split("/").map(Number);
    return { ...i, faltam: total - paga, fracao: total ? paga / total : 1 };
  });
  const pendentes = lista.filter((i) => i.faltam > 0).sort((a, b) => a.faltam - b.faltam || b.valor - a.valor);
  const terminam = lista.filter((i) => i.faltam <= 0).map((i) => i.descricao);
  const resto = pendentes.reduce((t, i) => t + i.valor * i.faltam, 0);
  return (
    <section className="panel">
      <h2>Parcelas pendentes</h2>
      <p className="muted">
        {pendentes.length ? `Faltam ${reais(resto)} depois desta fatura.` : "Nenhuma parcela pendente neste cartão."}
        {terminam.length ? ` Terminam nesta fatura: ${terminam.join(", ")}.` : ""}
      </p>
      {pendentes.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Compra</th><th>Parcela</th><th>Faltam</th><th className="amount">Por mês</th></tr></thead>
            <tbody>
              {pendentes.map((i, k) => (
                <tr key={k}>
                  <td>{i.descricao}</td>
                  <td>
                    <div className="parcela-progresso" title={`${Math.round(i.fracao * 100)}% pago`}>
                      <div style={{ width: `${Math.min(100, i.fracao * 100)}%` }} />
                      <span>{i.parcela}</span>
                    </div>
                  </td>
                  <td>{i.faltam}x</td>
                  <td className="amount">{reais(i.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
