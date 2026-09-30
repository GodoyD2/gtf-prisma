// Múltiplos do ativo: valor de mercado, P/L, EV e EV/EBITDA.
//
// Tudo aqui nasce de quatro peças que já existem: o preço (base do simulador),
// a quantidade de ações (suplemento da B3), a classificação setorial da B3 e as
// demonstrações da CVM. Nenhum número é estimado; o que não fecha vira `null`
// com o motivo declarado, porque múltiplo errado é pior do que múltiplo ausente.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let acoes = null;
let setores = null;

async function carregar(nome, arquivo, chave) {
  const local = path.join(RAIZ, 'cache', arquivo);
  if (fs.existsSync(local)) {
    try { return JSON.parse(fs.readFileSync(local, 'utf8'))[chave] || {}; } catch { /* cai no bundle */ }
  }
  try { return (await import('./_ativo-dados.js'))[nome] || {}; } catch { return {}; }
}

const carregarAcoes = async () => (acoes ||= await carregar('acoes', 'acoes.json', 'emissores'));
const carregarSetores = async () => (setores ||= await carregar('setores', 'simulador-setores.json', 'setores'));

const somar = (lista, campo) => {
  let t = 0;
  let achou = false;
  for (const p of lista) { if (Number.isFinite(p[campo])) { t += p[campo]; achou = true; } }
  return achou ? t : null;
};

/** EBITDA de um período: EBIT mais depreciação, quando os dois existem. */
function ebitdaDe(p) {
  if (!p || !Number.isFinite(p.ebit)) return null;
  // Sem a âncora, DVA vazia é indistinguível de empresa que não deprecia.
  if (!Number.isFinite(p.depreciacaoAmortizacao) || !p.valorAdicionado) return null;
  return p.ebit + Math.abs(p.depreciacaoAmortizacao);
}

/*
 * Empresa financeira não tem dívida líquida, mesmo escriturando pelo plano
 * industrial.
 *
 * A conta de dívida líquida subtrai "aplicações financeiras" do endividamento,
 * o que faz sentido numa indústria, onde aplicação é caixa sobrando. Num banco
 * é a carteira, e o "endividamento" é a captação que a financia. A BR Partners
 * publica pelo plano industrial e saía com R$ 1,2 bilhão de caixa líquido sobre
 * R$ 17 bilhões de aplicações, e um EV/EBITDA de 174 vezes.
 *
 * O plano de contas não separa esses casos, mas a classificação setorial da B3
 * separa: quem é intermediário financeiro, seguradora ou resseguradora não tem
 * EV nem EV/EBITDA, do mesmo jeito que um banco já não tinha.
 */
function ehFinanceira(setor) {
  if (!setor) return false;
  if (setor.subsetor === 'Intermediários Financeiros') return true;
  return /^(Seguradoras|Resseguradoras)$/.test(setor.segmento || '');
}

/*
 * Valor de mercado de empresa com duas classes: cada ação pelo seu preço.
 *
 * Três armadilhas, todas medidas contra o mercado:
 *
 * 1. **A unit não é uma ação.** KLBN11 é um pacote de uma ordinária e quatro
 *    preferenciais. Multiplicar o total de ações pelo preço da unit conta cada
 *    ação como se valesse o pacote inteiro. A Energisa, cujas classes soltas
 *    não têm liquidez para entrar na base, saía valendo R$ 119 bilhões em vez
 *    de R$ 24 bilhões.
 * 2. **Pedir o preço de uma classe que não negocia devolvia o preço da irmã.**
 *    `serieDoAtivo` é tolerante de propósito, e aqui a pergunta é outra; por
 *    isso o preço vem em modo estrito, e ausente quer dizer ausente.
 * 3. **Classe sem preço não vale o mesmo que a classe negociada.** A
 *    Track&Field paga dez vezes mais dividendo na PN do que na ON; supor
 *    paridade multiplicava o valor de mercado por oito.
 */
/*
 * BDR não tem valor de mercado a partir da B3, e o número parecia bom.
 *
 * Para uma linha de BDR o suplemento responde com o registro do PROGRAMA, não
 * com a companhia: `stockCapital` volta como 1,00 e o segmento como BOLSA. O
 * `totalNumberShares` de lá não é o capital do emissor estrangeiro, e
 * multiplicá-lo pelo preço do BDR produz um valor de mercado plausível e
 * errado. O sintoma apareceu no cruzamento: o JBSS32 saía a 6,7 vezes lucro
 * corrente contra 17,2 projetado, que é o que se espera de uma base de ações
 * contada a menos.
 *
 * Preço, gráfico, consenso e fundamentos da CVM continuam valendo para o BDR.
 * O que sai é só o que depende de contar ação.
 */
const EH_BDR = /\d{2}$/;

