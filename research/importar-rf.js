/* Tesouro Direto e renda fixa da posição da B3 e da Posição Consolidada da XP → aplicações da Minha Carteira
 * (pedidos do dono: 17/11/2026, "faz a importação do Tesouro e renda fixa da B3"; 18/11/2026, "faz a importação
 * da renda fixa da XP agora").
 *
 * A posição da B3 é uma fotografia: diz o que há hoje, não quando nem por quanto entrou. Cada regra diz de
 * onde sai o que falta, e nada entra sem aviso:
 * - Tesouro: o título é casado com o preço do Tesouro (historico/tesouro.json) pelo tipo EXATO ("Prefixado"
 *   não é "Prefixado com Juros Semestrais") e pelo vencimento, que vale o do título casado. O preço médio é o
 *   Valor Aplicado da B3 dividido pela quantidade. A data da compra, que a posição não traz, é estimada: o
 *   último pregão em que o preço de compra do título passou pelo preço médio (a regra da posição de ação sem
 *   data), marcada `est`. O valor do dia pelo preço do Tesouro é conferido contra o da B3: mais de 5% de
 *   diferença é título casado errado, e a linha fica de fora até a pessoa confirmar.
 * - Bancários (CDB, LCI, LCA, LC, RDB, LF, LIG, LCD) com a taxa contratada digitada: a data da aplicação é a
 *   data de emissão da B3 (suposta: o banco emite na aplicação; a tela pede para conferir) e o valor aplicado
 *   sai da curva de trás para a frente, a partir do valor na curva da B3 na data da posição. O valor de hoje
 *   bate com a B3 por construção; aplicado, rendimento e faixa do IR dependem da taxa e da data estarem
 *   certas, e a próxima importação confere a curva daqui contra o valor novo da B3.
 * - Sem a taxa, e sempre em debênture, CRI e CRA (pagam juros e amortizam no caminho, o que a curva acumulada
 *   não acompanha, e costumam ser comprados no secundário depois da emissão): entra pelo valor de hoje da B3,
 *   sem indexador (pelaCota, em research/carteira-rf.js), e anda pelas atualizações. Tipo que a carteira não
 *   conhece entra como "Outro", do mesmo jeito.
 * - Importar de novo: a aplicação guarda o código da B3 (o ISIN no Tesouro), a instituição e a quantidade da
 *   B3 (`qb3`). Tesouro com outra quantidade vira compra ou resgate da diferença na data da posição; pelo
 *   valor de hoje, o valor é atualizado e a quantidade menor é resgate (não perda); pela taxa, a quantidade
 *   menor é resgate da fração. O que foi importado e sumiu da posição pode ser resgatado. Aplicação lançada à
 *   mão que parece a mesma fica a da pessoa, para não contar duas vezes.
 * - A movimentação da B3 não monta nada aqui: nenhuma linha de Tesouro ou renda fixa dela foi vista para
 *   conferir o formato. As linhas aparecem na conferência, ao lado da aplicação, para a pessoa ver as datas.
 *
 * A Posição Consolidada da XP traz o que a da B3 não traz: cada aplicação com a data, a taxa contratada e o
 * valor aplicado. Conferido num arquivo real (18/11/2026, uma LCI e um CDB em % do CDI): com os três, a curva
 * daqui chega à posição da XP a 0,003%. Então:
 * - Bancários com a taxa lida: entram com a data, a taxa e o valor aplicado da XP, sem conta de trás para a
 *   frente, e a curva daqui é conferida contra a posição da XP. Mais de 1% de diferença (outra convenção no
 *   IPCA+ ou no prefixado, taxa lida errado) entra pelo valor de hoje, com o aviso, e a pessoa pode escolher a
 *   taxa. Taxa que não dá para ler (ou sem a data) mostra os campos, como na B3.
 * - Debênture, CRI, CRA, IGP-M, Selic e o tipo desconhecido: pelo valor de hoje da XP, como na B3. O valor
 *   aplicado da XP faz o papel da quantidade (`qxp`): cai na mesma proporção num resgate parcial.
 * - Tesouro e título público na XP (NÃO vistos num arquivo real): a quantidade é a coluna da XP, se houver;
 *   senão o valor aplicado dividido pelo PU de compra do dia da aplicação, e a conferência dos 5% decide.
 * - Importar de novo: a aplicação é achada pelo tipo, pelo vencimento e pela data da aplicação (o emissor como
 *   a XP escreve, na que entrou pelo valor de hoje). Valor aplicado menor, com a posição nova ainda na curva, é
 *   resgate da fração; fora da curva, aviso. O que sumiu de um arquivo da XP mais novo pode ser resgatado.
 * - Fundos de investimento da XP (18/11/2026, "faz os fundos da XP também"): sem a data da aplicação, o valor
 *   aplicado e o CNPJ, entram pelo valor de hoje (tipo FUNDO, pelaCota), com a quantidade de cotas em `qxp`: na
 *   importação seguinte, cota nova remarca o valor e cota a mais ou a menos é aplicação ou resgate, não
 *   rendimento. Cotas a menos (até 3%) com um come-cotas no meio são o imposto: o valor cai, sem resgate. Achados
 *   pelo nome, pelo nome parecido e pelas mesmas cotas (nome mudado no ✎ ou pela XP); o lançado à mão com nome
 *   parecido fica o da pessoa.
 * - As duas fontes juntas: a B3 traz o que está custodiado na XP. A mesma aplicação é reconhecida pelo tipo e
 *   vencimento (o título, no Tesouro), pela custódia na XP e pelo valor perto na mesma data, nunca pelo texto do
 *   emissor (a XP escreve "CEF", a B3 "CAIXA ECONOMICA FEDERAL"); várias aplicações da XP podem somar um título
 *   só na B3. No mesmo envio, a linha da B3 sai e fica a da XP; na carteira, fica a que entrou primeiro, e a da
 *   B3 pode ser trocada pela da XP (que leva junto o código da B3). Valor que não fecha vira aviso, nunca some.
 * Módulo puro, testado em tests/importar-rf.test.mjs com arquivos fictícios.
 */

import { TIPOS_RF, curva, valorEm, motorDaAplicacao, pelaCota } from './carteira-rf.js';
import { norm, lerNum, lerDataCelula } from './importar.js';
import { lerTaxa } from '../app/js/taxa.js';

const fin = Number.isFinite;
const r2 = (x) => Math.round(x * 100) / 100;
const q6 = (x) => +x.toFixed(6);

/** Prefixo do produto da B3 ("CDB - ...") → tipo da carteira. O que não está aqui entra como OUTRO. */
export const TIPO_DO_PREFIXO = {
  CDB: 'CDB', LCI: 'LCI', LCA: 'LCA', LC: 'LC', RDB: 'RDB', LF: 'LF', LFS: 'LF', LFSC: 'LF', LFSN: 'LF', LFV: 'LF',
  CRI: 'CRI', CRA: 'CRA', DEB: 'DEB', DEBENTURE: 'DEB', DEBENTURES: 'DEB', LIG: 'LIG', LCD: 'LCD',
};
/** Os que entram pela taxa (com a data de emissão como aplicação). Debênture, CRI e CRA entram pelo valor de hoje. */
export const BANCARIOS = new Set(['CDB', 'LCI', 'LCA', 'LC', 'RDB', 'LF', 'LIG', 'LCD']);

/** Indexador da B3 ("DI", "IPCA", "PREFIXADO") → o da curva. SELIC, IGP-M e o resto: sem curva aqui. */
export function ixDoIndexador(txt) {
  const t = norm(txt).replace(/[^a-z+]/g, '');
  if (!t) return null;
  if (/^(di|cdi)/.test(t)) return 'cdi';
  if (/^ipca/.test(t)) return 'ipca+';
  if (/^pre/.test(t)) return 'pre';
  return null;
}
const IX_DA_TAXA = { 'CDI%': 'cdi', 'CDI+': 'cdi+', 'IPCA+': 'ipca+', Pré: 'pre' };
/**
 * Coluna de taxa ("110% CDI", "IPCA + 6,5%"; "12,50%" com o indexador sabido): { ix, taxa } ou null. IGP-M e
 * Selic não entram (não há curva daqui para eles), nem taxa fora do plausível ("1,1" em % do CDI é leitura errada).
 */
function taxaDaColuna(txt, ix) {
  if (!txt || /IGP|SELIC/i.test(txt)) return null;
  const conhecido = { cdi: 'CDI%', 'ipca+': 'IPCA+', pre: 'Pré' }[ix] || null;
  const p = lerTaxa(txt, conhecido);
  const ixT = p && IX_DA_TAXA[p.indexador];
  if (!ixT || !fin(p.taxa)) return null;
  const t = p.taxa;
  const plausivel = ixT === 'cdi' ? t >= 10 && t <= 300 : ixT === 'pre' ? t > 0 && t <= 60 : t >= 0 && t <= 30;
  return plausivel ? { ix: ixT, taxa: t } : null;
}

/* ------------------------------------------------------------ Tesouro */

// Nomes antigos dos títulos, que extrato de corretora ainda usa.
const NOMES_ANTIGOS = [
  [/^ltn\b/, 'tesouro prefixado'], [/^ntn-?f\b/, 'tesouro prefixado com juros semestrais'], [/^lft\b/, 'tesouro selic'],
  [/^ntn-?b princ/, 'tesouro ipca+'], [/^ntn-?b\b/, 'tesouro ipca+ com juros semestrais'], [/^ntn-?c\b/, 'tesouro igpm+ com juros semestrais'],
];
// O ano do nome do Educa+ e do Renda+ é o do começo dos pagamentos, não o do vencimento.
const ANOS_ATE_VENCER = { 'tesouro educa+': 4, 'tesouro renda+ aposentadoria extra': 19 };

