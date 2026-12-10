// Leitura do texto da fatura do C6 (linhas já extraídas do PDF).
// Regras de legacy/Index.html (parseInvoice, invCategory). Valores em centavos.

export type TipoItem = "compra" | "estorno" | "pagamento" | "encargo";

export type ItemFatura = {
  data: string; // AAAA-MM-DD (data da compra)
  descricao: string;
  categoria: string;
  tipo: TipoItem;
  valor: number; // estornos e pagamentos negativos
  cartao: string; // final de 4 dígitos
  titular: string;
  parcela: string; // "3/10" ou ""
};

export type FaturaLida = {
  mes: string; // mês do vencimento, AAAA-MM
  vencimento: string;
  fechamento: string;
  total: number;
  itens: ItemFatura[];
  cartoes: Record<string, { titular: string; subtotal: number }>;
  divergentes: string[]; // cartões cuja soma não bate com o subtotal do PDF
};

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// Nomes iguais aos do app antigo, para não separar as categorias já gravadas.
const CATEGORIAS: [string, RegExp][] = [
  ["Transferencias e Pix", /PIX|PICPAY/],
  ["Mercado e padaria", /SUPERMERC|PREZUNIC|HORTIFRUT|EMPORIO|PADARIA|DOCES/],
  ["Farmacia e saude", /DROGARIA|MANUAL SAUDE/],
  ["Transporte e carro", /UBER|99APP|METRO|POSTO|PETROPOLIS|ELOVIAS|LAMSA|ECOPONTE|CAR SYSTEM/],
  ["Alimentacao fora", /RESTAU|REST\b|\bBAR\b|IFD\*|99FOOD|BURGER|HAMBURG|FORNERIA|GALETO|COSTELAO|SANDUICH|CHURRAS|BUTECO|GASTRONOMIA|OTTO|CHAI|NINO|CATERING|CUMBUCA/],
  ["Assinaturas", /NETFLIX|SPOTIFY|OPENAI|WELLHUB|CLUBE|LIVELO/],
  ["Compras online", /AMAZON|MERCADOLIVRE|MERCADO\*|EBAZAR/],
  ["Bem-estar e beleza", /FIT ?DE ?FATO|BARBEARIA|BOTICARIO|OCCITANE|YOGI|PELLOMENOS|TATTOO/],
];

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const centavosTexto = (t: string) => Number(t.replace(/[.,]/g, ""));
const dd = (n: number | string) => String(n).padStart(2, "0");

export function categoria(descricao: string, tipo: TipoItem): string {
  if (tipo === "pagamento") return "Pagamentos";
  if (tipo === "encargo") return "Encargos";
  const achada = CATEGORIAS.find(([, re]) => re.test(descricao.toUpperCase()));
  return achada ? achada[0] : "Outros";
}

export function lerFatura(linhas: string[]): FaturaLida {
  const texto = linhas.join("\n");
  const fech = texto.match(/fechamento desta fatura em (\d{2})\/(\d{2})\/(\d{2})/i);
  const total = texto.match(/Total a pagar\s+R\$\s*([\d.]+,\d{2})/i);
  const venc = texto.match(/Vencimento:\s*(\d{1,2}) de ([A-Za-zÇç]+)/);
  if (!fech || !total || !venc) {
    throw new Error("Não reconheci este PDF como uma fatura C6 (fechamento, vencimento ou total ausentes).");
  }
  const mesFech = Number(fech[2]);
  const anoFech = 2000 + Number(fech[3]);
  const mesVenc = MESES.indexOf(semAcento(venc[2]).slice(0, 3)) + 1;
  if (!mesVenc) throw new Error("Mês de vencimento não reconhecido.");
  const anoVenc = mesVenc < mesFech ? anoFech + 1 : anoFech;

  const itens: ItemFatura[] = [];
  const cartoes: FaturaLida["cartoes"] = {};
  let cartao = "";
  let titular = "";
  for (const linha of linhas) {
    const cab = linha.match(/Final (\d{4}) - (.+?)(?:\s+Cart[aã]o Virtual)?\s+Subtotal deste cart[aã]o\s+R\$\s*(-?[\d.]+,\d{2})/i);
    if (cab) {
      cartao = cab[1];
      titular = cab[2].trim();
      cartoes[cartao] = { titular, subtotal: centavosTexto(cab[3]) };
      continue;
    }
    const m = linha.match(/^(\d{1,2}) (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s+(.+?)\s+(\d{1,3}(?:\.\d{3})*,\d{2})$/i);
    if (!m || !cartao) continue;
    const mes = MESES.indexOf(m[2].toLowerCase()) + 1;
    let descricao = m[3].replace(/\s*USD [\d.,]+\s*\|.*$/, "");
    let tipo: TipoItem = "compra";
    let parcela = "";
    // O app antigo só reconhecia "Inclusao de Pagamento"; o PDF também usa "Pagamento Fatura PIX".
    if (/Inclusao de Pagamento|^Pagamento Fatura/i.test(descricao)) tipo = "pagamento";
    else if (/- Estorno$/i.test(descricao)) {
      tipo = "estorno";
      descricao = descricao.replace(/\s*- Estorno$/i, "");
    } else if (/IOF Transa|Anuidade/i.test(descricao)) {
      tipo = "encargo";
      descricao = descricao.replace(/\s*IOF Transa\S+ Exterior/i, " - IOF exterior");
    }
    const p = descricao.match(/\s*- Parcela (\d+\/\d+)$/i);
    if (p) {
      parcela = p[1];
      descricao = descricao.slice(0, p.index);
    }
    descricao = descricao.replace(/\s+/g, " ").trim();
    const valor = centavosTexto(m[4]) * (tipo === "estorno" || tipo === "pagamento" ? -1 : 1);
    itens.push({
      data: `${mes > mesFech ? anoFech - 1 : anoFech}-${dd(mes)}-${dd(m[1])}`,
      descricao, tipo, parcela, valor, cartao, titular, categoria: categoria(descricao, tipo),
    });
  }
  if (!itens.length) throw new Error("Nenhum lançamento encontrado no PDF.");
  const divergentes = Object.keys(cartoes).filter((c) =>
    itens.filter((i) => i.cartao === c && i.tipo !== "pagamento").reduce((s, i) => s + i.valor, 0) !== cartoes[c].subtotal);
  return {
    mes: `${anoVenc}-${dd(mesVenc)}`,
    vencimento: `${anoVenc}-${dd(mesVenc)}-${dd(venc[1])}`,
    fechamento: `${anoFech}-${dd(mesFech)}-${fech[1]}`,
    total: centavosTexto(total[1]),
    itens, cartoes, divergentes,
  };
}

// Junta os pedaços de texto de uma página em linhas, pela altura (como no app antigo).
export type PedacoTexto = { str: string; x: number; y: number };
export function montarLinhas(pedacos: PedacoTexto[]): string[] {
  const linhas: { y: number; itens: PedacoTexto[] }[] = [];
  pedacos.filter((p) => p.str.trim()).sort((a, b) => b.y - a.y).forEach((p) => {
    const ultima = linhas[linhas.length - 1];
    if (ultima && Math.abs(ultima.y - p.y) < 3) ultima.itens.push(p);
    else linhas.push({ y: p.y, itens: [p] });
  });
  return linhas.map((l) => l.itens.sort((a, b) => a.x - b.x).map((p) => p.str).join(" ").replace(/\s+/g, " ").trim());
}