async function valorDeMercado(prefixo, preco, precoDe, ticker) {
  if (EH_BDR.test(String(ticker || '')) && !String(ticker).endsWith('11')) {
    return { valor: null, motivo: 'BDR: a B3 publica o programa, não o capital da companhia' };
  }

  const emissores = await carregarAcoes();
  const e = emissores[prefixo];
  if (!e?.total) return { valor: null, motivo: 'sem quantidade de ações na B3' };

  const circulantes = e.emCirculacao ?? e.total;
  const proporcao = circulantes / e.total;
  const on = e.on || 0;
  const pn = e.pn || 0;
  const feito = (valor, metodo) => ({ valor: valor * proporcao, acoes: circulantes, metodo });

  // Classe única: o preço do papel vale para todo o capital, sem suposição.
  if (!(on > 0 && pn > 0)) {
    const p = (await precoDe(`${prefixo}3`)) ?? (await precoDe(`${prefixo}4`)) ?? preco;
    if (!Number.isFinite(p)) return { valor: null, motivo: 'sem cotação' };
    return feito(e.total * p, 'classe única');
  }

  const pOn = await precoDe(`${prefixo}3`);
  const pPn = (await precoDe(`${prefixo}4`)) ?? (await precoDe(`${prefixo}5`)) ?? (await precoDe(`${prefixo}6`));

  // 1. As duas classes negociam: a conta é direta e não depende de suposição.
  if (Number.isFinite(pOn) && Number.isFinite(pPn)) {
    return feito(on * pOn + pn * pPn, 'preço de cada classe');
  }

  // 2. Só a unit negocia: o capital inteiro é avaliado pelo pacote.
  const pUnit = await precoDe(`${prefixo}11`);
  if (Number.isFinite(pUnit) && e.acoesPorUnit > 1) {
    return feito((e.total * pUnit) / e.acoesPorUnit, `unit de ${fmtUnit(e.acoesPorUnit)} ações`);
  }

  // 3. Uma classe negocia: a outra entra pela razão de provento entre elas.
  const razao = e.razaoPnSobreOn;
  if (Number.isFinite(razao) && razao > 0) {
    if (Number.isFinite(pOn)) return feito(on * pOn + pn * pOn * razao, 'razão de provento entre as classes');
    if (Number.isFinite(pPn)) return feito(on * (pPn / razao) + pn * pPn, 'razão de provento entre as classes');
  }

  /*
   * 4. Sem provento para comparar, sobra a paridade, e ela é declarada.
   *
   * Onde as duas classes negociam dá para medir o erro dessa suposição:
   * GOAU4 vale 1,10 vez a GOAU3 e BRAP4 vale 1,18 vez a BRAP3, com dividendo
   * igual. É um desvio de dez a vinte por cento sobre a fatia não negociada,
   * que na Cyrela são 15% do capital e valem 3% do valor de mercado. Recusar
   * o número custaria mais do que esse erro, então ele sai marcado em vez de
   * sair ausente. O caso perigoso, a classe que vale dez vezes a outra, é
   * justamente o que o provento revela e o passo 3 já resolveu.
   */
  const negociada = Number.isFinite(pOn) ? pOn : Number.isFinite(pPn) ? pPn : null;
  if (Number.isFinite(negociada)) {
    return { ...feito(e.total * negociada, 'paridade entre as classes'), aproximado: true };
  }

  return { valor: null, motivo: 'sem cotação de nenhuma classe' };
}

const fmtUnit = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ','));

/*
 * Um trimestre extraordinário sequestra o múltiplo dos doze meses.
 *
 * A Klabin perdeu R$ 497 milhões num trimestre de câmbio e aparece a 43 vezes
 * lucro; a Vitru ganhou R$ 795 milhões num trimestre e aparece a 1,9. Os dois
 * números estão aritmeticamente certos e nenhum dos dois descreve a empresa. O
 * cálculo não muda, mas a tela passa a dizer quando um trimestre responde por
 * mais da metade do resultado do período.
 */
function trimestreDominante(quatro, campo) {
  if (!quatro || quatro.length !== 4) return null;
  const valores = quatro.map((p) => p[campo]).filter(Number.isFinite);
  if (valores.length !== 4) return null;
  const total = valores.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  let pior = null;
  for (let k = 0; k < 4; k++) {
    const fatia = valores[k] / total;
    if (fatia > 0.6 || fatia < -0.2) {
      if (!pior || Math.abs(fatia - 0.25) > Math.abs(pior.fatia - 0.25)) pior = { fim: quatro[k].fim, fatia };
    }
  }
  return pior;
}

/**
 * Múltiplos correntes.
 * @param precoDe função assíncrona ticker -> último preço da PRÓPRIA classe
 */