/** Chave do título em historico/tesouro.json ("Tipo|vencimento") pelo produto e pelo vencimento da B3, ou null. */
export function tituloDoTesouro(produto, venc, tesouro) {
  if (!tesouro?.titulos) return null;
  let nome = norm(produto).replace(/\s*\d{4}\s*$/, '').trim();
  const ano = Number(/(\d{4})\s*$/.exec(norm(produto))?.[1]) || null;
  for (const [re, x] of NOMES_ANTIGOS) if (re.test(nome)) { nome = x; break; }
  const doTipo = Object.entries(tesouro.titulos).filter(([, x]) => norm(x.tipo) === nome);
  if (venc) {
    const exato = doTipo.filter(([, x]) => x.venc === venc);
    if (exato.length === 1) return exato[0][0];
  }
  if (ano) {
    const vencAno = ano + (ANOS_ATE_VENCER[nome] || 0);
    const peloAno = doTipo.filter(([, x]) => Number(x.venc.slice(0, 4)) === vencAno);
    if (peloAno.length === 1 && (!venc || venc.slice(0, 4) === peloAno[0][1].venc.slice(0, 4))) return peloAno[0][0];
  }
  return null;
}

/** PU do título na data (o último até ela): `campo` 'v' (venda, o de resgate) ou 'c' (compra). */
export function puEm(titulo, datas, dt, campo = 'v') {
  const arr = titulo[campo] || titulo.v;
  for (let k = arr.length - 1; k >= 0; k--) {
    const d = datas[titulo.i + k];
    if (d && d <= dt && fin(arr[k]) && arr[k] > 0) return arr[k];
  }
  return null;
}

/**
 * Data estimada da compra pelo preço médio: o último pregão até `ate` em que o PU de compra (o de venda, quando
 * o título não estava à venda) cruzou o preço médio, ou fechou nele; sem cruzamento, o pregão de preço mais
 * perto (`cruzou: false`: título comprado antes do começo da série, que fica no primeiro dia dela).
 */
export function estimarCompraTd(titulo, datas, pm, ate) {
  const d = []; const p = [];
  for (let k = 0; k < titulo.v.length; k++) {
    const dt = datas[titulo.i + k];
    if (!dt || (ate && dt > ate)) continue;
    const x = titulo.c?.[k] > 0 ? titulo.c[k] : titulo.v[k];
    if (fin(x) && x > 0) { d.push(dt); p.push(x); }
  }
  if (!d.length || !(pm > 0)) return null;
  for (let k = d.length - 1; k >= 0; k--) {
    const b = p[k] - pm;
    if (b === 0) return { dt: d[k], cruzou: true };
    if (k > 0) { const a = p[k - 1] - pm; if (a !== 0 && (a < 0) !== (b < 0)) return { dt: d[k], cruzou: true }; }
  }
  let melhor = 0;
  for (let k = 1; k < d.length; k++) if (Math.abs(p[k] - pm) < Math.abs(p[melhor] - pm)) melhor = k;
  return { dt: d[melhor], cruzou: false };
}

/* ------------------------------------------------------------ curva */

/** Valor, na data `ate`, de R$ 1 aplicado em `dt` pela taxa (o fator da curva), ou null. */
function fatorDaCurva({ dt, ix, taxa, venc }, ate, fontes) {
  const s = curva({ dt, ix, taxa, venc }, { cdi: fontes.cdi, ipca: fontes.ipca, ate });
  const u = valorEm(s, ate);
  return u > 0 ? u : null;
}

/** Valor aplicado que, pela taxa, chega a `valorHoje` na `data`: valorHoje dividido pelo fator da curva. */
export function aplicadoPelaTaxa({ dt, ix, taxa, venc }, valorHoje, data, fontes) {
  const u = fatorDaCurva({ dt, ix, taxa, venc }, data, fontes);
  return u ? valorHoje / u : null;
}

/** Quantidade (títulos, unidades da curva ou cotas) e valor de uma aplicação da carteira na data. */
export function valorDoItemEm(it, data, fontes) {
  const m = motorDaAplicacao(it, { cdi: fontes.cdi, ipca: fontes.ipca, tesouro: fontes.tesouro, ate: data });
  if (m.erro) return null;
  const qtd = m.custo.filter((x) => x.dt <= data).reduce((s, x) => s + (x.tipo === 'venda' ? -x.qtd : x.qtd), 0);
  const u = valorEm(m.serie, data);
  return { qtd, valor: fin(u) ? qtd * u : null };
}
const ultimoEvento = (it) => [it.dt, ...(it.mov || []).map((m) => m.dt)].sort().pop();

/* ------------------------------------------------------------ instituição */

const COMUNS = new Set(['banco', 'corretora', 'de', 'do', 'da', 'dos', 'das', 'e', 'sa', 's', 'a', 'cctvm', 'dtvm', 'ctvm', 'ltda', 'investimentos', 'valores', 'titulos', 'mobiliarios', 'cambio', 'distribuidora', 'financeira', 'instituicao']);
const palavras = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !COMUNS.has(w));
/** Mesma instituição? `estrito`: o mesmo texto (o que a B3 escreveu); senão, uma palavra em comum, ou uma das duas sem nome. */
function mesmaInst(a, b, estrito = false) {
  if (estrito) return norm(a) === norm(b);
  const x = palavras(a); const y = palavras(b);
  return !x.length || !y.length || x.some((w) => y.includes(w));
}
/** Custodiado na XP: "XP INVESTIMENTOS CCTVM S/A" na posição da B3, "XP Investimentos" no arquivo da XP. */
const naXp = (inst) => palavras(inst).includes('xp');
/**
 * Emissor parecido, para a aplicação lançada à mão que parece a da XP: um nome contém o outro ("BTG Pactual" e
 * "Banco BTG Pactual"), ou a sigla são as iniciais do outro ("CEF" e "Caixa Econômica Federal").
 */
function emissorParecido(a, b) {
  const x = palavras(a); const y = palavras(b);
  if (!x.length || !y.length) return false;
  const [menor, maior] = x.length <= y.length ? [x, y] : [y, x];
  if (menor.every((w) => maior.includes(w))) return true;
  return menor.length === 1 && maior.length >= 2 && maior.map((w) => w[0]).join('') === menor[0];
}

// Palavras de qualquer nome de fundo, que não distinguem um do outro.
const GENERICOS_FUNDO = new Set(['fundo', 'fundos', 'investimento', 'investimentos', 'fi', 'fic', 'fim', 'fia', 'fii', 'cic', 'classe', 'classes', 'cotas', 'renda', 'fixa', 'rf', 'multimercado', 'acoes', 'credito', 'privado', 'simples', 'rl', 'longo', 'prazo', 'referenciado', 'di', 'cp', 'lp', 'responsabilidade', 'limitada', 'em']);
/** Fundo lançado à mão com nome parecido ("Trend Cash" e "Trend Cash CIC de Classes RF Simples RL"). */
function nomeDeFundoParecido(a, b) {
  const x = palavras(a).filter((w) => !GENERICOS_FUNDO.has(w)); const y = palavras(b).filter((w) => !GENERICOS_FUNDO.has(w));
  if (!x.length || !y.length) return false;
  const [menor, maior] = x.length <= y.length ? [x, y] : [y, x];
  return menor.every((w) => maior.includes(w));
}

/** O come-cotas mais recente depois de `de` e até `ate`: o último dia de semana de maio e de novembro (sem feriado). */
export function comeCotasEntre(de, ate) {
  let achou = null;
  for (let a = Number(de.slice(0, 4)); a <= Number(ate.slice(0, 4)); a++) {
    for (const m of [5, 11]) {
      const d = new Date(Date.UTC(a, m, 0));
      while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
      const iso = d.toISOString().slice(0, 10);
      if (iso > de && iso <= ate && (!achou || iso > achou)) achou = iso;
    }
  }
  return achou;
}

/* ------------------------------------------------------------ a mesma aplicação nas duas fontes */

