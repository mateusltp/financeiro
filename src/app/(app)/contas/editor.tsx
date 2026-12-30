"use client";

import { Ajuda } from "../ajuda";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { lerConta, paraEditar, reais } from "@/lib/dinheiro";
import { secoesGastosCasal, type ItemGastos } from "@/lib/casa/gastos-casal";
import { hojeSP, mesLongo } from "@/lib/datas";
import { salvarContas } from "./acoes";
import { GRUPOS, SubirBoleto } from "./boleto";
import type { Boleto, Grupo } from "@/lib/boleto/ler-boleto";

export type DadosMes = {
  mes: string;
  existe: boolean;
  versao: string;
  copiadoDe: string | null;
  renda_mateus: number | null;
  renda_nathalia: number | null;
  despesas: { descricao: string; valor: number }[];
  mercado: { data: string | null; valor: number; local: string | null }[];
  extras: { rotulo: string; valor: number }[];
  formato: "secoes" | "antigo";
  gastos: { id: string; secao: string; descricao: string; valor: number; origem: string; data: string | null }[];
  fatura: number | null; // linha Cartão: fatura atual do mês anterior
  // Resumo do mês da Nathalia (o mês antes das contas): base do orçamento dela.
  resumo: { mes: string; existe: boolean; copiadoDe: string | null; salario: number | null; guardado: number | null; faturaEditavel: boolean };
};

type Despesa = { k: number; descricao: string; valor: string };
type Compra = { k: number; data: string; valor: string; local: string };
type Extra = { k: number; rotulo: string; valor: string };
type Gasto = { k: number; id?: string; secao: string; descricao: string; valor: string; origem: string; data: string | null };

const SECOES: Record<"secoes" | "antigo", { chave: string; titulo: string; nota: string }[]> = {
  secoes: [
    { chave: "compras", titulo: "Gastos no cartão do Mateus", nota: "Divididos por 2: a Nathalia paga metade." },
    { chave: "cartao_nathalia", titulo: "Gastos no cartão da Nathalia", nota: "Divididos por 2: ela já pagou a compra cheia, a metade do Mateus é descontada." },
    { chave: "cartao_mateus", titulo: "Gastos da Nathalia no cartão do Mateus", nota: "A Nathalia paga 100%." }
  ],
  antigo: [
    { chave: "compras", titulo: "Compras divididas por 2", nota: "A Nathalia paga metade." },
    { chave: "extra", titulo: "Extras (formato de 2026)", nota: "Positivo: 100% dela. Negativo: já dividido." },
  ],
};

// Chave das linhas na tela (não vai para o banco).
let ultimaChave = 0;
const k = () => ++ultimaChave;
const ehMercado = (d: string) => d.trim().toLowerCase() === "mercado";
// Como as linhas do boleto podem estar escritas nas despesas ("Cond", "Condomínio"...).
const NOMES_BOLETO: Record<Grupo, RegExp> = { aluguel: /^aluguel/i, condominio: /^cond/i, outros: /^outros?$/i };
const soma = (l: (number | null)[]) => l.reduce<number>((t, v) => t + (v ?? 0), 0);

