// Leitura dos relatórios do sistema de valor: as partes PURAS do scripts/valor-analises.mjs (o bloco
// de dados que vai ao modelo, o recorte de cada relatório e a conferência dos números), separadas
// para os testes alcançarem sem chamar a API.

import { extrairNumeros } from './_bw-verificar.js';

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

// ------------------------------------------------------------------ formato pt-BR do bloco de dados

export const br = (v, casas = 1) => (fin(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) : 'n.d.');
const vezes = (v) => (fin(v) && v > 0 ? `${br(v, 1)}x` : 'n.d.');
const pctS = (v, casas = 0) => (fin(v) ? `${v > 0 ? '+' : ''}${br(v * 100, casas)}%` : 'n.d.');
const pctN = (v, casas = 1) => (fin(v) ? `${br(v * 100, casas)}%` : 'n.d.');
const reaisMi = (v) => (fin(v) ? `R$ ${br(v / 1e6, 0)} mi` : 'n.d.');
export const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : 'n.d.');

function medianaPositiva(valores, teto = Infinity) {
  const v = valores.filter((x) => fin(x) && x > 0 && x < teto).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** O bloco DADOS: só números que a tela também mostra, já no formato em que o texto pode citá-los. */
export function blocoDeDados(l, ano) {
  const v = l.valor || {};
  const i = l.indicadores || {};
  const proj = (a) => (v.proj || []).find((p) => p.ano === a);
  const plDe = (a) => { const p = proj(a); return p && fin(l.preco) ? l.preco / p.eps : null; };
  const hist = v.historia || [];
  const anos = hist.map((h) => h.ano);
  const faixa = anos.length ? `${Math.min(...anos)}-${String(Math.max(...anos)).slice(2)}` : 'n.d.';
  const s = v.casas || null;
  const t = v.trimestre || null;
  const se = v.sensibilidade || null;
  const porJuros = se ? Math.exp(se.juros.beta) - 1 : null;
  const porDolar = se ? Math.exp(se.dolar.beta * Math.log(1.1)) - 1 : null;
  const linhas = [
    `Empresa: ${l.nome} (${l.ticker}) · ${l.setor || 'n.d.'} / ${l.subsetor || 'n.d.'} / ${l.segmento || 'n.d.'}${l.financeira ? ' · financeira' : ''}`,
    `Preço em ${dataBr(l.dataPreco)}: R$ ${br(l.preco, 2)} · valor de mercado ${reaisMi(l.valorDeMercado)}`,
    `P/L 12 meses: ${vezes(i.pl)} · P/L ${ano}E: ${vezes(plDe(ano))} · P/L ${ano + 1}E: ${vezes(plDe(ano + 1))} (lucro por ação mediano das casas)`,
    `Mediana ${faixa} do P/L de fim de exercício: ${vezes(medianaPositiva(hist.map((h) => h.pl), 80))} · P/VP hoje ${vezes(i.pvp)}, mediana ${vezes(medianaPositiva(hist.map((h) => h.pvp)))} · EV/EBITDA hoje ${vezes(i.evEbitda)}, mediana ${vezes(medianaPositiva(hist.map((h) => h.evEbitda), 40))}`,
    `ROE 12 meses: ${pctN(i.roe)} · dívida líquida/EBITDA: ${fin(i.divLiqEbitda) ? `${br(i.divLiqEbitda, 1)}x` : 'n.d.'} · dividend yield 12 meses: ${pctN(i.dy)}`,
  ];
  if (s) {
    const c = s.consenso;
    linhas.push(`Consenso (última recomendação de cada casa em 12 meses): ${c.compra} compra, ${c.neutro} neutro, ${c.venda} venda · alvo mediano R$ ${br(c.alvoMediano, 2)} (${c.alvoCasas} casas), potencial ${pctS(c.upside)}`);
    linhas.push(`Revisões em ${s.janelaDias} dias, por casa: alvo ${pctS(s.alvo.variacao, 1)} (${s.alvo.casas} casas) · lucro ${ano} ${pctS(s.lucroAno.variacao, 1)} (${s.lucroAno.casas}) · lucro ${ano + 1} ${pctS(s.lucroSeguinte.variacao, 1)} (${s.lucroSeguinte.casas})`);
    if (s.mudancas.length) linhas.push(`Mudanças de recomendação: ${s.mudancas.map((m) => `${m.casa} de ${m.de} para ${m.para} em ${dataBr(m.dt)}`).join('; ')}`);
  }
  if (t) {
    linhas.push(`Último trimestre na CVM: ${t.periodo} (fim ${dataBr(t.fim)}): lucro ${reaisMi(t.lucro)} contra ${reaisMi(t.lucroAnt)} um ano antes (${pctS(t.lucroVar)}); receita ${pctS(t.receitaVar)}; margem EBITDA ${pctN(t.margemEbitda)} contra ${pctN(t.margemEbitdaAnt)}; margem líquida ${pctN(t.margemLiquida)} contra ${pctN(t.margemLiquidaAnt)}`);
  } else linhas.push('Último trimestre na CVM: n.d.');
  if (se) linhas.push(`Reação medida (${se.semanas} semanas): ${pctS(porJuros, 1)} por +1 ponto percentual no juro prefixado de 5 anos (t ${br(se.juros.t, 1)}); ${pctS(porDolar, 1)} por +10% no dólar (t ${br(se.dolar.t, 1)})`);
  return linhas.join('\n');
}

// ------------------------------------------------------------------ relatórios

const compactar = (t) => String(t || '')
  .replace(/\r/g, '')
  .replace(/[ \t]{2,}/g, '  ')
  .replace(/\n\s*\n\s*\n+/g, '\n\n')
  .trim();

const PALAVRAS_CHAVE = /(3T2|4T2|2T2|trimestre|quarter|result|lucro|earnings|net income|guidance|margem|margin|risco|risk|downgrade|upgrade|rebaix|elev|alvo|target|recomenda|rating|distrato|cancel|vendas|sales|d[ií]vida|debt|leverage|alavanc|juros|interest rate|selic|d[oó]lar|fx|câmbio|caixa|cash|dividend|provis|inadimpl|npl|cost of risk|custo de risco)/i;

/** Começo do relatório (tese, recomendação, números) mais os parágrafos que falam de resultado e risco. */
export function trechoDoRelatorio(texto, limite = 11000) {
  const t = compactar(texto);
  if (t.length <= limite) return t;
  const cabeca = t.slice(0, Math.round(limite * 0.65));
  const resto = t.slice(cabeca.length).split(/\n\s*\n/);
  const extras = [];
  let tamanho = 0;
  for (const p of resto) {
    if (!PALAVRAS_CHAVE.test(p) || p.length < 80) continue;
    const parte = p.trim().slice(0, 1200);
    if (tamanho + parte.length > limite - cabeca.length) break;
    extras.push(parte);
    tamanho += parte.length;
  }
  return `${cabeca}\n[...]\n${extras.join('\n\n')}`;
}

// ------------------------------------------------------------------ conferência

const sem = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

/** Valores que um texto contém, nas duas leituras de separador (pt-BR e inglês). */
export function valoresDoTexto(texto) {
  const valores = [];
  for (const m of String(texto).matchAll(/\d+(?:[.,]\d+)*/g)) {
    const s = m[0];
    const pt = Number(s.replace(/\./g, '').replace(',', '.'));
    const en = Number(s.replace(/,/g, ''));
    if (fin(pt)) valores.push(pt);
    if (fin(en) && en !== pt) valores.push(en);
    // "1,234.5" (inglês com milhar) e "1.234,5" (pt) já saem acima; "1.85" também vira 185 (pt) e 1,85 (en).
  }
  return valores;
}

function numeroConfere(n, valores) {
  const tolerancia = 0.5 * 10 ** -n.casas + 1e-9;
  return valores.some((v) => Math.abs(Math.abs(v) - n.absoluto) <= tolerancia);
}

const frasesDe = (t) => String(t || '').split(/(?<=[.;!?])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9"(])/).map((f) => f.trim()).filter(Boolean);

/**
 * Tira do texto as frases com número que não está nas fontes. Inteiro até 10 sem unidade passa
 * (contagem: "duas casas", "4 trimestres"); ano, data e trimestre já não são lidos como número.
 */
export function conferir(analise, fontes) {
  const valores = valoresDoTexto(fontes);
  const fonteSem = sem(fontes);
  const removidas = [];
  let numeros = 0;
  let conferidos = 0;
  const limpar = (campo, texto) => {
    const fica = [];
    for (const f of frasesDe(texto)) {
      const nums = extrairNumeros(f).filter((n) => !(n.casas === 0 && !n.unidade && n.absoluto <= 10));
      numeros += nums.length;
      const ruins = nums.filter((n) => !numeroConfere(n, valores));
      conferidos += nums.length - ruins.length;
      if (ruins.length) removidas.push({ campo, frase: f, numeros: ruins.map((n) => n.bruto) });
      else fica.push(f);
    }
    return fica.join(' ');
  };
  const saida = { veredito: analise.veredito, confianca: analise.confianca };
  for (const k of ['tese', 'porQueEstaBarata', 'oQueOTrimestreMostrou', 'oQueAsCasasDizem', 'jurosEDolar', 'gatilhoDeEntrada', 'gatilhoDeSaida']) saida[k] = limpar(k, analise[k]);
  for (const k of ['riscos', 'sinaisDeArmadilha']) saida[k] = (analise[k] || []).slice(0, 4).map((x) => limpar(k, x)).filter(Boolean);
  const fontesOk = [];
  const fontesRecusadas = [];
  for (const f of analise.fontes || []) {
    const t = sem(f.trecho);
    if (t.split(' ').length >= 4 && fonteSem.includes(t)) fontesOk.push({ casa: f.casa, data: f.data, trecho: f.trecho.trim() });
    else fontesRecusadas.push(f.trecho);
  }
  saida.fontes = fontesOk.slice(0, 4);
  return { analise: saida, conferencia: { numeros, conferidos, removidas, fontesRecusadas: fontesRecusadas.length } };
}