const mesesEntre = (a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / (30.44 * 86400000);
/** Folga da comparação de valor: 2%, mais 1,5% por mês de distância quando o valor é uma foto (sem curva que o leve à data). */
const folga = (meses = 0) => Math.min(0.15, 0.02 + 0.015 * meses);
/** A chave do casamento entre as fontes: o título no Tesouro; o tipo e o vencimento na renda fixa. */
const chaveDoTitulo = (x) => (x.tipo === 'TD' ? (x.td ? `TD|${x.td}` : null) : x.venc ? `RF|${x.tipo}|${x.venc}` : null);

/**
 * Casa os elementos de A com os de B de mesma chave, pelo valor na mesma data (`comparar(a, b)` → { va, vb, f }, f a
 * folga): 1 para 1 quando o par é o único dentro da folga dos dois lados; senão, vários de um lado que somam um do
 * outro (a B3 junta numa linha as aplicações do mesmo título que a XP lista uma a uma); o resto que tem candidato do
 * outro lado fica em dúvida. Devolve Map(elemento → { como, com }), dos dois lados: 'um' (o par), 'parte' (este e
 * outros somam `com[0]`), 'todo' (este é a soma de `com`) e 'duvida'.
 */
function casar(A, B, comparar) {
  const res = new Map();
  const grupos = new Map();
  for (const a of A) { const k = chaveDoTitulo(a); if (k) { if (!grupos.has(k)) grupos.set(k, { as: [], bs: [] }); grupos.get(k).as.push(a); } }
  for (const b of B) { const k = chaveDoTitulo(b); if (k && grupos.has(k)) grupos.get(k).bs.push(b); }
  for (const { as, bs } of grupos.values()) {
    if (!bs.length) continue;
    const cmp = new Map();
    const c = (a, b) => { const k = `${as.indexOf(a)}|${bs.indexOf(b)}`; if (!cmp.has(k)) cmp.set(k, comparar(a, b)); return cmp.get(k); };
    const ok = (a, b) => { const x = c(a, b); return !!x && x.va > 0 && x.vb > 0 && Math.abs(x.va / x.vb - 1) <= x.f; };
    const feitos = new Set();
    for (const a of as) {
      const cand = bs.filter((b) => ok(a, b));
      if (cand.length === 1 && as.filter((y) => ok(y, cand[0])).length === 1) { res.set(a, { como: 'um', com: cand }); res.set(cand[0], { como: 'um', com: [a] }); feitos.add(a); feitos.add(cand[0]); }
    }
    const ra = as.filter((a) => !feitos.has(a)); const rb = bs.filter((b) => !feitos.has(b));
    if (!ra.length || !rb.length) continue;
    // Vários de um lado somando o único que sobrou do outro.
    const fecha = (partes, todo, ladoA) => {
      let s = 0; let f = 0; let v = null;
      for (const p of partes) { const x = ladoA ? c(p, todo) : c(todo, p); if (!x) return false; s += ladoA ? x.va : x.vb; v = ladoA ? x.vb : x.va; f = Math.max(f, x.f); }
      return v > 0 && Math.abs(s / v - 1) <= f;
    };
    if (rb.length === 1 && ra.length > 1 && fecha(ra, rb[0], true)) { for (const a of ra) res.set(a, { como: 'parte', com: rb }); res.set(rb[0], { como: 'todo', com: ra }); continue; }
    if (ra.length === 1 && rb.length > 1 && fecha(rb, ra[0], false)) { for (const b of rb) res.set(b, { como: 'parte', com: ra }); res.set(ra[0], { como: 'todo', com: rb }); continue; }
    for (const a of ra) res.set(a, { como: 'duvida', com: rb });
    for (const b of rb) res.set(b, { como: 'duvida', com: ra });
  }
  return res;
}

/* ------------------------------------------------------------ plano */

const ehProdutoRf = (p) => /^(tesouro|ltn|lft|ntn)\b/.test(norm(p)) || !!TIPO_DO_PREFIXO[norm(String(p || '').split(' - ')[0]).toUpperCase().replace(/[^A-Z]/g, '')];

/**
 * Plano do Tesouro e da renda fixa, linha a linha da posição (da B3 e da XP).
 *
 * @param o.carteira    a carteira de hoje ({ rf })
 * @param o.extraidos   saídas de `extrair` (research/importar.js): `rf`, `movimentos`, `fontes` e `dataPosicao` de cada arquivo
 * @param o.fontes      { cdi, ipca, tesouro }, os mesmos da conta da carteira
 * @param o.hoje        data de hoje (ISO)
 * @param o.dataPadrao  data da posição quando o nome do arquivo não traz (a tela pergunta)
 * @param o.posicaoDe   (id) → { qtd, custo } da aplicação na carteira hoje, para o preço da compra a mais
 * @param o.brl, o.dataBr, o.qtdTxt  formatação das observações
 * @returns { linhas, semData, temTd, temRf, temXp }
 */
export function planejarRf({
  carteira, extraidos, fontes = {}, hoje, dataPadrao, posicaoDe = () => null,
  brl = (v) => `R$ ${v.toFixed(2)}`, dataBr = (d) => d.split('-').reverse().join('/'), qtdTxt = (q) => String(+q.toFixed(4)),
}) {
  const tesouro = fontes.tesouro;
  const soma = (a, b) => (a > 0 || b > 0 ? (a > 0 ? a : 0) + (b > 0 ? b : 0) : null);
  // A linha mais nova de cada aplicação, somada dentro do mesmo arquivo. Chave: na B3, o código e a instituição; na
  // XP, o nome, a data da aplicação e a taxa (duas aplicações iguais no mesmo dia viram uma).
  const porChave = new Map();
  let semData = false;
  const datasTd = []; const datasRf = []; const datasXp = [];
  extraidos.forEach((x, ordem) => {
    const ehXp = (x.fontes || []).includes('xp-posicao');
    if (ehXp) datasXp.push(x.dataPosicao || dataPadrao || hoje);
    for (const c of x.abasRf || []) (c === 'TD' ? datasTd : datasRf).push(x.dataPosicao || dataPadrao || hoje);
    for (const r of x.rf || []) {
      if (!x.dataPosicao) semData = true;
      const D = x.dataPosicao || dataPadrao || hoje;
      const xp = r.fonte === 'xp';
      const k = xp ? `${r.classe}|xp|${norm(r.produto)}|${r.aplicacao || ''}|${norm(r.taxaTxt)}` : `${r.classe}|${r.cod || norm(r.produto)}|${norm(r.inst)}`;
      const atual = porChave.get(k);
      if (atual && atual.ordem === ordem && atual.D === D) {
        atual.qtd = soma(atual.qtd, r.qtd); atual.valor += r.valor;
        atual.aplicado = soma(atual.aplicado, r.aplicado); atual.valorLiq = soma(atual.valorLiq, r.valorLiq);
        continue;
      }
      if (!atual || D > atual.D || (D === atual.D && ordem > atual.ordem)) porChave.set(k, { ...r, fonte: xp ? 'xp' : 'b3', D, ordem, k });
      if (!x.abasRf && !ehXp) (r.classe === 'TD' ? datasTd : datasRf).push(D);
    }
  });
  const movsRf = extraidos.flatMap((x) => x.movimentos || []).filter((m) => ehProdutoRf(m.produto));
  const movsDe = (r) => {
    if (r.fonte === 'xp') return [];
    const alvo = norm(r.produto); const cod = r.cod ? norm(r.cod) : null;
    return movsRf.filter((m) => { const p = norm(m.produto); return (p === alvo || (cod && p.includes(cod))) && mesmaInst(m.inst, r.inst); })
      .slice(0, 8).map((m) => ({ dt: m.dt, mov: m.mov, sentido: m.sentido, qtd: m.qtd, preco: m.preco, valor: m.valor }));
  };

  /* O que se sabe de cada linha antes de procurar na carteira: o título do Tesouro, o tipo e, na XP, a curva. */
  /** Quantidade de títulos de uma linha de Tesouro da XP: a coluna, se vier; senão o valor aplicado pelo PU de compra do dia. */
  function qtdDoTdXp(r) {
    if (r.qtd > 0) return { qtdTd: r.qtd, qtdCalc: false };
    const t = r.td && tesouro?.titulos?.[r.td];
    if (!t || !(r.aplicado > 0) || !r.aplicacao) return { qtdTd: null, qtdCalc: false };
    const pu = puEm(t, tesouro.datas, r.aplicacao, 'c') || puEm(t, tesouro.datas, r.aplicacao, 'v');
    if (!pu) return { qtdTd: null, qtdCalc: false };
    const x = r.aplicado / pu; const cent = Math.round(x * 100) / 100;
    return { qtdTd: cent > 0 && Math.abs(cent / x - 1) <= 0.01 ? cent : q6(x), qtdCalc: true };
  }
  const temCurva = (ix) => fontes.cdi?.datas?.length && (ix !== 'ipca+' || fontes.ipca?.length);
  const linhas0 = [...porChave.values()];
  for (const r of linhas0) {
    if (r.classe === 'TD') {
      r.tipo = 'TD';
      r.td = tituloDoTesouro(r.fonte === 'xp' ? r.titulo || r.produto : r.produto, r.venc, tesouro);
      if (r.fonte === 'xp') Object.assign(r, qtdDoTdXp(r)); else r.qtdTd = r.qtd;
      continue;
    }
    r.tipo = r.tipo === 'FUNDO' ? 'FUNDO' : TIPO_DO_PREFIXO[norm(r.prefixo).toUpperCase().replace(/[^A-Z]/g, '')] || 'OUTRO';
    if (r.fonte !== 'xp') continue;
    const ix = BANCARIOS.has(r.tipo) ? ixDoIndexador(r.indexador) : null;
    r.taxaLida = ix ? taxaDaColuna(r.taxaTxt, ix) : null;
    if (r.taxaLida && r.aplicacao && r.aplicacao < r.D && r.aplicado > 0 && temCurva(r.taxaLida.ix)) {
      const u = fatorDaCurva({ dt: r.aplicacao, ...r.taxaLida, venc: r.venc }, r.D, fontes);
      if (u) { r.curvaXp = r.taxaLida; r.conf = { nossa: r.aplicado * u, desvio: (r.aplicado * u) / r.valor - 1 }; }
    }
  }
  /** Valor de uma linha do arquivo noutra data: pela curva (XP com a taxa) ou pelo preço do Tesouro; senão o mesmo, com folga. */
  function valorDaLinhaEm(r, dt) {
    if (dt === r.D) return { v: r.valor, f: folga() };
    if (r.curvaXp && dt > r.aplicacao) { const u = fatorDaCurva({ dt: r.aplicacao, ...r.curvaXp, venc: r.venc }, dt, fontes); if (u) return { v: r.aplicado * u, f: folga() }; }
    if (r.classe === 'TD' && r.qtdTd > 0 && r.td && tesouro) { const pu = puEm(tesouro.titulos[r.td], tesouro.datas, dt, 'v'); if (pu) return { v: r.qtdTd * pu, f: folga() }; }
    return { v: r.valor, f: folga(mesesEntre(dt, r.D)) };
  }
  /** Valor de uma aplicação da carteira na data; a que anda pelo valor informado ganha a folga do tempo desde a última foto. */
  function valorDoItemNaData(it, dt) {
    const x = valorDoItemEm(it, dt, fontes);
    if (!x || !(x.valor > 0)) return null;
    if (!pelaCota(it)) return { v: x.valor, f: folga() };
    const foto = [it.dt, ...(it.mov || []).filter((m) => m.tipo === 'valor').map((m) => m.dt)].filter((d) => d <= dt).sort().pop() || it.dt;
    return { v: x.valor, f: folga(mesesEntre(dt, foto)) };
  }

  // As duas fontes no mesmo envio: a linha da B3 custodiada na XP que é a mesma aplicação de uma linha da XP sai, e
  // fica a da XP, que traz a data e a taxa. Valor que não fecha fica nas duas, com o aviso na da B3.
  const linhasXp = linhas0.filter((r) => r.fonte === 'xp');
  let linhasB3 = linhas0.filter((r) => r.fonte !== 'xp');
  const duvidaNoEnvio = new Set();
  if (linhasXp.length) {
    const noEnvio = casar(linhasXp, linhasB3.filter((r) => naXp(r.inst)), (x, b) => { const a = valorDaLinhaEm(x, b.D); return { va: a.v, vb: b.valor, f: a.f }; });
    const sai = new Set();
    for (const [el, c] of noEnvio) {
      if (el.fonte !== 'xp') { if (c.como === 'duvida') duvidaNoEnvio.add(el); else sai.add(el); continue; }
      if (c.como === 'um') { const b = c.com[0]; el.deB3 = { cod: b.cod, inst: b.inst, qtd: b.qtd }; el.nota = 'a posição da B3 deste envio traz a mesma aplicação: fica a da XP, com a data e a taxa'; }
      else if (c.como === 'parte') { const n = noEnvio.get(c.com[0])?.com.length || 2; el.nota = `a posição da B3 deste envio junta esta e mais ${n - 1} ${n - 1 === 1 ? 'aplicação' : 'aplicações'} da XP numa linha: ficam as da XP`; }
      else if (c.como === 'todo') el.nota = `a posição da B3 deste envio traz esta aplicação em ${c.com.length} linhas: fica a da XP`;
    }
    linhasB3 = linhasB3.filter((r) => !sai.has(r));
  }

  const lista = carteira?.rf || [];
  const usados = new Set();
  const linhas = [];
  const exato = new Map();
  const usar = (r, it) => { if (it) { exato.set(r, it); usados.add(it.id); } };
  // B3: o código (com a instituição escrita igual) ou, sem código, o tipo, o emissor e o vencimento. A aplicação que
  // veio da XP e levou o código da B3 é achada pelo código.
  for (const r of linhasB3) {
    const daB3 = (it) => !usados.has(it.id) && (it.orig === 'b3' || (it.orig === 'xp' && it.cod && r.cod)) && mesmaInst(it.inst, r.inst, true);
    if (r.classe === 'TD') { if (r.td) usar(r, lista.find((it) => daB3(it) && it.tipo === 'TD' && (it.cod && r.cod ? it.cod === r.cod : it.td === r.td))); }
    else usar(r, lista.find((it) => daB3(it) && it.tipo !== 'TD' && (it.cod && r.cod ? it.cod === r.cod : it.tipo === r.tipo && norm(it.emissor) === norm(r.emissor) && it.venc === r.venc)));
  }
  // XP: o tipo e o vencimento (no Tesouro, o título), e então a data da aplicação, o emissor como a XP escreve e a taxa,
  // afrouxando nessa ordem, cada passada em todas as linhas antes da seguinte; com mais de uma candidata, a de valor
  // mais perto do da linha na data. Dois CDBs do mesmo dia e vencimento em bancos diferentes (dividir pelo FGC) não
  // podem trocar de lugar: um resgate falso sairia de uma reimportação do mesmo arquivo. A que entrou pelo valor de
  // hoje (data = a da importação) e a de data editada são achadas pelo emissor, na última passada.
  const daXp = (it) => !usados.has(it.id) && it.orig === 'xp';
  const mesmoVenc = (it, r) => (it.venc || null) === (r.venc || null);
  const mesmoEmissor = (it, r) => !!norm(r.emissor) && norm(it.emissor) === norm(r.emissor);
  // O fundo e o "Outro" guardam o nome do arquivo (até 60 letras): é por ele que se acham.
  const mesmoNome = (it, r) => !!it.nome && norm(it.nome) === norm(String(r.produto).slice(0, 60));
  const mesmaTaxa = (it, r) => !r.taxaLida || (it.ix === r.taxaLida.ix && Math.abs(Number(it.taxa) - r.taxaLida.taxa) < 1e-9);
  const naData = (it, r) => !!r.aplicacao && it.dt === r.aplicacao;
  const PASSADAS_RF = [
    (it, r) => it.ix && naData(it, r) && mesmoEmissor(it, r) && mesmaTaxa(it, r),
    (it, r) => it.ix && naData(it, r) && mesmoEmissor(it, r),
    (it, r) => it.ix && naData(it, r),
    (it, r) => mesmoEmissor(it, r) || mesmoNome(it, r),
    // Fundo com o nome mudado (no ✎ do cartão, ou pela XP): o nome parecido e, por último, a mesma quantidade de cotas.
    (it, r) => r.tipo === 'FUNDO' && nomeDeFundoParecido(it.nome, r.produto),
    (it, r) => r.tipo === 'FUNDO' && r.qtd > 0 && it.qxp > 0 && Math.abs(it.qxp - r.qtd) < 0.005,
  ];
  const PASSADAS_TD = [naData, () => true];
  const maisPerto = (r, cands) => {
    if (cands.length < 2) return cands[0];
    const dist = (it) => { const v = valorDoItemEm(it, r.D, fontes)?.valor; return fin(v) ? Math.abs(v - r.valor) : Infinity; };
    return cands.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  };
  for (let k = 0; k < PASSADAS_RF.length; k++) {
    for (const r of linhasXp) {
      if (exato.has(r)) continue;
      if (r.classe === 'TD') { if (r.td && PASSADAS_TD[k]) usar(r, maisPerto(r, lista.filter((it) => daXp(it) && it.tipo === 'TD' && it.td === r.td && PASSADAS_TD[k](it, r)))); }
      else usar(r, maisPerto(r, lista.filter((it) => daXp(it) && it.tipo === r.tipo && mesmoVenc(it, r) && PASSADAS_RF[k](it, r))));
    }
  }
  // Entre as fontes, na carteira: a linha da XP com a aplicação que veio da posição da B3 (custodiada na XP), e a
  // linha da B3 (custodiada na XP) com a aplicação que veio da XP.
  const comItem = (r, it) => { const b = valorDoItemNaData(it, r.D); return b && { va: r.valor, vb: b.v, f: b.f }; };
  const cruzXp = linhasXp.length ? casar(linhasXp.filter((r) => !exato.has(r)), lista.filter((it) => !usados.has(it.id) && it.orig === 'b3' && naXp(it.inst)), comItem) : new Map();
  const cruzB3 = casar(linhasB3.filter((r) => !exato.has(r) && naXp(r.inst)), lista.filter((it) => !usados.has(it.id) && it.orig === 'xp' && !it.cod), comItem);
  for (const m of [cruzXp, cruzB3]) for (const el of m.keys()) if (el.id) usados.add(el.id);

  /** Linha da B3 que é a aplicação vinda da XP (custodiada na XP): fica a da XP, que tem a data e a taxa. */
  function daCruzB3(c, r) {
    const ids = c.com.map((it) => it.id);
    if (c.como === 'um') return { existente: ids[0], acoes: ['manter', 'substituir'], acao: 'manter', motivo: `veio da posição da XP, com a data da aplicação${r.classe === 'TD' ? '' : ', a taxa e o valor aplicado'}: fica a da XP, para não contar duas vezes` };
    if (c.como === 'todo') return { existente: ids[0], acoes: ['manter'], acao: 'manter', motivo: `a B3 junta numa linha ${ids.length} aplicações que vieram da posição da XP: ficam as da XP, para não contar duas vezes` };
    if (c.como === 'parte') return { existente: ids[0], acoes: ['manter'], acao: 'manter', motivo: 'esta e outras linhas da B3 somam uma aplicação que veio da posição da XP: fica a da XP, para não contar duas vezes' };
    return { alerta: true, acoes: ['pular', 'importar'], acao: 'pular', motivo: `a carteira tem ${ids.length === 1 ? 'uma aplicação' : 'aplicações'} da posição da XP com o mesmo ${r.classe === 'TD' ? 'título' : 'tipo e vencimento'} e outro valor: se for a mesma, deixe sem importar, para não contar duas vezes` };
  }
  const duvidaEnvio = (r) => ({ alerta: true, acoes: ['pular', 'importar'], acao: 'pular', motivo: `a posição da XP deste envio traz ${r.classe === 'TD' ? 'o mesmo título' : 'aplicação do mesmo tipo e vencimento'} com outro valor: se for a mesma, deixe sem importar, para não contar duas vezes` });

  function linhaTd(r) {
    const base = { k: r.k, fonte: 'b3', classe: 'TD', tipo: 'TD', nome: r.produto, produto: r.produto, inst: r.inst, cod: r.cod, venc: r.venc, qtd: r.qtd, valorArq: r.valor, aplicado: r.aplicado, D: r.D, movs: movsDe(r) };
    const chave = r.td;
    if (!chave) return { ...base, acoes: ['pular'], acao: 'pular', alerta: true, motivo: tesouro ? 'título que não achei no preço do Tesouro pelo nome e pelo vencimento' : 'sem os preços do Tesouro: recarregue a página e importe de novo' };
    const t = tesouro.titulos[chave];
    const pm = r.aplicado > 0 ? r.aplicado / r.qtd : null;
    const pu = puEm(t, tesouro.datas, r.D, 'v');
    const nossa = pu ? pu * r.qtd : null;
    Object.assign(base, { td: chave, venc: t.venc, pm, estimada: pm ? estimarCompraTd(t, tesouro.datas, pm, r.D) : null, conferencia: nossa ? { nossa, arq: r.valor } : null });
    const longe = nossa && Math.abs(nossa / r.valor - 1) > 0.05;
    const avisoLonge = longe ? `pelo preço do Tesouro, ${qtdTxt(r.qtd)} ${r.qtd === 1 ? 'título vale' : 'títulos valem'} ${brl(nossa)} em ${dataBr(r.D)} e a B3 mostra ${brl(r.valor)}: confira se é este título` : null;

    let ex = exato.get(r);
    if (!ex && cruzB3.get(r)) return { ...base, ...daCruzB3(cruzB3.get(r), r) };
    if (!ex && duvidaNoEnvio.has(r)) return { ...base, ...duvidaEnvio(r) };
    ex ||= lista.find((it) => !usados.has(it.id) && it.tipo === 'TD' && !it.orig && it.td === chave && mesmaInst(it.inst, r.inst));
    if (ex) {
      usados.add(ex.id);
      const comum = { ...base, existente: ex.id, alerta: !!longe };
      if (!ex.orig) return { ...comum, acoes: ['manter', 'substituir', 'acrescentar'], acao: 'manter', motivo: avisoLonge || 'parece ser o título lançado à mão: fica o seu, para não contar duas vezes' };
      const atual = valorDoItemEm(ex, r.D, { tesouro });
      const q1 = atual?.qtd;
      if (!fin(q1) || Math.abs(q1 - r.qtd) <= 0.0005) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: avisoLonge || 'já está na carteira' };
      if (r.D <= ultimoEvento(ex)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `a carteira tem ${qtdTxt(q1)} títulos e movimento depois de ${dataBr(r.D)}, a data desta posição` };
      const dq = r.qtd - q1;
      let mov;
      if (dq > 0) {
        const puC = puEm(t, tesouro.datas, r.D, 'c') || pu;
        const custo1 = posicaoDe(ex.id)?.custo;
        let preco = r.aplicado > 0 && fin(custo1) ? (r.aplicado - custo1) / dq : null;
        if (!(preco > 0) || (puC && Math.abs(preco / puC - 1) > 0.3)) preco = puC;
        mov = { dt: r.D, tipo: 'aporte', qtd: q6(dq), valor: r2(dq * preco) };
      } else mov = { dt: r.D, tipo: 'resgate', qtd: q6(-dq), valor: r2(-dq * (pu || 0)) };
      return { ...comum, movsNovos: [mov], acoes: ['ajustar', 'substituir', 'manter'], acao: 'ajustar', motivo: `a B3 tem ${qtdTxt(r.qtd)} e a carteira ${qtdTxt(q1)}: ${dq > 0 ? 'compra' : 'resgate'} de ${qtdTxt(Math.abs(dq))} na data da posição` };
    }
    if (longe) return { ...base, acoes: ['pular', 'importar'], acao: 'pular', alerta: true, motivo: avisoLonge };
    return { ...base, acoes: ['importar', 'pular'], acao: 'importar', precisaPm: !pm, motivo: pm ? null : 'a posição veio sem o valor aplicado: informe o preço médio' };
  }

  function linhaRf(r) {
    const tipo = r.tipo;
    const ix = ixDoIndexador(r.indexador);
    const podeTaxa = BANCARIOS.has(tipo) && !!ix;
    const daColuna = podeTaxa ? taxaDaColuna(r.taxaTxt, ix) : null;
    const nome = tipo === 'OUTRO' ? r.produto : [TIPOS_RF[tipo].nome, r.emissor].filter(Boolean).join(' ');
    const base = {
      k: r.k, fonte: 'b3', classe: 'RF', tipo, nome, produto: r.produto, inst: r.inst, cod: r.cod, emissor: r.emissor, venc: r.venc, emissao: r.emissao,
      qtd: r.qtd, valorArq: r.valor, D: r.D, ix: daColuna?.ix || ix, taxa: daColuna?.taxa ?? null, dtAplicacao: r.aplicacao || r.emissao || null, podeTaxa, movs: movsDe(r),
    };
    if (r.venc && r.venc <= r.D) return { ...base, acoes: ['pular'], acao: 'pular', motivo: `venceu em ${dataBr(r.venc)}` };
    const porValor = !podeTaxa ? (['DEB', 'CRI', 'CRA'].includes(tipo) ? 'debênture, CRI e CRA entram pelo valor de hoje da B3: pagam juros e amortizam no caminho, o que a curva daqui não acompanha'
      : tipo === 'OUTRO' ? `tipo que a carteira não acompanha (${r.prefixo || 'sem prefixo'}): entra pelo valor de hoje, como outro investimento`
        : `indexador ${r.indexador || 'não informado'}: entra pelo valor de hoje da B3`) : null;

    let ex = exato.get(r);
    if (!ex && cruzB3.get(r)) return { ...base, ...daCruzB3(cruzB3.get(r), r) };
    if (!ex && duvidaNoEnvio.has(r)) return { ...base, ...duvidaEnvio(r) };
    ex ||= lista.find((it) => !usados.has(it.id) && !it.orig && it.tipo === tipo && it.emissor && norm(it.emissor) === norm(r.emissor) && (!r.venc || !it.venc || it.venc === r.venc) && mesmaInst(it.inst, r.inst));
    if (!ex) return { ...base, acoes: ['importar', 'pular'], acao: 'importar', motivo: porValor };
    usados.add(ex.id);
    const comum = { ...base, existente: ex.id };
    if (!ex.orig) return { ...comum, acoes: ['manter', 'substituir', 'acrescentar'], acao: 'manter', motivo: 'parece ser a aplicação lançada à mão: fica a sua, para não contar duas vezes' };
    if (r.D <= ultimoEvento(ex)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `já está na carteira, com movimento em ${dataBr(ultimoEvento(ex))} ou depois` };
    const atual = valorDoItemEm(ex, r.D, fontes);
    if (ex.ix) {
      // Pela taxa: quantidade menor é resgate da fração; a curva daqui é conferida contra o valor novo da B3.
      if (ex.qb3 > 0 && Math.abs(ex.qb3 - r.qtd) > 1e-6 && atual?.valor > 0) {
        const mov = r.qtd < ex.qb3 ? { dt: r.D, tipo: 'resgate', valor: r2(atual.valor * (1 - r.qtd / ex.qb3)) } : { dt: r.D, tipo: 'aporte', valor: r2(r.valor * (r.qtd - ex.qb3) / r.qtd) };
        return { ...comum, movsNovos: [mov], qb3Novo: r.qtd, acoes: ['ajustar', 'substituir', 'manter'], acao: 'ajustar', motivo: `a quantidade na B3 passou de ${qtdTxt(ex.qb3)} para ${qtdTxt(r.qtd)}: ${mov.tipo === 'resgate' ? 'resgate' : 'aplicação'} de ${brl(mov.valor)} na data da posição` };
      }
      const deriva = atual?.valor > 0 ? atual.valor / r.valor - 1 : null;
      if (fin(deriva) && Math.abs(deriva) > 0.01) return { ...comum, alerta: true, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `pela taxa daqui vale ${brl(atual.valor)} e a B3 mostra ${brl(r.valor)} em ${dataBr(r.D)}: confira a taxa e a data da aplicação (no ✎ do cartão)` };
      return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: 'já está na carteira, e a curva daqui bate com a B3' };
    }
    // Pelo valor de hoje: o valor das cotas que havia vai para o da B3; a diferença de quantidade é resgate ou aplicação.
    const q1 = ex.qb3 > 0 ? ex.qb3 : r.qtd;
    const unit = r.valor / r.qtd;
    const movs = [{ dt: r.D, tipo: 'valor', valor: r2(q1 * unit) }];
    if (r.qtd < q1 - 1e-9) movs.push({ dt: r.D, tipo: 'resgate', valor: r2((q1 - r.qtd) * unit) });
    else if (r.qtd > q1 + 1e-9) movs.push({ dt: r.D, tipo: 'aporte', valor: r2((r.qtd - q1) * unit) });
    const extra = movs[1] ? `, com ${movs[1].tipo === 'resgate' ? 'resgate' : 'aplicação'} de ${brl(movs[1].valor)} (a quantidade foi de ${qtdTxt(q1)} para ${qtdTxt(r.qtd)})` : '';
    return { ...comum, movsNovos: movs, qb3Novo: r.qtd, acoes: ['atualizar', 'substituir', 'manter'], acao: 'atualizar', motivo: `pelo valor de hoje: vai para ${brl(r.valor)}, o da B3 de ${dataBr(r.D)}${extra}` };
  }

  /* ------------------------------------------------ linhas da XP */

  /** Linha da XP que é a aplicação vinda da posição da B3 (custodiada na XP). `melhora`: a XP traz o que a B3 não tem. */
  function daCruzXp(c, r, melhora) {
    const it = c.com[0];
    if (c.como === 'um') {
      const semMov = !(it.mov || []).some((m) => m.tipo !== 'valor');
      const herdar = { ...(it.cod ? { cod: it.cod } : {}), ...(it.inst ? { inst: it.inst } : {}), ...(it.qb3 ? { qb3: it.qb3 } : {}) };
      if (!melhora) return { existente: it.id, herdar, acoes: ['manter', 'substituir'], acao: 'manter', motivo: 'já está na carteira pela posição da B3: fica a da B3, para não contar duas vezes' };
      const como = it.tipo === 'TD' ? 'com a data da compra estimada' : it.ix ? 'com a data de emissão como aplicação' : 'pelo valor de hoje, sem a taxa';
      return { existente: it.id, herdar, acoes: ['substituir', 'manter'], acao: semMov ? 'substituir' : 'manter', motivo: `já está na carteira pela posição da B3, ${como}: a XP traz a data da aplicação${it.tipo === 'TD' ? '' : ', a taxa e o valor aplicado'}${semMov ? '' : ' (trocar apaga os resgates e aportes lançados nela)'}` };
    }
    if (c.como === 'parte') return { existente: it.id, acoes: ['manter'], acao: 'manter', motivo: 'a posição da B3 juntou esta e outras aplicações da XP num título só, que já está na carteira: fica o da B3, para não contar duas vezes' };
    if (c.como === 'todo') return { existente: it.id, acoes: ['manter'], acao: 'manter', motivo: `já está na carteira em ${c.com.length} aplicações vindas da posição da B3: ficam as da B3, para não contar duas vezes` };
    return { alerta: true, acoes: ['pular', 'importar'], acao: 'pular', motivo: `a carteira tem ${c.com.length === 1 ? 'uma aplicação' : 'aplicações'} da posição da B3, na XP, com o mesmo ${r.classe === 'TD' ? 'título' : 'tipo e vencimento'} e outro valor: se for a mesma, deixe sem importar, para não contar duas vezes` };
  }
  const herdarDoEnvio = (r) => (r.deB3 ? { herdar: { ...(r.deB3.cod ? { cod: r.deB3.cod } : {}), ...(r.deB3.inst ? { inst: r.deB3.inst } : {}), ...(r.deB3.qtd > 0 && r.classe !== 'TD' ? { qb3: r.deB3.qtd } : {}) } } : {});
  const comNota = (txt, r) => [txt, r.nota].filter(Boolean).join('; ') || null;

  function linhaXpTd(r) {
    const base = { k: r.k, fonte: 'xp', classe: 'TD', tipo: 'TD', nome: r.titulo || r.produto, produto: r.produto, inst: r.inst, cod: null, venc: r.venc, qtd: r.qtdTd, qtdCalculada: !!r.qtdCalc, valorArq: r.valor, aplicado: r.aplicado, D: r.D, movs: [], ...herdarDoEnvio(r) };
    if (!r.td) return { ...base, acoes: ['pular'], acao: 'pular', alerta: true, motivo: tesouro ? 'título que não achei no preço do Tesouro pelo nome e pelo vencimento' : 'sem os preços do Tesouro: recarregue a página e importe de novo' };
    const t = tesouro.titulos[r.td];
    // "LFT" e "NTN-B" viram o nome do título no Tesouro; o nome que já é do Tesouro ("Tesouro Educa+ 2029") fica.
    Object.assign(base, { td: r.td, venc: t.venc, nome: /^tesouro/i.test(base.nome) ? base.nome : t.nome || base.nome });
    if (!(r.qtdTd > 0)) return { ...base, acoes: ['pular'], acao: 'pular', alerta: true, motivo: 'a XP não mostrou a quantidade, nem o valor aplicado com a data para calcular: importe este título pela posição da B3' };
    const q = r.qtdTd;
    const pm = r.aplicado > 0 ? r.aplicado / q : null;
    const pu = puEm(t, tesouro.datas, r.D, 'v');
    const nossa = pu ? pu * q : null;
    const dtCompra = r.aplicacao && r.aplicacao < r.D ? r.aplicacao : null;
    Object.assign(base, { pm, dtCompra, estimada: !dtCompra && pm ? estimarCompraTd(t, tesouro.datas, pm, r.D) : null, conferencia: nossa ? { nossa, arq: r.valor } : null });
    const longe = nossa && Math.abs(nossa / r.valor - 1) > 0.05;
    const avisoLonge = longe ? `pelo preço do Tesouro, ${qtdTxt(q)} ${q === 1 ? 'título vale' : 'títulos valem'} ${brl(nossa)} em ${dataBr(r.D)} e a XP mostra ${brl(r.valor)}: confira se é este título` : null;
    const notaQtd = r.qtdCalc ? `a XP não mostra a quantidade: calculada pelo valor aplicado e pelo preço do Tesouro em ${dataBr(r.aplicacao)}` : null;

    const ex = exato.get(r);
    if (ex) {
      const comum = { ...base, existente: ex.id, alerta: !!longe };
      if (r.D <= ultimoEvento(ex)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `já está na carteira, com movimento em ${dataBr(ultimoEvento(ex))} ou depois` };
      const q1 = valorDoItemEm(ex, r.D, { tesouro })?.qtd;
      const tolQ = r.qtdCalc ? Math.max(0.0005, (q1 || 0) * 0.005) : 0.0005;
      if (!fin(q1) || Math.abs(q1 - q) <= tolQ) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: avisoLonge || 'já está na carteira' };
      if (q > q1) return { ...comum, alerta: true, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `a XP mostra ${qtdTxt(q)} títulos nesta aplicação e a carteira tem ${qtdTxt(q1)}: confira (compra nova na XP vem como outra aplicação)` };
      const mov = { dt: r.D, tipo: 'resgate', qtd: q6(q1 - q), valor: r2((q1 - q) * (pu || 0)) };
      return { ...comum, movsNovos: [mov], acoes: ['ajustar', 'substituir', 'manter'], acao: 'ajustar', motivo: `a XP tem ${qtdTxt(q)} e a carteira ${qtdTxt(q1)}: resgate de ${qtdTxt(q1 - q)} na data da posição` };
    }
    const c = cruzXp.get(r);
    if (c) return { ...base, ...daCruzXp(c, r, !!dtCompra) };
    const manual = lista.find((it) => !usados.has(it.id) && it.tipo === 'TD' && !it.orig && it.td === r.td && mesmaInst(it.inst, r.inst));
    if (manual) { usados.add(manual.id); return { ...base, existente: manual.id, acoes: ['manter', 'substituir', 'acrescentar'], acao: 'manter', motivo: 'parece ser o título lançado à mão: fica o seu, para não contar duas vezes' }; }
    if (!pm) return { ...base, acoes: ['importar', 'pular'], acao: 'importar', precisaPm: true, motivo: comNota([notaQtd, 'a posição veio sem o valor aplicado: informe o preço médio'].filter(Boolean).join('; '), r) };
    if (longe) return { ...base, acoes: ['pular', 'importar'], acao: 'pular', alerta: true, motivo: comNota([avisoLonge, notaQtd].filter(Boolean).join('; '), r) };
    return { ...base, acoes: ['importar', 'pular'], acao: 'importar', motivo: comNota(notaQtd, r) };
  }

  function linhaXpRf(r) {
    const tipo = r.tipo;
    const ix = BANCARIOS.has(tipo) ? ixDoIndexador(r.indexador) : null;
    const podeTaxa = !!ix;
    const fundo = tipo === 'FUNDO';
    const nome = tipo === 'OUTRO' || fundo ? r.produto : [TIPOS_RF[tipo].nome, r.emissor].filter(Boolean).join(' ');
    const base = {
      k: r.k, fonte: 'xp', classe: 'RF', tipo, nome, produto: r.produto, inst: r.inst, cod: null, emissor: r.emissor, venc: r.venc,
      qtd: r.qtd, valorArq: r.valor, aplicado: r.aplicado, valorLiq: r.valorLiq, D: r.D, ix: r.taxaLida?.ix || ix, taxa: r.taxaLida?.taxa ?? null,
      dtAplicacao: r.aplicacao && r.aplicacao < r.D ? r.aplicacao : null, taxaTxt: r.taxaTxt, podeTaxa, porCurva: !!r.curvaXp, movs: [], ...herdarDoEnvio(r),
      ...(fundo ? { cotas: r.cotas, valorCota: r.valorCota, dataCota: r.dataCota, emCotizacao: r.emCotizacao } : {}),
    };
    const notaCotizacao = r.emCotizacao ? `${brl(r.emCotizacao)} em cotização na XP (aplicação ou resgate em andamento) não entram: aparecem na importação seguinte` : null;
    if (r.venc && r.venc <= r.D) return { ...base, acoes: ['pular'], acao: 'pular', motivo: `venceu em ${dataBr(r.venc)}` };
    const desvio = r.conf?.desvio;
    const curvaOk = !!r.curvaXp && Math.abs(desvio) <= 0.01;
    const txtCurva = !r.conf ? null : Math.abs(desvio) <= 0.001 ? `com a data, a taxa e o valor aplicado da XP, a curva daqui chega aos ${brl(r.valor)} da XP em ${dataBr(r.D)}`
      : `pela taxa e pela data da XP, a curva daqui dá ${brl(r.conf.nossa)} em ${dataBr(r.D)}, e a XP mostra ${brl(r.valor)}`;

    const ex = exato.get(r);
    if (ex) {
      const comum = { ...base, existente: ex.id };
      if (r.D <= ultimoEvento(ex)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `já está na carteira, com movimento em ${dataBr(ultimoEvento(ex))} ou depois` };
      const atual = valorDoItemEm(ex, r.D, fontes);
      if (ex.ix) {
        // Pela taxa: as unidades da curva são o valor aplicado que resta. Valor aplicado menor na XP, com a posição nova
        // ainda na curva daqui, é resgate da fração; fora da curva, aviso.
        if (!(atual?.qtd > 0) || !(atual.valor > 0)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: 'já está na carteira' };
        const u = atual.valor / atual.qtd;
        const naCurva = r.aplicado > 0 && Math.abs((r.aplicado * u) / r.valor - 1) <= 0.01;
        if (naCurva && r.aplicado < atual.qtd * 0.999) {
          const mov = { dt: r.D, tipo: 'resgate', valor: r2((atual.qtd - r.aplicado) * u) };
          return { ...comum, movsNovos: [mov], acoes: ['ajustar', 'substituir', 'manter'], acao: 'ajustar', motivo: `a XP mostra ${brl(r.aplicado)} aplicados e a carteira tinha ${brl(atual.qtd)}: resgate de ${brl(mov.valor)} na data da posição` };
        }
        if (Math.abs(atual.valor / r.valor - 1) <= 0.01) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: 'já está na carteira, e a curva daqui bate com a XP' };
        return { ...comum, alerta: true, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `pela taxa daqui vale ${brl(atual.valor)} e a XP mostra ${brl(r.valor)} em ${dataBr(r.D)}${r.aplicado > 0 ? `, com ${brl(r.aplicado)} aplicados` : ''}: confira a taxa e a data da aplicação (no ✎ do cartão)` };
      }
      // Pelo valor de hoje: a quantidade da XP (`qxp`: as cotas, no fundo; o valor aplicado, na renda fixa) separa
      // aplicação e resgate da variação de preço. Sem ela de um dos lados, só o valor muda.
      const q1 = ex.qxp > 0 && r.qtd > 0 ? ex.qxp : null;
      const unit = q1 ? r.valor / r.qtd : null;
      const movs = [{ dt: r.D, tipo: 'valor', valor: r2(q1 ? q1 * unit : r.valor) }];
      if (q1 && r.qtd < q1 * (1 - 1e-6)) movs.push({ dt: r.D, tipo: 'resgate', valor: r2((q1 - r.qtd) * unit) });
      else if (q1 && r.qtd > q1 * (1 + 1e-6)) movs.push({ dt: r.D, tipo: 'aporte', valor: r2((r.qtd - q1) * unit) });
      const ate = fundo && movs[1]?.tipo === 'resgate' ? comeCotasEntre(ultimoEvento(ex), r.D) : null;
      // Come-cotas (último dia útil de maio e de novembro, menos no fundo de ações): o imposto sai em cotas. Queda de
      // até 3% das cotas com um come-cotas no meio é imposto: o valor cai e o rendimento sai líquido, sem resgate (que
      // contaria como dinheiro devolvido). Lançar como resgate continua na lista.
      const queda = q1 ? 1 - r.qtd / q1 : 0;
      if (ate && queda <= 0.03 && !/acoes|\bfia\b/.test(`${norm(r.sub)} ${norm(r.produto)}`)) {
        return { ...comum, movsNovos: [{ dt: r.D, tipo: 'valor', valor: r2(r.valor) }], movsPorAcao: { ajustar: movs }, comeCotas: ate, qxpNovo: r.qtd, acoes: ['atualizar', 'ajustar', 'substituir', 'manter'], acao: 'atualizar',
          motivo: comNota(`as cotas foram de ${qtdTxt(q1)} para ${qtdTxt(r.qtd)} (${(queda * 100).toFixed(1).replace('.', ',')}% a menos) com o come-cotas de ${dataBr(ate)} no meio: é o imposto, e o valor vai para ${brl(r.valor)}, o da XP de ${dataBr(r.D)}, sem resgate. Se você resgatou, escolha lançar como resgate`, { nota: notaCotizacao }) };
      }
      const extra = movs[1] ? `, com ${movs[1].tipo === 'resgate' ? 'resgate' : 'aplicação'} de ${brl(movs[1].valor)} (${fundo ? 'as cotas foram' : 'o valor aplicado foi'} de ${fundo ? qtdTxt(q1) : brl(q1)} para ${fundo ? qtdTxt(r.qtd) : brl(r.qtd)}${ate ? `; o come-cotas de ${dataBr(ate)} entra junto` : ''})` : '';
      return { ...comum, movsNovos: movs, ...(r.qtd > 0 ? { qxpNovo: r.qtd } : {}), acoes: ['atualizar', 'substituir', 'manter'], acao: 'atualizar', motivo: comNota(`pelo valor de hoje: vai para ${brl(r.valor)}, o da XP de ${dataBr(r.D)}${extra}`, { nota: notaCotizacao }) };
    }
    const c = cruzXp.get(r);
    if (c) return { ...base, ...daCruzXp(c, r, curvaOk) };
    const manual = fundo ? lista.find((it) => !usados.has(it.id) && !it.orig && it.tipo === 'FUNDO' && nomeDeFundoParecido(it.nome, r.produto))
      : lista.find((it) => !usados.has(it.id) && !it.orig && it.tipo === tipo && it.emissor && emissorParecido(it.emissor, r.emissor) && (!r.venc || !it.venc || it.venc === r.venc) && mesmaInst(it.inst, r.inst));
    if (manual) { usados.add(manual.id); return { ...base, existente: manual.id, acoes: ['manter', 'substituir', 'acrescentar'], acao: 'manter', motivo: fundo ? 'parece ser o fundo lançado à mão: fica o seu, para não contar duas vezes' : 'parece ser a aplicação lançada à mão: fica a sua, para não contar duas vezes' }; }
    if (fundo) {
      const txt = `fundo: entra pelo valor de hoje da XP${r.dataCota ? ` (cota de ${dataBr(r.dataCota)})` : ''} e é atualizado a cada importação${r.cotas ? '; aplicação e resgate pela quantidade de cotas' : ''}`;
      // Fundo da XP na carteira que nenhuma linha achou: pode ser este, com outro nome e outra quantidade de cotas.
      const sobra = lista.filter((it) => !usados.has(it.id) && it.orig === 'xp' && it.tipo === 'FUNDO');
      const aviso = sobra.length ? `a carteira tem ${sobra.length === 1 ? 'um fundo' : 'fundos'} da XP que não ${sobra.length === 1 ? 'aparece' : 'aparecem'} neste arquivo (${sobra.map((it) => it.nome).join(', ')}): se for o mesmo com outro nome, deixe sem importar e atualize o da carteira` : null;
      return { ...base, ...(aviso ? { alerta: true } : {}), acoes: ['importar', 'pular'], acao: 'importar', motivo: [aviso, txt, notaCotizacao].filter(Boolean).join('; ') };
    }

    if (!podeTaxa) {
      const porValor = ['DEB', 'CRI', 'CRA'].includes(tipo) ? 'debênture, CRI e CRA entram pelo valor de hoje da XP: pagam juros e amortizam no caminho, o que a curva daqui não acompanha'
        : tipo === 'OUTRO' ? `tipo que a carteira não acompanha (${r.prefixo || 'sem prefixo'}): entra pelo valor de hoje, como outro investimento`
          : `${r.taxaTxt ? `taxa ${r.taxaTxt}` : 'sem a taxa'}: entra pelo valor de hoje da XP`;
      return { ...base, acoes: ['importar', 'pular'], acao: 'importar', motivo: comNota(porValor, r) };
    }
    if (!base.dtAplicacao) return { ...base, acoes: ['pelovalor', 'importar', 'pular'], acao: 'pelovalor', motivo: comNota('a XP não mostrou a data da aplicação: entra pelo valor de hoje; para entrar pela taxa, escolha importar e informe a data', r) };
    if (!r.taxaLida) return { ...base, acoes: ['importar', 'pular'], acao: 'importar', motivo: comNota(`não li a taxa${r.taxaTxt ? ` "${r.taxaTxt}"` : ''}: digite a taxa contratada, ou a aplicação entra pelo valor de hoje`, r) };
    if (!curvaOk) return { ...base, conferencia: r.conf, alerta: true, acoes: ['pelovalor', 'importar', 'pular'], acao: 'pelovalor', motivo: comNota(`${txtCurva || 'sem a curva para conferir'}: entra pelo valor de hoje; para entrar pela taxa, escolha importar (e confira a taxa e a data)`, r) };
    return { ...base, conferencia: r.conf, acoes: ['importar', 'pular'], acao: 'importar', motivo: comNota(txtCurva, r) };
  }

  for (const r of linhasB3) linhas.push(r.classe === 'TD' ? linhaTd(r) : linhaRf(r));
  for (const r of linhasXp) linhas.push(r.classe === 'TD' ? linhaXpTd(r) : linhaXpRf(r));

  // Importado antes e ausente da posição nova: da B3, só quando a posição traz a aba daquela classe; da XP, quando há
  // um arquivo da XP (é a conta inteira). Cada fonte só oferece o resgate do que veio dela.
  const ultima = (ds) => (ds.length ? [...ds].sort().pop() : null);
  const fimTd = ultima(datasTd); const fimRf = ultima(datasRf); const fimXp = ultima(datasXp);
  for (const it of lista) {
    if (usados.has(it.id) || (it.orig !== 'b3' && it.orig !== 'xp')) continue;
    const D = it.orig === 'xp' ? fimXp : it.tipo === 'TD' ? fimTd : fimRf;
    if (!D || (it.venc && it.venc <= D) || ultimoEvento(it) >= D) continue;
    const atual = valorDoItemEm(it, D, fontes);
    if (!atual || !(atual.qtd > 1e-9) || !(atual.valor > 0)) continue;
    const nome = it.nome || (it.tipo === 'TD' ? (tesouro?.titulos?.[it.td]?.nome || it.td) : [TIPOS_RF[it.tipo]?.nome, it.emissor].filter(Boolean).join(' '));
    const resgate = it.tipo === 'TD' ? { dt: D, tipo: 'resgate', qtd: q6(atual.qtd), valor: r2(atual.valor) } : { dt: D, tipo: 'resgate', valor: r2(atual.valor) };
    linhas.push({ k: `fora|${it.id}`, fonte: it.orig, classe: it.tipo === 'TD' ? 'TD' : 'RF', tipo: it.tipo, nome, inst: it.inst, fora: true, existente: it.id, D, valorArq: null, movs: [], movsNovos: [resgate], acoes: ['manter', 'resgatar'], acao: 'manter', motivo: `está na carteira e não aparece na posição da ${it.orig === 'xp' ? 'XP' : 'B3'} de ${dataBr(D)}: se foi resgatada, escolha resgatar (sai por ${brl(atual.valor)})` });
  }
  linhas.sort((a, b) => Number(a.classe !== 'TD') - Number(b.classe !== 'TD') || Number(!!a.fora) - Number(!!b.fora) || Number(!!a.alerta) - Number(!!b.alerta) || a.nome.localeCompare(b.nome));
  return { linhas, semData, temTd: datasTd.length > 0, temRf: datasRf.length > 0, temXp: datasXp.length > 0 };
}