export async function multiplosDoAtivo({ prefixo, ticker, preco, fundamentos, precoDe }) {
  /*
   * Sem CVM ainda existe valor de mercado.
   *
   * Trinta e uma empresas cobertas pelo acervo não têm demonstração na CVM
   * (Nu Holdings, StoneCo, Afya: emissor de fora). Sair cedo apagava também o
   * valor de mercado delas, que só depende de preço e quantidade de ações e
   * não tem nada a ver com o balanço.
   */
  const anuais = fundamentos?.anuais || [];
  const trimestrais = fundamentos?.trimestrais || [];
  const ultimoAnual = anuais[anuais.length - 1] || null;
  const plano = ultimoAnual?.plano || 'industrial';
  const temCvm = !!fundamentos?.encontrado;

  const mercado = await valorDeMercado(prefixo, preco, precoDe, ticker);

  // O arquivo de setores é chaveado pelo EMISSOR, não pelo papel.
  const todosSetores = await carregarSetores();
  const setor = todosSetores[prefixo] || null;
  const financeira = plano !== 'industrial' || ehFinanceira(setor);

  /*
   * O múltiplo olha os últimos DOZE MESES, não o último exercício.
   *
   * P/L sobre o ano fechado pode estar oito meses atrasado. Com quatro
   * trimestres seguidos o número acompanha o que a empresa já publicou. Só
   * cai no anual quando não há quatro trimestres.
   */
  const ultimos4 = trimestrais.slice(-4);
  const doze = ultimos4.length === 4 ? ultimos4 : null;

  const lucro12m = !temCvm ? null : doze ? somar(doze, 'lucroLiquido') : ultimoAnual?.lucroLiquido ?? null;
  const ebitdas = doze ? doze.map(ebitdaDe) : [ebitdaDe(ultimoAnual)];
  const ebitda12m = ebitdas.every((x) => Number.isFinite(x)) ? ebitdas.reduce((a, b) => a + b, 0) : null;

  // Dívida e caixa são foto: valem os do balanço mais recente, não a soma.
  const ultimoBalanco = trimestrais[trimestrais.length - 1] || ultimoAnual;
  const temBloco = Number.isFinite(ultimoBalanco?.dividaCurto) || Number.isFinite(ultimoBalanco?.dividaLongo);
  const dividaLiquida = !financeira && temBloco
    ? (ultimoBalanco.dividaCurto || 0) + (ultimoBalanco.dividaLongo || 0)
      - (ultimoBalanco.caixa || 0) - (ultimoBalanco.aplicacoesCurto || 0)
    : null;

  const ev = Number.isFinite(mercado.valor) && Number.isFinite(dividaLiquida) ? mercado.valor + dividaLiquida : null;

  /*
   * P/VP é o múltiplo que compara banco, e o EV/EBITDA não existe lá.
   *
   * Patrimônio é foto, então vale o do balanço mais recente, como a dívida.
   * Serve para qualquer setor, mas é em intermediário financeiro que ele deixa
   * de ser um número a mais e vira o número principal.
   */
  const patrimonio = ultimoBalanco?.patrimonioLiquido ?? null;
  const pvp = Number.isFinite(mercado.valor) && Number.isFinite(patrimonio) && patrimonio > 0
    ? mercado.valor / patrimonio
    : null;

  return {
    valorDeMercado: mercado.valor,
    acoes: mercado.acoes ?? null,
    metodoDoMercado: mercado.metodo || null,
    mercadoAproximado: mercado.aproximado || false,
    motivoSemMercado: mercado.motivo || null,
    semFundamentos: !temCvm,
    baseDoMultiplo: doze ? '12 meses' : 'último exercício',
    periodoBase: doze ? doze[doze.length - 1].fim : ultimoAnual?.fim || null,
    lucro12m,
    patrimonio,
    pvp,
    ebitda: financeira ? null : ebitda12m,
    dividaLiquida,
    ev,
    plano,
    financeira,
    setor: setor ? { setor: setor.setor, subsetor: setor.subsetor, segmento: setor.segmento } : null,
    lucroDistorcido: doze ? trimestreDominante(doze, 'lucroLiquido') : null,
    // O EBIT manda no EV/EBITDA como o lucro manda no P/L: a Usiminas está a
    // 48 vezes EBITDA por causa de um trimestre de impairment, não de preço.
    ebitDistorcido: doze && !financeira ? trimestreDominante(doze, 'ebit') : null,
    // Lucro negativo não produz P/L: produz um número sem significado.
    pl: Number.isFinite(mercado.valor) && Number.isFinite(lucro12m) && lucro12m > 0 ? mercado.valor / lucro12m : null,
    evEbitda: !financeira && Number.isFinite(ev) && Number.isFinite(ebitda12m) && ebitda12m > 0 ? ev / ebitda12m : null,
    precoUsado: preco ?? null,
  };
}