// Editor de um mês das contas da casa (o bloco do mês na antiga planilha).
export function EditorContas({ dados, meses, pago }: { dados: DadosMes; meses: { valor: string; nome: string }[]; pago: boolean }) {
  const router = useRouter();
  const [rendaM, setRendaM] = useState(paraEditar(dados.renda_mateus));
  const [rendaN, setRendaN] = useState(paraEditar(dados.renda_nathalia));
  const [despesas, setDespesas] = useState<Despesa[]>(() => dados.despesas.map((d) => ({ k: k(), descricao: d.descricao, valor: paraEditar(d.valor) })));
  const [mercado, setMercado] = useState<Compra[]>(() => dados.mercado.map((m) => ({ k: k(), data: m.data ?? "", valor: paraEditar(m.valor), local: m.local ?? "" })));
  const [extras, setExtras] = useState<Extra[]>(() => dados.extras.map((e) => ({ k: k(), rotulo: e.rotulo, valor: paraEditar(e.valor) })));
  const [gastos, setGastos] = useState<Gasto[]>(() => dados.gastos.map((g) => ({ k: k(), id: g.id, secao: g.secao, descricao: g.descricao,
    valor: paraEditar(g.valor), origem: g.origem, data: g.data })));
  const [salario, setSalario] = useState(campoResumo(dados.resumo.salario));
  const [guardado, setGuardado] = useState(campoResumo(dados.resumo.guardado));
  const [faturaR, setFaturaR] = useState(campoResumo(dados.fatura));
  const [resumoMexido, setResumoMexido] = useState(!dados.resumo.existe && dados.resumo.copiadoDe !== null);
  const [desfazer, setDesfazer] = useState<{ texto: string; restaurar: () => void } | null>(null);
  const [sujo, setSujo] = useState(!dados.existe || resumoMexido);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const ver = (f: Filtro) => filtro === "todos" || filtro === f;

  useEffect(() => {
    if (!sujo) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [sujo]);

  // Atualiza uma lista e marca que há mudança não salva.
  function mexer<T>(set: React.Dispatch<React.SetStateAction<T>>) {
    return (f: (v: T) => T) => { set(f); setSujo(true); setMsg(null); };
  }
  const mDesp = mexer(setDespesas), mMerc = mexer(setMercado), mExt = mexer(setExtras), mGastos = mexer(setGastos);
  const mResumo = (set: (v: string) => void) => (v: string) => { set(v); setResumoMexido(true); setSujo(true); setMsg(null); };

  // Tira uma linha da lista e oferece Desfazer na barra de baixo (nada vai para o banco antes do Salvar).
  function tirar<T extends { k: number }>(m: (f: (v: T[]) => T[]) => void, lista: T[], item: T, texto: string) {
    const i = lista.indexOf(item);
    m((l) => l.filter((x) => x.k !== item.k));
    setDesfazer({ texto, restaurar: () => m((l) => [...l.slice(0, i), item, ...l.slice(i)]) });
  }

  // Preenche Aluguel, Condomínio e Outros com as somas do boleto (substitui o valor; cria a linha que faltar).
  function preencherBoleto(b: Boleto) {
    const antes = despesas;
    const nova = [...despesas];
    for (const grupo of Object.keys(GRUPOS) as Grupo[]) {
      const linhas = b.linhas.filter((l) => l.grupo === grupo);
      if (!linhas.length) continue;
      const valor = paraEditar(linhas.reduce((t, l) => t + l.valor, 0));
      const i = nova.findIndex((d) => NOMES_BOLETO[grupo].test(d.descricao.trim()));
      if (i >= 0) nova[i] = { ...nova[i], valor };
      else nova.push({ k: k(), descricao: GRUPOS[grupo], valor });
    }
    mDesp(() => nova);
    setDesfazer({ texto: "Boleto preenchido.", restaurar: () => mDesp(() => antes) });
  }

  // ===== Cálculos (os mesmos do banco, para ver antes de salvar) =====
  const rm = lerConta(rendaM), rn = lerConta(rendaN);
  const totalMercado = soma(mercado.map((m) => lerConta(m.valor)));
  const temMercado = mercado.length > 0;
  const valorDespesa = (d: Despesa) => (temMercado && ehMercado(d.descricao) ? totalMercado : lerConta(d.valor));
  const custo = soma(despesas.map(valorDespesa)) + (temMercado && !despesas.some((d) => ehMercado(d.descricao)) ? totalMercado : 0);
  const rendas = (rm ?? 0) + (rn ?? 0);
  const fracaoN = rendas > 0 ? (rn ?? 0) / rendas : null;
  const parteN = fracaoN === null ? null : Math.round(custo * fracaoN);
  const itensGastos: ItemGastos[] = gastos.map((g, i) => ({ secao: g.secao as ItemGastos["secao"], ordem: i, descricao: g.descricao, valor: lerConta(g.valor) ?? 0 }));
  const casal = secoesGastosCasal(dados.formato, itensGastos);
  const totalExtras = soma(extras.map((e) => lerConta(e.valor)));
  const faturaPix = dados.resumo.faturaEditavel ? lerResumo(faturaR) : dados.fatura;
  const pix = (parteN ?? 0) + (faturaPix ?? 0) + (gastos.length ? casal.total : 0) + totalExtras;

  const invalidos = [salario, guardado, faturaR, rendaM, rendaN, ...despesas.map((d) => d.valor), ...mercado.map((m) => m.valor), ...extras.map((e) => e.valor),
    ...gastos.map((g) => g.valor)].filter((v) => lerConta(v) === null).length;

  async function salvar() {
    if (invalidos) { setMsg({ texto: "Há valores que não consegui ler (em vermelho). Use 1.234,56 ou contas como 32+112.", erro: true }); return; }
    const semNome = despesas.some((d) => !d.descricao.trim() && lerConta(d.valor)) || extras.some((e) => !e.rotulo.trim() && lerConta(e.valor))
      || gastos.some((g) => !g.descricao.trim() && lerConta(g.valor));
    if (semNome) { setMsg({ texto: "Há valores sem descrição.", erro: true }); return; }
    setSalvando(true);
    setMsg(null);
    const r = await salvarContas(dados.mes, {
      renda_mateus: rm, renda_nathalia: rn,
      despesas: despesas.filter((d) => d.descricao.trim()).map((d) => ({ descricao: d.descricao.trim(), valor: valorDespesa(d) ?? 0 })),
      mercado: mercado.filter((m) => lerConta(m.valor) || m.local.trim())
        .map((m) => ({ data: m.data || null, valor: lerConta(m.valor) ?? 0, local: m.local.trim() || null })),
      extras: extras.filter((e) => e.rotulo.trim()).map((e) => ({ rotulo: e.rotulo.trim(), valor: lerConta(e.valor) ?? 0 })),
    }, gastos.filter((g) => g.descricao.trim()).map((g) => ({ id: g.id, secao: g.secao, descricao: g.descricao.trim(), valor: lerConta(g.valor) ?? 0, data: g.data || null })),
    resumoMexido ? { salario: lerResumo(salario), guardado: lerResumo(guardado),
      fatura: dados.resumo.faturaEditavel ? lerResumo(faturaR) : dados.fatura, despesas: pix - (faturaPix ?? 0) } : null)
      .catch(() => ({ ok: false as const, mensagem: "Não consegui falar com o servidor." }));
    setSalvando(false);
    if (!r.ok) { setMsg({ texto: r.mensagem, erro: true }); return; }
    setSujo(false);
    setResumoMexido(false);
    setDesfazer(null);
    setMsg({ texto: "Salvo ✅" });
    router.refresh();
  }

  function trocarMes(m: string) {
    if (sujo && !confirm("Há mudanças não salvas neste mês. Trocar mesmo assim?")) return;
    router.push(`/contas?mes=${m}`);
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
        <div className="subtabs" role="group" aria-label="Mostrar">
          {FILTROS.map((f) => (
            <button key={f.chave} type="button" className={f.chave === filtro ? "active" : undefined}
              aria-pressed={f.chave === filtro} onClick={() => setFiltro(f.chave)}>{f.nome}</button>
          ))}
        </div>
        <Ajuda>
          As contas de {mesLongo(dados.mes)} (mercado e compras do mês anterior) entram no orçamento da Nathalia de {mesLongo(anterior(dados.mes))}.
          A parte de cada um, os gastos do casal e o Pix são calculados ao salvar.
        </Ajuda>
      </div>
      <p className="contas-pagamento">
        {pago ? "Contas pagas em " : "Contas que serão pagas em "}<strong>{mesLongo(dados.mes)}</strong>
      </p>
      {!dados.existe && (
        <p className="notice">
          Mês novo. {dados.copiadoDe ? `Comecei com a renda, as despesas e os extras de ${mesLongo(dados.copiadoDe)}; confira os valores.` : ""} Ele
          só passa a existir quando você salvar.
        </p>
      )}

      {filtro === "todos" && <section className="panel">
        <h2>Renda</h2>
        <div className="fields">
          <label>Mateus <Valor valor={rendaM} onChange={(v) => { setRendaM(v); setSujo(true); }} /></label>
          <label>Nathalia <Valor valor={rendaN} onChange={(v) => { setRendaN(v); setSujo(true); }} /></label>
          <p className="muted">
            {fracaoN === null ? "Informe as rendas para dividir as contas."
              : `Mateus paga ${pct(1 - fracaoN)} e a Nathalia ${pct(fracaoN)} das despesas da casa.`}
          </p>
        </div>
      </section>}

      {ver("casa") && <section className="panel">
        <h2>Despesas da casa</h2>
        <SubirBoleto mes={dados.mes} onLido={preencherBoleto} />
        <div className="table-wrap">
          <table className="editavel">
            <thead><tr><th>Despesa</th><th className="amount">Valor</th><th className="amount">Mateus</th><th className="amount">Nathalia</th><th /></tr></thead>
            <tbody>
              {despesas.map((d) => {
                const auto = temMercado && ehMercado(d.descricao);
                const v = valorDespesa(d);
                return (
                  <tr key={d.k}>
                    <td><input value={d.descricao} aria-label="Despesa" placeholder="Ex.: Luz"
                      onChange={(e) => mDesp((l) => l.map((x) => (x.k === d.k ? { ...x, descricao: e.target.value } : x)))} /></td>
                    <td className="amount">
                      {auto ? <span title="Soma das compras de mercado">{reais(totalMercado)}</span>
                        : <Valor valor={d.valor} onChange={(val) => mDesp((l) => l.map((x) => (x.k === d.k ? { ...x, valor: val } : x)))} />}
                    </td>
                    <td className="amount muted">{fracaoN === null || v === null ? "--" : reais(v - Math.round(v * fracaoN))}</td>
                    <td className="amount muted">{fracaoN === null || v === null ? "--" : reais(Math.round(v * fracaoN))}</td>
                    <td><Remover onClick={() => tirar(mDesp, despesas, d, "Despesa removida.")} /></td>
                  </tr>
                );
              })}
              {temMercado && !despesas.some((d) => ehMercado(d.descricao)) && (
                <tr><td>Mercado <small>soma das compras</small></td><td className="amount">{reais(totalMercado)}</td><td /><td /><td /></tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th>Custo total</th><th className="amount">{reais(custo)}</th>
                <th className="amount">{parteN === null ? "--" : reais(custo - parteN)}</th>
                <th className="amount">{parteN === null ? "--" : reais(parteN)}</th><th />
              </tr>
            </tfoot>
          </table>
        </div>
        <button type="button" className="secundario" onClick={() => mDesp((l) => [...l, { k: k(), descricao: "", valor: "" }])}>+ Despesa</button>
      </section>}

      {ver("mercado") && <section className="panel">
        <div className="titulo-ajuda"><h2>Mercado</h2><Ajuda>Com compras aqui, a despesa Mercado vira a soma delas.</Ajuda></div>
        <div className="table-wrap">
          <table className="editavel">
            <thead><tr><th>Data</th><th className="amount">Valor</th><th>Onde</th><th /></tr></thead>
            <tbody>
              {mercado.map((m) => (
                <tr key={m.k}>
                  <td><input type="date" value={m.data} aria-label="Data"
                    onChange={(e) => mMerc((l) => l.map((x) => (x.k === m.k ? { ...x, data: e.target.value } : x)))} /></td>
                  <td className="amount"><Valor valor={m.valor} onChange={(v) => mMerc((l) => l.map((x) => (x.k === m.k ? { ...x, valor: v } : x)))} /></td>
                  <td><input value={m.local} aria-label="Onde" placeholder="Ex.: Guanabara"
                    onChange={(e) => mMerc((l) => l.map((x) => (x.k === m.k ? { ...x, local: e.target.value } : x)))} /></td>
                  <td><Remover onClick={() => tirar(mMerc, mercado, m, "Compra removida.")} /></td>
                </tr>
              ))}
            </tbody>
            {temMercado && <tfoot><tr><th>Total</th><th className="amount">{reais(totalMercado)}</th><th /><th /></tr></tfoot>}
          </table>
        </div>
        <button type="button" className="secundario"
          onClick={() => mMerc((l) => [...l, { k: k(), data: hojeSP(), valor: "", local: "" }])}>+ Compra de mercado</button>
      </section>}

      {ver("casal") && <section className="panel">
        <div className="titulo-ajuda"><h2>Gastos do casal</h2><Ajuda>O que a Nathalia lança pelo chat aparece aqui marcado como “chat”.</Ajuda></div>
        {SECOES[dados.formato].map((s) => {
          const linhas = gastos.filter((g) => g.secao === s.chave);
          const sub = casal.secoes.find((x) => (s.chave === "extra" ? x.chave !== "compras" : x.chave === chaveSecao(s.chave)));
          return (
            <div key={s.chave} className="secao-gastos">
              <h3>{s.titulo} <small className="muted">{s.nota}</small></h3>
              <div className="table-wrap">
                <table className="editavel">
                  <thead><tr><th>Item</th><th className="amount">Valor</th><th>Data da compra</th><th /></tr></thead>
                  <tbody>
                    {linhas.map((g) => (
                      <tr key={g.k}>
                        <td>
                          <input value={g.descricao} aria-label="Gasto" placeholder="Ex.: Presente"
                            onChange={(e) => mGastos((l) => l.map((x) => (x.k === g.k ? { ...x, descricao: e.target.value } : x)))} />
                          {g.origem === "chat" && <small className="selo">chat</small>}
                        </td>
                        <td className="amount"><Valor valor={g.valor} onChange={(v) => mGastos((l) => l.map((x) => (x.k === g.k ? { ...x, valor: v } : x)))} /></td>
                        <td><input type="date" value={g.data ?? ""} aria-label="Data da compra"
                          onChange={(e) => mGastos((l) => l.map((x) => (x.k === g.k ? { ...x, data: e.target.value || null } : x)))} /></td>
                        <td><Remover onClick={() => tirar(mGastos, gastos, g, "Gasto removido.")} /></td>
                      </tr>
                    ))}
                  </tbody>
                  {s.chave !== "extra" && sub && (
                    <tfoot><tr><th>Parte da Nathalia</th><th className="amount">{reais(sub.subtotal)}</th><th /><th /></tr></tfoot>
                  )}
                </table>
              </div>
              <button type="button" className="secundario"
                onClick={() => mGastos((l) => [...l, { k: k(), secao: s.chave, descricao: "", valor: "", origem: "app", data: hojeSP() }])}>+ Gasto</button>
            </div>
          );
        })}
        <p className="total-linha">Total dos gastos do casal para a Nathalia: <strong>{reais(casal.total)}</strong></p>
      </section>}

      {filtro === "todos" && <section className="panel">
        <h2>O que a Nathalia paga (Pix)</h2>
        <div className="table-wrap">
          <table className="editavel">
            <tbody>
              <tr><td>Casa <small>parte dela nas despesas</small></td><td className="amount">{reais(parteN)}</td><td /></tr>
              <tr><td>Cartão <small>fatura inicial de {mesLongo(anterior(dados.mes))}</small></td><td className="amount">{reais(faturaPix)}</td><td /></tr>
              <tr><td>Gastos {dados.mes.slice(0, 4)} <small>gastos do casal</small></td><td className="amount">{reais(gastos.length ? casal.total : 0)}</td><td /></tr>
              {extras.map((e) => (
                <tr key={e.k}>
                  <td><input value={e.rotulo} aria-label="Extra" placeholder="Ex.: Iphone 3/10"
                    onChange={(ev) => mExt((l) => l.map((x) => (x.k === e.k ? { ...x, rotulo: ev.target.value } : x)))} /></td>
                  <td className="amount"><Valor valor={e.valor} onChange={(v) => mExt((l) => l.map((x) => (x.k === e.k ? { ...x, valor: v } : x)))} /></td>
                  <td><Remover onClick={() => tirar(mExt, extras, e, "Extra removido.")} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th>Pix</th><th className="amount">{reais(pix)}</th><th /></tr></tfoot>
          </table>
        </div>
        <button type="button" className="secundario" onClick={() => mExt((l) => [...l, { k: k(), rotulo: "", valor: "" }])}>+ Extra</button>
        <p className="muted">Despesas de casa + compras conjuntas da Nathalia = Pix − Cartão = <strong>{reais(pix - (faturaPix ?? 0))}</strong>.</p>
      </section>}

      {ver("resumo") && <section className="panel">
        <div className="titulo-ajuda">
          <h2>Resumo do mês da Nathalia <small className="muted">{mesLongo(dados.resumo.mes)}</small></h2>
          <Ajuda>
            A base do orçamento dela: salário − guardado − fatura inicial − casa e compras conjuntas, dividido pelas semanas.
            {dados.resumo.faturaEditavel
              ? " A fatura inicial é o valor no começo do mês. Depois que o mês começa, ela muda pelo botão Atualizar da guia Nathalia."
              : " O mês já começou: a fatura muda pelo botão Atualizar da guia Nathalia, que guarda o histórico."}
          </Ajuda>
        </div>
        {dados.resumo.copiadoDe && <p className="muted">Comecei com o salário e o guardado de {mesLongo(dados.resumo.copiadoDe)}; confira.</p>}
        <div className="fields">
          <label>Salário <Valor valor={salario} onChange={mResumo(setSalario)} formatar={reais} /></label>
          <label>Guardado <Valor valor={guardado} onChange={mResumo(setGuardado)} formatar={reais} /></label>
          <label>
            Fatura inicial{" "}
            {dados.resumo.faturaEditavel ? <Valor valor={faturaR} onChange={mResumo(setFaturaR)} formatar={reais} />
              : <strong>{reais(dados.fatura)}</strong>}
          </label>
        </div>
      </section>}

      <div className="barra-salvar">
        <span className={msg?.erro ? "negative" : "muted"} role="status">
          {msg?.texto ?? desfazer?.texto ?? (sujo ? "Alterações não salvas." : "Tudo salvo.")}
        </span>
        {desfazer && !msg && (
          <button type="button" className="secundario" onClick={() => { desfazer.restaurar(); setDesfazer(null); }}>Desfazer</button>
        )}
        <button type="button" className="primary" onClick={salvar} disabled={salvando || (!sujo && dados.existe)}>
          {salvando ? "Salvando..." : "Salvar mês"}
        </button>
      </div>
    </div>
  );
}

// Filtros da tela: Renda e Pix só aparecem em "Todos". Só esconde; o que não foi salvo continua valendo.
type Filtro = "todos" | "resumo" | "casa" | "mercado" | "casal";
const FILTROS: { chave: Filtro; nome: string }[] = [
  { chave: "todos", nome: "Todos" },
  { chave: "casa", nome: "Despesas da casa" },
  { chave: "mercado", nome: "Mercado" },
  { chave: "casal", nome: "Gastos do casal" },
  { chave: "resumo", nome: "Resumo do mês" }

];

const anterior = (mes: string) => {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
};
// No resumo, vazio é "não preenchido" (o orçamento avisa) e zero aparece como R$ 0,00.
const campoResumo = (c: number | null) => (c === null ? "" : reais(c));
const lerResumo = (t: string) => (t.trim() ? lerConta(t) : null);
const pct = (f: number) => `${(f * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const chaveSecao = (s: string) => (s === "cartao_mateus" ? "cartaoMateus" : s === "cartao_nathalia" ? "cartaoNathalia" : "compras");

// Campo de valor: aceita 1.234,56 e contas simples (32+112). Ao sair do campo, vira "R$ 1.234,56"
// (uma conta vira o resultado). Fica vermelho se não der para ler.
function Valor({ valor, onChange, formatar = paraEditar }: { valor: string; onChange: (v: string) => void; formatar?: (c: number) => string }) {
  const lido = lerConta(valor);
  return (
    <input className="valor" inputMode="decimal" value={valor} aria-invalid={lido === null} placeholder="R$ 0,00"
      title={lido === null ? "Não consegui ler este valor" : undefined}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => { if (lido !== null && valor.trim() && formatar(lido) !== valor) onChange(formatar(lido)); }} />
  );
}

function Remover({ onClick }: { onClick: () => void }) {
  return <button type="button" className="remover" onClick={onClick} aria-label="Remover linha" title="Remover">×</button>;
}