/* ------------------------------------------------------------ aplicar */

const IX_VALIDOS = new Set(['cdi', 'cdi+', 'ipca+', 'pre']);
/**
 * Aplicação nova a partir da linha e do que a pessoa digitou ({ pm } no Tesouro; { ix, taxa, dt } na renda fixa).
 * `acao` 'pelovalor': a da XP pelo valor de hoje, mesmo com a taxa.
 */
function montarItem(L, ent, fontes, acao) {
  const xp = L.fonte === 'xp';
  const her = L.herdar || {};
  const inst = her.inst || L.inst;
  const comuns = { ...(inst ? { inst: inst.slice(0, 80) } : {}), ...(her.cod || L.cod ? { cod: her.cod || L.cod } : {}), orig: xp ? 'xp' : 'b3' };
  if (L.classe === 'TD') {
    const digitado = ent.pm != null && String(ent.pm).trim() !== '' ? lerNum(String(ent.pm).replace(/R\$/g, '')) : NaN;
    const pm = digitado > 0 ? digitado : L.pm;
    if (!(pm > 0)) return { erro: 'informe o preço médio (o valor pago por título)' };
    const t = fontes.tesouro?.titulos?.[L.td];
    if (!t) return { erro: 'sem o preço do Tesouro para este título' };
    // A data da XP é a da aplicação; sem ela, estimada pelo preço médio.
    // Da XP, o nome só fica quando já é o do Tesouro ("Tesouro Educa+ 2029", o que o investidor vê); "LFT - MAR/2029" usa o do título.
    const nomeXp = xp && /^tesouro/i.test(L.produto) ? { nome: L.produto.split(/\s+-\s+/)[0].slice(0, 60) } : {};
    if (xp && L.dtCompra) return { item: { tipo: 'TD', td: L.td, dt: L.dtCompra, qtd: L.qtd, preco: q6(pm), venc: t.venc, ...nomeXp, ...comuns } };
    const est = pm === L.pm && L.estimada ? L.estimada : estimarCompraTd(t, fontes.tesouro.datas, pm, L.D);
    if (!est) return { erro: 'sem preço do título para estimar a data da compra' };
    return { item: { tipo: 'TD', td: L.td, dt: est.dt, qtd: L.qtd, preco: q6(pm), venc: t.venc, ...(xp ? nomeXp : { nome: L.produto.slice(0, 60) }), est: 1, ...comuns } };
  }
  const extra = { ...(L.emissor ? { emissor: L.emissor.slice(0, 60) } : {}), ...(L.venc ? { venc: L.venc } : {}), ...(xp ? (her.qb3 ? { qb3: her.qb3 } : {}) : { qb3: L.qtd }), ...comuns };
  const taxaTxt = ent.taxa != null ? String(ent.taxa).trim() : L.taxa != null ? String(L.taxa) : '';
  if (acao !== 'pelovalor' && L.podeTaxa && taxaTxt) {
    const taxa = lerNum(taxaTxt.replace(/%/g, ''));
    const ix = IX_VALIDOS.has(ent.ix) ? ent.ix : L.ix;
    if (!IX_VALIDOS.has(ix)) return { erro: 'escolha o rendimento (% do CDI, CDI +, IPCA + ou prefixado)' };
    if (!fin(taxa) || taxa < 0 || taxa > 1000) return { erro: 'a taxa é um número, como 110 (110% do CDI) ou 6,5 (IPCA + 6,5%)' };
    if (ix === 'cdi' && taxa < 10) return { erro: 'em % do CDI a taxa é o percentual (110 para 110% do CDI); para CDI + taxa, escolha "CDI +"' };
    const dt = ent.dt ? lerDataCelula(ent.dt) : L.dtAplicacao;
    if (!dt) return { erro: 'informe a data da aplicação' };
    if (dt >= L.D) return { erro: `a data da aplicação tem de ser antes da posição (${L.D.split('-').reverse().join('/')})` };
    if (L.venc && dt >= L.venc) return { erro: 'a data da aplicação tem de ser antes do vencimento' };
    if (!fontes.cdi?.datas?.length) return { erro: 'sem a série do CDI: recarregue a página' };
    if (ix === 'ipca+' && !fontes.ipca?.length) return { erro: 'sem a série do IPCA: recarregue a página' };
    // Da XP, o valor aplicado é o da corretora; da B3 (que não o traz), sai da curva de trás para a frente.
    const aplicado = xp && L.aplicado > 0 ? L.aplicado : aplicadoPelaTaxa({ dt, ix, taxa, venc: L.venc }, L.valorArq, L.D, fontes);
    if (!(aplicado > 0)) return { erro: 'não deu para fazer a conta da curva' };
    return { item: { tipo: L.tipo, dt, ix, taxa, valor: r2(aplicado), ...extra } };
  }
  return { item: { tipo: L.tipo, dt: L.D, valor: r2(L.valorArq), ...(xp && L.qtd > 0 ? { qxp: L.qtd } : {}), ...(L.tipo === 'OUTRO' || L.tipo === 'FUNDO' ? { nome: L.produto.slice(0, 60) } : {}), ...extra } };
}

/**
 * Aplica o plano: `escolhas[k]` = 'importar' | 'pelovalor' | 'acrescentar' | 'substituir' | 'ajustar' | 'atualizar' |
 * 'resgatar' | 'manter' | 'pular'; `entradas[k]` = o que a pessoa digitou na linha. Devolve a lista nova de
 * aplicações (ids novos em sequência, `rf<n>`), o resumo e os erros (com erro, a tela não grava nada).
 */
export function aplicarRf(carteira, plano, escolhas = {}, entradas = {}, { fontes = {} } = {}) {
  let lista = (carteira?.rf || []).map((x) => ({ ...x, ...(x.mov ? { mov: [...x.mov] } : {}) }));
  let n = Math.max(0, ...lista.map((x) => Number(String(x.id).slice(2)) || 0));
  const resumo = { novas: 0, substituidas: 0, atualizadas: 0, resgatadas: 0 };
  const erros = [];
  for (const L of plano?.linhas || []) {
    const a = escolhas[L.k] || L.acao;
    if (!L.acoes.includes(a) || a === 'manter' || a === 'pular') continue;
    if (a === 'importar' || a === 'pelovalor' || a === 'acrescentar' || a === 'substituir') {
      const r = montarItem(L, entradas[L.k] || {}, fontes, a);
      if (r.erro) { erros.push(`${L.nome}: ${r.erro}.`); continue; }
      if (a === 'substituir' && L.existente) { lista = lista.map((x) => (x.id === L.existente ? { ...r.item, id: x.id } : x)); resumo.substituidas++; } else { lista.push({ ...r.item, id: `rf${++n}` }); resumo.novas++; }
      continue;
    }
    // ajustar, atualizar, resgatar: os movimentos da linha entram na aplicação que já está na carteira.
    const movs = L.movsPorAcao?.[a] || L.movsNovos;
    lista = lista.map((x) => (x.id === L.existente ? { ...x, mov: [...(x.mov || []), ...movs], ...(L.qb3Novo ? { qb3: L.qb3Novo } : {}), ...(L.qxpNovo ? { qxp: L.qxpNovo } : {}) } : x));
    if (a === 'resgatar') resumo.resgatadas++; else resumo.atualizadas++;
  }
  return { rf: lista, resumo, erros };
}
