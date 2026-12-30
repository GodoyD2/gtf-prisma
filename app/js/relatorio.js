// Monta o relatório mensal da carteira, página a página.
//
// O relatório é um documento, não uma tela: sai em PDF e vai para o cliente.
// Por isso este módulo devolve HTML puro, sem estado e sem evento, e desenha os
// gráficos como SVG em string. O charts.js do painel não serve aqui: ele pinta
// para o tema escuro, depende de classe CSS do app e monta interação com o
// mouse, que em papel não existe.
//
// A régua de conteúdo é o deck que a GTF já publica: capa, composição,
// alterações do mês, resultados, uma página por ativo e disclaimer. O que foi
// acrescentado (risco, contribuição por ativo, proventos) entra sem tirar nada
// do que já existia.

import * as fmt from './fmt.js';
import { retornoPorAtivo, contribuicaoPorAtivo, razao as razaoDaCarteira, ajustarSeriesPorEvento } from './engine.js';
import { drawdown, indicadores, mesQueAbre } from './metrics.js';
import { leituraTecnica, serieMediaSimples, argumentoTecnico, racionalCorrido, CRITERIO_TECNICO, ROTULO_TENDENCIA } from './leitura-tecnica.js';

/*
 * Quem assina as carteiras automatizadas (Dividendos, Agressiva e BDRs), num lugar só:
 * capa, nota, material comercial e disclaimer leem daqui. A partir do fechamento de
 * 01/12/2026 é o Arthur, credenciado CNPI-T (análise técnica), e a página de cada ativo
 * traz a leitura técnica; até o de novembro era o Eduardo Augusto Stumpp Curvo, CNPI.
 *
 * O formato é escolhido pela data do FECHAMENTO, não pelo dia em que se olha: a tela
 * Relatório redesenha qualquer fechamento a partir do código, e o de novembro tem de
 * sair como saiu (pedido do Arthur, 29/11/2026: "os antigos você deve deixar como
 * estavam antes"). Por isso o formato antigo continua aqui, inteiro, ao lado do novo.
 */
export const FORMATO_TECNICO_DESDE = '2026-12-01';
export const formatoTecnico = (corte) => String(corte || '') >= FORMATO_TECNICO_DESDE;

/*
 * Base técnica: do giro de janeiro de 2027 em diante (fechamento de 30/12/2026, antecipado do dia 04/01) a
 * recomendação de cada papel se apoia só na leitura técnica (pedido do Arthur, 01/12/2026). O texto de tese
 * cadastrado não é impresso, o histórico da companhia sai do campo `historicoFactual` (só fato; sem ele o bloco não
 * aparece) e o documento leva o nome do mês da carteira. Tudo de antes continua saindo como saiu.
 */
export const BASE_TECNICA_DESDE = '2026-12-30';
export const baseTecnica = (corte) => String(corte || '') >= BASE_TECNICA_DESDE;
/** Art. 13 do Código de Conduta da APIMEC, na redação pedida pelo Arthur. */
export const CRITERIO_DE_RECOMENDACAO = 'Os ativos da composição são recomendação de compra ao preço de entrada; os que saem deixam de ser recomendados.';
export const QUANDO_REBALANCEIA = 'Mensal, na virada do mês, no fechamento do primeiro dia útil ou, quando antecipado, no do último pregão do mês anterior.';

export const ANALISTA = { nome: 'Arthur Godoy Bezerra de Souza', credencial: 'CNPI-T' };
const ANALISTA_ATE_NOV_2026 = { nome: 'Eduardo Augusto Stumpp Curvo', credencial: 'CNPI' };
export const analistaDe = (corte) => (formatoTecnico(corte) ? ANALISTA : ANALISTA_ATE_NOV_2026);
export const assinaturaDe = (corte) => `${analistaDe(corte).nome}, ${analistaDe(corte).credencial}`;

const MARCA = '#202456';
const ALTA = '#0e8a5f';
const BAIXA = '#c8385a';
const RISCO = '#e2e5f0';
const TINTA3 = '#8b93ab';

export const CAPAS = {
  'gtf-dividendos': 'app/img/capas/dividendos.jpg',
  'gtf-bdrs': 'app/img/capas/bdrs.jpg',
  'gtf-agressiva': 'app/img/capas/agressiva.jpg',
};

/*
 * Capas com as fotos do Arthur (pedido de 30/12/2026), do fechamento de 30/12/2026 em diante. As de antes ficam com a
 * arte antiga, porque a tela redesenha qualquer fechamento. A arte vem pronta de scripts/capas-carteiras.mjs, com o
 * clarão do texto já dentro dela (por isso sem véu), e a nota em pé tem peça própria.
 */
export const CAPA_NOVA_DESDE = '2026-12-30';
/** Desenho da capa da nota: 'a' (foto na página inteira) ou 'b' (azul-marinho saindo do branco). Mudou, gere a arte de novo. */
export const MODELO_DA_NOTA = 'b';
export function capaDaCarteira(d, { nota = false } = {}) {
  const arte = CAPAS[d.carteira?.id];
  if (!arte || String(d.corte || '') < CAPA_NOVA_DESDE) return { arte, classe: '' };
  return { arte: arte.replace('capas/', 'capas/2027/').replace('.jpg', nota ? '-nota.jpg' : '.jpg'), classe: ` capa-pronta${nota ? ` modelo-${MODELO_DA_NOTA}` : ''}` };
}

const MESES_EXTENSO = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** "Agosto de 2026". O fmt.mesAnoLongo devolve "ago/2026", que serve a tabela
 *  do painel e não a capa de um documento que vai para o cliente. */
export const mesPorExtenso = (iso) => {
  if (!iso) return '';
  const [a, m] = String(iso).slice(0, 10).split('-');
  return `${MESES_EXTENSO[Number(m) - 1]} de ${a}`;
};

/** Mês da CARTEIRA que o documento traz: o giro de 30/12/2026 é o de janeiro. Até dezembro de 2026, o do fechamento. */
export const mesDoDocumento = (corte) => mesPorExtenso(baseTecnica(corte) ? `${mesQueAbre(corte)}-01` : corte);

/** Ponto percentual não é porcentagem: o fmt.pontos carimba "%" e aqui é "pp". */
export const emPp = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${fmt.numero(v * 100, 2)}pp` : '–');

/** Último fechamento conhecido do papel até a data. */
function precoEm(series, ticker, data) {
  const x = series?.[ticker];
  if (!x?.d?.length) return null;
  let i = 0; let f = x.d.length - 1; let achado = -1;
  while (i <= f) { const m = (i + f) >> 1; if (x.d[m] <= data) { achado = m; i = m + 1; } else f = m - 1; }
  return achado >= 0 ? x.c[achado] : null;
}

/*
 * Carteiras em que o dividend yield entra no relatório.
 *
 * Fora da carteira de Dividendos o número existe mas não é a tese, e ocupava
 * espaço de coisa que importa mais. Nos BDR's ele ainda por cima engana: a
 * fonte de provento não cobre BDR e o yield sai perto de zero.
 */
export const MOSTRA_YIELD = new Set(['gtf-dividendos']);

/** "IDIV" e não "Dividendos": o catálogo guarda o nome longo e o rótulo curto,
 *  e comparar a carteira de Dividendos contra "Dividendos" não diz nada. */
/*
 * Na tela o índice tem o rótulo curto do painel (IBOV, IVVB11), e o PDF que circula diz Ibovespa e S&P 500 em reais.
 * Do formato CNPI-T em diante a tela usa o do PDF; os fechamentos anteriores continuam como saíam.
 */
const ROTULO_DO_DOCUMENTO = { ibov: 'Ibovespa', sp500: 'S&P 500 em reais' };
export const rotuloBench = (d) => (formatoTecnico(d.corte) && ROTULO_DO_DOCUMENTO[d.idBench])
  || d.bench?.curto || d.bench?.nome || String(d.idBench || '').toUpperCase();

/*
 * O índice dos documentos é medido pelo ETF que o replica (a B3 publica a série do ETF junto com a das ações), e os
 * dois diferem um pouco: em dezembro de 2026 o BOVA11 caiu 3,56% e o Ibovespa, 3,74%. Do formato de base técnica em
 * diante o documento diz isso ao lado do número. Antes dele, os documentos continuam como saíram.
 */
const ETF_DO_INDICE = { ibov: 'BOVA11', idiv: 'DIVO11', sp500: 'IVVB11', BOVA11: 'BOVA11', DIVO11: 'DIVO11', IVVB11: 'IVVB11' };
export const notaDoIndice = (d) => (baseTecnica(d.corte) && ETF_DO_INDICE[d.idBench]
  ? `${rotuloBench(d)} medido pelo ETF ${ETF_DO_INDICE[d.idBench]}.` : '');

/**
 * Nome de empresa em tamanho de relatório.
 *
 * A cotação devolve a razão social inteira, com a descrição do papel colada:
 * "Klabin SA Ctf de Deposito de Acoes Cons of 1 Sh + 4 Pfd Shs". Isso descreve
 * a unit, não a companhia, e estoura a linha do cabeçalho. Corta na forma
 * societária, que é onde o nome da empresa termina, e no que sobra tira o
 * sufixo de classe de ação.
 */
function nomeLimpo(bruto) {
  let nome = String(bruto || '').trim();
  if (!nome) return '';

  // Lookahead em vez de \b: com \b o ponto final de "Vale S.A." ficava de fora.
  const societaria = nome.match(/^(.*?\b(?:S\.?A\.?|S\/A))(?=\s|$)/i);
  if (societaria) return societaria[1].trim();

  // Sem forma societária (caso dos BDR), sobra limpar a cauda do papel.
  return nome
    .replace(/\s+(?:Ctf|Cert)\s+de\s+Dep.*$/i, '')
    .replace(/\s+(?:Pfd|Ord|Common|Cons|Units?|Shs?|Sponsored|ADR|Registered)\b.*$/i, '')
    .replace(/\s+Class\s+[A-Z]\b.*$/i, '')
    .trim();
}

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const sinal = (v) => (v >= 0 ? 'alta' : 'baixa');

// ---------------------------------------------------------------- gráficos

/**
 * Linha acumulada da carteira contra o benchmark.
 *
 * Rótulo só nas pontas e no extremo: o deck antigo carimbava todos os pontos e
 * os balões se cobriam, que foi como um valor de julho sumiu atrás de outro.
 */
export function linhaAcumulada({ datas, series, largura = 1160, altura = 208, janela = null, janelas = null }) {
  const m = { topo: 16, dir: 74, base: 30, esq: 56 };
  const la = largura - m.esq - m.dir;
  const aa = altura - m.topo - m.base;
  const vals = series.flatMap((s) => s.valores).filter(Number.isFinite);
  if (!vals.length) return '';

  let min = Math.min(...vals, 0);
  let max = Math.max(...vals, 0);
  const folga = (max - min) * 0.12 || 0.02;
  min -= folga; max += folga;

  const px = (i) => m.esq + (datas.length < 2 ? la / 2 : (i / (datas.length - 1)) * la);
  const py = (v) => m.topo + aa - ((v - min) / (max - min)) * aa;

  const passo = (max - min) / 4;
  const grade = Array.from({ length: 5 }, (_, i) => min + passo * i).map((v) => `
    <line x1="${m.esq}" y1="${py(v).toFixed(1)}" x2="${m.esq + la}" y2="${py(v).toFixed(1)}" stroke="${RISCO}" stroke-width="1"/>
    <text x="${m.esq - 9}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${TINTA3}" font-family="ui-monospace,monospace">${fmt.pct(v, 0, false)}</text>`).join('');

  /*
   * Quando as duas curvas terminam perto, os rótulos de fim se sobrepõem e
   * viram um borrão de dois números. Aqui eles são afastados na vertical o
   * suficiente para caber, mantendo o ponto no lugar certo da curva.
   */
  const fins = series.map((s) => ({ serie: s, valor: s.valores[s.valores.length - 1] }));
  const ordenados = [...fins].sort((a, b) => py(a.valor) - py(b.valor));
  const ALTURA_ROTULO = 15;
  for (let i = 1; i < ordenados.length; i++) {
    const acima = ordenados[i - 1].y ?? py(ordenados[i - 1].valor);
    ordenados[i - 1].y = acima;
    const meu = py(ordenados[i].valor);
    ordenados[i].y = meu - acima < ALTURA_ROTULO ? acima + ALTURA_ROTULO : meu;
  }
  if (ordenados.length) ordenados[0].y ??= py(ordenados[0].valor);

  const linhas = fins.map(({ serie: s, valor, y }) => {
    const d = s.valores.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
    return `<path d="${d}" fill="none" stroke="${s.cor}" stroke-width="${s.grossa ? 2.6 : 1.8}" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${px(s.valores.length - 1).toFixed(1)}" cy="${py(valor).toFixed(1)}" r="3.5" fill="${s.cor}"/>
      <text x="${(m.esq + la + 9).toFixed(1)}" y="${((y ?? py(valor)) + 4).toFixed(1)}" font-size="13" font-weight="700" fill="${s.cor}" font-family="ui-monospace,monospace">${fmt.pct(valor, 1)}</text>`;
  }).join('');

  /*
   * O período do relatório marcado dentro da curva de anos.
   *
   * Num acumulado de catorze meses, um mês é 4% da largura e some. Pior: em
   * agosto de 2026 a Agressiva caiu 8 pontos até o dia 18 e voltou tudo, então
   * o olho lê "forte alta no fim" e o número diz -0,48%. As duas coisas são
   * verdade. A faixa mostra onde o período começa e termina, e a horizontal
   * tracejada fica no NÍVEL em que ele começou: acabar abaixo dela é o mês
   * negativo, visível sem ler número nenhum.
   */
  let marcaJanela = '';
  if (janela?.de && janela?.ate) {
    const iDe = datas.findIndex((d) => d >= janela.de);
    const iAte = datas.findLastIndex((d) => d <= janela.ate);
    const nivel = series[0]?.valores?.[iDe];
    if (iDe >= 0 && iAte > iDe && Number.isFinite(nivel)) {
      const x0 = px(iDe);
      const x1 = px(iAte);
      marcaJanela = `
        <rect x="${x0.toFixed(1)}" y="${m.topo}" width="${Math.max(2, x1 - x0).toFixed(1)}" height="${aa}" fill="${MARCA}" opacity="0.05"/>
        <line x1="${x0.toFixed(1)}" y1="${m.topo}" x2="${x0.toFixed(1)}" y2="${m.topo + aa}" stroke="${TINTA3}" stroke-width="1" stroke-dasharray="3 3"/>
        <line x1="${x0.toFixed(1)}" y1="${py(nivel).toFixed(1)}" x2="${(m.esq + la).toFixed(1)}" y2="${py(nivel).toFixed(1)}" stroke="${TINTA3}" stroke-width="1" stroke-dasharray="3 3"/>`;
    }
  }

  /*
   * Mês sim, mês não: a faixa é o próprio mês.
   *
   * Com sete datas espalhadas por igual no eixo, "set/25" era um ponto solto e
   * não dizia onde o mês começa nem onde acaba, então não dava para ler um
   * trecho da curva como sendo de um mês. Aqui cada janela de rebalanceamento
   * vira uma faixa, alternadas para se distinguirem, com a virada pontilhada e
   * o nome do mês embaixo da faixa a que pertence. A alternância conta do FIM
   * para o começo, para o período do relatório cair sempre numa faixa marcada.
   */
  let faixasMes = '';
  let rotulos = '';
  const blocos = (janelas || []).map((j) => {
    const i0 = datas.findIndex((d) => d >= j.de);
    const i1 = datas.findLastIndex((d) => d <= j.ate);
    return i0 >= 0 && i1 > i0 ? { x0: px(i0), x1: px(i1), rotulo: j.rotulo, ultimo: false } : null;
  }).filter(Boolean);

  if (blocos.length > 1) {
    blocos[blocos.length - 1].ultimo = true;
    faixasMes = blocos.map((b, i) => {
      const marcado = (blocos.length - 1 - i) % 2 === 0;
      if (!marcado) return '';
      // A faixa do período do relatório é desenhada à parte, mais forte.
      const fundo = b.ultimo ? '' : `<rect x="${b.x0.toFixed(1)}" y="${m.topo}" width="${(b.x1 - b.x0).toFixed(1)}" height="${aa}" fill="${TINTA3}" opacity="0.055"/>`;
      return `${fundo}<line x1="${b.x0.toFixed(1)}" y1="${m.topo}" x2="${b.x0.toFixed(1)}" y2="${m.topo + aa}" stroke="${TINTA3}" stroke-width="1" stroke-dasharray="2 3" opacity="0.55"/>`;
    }).join('');

    /*
     * Rotula de N em N meses, com N igual para o eixo inteiro.
     *
     * A primeira versão descartava por colisão, um a um: como as faixas têm
     * larguras diferentes, saíam dois meses seguidos num trecho e um buraco no
     * outro, e o leitor via "dez/25, fev/26" e concluiu, com razão, que faltava
     * janeiro. Um passo único não tem buraco: ou todo mês aparece, ou de dois
     * em dois, ou de três em três. A contagem sai do ÚLTIMO para trás, porque o
     * mês do relatório não pode ser o sacrificado.
     *
     * `MEIO_ROTULO` é meia largura de "jul/25" no corpo 10, em unidades do
     * viewBox, com folga.
     */
    const MEIO_ROTULO = 19;
    const centro = (b) => (b.x0 + b.x1) / 2;
    const cabe = (passo) => {
      let anterior = -Infinity;
      for (let i = blocos.length - 1; i >= 0; i -= passo) {
        const cx = centro(blocos[i]);
        if (anterior !== -Infinity && anterior - cx < MEIO_ROTULO * 2) return false;
        anterior = cx;
      }
      return true;
    };
    let passo = 1;
    while (passo < blocos.length && !cabe(passo)) passo += 1;
    const visiveis = new Set();
    for (let i = blocos.length - 1; i >= 0; i -= passo) visiveis.add(i);
    rotulos = blocos.map((b, i) => {
      if (!visiveis.has(i)) return '';
      const cx = (b.x0 + b.x1) / 2;
      return `<text x="${cx.toFixed(1)}" y="${altura - 8}" text-anchor="middle" font-size="10"
        fill="${b.ultimo ? MARCA : TINTA3}" font-weight="${b.ultimo ? 700 : 400}">${esc(b.rotulo)}</text>`;
    }).join('');
  } else {
    const nRot = Math.min(7, datas.length);
    rotulos = Array.from({ length: nRot }, (_, k) => {
      const i = Math.round((k / (nRot - 1 || 1)) * (datas.length - 1));
      return `<text x="${px(i).toFixed(1)}" y="${altura - 8}" text-anchor="middle" font-size="10.5" fill="${TINTA3}">${esc(fmt.mesAno(datas[i]))}</text>`;
    }).join('');
  }

  /*
   * A legenda fica na faixa reservada acima do gráfico.
   *
   * A base do texto precisa de espaço para a altura da letra: com a base em
   * y=5 e corpo 11, o topo das letras caía em y=-3 e o viewBox cortava a
   * primeira linha de "Carteira" e "IDIV".
   */
  const legenda = series.map((s, i) => `
    <rect x="${m.esq + i * 168}" y="7" width="13" height="3" rx="1.5" fill="${s.cor}"/>
    <text x="${m.esq + i * 168 + 19}" y="12" font-size="11" fill="#4a5372">${esc(s.nome)}</text>`).join('');

  /*
   * `height="100%"` com `meet` é o que impede o gráfico de invadir a tabela
   * abaixo. Antes o SVG só tinha largura: a altura vinha da proporção do
   * viewBox, e quando o espaço do flex era menor que isso ele transbordava por
   * cima do que vinha depois, sem nenhum aviso.
   */
  const faixaLegenda = 20;
  return `<svg viewBox="0 0 ${largura} ${altura + faixaLegenda}" width="100%" height="100%"
    preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    <g transform="translate(0,${faixaLegenda})">${grade}${faixasMes}${marcaJanela}${linhas}${rotulos}</g>${legenda}</svg>`;
}

/**
 * Barras horizontais, uma por ativo, com o zero no meio quando há negativo.
 *
 * `alturaAlvo` reparte a altura disponível entre as linhas em vez de fixar a
 * espessura. Sem isso, duas colunas com contagens diferentes (14 papéis de um
 * lado, 8 do outro) terminavam em alturas diferentes e sobrava um vão morto no
 * pé da página. O limite superior existe para que três itens não virem tarjas.
 */
/**
 * Barras horizontais, uma por ativo, com o zero no meio quando há negativo.
 *
 * `alturaAlvo` reparte a altura disponível entre as linhas em vez de fixar a
 * espessura. Sem isso, duas colunas com contagens diferentes (14 papéis de um
 * lado, 8 do outro) terminavam em alturas diferentes e sobrava um vão morto no
 * pé da página. O limite superior existe para que três itens não virem tarjas.
 *
 * O SVG sai com `height="100%"` e `meet`: com altura só implícita pelo viewBox,
 * ele passava por cima da nota e do rodapé quando a caixa era menor que o
 * desenho, e o transbordo não dava nenhum sinal.
 */
export function barrasAtivos({ itens, largura = 560, alturaLinha = 27, alturaAlvo = null }) {
  if (!itens.length) return '';
  if (alturaAlvo) alturaLinha = Math.max(18, Math.min(40, alturaAlvo / itens.length));
  const rot = 62;
  const val = 58;
  const la = largura - rot - val - 10;
  const max = Math.max(...itens.map((i) => Math.abs(i.valor)), 0.0001);
  const temNegativo = itens.some((i) => i.valor < 0);
  const zero = rot + (temNegativo ? la / 2 : 0);
  const escala = (temNegativo ? la / 2 : la) / max;

  const linhas = itens.map((it, i) => {
    const y = i * alturaLinha;
    const meio = y + alturaLinha / 2;
    const larg = Math.abs(it.valor) * escala;
    const x = it.valor >= 0 ? zero : zero - larg;
    const espessura = Math.min(13, alturaLinha - 8);
    return `<text x="0" y="${(meio + 4).toFixed(1)}" font-size="11.5" font-weight="700" fill="#0f1424" font-family="ui-monospace,monospace">${esc(it.rotulo)}</text>
      <rect x="${x.toFixed(1)}" y="${(meio - espessura / 2).toFixed(1)}" width="${Math.max(1.5, larg).toFixed(1)}" height="${espessura}" rx="2" fill="${it.valor >= 0 ? ALTA : BAIXA}"/>
      <text x="${largura - 2}" y="${(meio + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="${it.valor >= 0 ? ALTA : BAIXA}" font-weight="600" font-family="ui-monospace,monospace">${fmt.pct(it.valor, 1)}</text>`;
  }).join('');

  const alturaTotal = itens.length * alturaLinha;
  return `<svg viewBox="0 0 ${largura} ${alturaTotal}" width="100%" height="100%"
    preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    <line x1="${zero}" y1="0" x2="${zero}" y2="${alturaTotal}" stroke="${RISCO}" stroke-width="1"/>${linhas}</svg>`;
}

/** Linha simples do preço de um papel, para a página do ativo. */
/**
 * Preço do papel nos últimos doze meses, com os dois eixos nomeados.
 *
 * Sem eixo o desenho não é gráfico, é rabisco: dá para ver que subiu e não dá
 * para dizer de quanto para quanto nem em que mês. Eixo vertical em reais, com
 * mínimo, meio e máximo; eixo horizontal com o mês, um rótulo a cada dois meses
 * para não empilhar texto.
 */
export function miniLinha({ valores, datas = [], largura = 560, altura = 230, medias = [] }) {
  const limpos = valores.filter(Number.isFinite);
  if (limpos.length < 2) return '';

  /*
   * A margem direita é calculada a partir do rótulo, não fixa.
   *
   * Com 58 px fixos, "2.191,60" perdia o último dígito: em papel de valor alto
   * o texto simplesmente não cabia. A conta usa a largura média do dígito na
   * fonte monoespaçada de 12 px, mais a folga do ponto.
   */
  const rotuloPreco = fmt.numero(limpos[limpos.length - 1], 2);
  const m = { topo: 10, dir: 16 + rotuloPreco.length * 7.4, base: 26, esq: 52 };
  const la = largura - m.esq - m.dir;
  const aa = altura - m.topo - m.base;

  // As médias móveis entram na escala: senão a de 200 sai do quadro num papel que subiu forte.
  const todos = limpos.concat(...medias.map((m) => m.valores.filter(Number.isFinite)));
  const min = Math.min(...todos);
  const max = Math.max(...todos);
  const folga = (max - min) * 0.08 || 1;
  const baixo = min - folga;
  const alto = max + folga;

  const px = (i) => m.esq + (i / (valores.length - 1)) * la;
  const py = (v) => m.topo + aa - ((v - baixo) / (alto - baixo)) * aa;

  const ultimo = limpos[limpos.length - 1];
  const cor = ultimo >= limpos[0] ? ALTA : BAIXA;
  const id = `g${Math.abs(Math.round(min * 1000 + valores.length))}`;

  const d = valores.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
  const area = `${d} L${(m.esq + la).toFixed(1)} ${m.topo + aa} L${m.esq} ${m.topo + aa} Z`;

  const grade = [baixo, (baixo + alto) / 2, alto].map((v) => `
    <line x1="${m.esq}" y1="${py(v).toFixed(1)}" x2="${m.esq + la}" y2="${py(v).toFixed(1)}" stroke="${RISCO}" stroke-width="1"/>
    <text x="${m.esq - 8}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${TINTA3}" font-family="ui-monospace,monospace">${fmt.numero(v, 2)}</text>`).join('');

  /*
   * A quantidade de rótulos do eixo vem da largura, não é fixa.
   *
   * Com um a cada dois meses, o mesmo código que ficava bem num gráfico de 560
   * px empilhava sete rótulos em 232 px na nota A4 e virava um borrão. Aqui a
   * conta é quantos cabem: cada "jul/25" ocupa cerca de 46 px com folga.
   */
  let eixoX = '';
  if (datas.length === valores.length && datas.length) {
    const primeirosDoMes = [];
    let mesAnterior = '';
    datas.forEach((dt, i) => {
      const mes = dt.slice(0, 7);
      if (mes !== mesAnterior) { primeirosDoMes.push(i); mesAnterior = mes; }
    });
    const cabem = Math.max(2, Math.floor(la / 46));
    const passo = Math.max(1, Math.ceil(primeirosDoMes.length / cabem));
    eixoX = primeirosDoMes
      .filter((_, k) => k % passo === 0)
      .map((i) => `<text x="${px(i).toFixed(1)}" y="${altura - 9}" text-anchor="middle" font-size="10" fill="${TINTA3}">${esc(fmt.mesAno(datas[i]))}</text>`)
      .join('');
  }

  const linhasDasMedias = medias.map((mm) => {
    let caminho = '';
    let novo = true;
    mm.valores.forEach((v, i) => {
      if (!Number.isFinite(v)) { novo = true; return; }
      caminho += `${novo ? 'M' : 'L'}${px(i).toFixed(1)} ${py(v).toFixed(1)} `;
      novo = false;
    });
    return caminho ? `<path d="${caminho}" fill="none" stroke="${mm.cor}" stroke-width="1.4" stroke-dasharray="${mm.traco || '5 3'}"/>` : '';
  }).join('');

  // Sem médias o SVG sai byte a byte como saía antes delas: relatório de fechamento antigo não muda.
  return `<svg viewBox="0 0 ${largura} ${altura}" width="100%" height="100%"
    preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${cor}" stop-opacity="0.18"/><stop offset="1" stop-color="${cor}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grade}
    <path d="${area}" fill="url(#${id})"/>${medias.length ? `
    ${linhasDasMedias}` : ''}
    <path d="${d}" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="${px(valores.length - 1).toFixed(1)}" cy="${py(ultimo).toFixed(1)}" r="3.5" fill="${cor}"/>
    <text x="${(px(valores.length - 1) + 8).toFixed(1)}" y="${(py(ultimo) + 4).toFixed(1)}"
      font-size="12" font-weight="700" fill="${cor}" font-family="ui-monospace,monospace">${rotuloPreco}</text>
    <line x1="${m.esq}" y1="${m.topo + aa}" x2="${m.esq + la}" y2="${m.topo + aa}" stroke="${'#c3c9dd'}" stroke-width="1"/>
    ${eixoX}
    <text x="${m.esq}" y="${altura - 9}" font-size="9.5" fill="${TINTA3}" opacity="0"></text>
  </svg>`;
}

// ------------------------------------------------------------------- dados

/** Último dia de negociação registrado, que é a data de fechamento do relatório. */
function datasDeRebalanceamento(transacoes) {
  return [...new Set(transacoes.filter((t) => t.tipo === 'compra' || t.tipo === 'venda').map((t) => t.dt))].sort();
}

/** Véspera do corte: a foto da carteira antes do giro do dia. */
function anteriorAoCorte(corte) {
  const d = new Date(`${corte}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Reúne tudo que as páginas consomem.
 *
 * `ate` permite gerar o relatório de um mês passado sem mexer na base: a data
 * de corte é sempre uma data de rebalanceamento, porque é assim que a carteira
 * é operada (fecha tudo no fechamento e recompra).
 */
export function montarRelatorio(ctx, { ate = null, textos = {} } = {}) {
  const { carteira, transacoes, consolidado, pontos, benchmarks, proventos, series, eventos = {} } = ctx;

  const datas = datasDeRebalanceamento(transacoes);
  const corte = ate || datas[datas.length - 1];
  const anterior = datas[datas.indexOf(corte) - 1] || datas[0];

  const ateCorte = pontos.filter((p) => p.dt <= corte);
  const noAnterior = ateCorte.filter((p) => p.dt <= anterior).pop();
  const noCorte = ateCorte[ateCorte.length - 1];

  const doMes = noAnterior && noCorte ? (1 + noCorte.acumulado) / (1 + noAnterior.acumulado) - 1 : 0;
  const acumulado = noCorte?.acumulado ?? 0;

  // Posições da carteira nova: o rebalanceamento do dia do corte já entrou.
  /*
   * A carteira é marcada na data do corte, não em hoje.
   *
   * O `consolidado` do ctx usa a cotação corrente, que serve ao painel e não ao
   * relatório: gerando o fechamento de agosto no dia 12, os pesos apareciam já
   * deslocados nove pregões, e o peso alvo de 12,5% do ITUB4 saía como 12,0%.
   */
  const nomeDe = new Map(consolidado.abertas.map((p) => [p.ticker, p.nome]));
  const abertas = [...razaoDaCarteira(transacoes, corte).values()]
    .filter((p) => p.qtd > 1e-4)
    .map((p) => {
      const preco = precoEm(series, p.ticker, corte) ?? p.pm;
      return { ...p, preco, valorMercado: p.qtd * preco, nome: nomeDe.get(p.ticker) || '' };
    })
    .sort((a, b) => b.valorMercado - a.valorMercado);
  const patrimonio = abertas.reduce((s, p) => s + p.valorMercado, 0) || 1;
  // O nome da empresa vem da cotação, e a brapi nem sempre traz. Os textos
  // cadastrados guardam o nome usado no relatório, que é o que vale na capa da
  // página do ativo: sem esse encosto a coluna Empresa sai vazia.
  const composicao = abertas.map((p) => ({
    ...p,
    peso: p.valorMercado / patrimonio,
    nome: textos[p.ticker]?.nome || nomeLimpo(p.nome),
  }));

  /*
   * Nome de qualquer papel, inclusive de quem acabou de sair.
   *
   * A lista de saídas era batida contra `composicao`, que é a carteira NOVA:
   * quem saiu não está lá e aparecia só com o código, enquanto as entradas
   * vinham com o nome da empresa. O texto cadastrado é a fonte boa, porque foi
   * escrito quando o papel entrou, e o razão cobre o que não tem texto.
   */
  const nomeDoTicker = (ticker) => {
    if (textos[ticker]?.nome) return textos[ticker].nome;
    const bruto = nomeDe.get(ticker) || (consolidado.fechadas || []).find((p) => p.ticker === ticker)?.nome;
    return nomeLimpo(bruto);
  };

  /*
   * Entra e sai é diferença entre duas fotos da carteira, não leitura das
   * transações do dia. Como o rebalanceamento encerra tudo e remonta, o papel
   * que fica aparece como venda e compra na mesma data: quem olha as
   * transações conclui que saiu e entrou todo mês. E "já foi comprado alguma
   * vez no passado" também não serve, senão um papel que volta depois de meses
   * fora nunca é anunciado como entrada.
   */
  const antesDoGiro = new Set(
    [...razaoDaCarteira(transacoes, anteriorAoCorte(corte)).values()]
      .filter((p) => p.qtd > 1e-4)
      .map((p) => p.ticker)
  );
  const depois = new Set(composicao.map((p) => p.ticker));
  const entrou = [...depois].filter((t) => !antesDoGiro.has(t));
  const saiu = [...antesDoGiro].filter((t) => !depois.has(t));

  /*
   * A tabela do deck não é por mês de calendário: cada linha é a janela entre
   * dois rebalanceamentos, rotulada pelo mês em que a janela começa. Usar mês
   * de calendário criava uma linha de um dia para o mês do fechamento e
   * desencontrava todas as outras do que a GTF publica.
   */
  /*
   * O retorno é mensal de calendário, não por rebalanceamento.
   *
   * A carteira gira no primeiro dia útil, então quase sempre os dois coincidem.
   * Mas houve mês com giro extra no meio (a Agressiva rebalanceou em 02/09 e de
   * novo em 22/09), e aí a tabela mostrava "02/09" e "22/09" como se fossem dois
   * meses. Isso é ruído de um evento que não se repete: o que interessa é
   * setembro inteiro, do primeiro dia útil ao primeiro dia útil de outubro.
   *
   * Rebalanceamento lançado nos últimos dias do mês abre o mês seguinte, não
   * fecha o corrente: nos BDR o giro de novembro saiu em 31/10, e tratá-lo como
   * outubro juntaria dois meses numa linha só.
   */

  const ateAqui = datas.filter((d) => d <= corte);
  const ancoras = [];
  const mesesVistos = new Set();
  for (const d of ateAqui) {
    const mes = mesQueAbre(d);
    if (mesesVistos.has(mes)) continue;   // giro extra no meio do mês entra por dentro
    mesesVistos.add(mes);
    ancoras.push({ dt: d, mes });
  }

  const janelas = [];
  for (let i = 0; i < ancoras.length - 1; i++) {
    const a = ateCorte.filter((p) => p.dt <= ancoras[i].dt).pop();
    const b = ateCorte.filter((p) => p.dt <= ancoras[i + 1].dt).pop();
    if (!a || !b) continue;
    janelas.push({
      rotulo: fmt.mesAno(`${ancoras[i].mes}-01`),
      de: ancoras[i].dt,
      ate: ancoras[i + 1].dt,
      retorno: (1 + b.acumulado) / (1 + a.acumulado) - 1,
    });
  }

  const mensais = janelas;

  const idBench = (carteira?.benchmarks || []).find((id) => benchmarks[id]) || 'ibov';
  const bench = benchmarks[idBench];

  /*
   * Retorno do índice medido nas MESMAS datas da carteira.
   *
   * A série do benchmark costuma ir além do corte, porque o cache é baixado
   * depois. Ler a última posição do vetor compara a carteira em 03/08 com o
   * índice em 12/08: foi assim que o spread saiu +1,02pp num formato e -6,99pp
   * no outro. Os dois números nascem aqui agora, uma vez só.
   */
  let doMesBench = null;
  let acumBench = null;
  if (bench?.serie?.d?.length) {
    const emData = (alvo) => {
      let i = 0; let f = bench.serie.d.length - 1; let achado = -1;
      while (i <= f) { const m = (i + f) >> 1; if (bench.serie.d[m] <= alvo) { achado = m; i = m + 1; } else f = m - 1; }
      return achado >= 0 ? bench.serie.c[achado] : null;
    };
    const base = bench.serie.c[0];
    const noAnterior2 = emData(anterior);
    const noCorte2 = emData(corte);
    if (noAnterior2 && noCorte2) doMesBench = noCorte2 / noAnterior2 - 1;
    if (base && noCorte2) acumBench = noCorte2 / base - 1;
  }
  const spread = acumBench === null ? null : acumulado - acumBench;

  /*
   * Risco medido ATÉ O CORTE e com o CDI de verdade.
   *
   * O painel vinha pronto do contexto, e o script de PDF o montava com a série
   * do CDI vazia: o Sharpe saía como retorno sobre volatilidade, sem descontar
   * nada, impresso ao lado de "excesso sobre o CDI". Em outubro de 2026 a
   * carteira de Dividendos aparecia com 1,14 no arquivo e 0,27 no site. Além
   * disso o painel do contexto vai até hoje, e um fechamento antigo mostrava o
   * risco de agora. Sem CDI o Sharpe fica em branco, nunca calculado contra zero.
   */
  const livreRisco = ctx.livreRisco || benchmarks?.cdi?.serie || null;
  const temCdi = !!livreRisco?.d?.length;
  const medido = ateCorte.length > 2
    ? indicadores(ateCorte, bench?.serie || { d: [], c: [] }, temCdi ? livreRisco : { d: [], c: [] })
    : null;
  const painel = medido && !temCdi ? { ...medido, sharpe: null, sortino: null } : medido;

  const contribuicao = retornoPorAtivo(transacoes, series, { de: anterior, ate: corte });

  /*
   * Desempenho por ativo é sobre o mês que ACONTECEU, com quem estava lá.
   *
   * A carteira publicada neste relatório é a nova, mas o resultado do período
   * foi feito pela anterior: quem entrou hoje não rendeu nada ainda, e quem
   * saiu hoje rendeu o mês inteiro. Medir a nova composição sobre a janela
   * passada mostrava papéis que a carteira não tinha. A decomposição é a
   * mesma da tela de rentabilidade: fecha com o retorno do período, e o que
   * não fecha é declarado, não diluído.
   */
  const decomposicao = contribuicaoPorAtivo(transacoes, series, { de: anterior, ate: corte });

  /*
   * Retorno do papel na janela, direto da série de preço.
   *
   * O `retornoPorAtivo` só enxerga quem estava na carteira no período, então
   * quem entrou neste rebalanceamento aparecia com "–" na própria página. A
   * página do ativo fala do papel, não da posição: aqui vale o que o papel fez,
   * tenha ele sido carregado ou não.
   */
  /*
   * Todas as leituras de preço do relatório passam pela série ajustada. Sem
   * isso, um papel que desdobrou no meio da janela aparece despencando.
   */
  const ajustadas = ajustarSeriesPorEvento(transacoes, series, eventos);

  const doPapelNaJanela = new Map();
  for (const p of abertas) {
    const a = precoEm(ajustadas, p.ticker, anterior);
    const b = precoEm(ajustadas, p.ticker, corte);
    doPapelNaJanela.set(p.ticker, a && b ? b / a - 1 : null);
  }

  /*
   * Dividend yield da carteira nos 12 meses até o corte.
   *
   * Denominador é o patrimônio no corte, que é como a casa publica ("dividend
   * yield da carteira (12m)"). Não é o yield de cada papel somado: numa carteira
   * que gira todo mês, o provento recebido pertence à carteira, não ao papel que
   * hoje está lá.
   */
  const dozeMesesAtras = `${Number(corte.slice(0, 4)) - 1}${corte.slice(4)}`;
  const proventos12m = (proventos?.lista || [])
    .filter((x) => x.dt > dozeMesesAtras && x.dt <= corte)
    .reduce((t, x) => t + (x.total || 0), 0);

  const proventosNoMes = (proventos?.lista || [])
    .filter((p) => p.dt > anterior && p.dt <= corte)
    .reduce((s, p) => s + (p.total || 0), 0);

  return {
    carteira,
    transacoes,
    corte,
    anterior,
    doMes,
    acumulado,
    composicao,
    patrimonio,
    entrou,
    saiu,
    nomeDoTicker,
    mensais,
    bench,
    idBench,
    doMesBench,
    acumBench,
    spread,
    painel,
    contribuicao,
    decomposicao,
    ajustadas,
    doPapelNaJanela,
    proventos12m,
    dy12m: proventos12m / patrimonio,
    proventosNoMes,
    pontos: ateCorte,
    series,
    textos,
    quedaMaxima: drawdown(ateCorte)?.maximo ?? null,
  };
}

// ----------------------------------------------------------------- páginas

export const NOMES_LONGOS = {
  'gtf-dividendos': 'Dividendos',
  'gtf-bdrs': 'BDR’s',
  'gtf-agressiva': 'Agressiva',
};

function moldura(d, { titulo, sub = '', corpo, numero, total }) {
  return `<section class="rel-pagina">
    <div class="rel-topo"><h2>${esc(titulo)}</h2>${sub ? `<div class="rel-sub">${esc(sub)}</div>` : ''}</div>
    <div class="rel-regua"></div>
    <div class="rel-corpo">${corpo}</div>
    <div class="rel-rodape">
      <span>CARTEIRA ${esc((NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '').toUpperCase())} &middot; ${esc(mesDoDocumento(d.corte).toUpperCase())}</span>
      <span class="rel-num">${numero}/${total}</span>
    </div>
  </section>`;
}

function capa(d) {
  const { arte, classe } = capaDaCarteira(d);
  return `<section class="rel-pagina rel-capa${classe}">
    ${arte ? `<div class="rel-arte" style="background-image:url('${arte}')"></div>` : ''}
    <div class="rel-veu"></div>
    <div class="rel-capa-txt">
      <div class="rel-eyebrow">Carteira recomendada</div>
      <h1>${esc(NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '')}</h1>
      <div class="rel-mes">${esc(mesDoDocumento(d.corte))}</div>
    </div>
    <div class="rel-ficha">
      <div>Relatório elaborado em <b>${esc(fmt.data(d.corte))}</b></div>
      <div>Fechamento em <b>${esc(fmt.data(d.corte))}</b>, com as cotações de encerramento do pregão</div>
      <div>Frequência de atualização: <b>mensal</b> &middot; Perfil: <b>${esc(d.carteira?.perfil || 'agressivo')}</b></div>
      <div>Analista: <b>${esc(assinaturaDe(d.corte))}</b></div>
    </div>
  </section>`;
}

function paginaComposicao(d, n, total) {
  /*
   * Só a tabela, em duas colunas equilibradas e centrada na altura.
   *
   * As barras de distribuição repetiam a coluna Peso ao lado e espremiam tudo
   * para caber: informação duplicada ocupando metade da página. A tabela
   * sozinha, com linha mais alta, diz o mesmo e respira.
   */
  const linha = (p) => `<tr>
    <td class="ticker">${esc(p.ticker)}</td>
    <td class="txt">${esc(p.nome || '')}</td>
    <td>${fmt.pct(p.peso, 1, false)}</td>
    <td>${fmt.moeda(p.preco ?? p.pm)}</td>
  </tr>`;

  const tabela = (itens, comTotal) => `<table class="rel-tabela folgada">
    <thead><tr><th>Ativo</th><th style="text-align:left">Empresa</th><th>Peso</th><th>Preço</th></tr></thead>
    <tbody>${itens.map(linha).join('')}</tbody>
    ${comTotal ? '<tfoot><tr><td>Total</td><td></td><td>100,0%</td><td></td></tr></tfoot>' : ''}
  </table>`;

  const nota = `<div class="rel-nota">Pesos alvo do rebalanceamento de ${esc(fmt.data(d.corte))}. A carteira é
    reconstruída integralmente ${baseTecnica(d.corte) ? 'a cada mês' : 'a cada primeiro dia útil'}: as posições do mês anterior são encerradas no fechamento e
    as novas montadas no mesmo preço.</div>`;

  const duasColunas = d.composicao.length > 8;
  const meio = Math.ceil(d.composicao.length / 2);

  return moldura(d, {
    titulo: 'Carteira do mês',
    sub: `${d.composicao.length} ativos`,
    numero: n,
    total,
    corpo: duasColunas
      ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:44px;align-items:start;flex:0 0 auto;margin:auto 0">
          ${tabela(d.composicao.slice(0, meio), false)}
          ${tabela(d.composicao.slice(meio), true)}
        </div>${nota}`
      : `<div style="max-width:760px;width:100%;margin:auto auto">${tabela(d.composicao, true)}</div>${nota}`,
  });
}

function paginaAlteracoes(d, n, total) {
  const item = (t, lado) => {
    const p = d.composicao.find((x) => x.ticker === t);
    const nome = d.nomeDoTicker?.(t) || p?.nome || '';
    return `<li><b>${esc(t)}</b>${nome ? ` ${esc(nome)}` : ''}${lado === 'entra' && p ? `<span>${fmt.pct(p.peso, 1, false)}</span>` : ''}</li>`;
  };
  const entra = d.entrou.length ? d.entrou.map((t) => item(t, 'entra')).join('') : '<li>Nenhuma entrada neste mês</li>';
  const sai = d.saiu.length ? d.saiu.map((t) => item(t, 'sai')).join('') : '<li>Nenhuma saída neste mês</li>';
  const texto = d.textos.__resumo || '';

  return moldura(d, {
    titulo: 'Alterações do mês',
    sub: mesDoDocumento(d.corte),
    numero: n,
    total,
    corpo: `<div class="rel-troca">
      <div class="lado entra"><h4>Entra</h4><ul>${entra}</ul></div>
      <div class="lado sai"><h4>Sai</h4><ul>${sai}</ul></div>
    </div>
    ${texto ? `<div class="rel-bloco" style="margin-top:6px"><h3>Racional do rebalanceamento</h3>
      <div class="rel-texto">${esc(texto).split('\n').map((p) => `<p>${p}</p>`).join('')}</div></div>` : ''}
    <div class="rel-nota">Execução no fechamento de ${esc(fmt.data(d.corte))}${baseTecnica(d.corte) ? '' : ', às 17h'}. Os preços usados são os de
    encerramento do pregão da data.</div>`,
  });
}

function paginaResultados(d, n, total) {
  const datas = d.pontos.map((p) => p.dt);
  const series = [{ nome: 'Carteira', cor: MARCA, valores: d.pontos.map((p) => p.acumulado), grossa: true }];
  if (d.bench?.serie?.c?.length) {
    const base = d.bench.serie.c[0];
    const porData = new Map(d.bench.serie.d.map((dt, i) => [dt, d.bench.serie.c[i]]));
    let ultimo = base;
    series.push({
      nome: rotuloBench(d),
      cor: '#c8385a',
      valores: datas.map((dt) => { const v = porData.get(dt); if (Number.isFinite(v)) ultimo = v; return ultimo / base - 1; }),
    });
  }
  const spread = d.spread;
  const mostraYield = MOSTRA_YIELD.has(d.carteira?.id);
  /*
   * Provento só aparece na carteira em que ele é a tese.
   *
   * Nos BDR's a fonte não cobre o papel e o campo saía "R$ 0", afirmando que não
   * houve pagamento. Na Agressiva o número existe mas é acessório e ocupa espaço
   * de coisa que importa mais. Fica na de Dividendos, onde é o assunto.
   */
  const temProvento = MOSTRA_YIELD.has(d.carteira?.id) && (d.proventos12m || 0) > 0;
  const quantasCaixas = 3 + (temProvento ? 1 : 0) + (mostraYield ? 1 : 0);

  /*
   * A tabela mês a mês cabe em quatro linhas, e o número de colunas segue.
   *
   * Em coluna única as catorze linhas passavam do rodapé e a página estourava.
   * Com quatro colunas fixas, a carteira mais antiga chegou a dezoito janelas
   * (BDR's, setembro de 2026), a quinta linha entrou em cima da nota de
   * rodapé e ninguém avisou: o gráfico é quem manda na altura da página, e o
   * que sobra para a tabela dá exatamente quatro linhas. Então a conta é ao
   * contrário: quatro linhas, e tantas colunas quantas forem precisas.
   *
   * "Exatamente" era otimista: medidas, as quatro linhas passavam 22 px do
   * bloco e a última encostava no filete da nota (outubro de 2026). O gráfico
   * cedeu 20 px e a tabela ganhou linha mais justa (`rel-meses`), o que deixa
   * folga em vez de caber no limite.
   */
  const LINHAS = 4;
  const COLUNAS = Math.max(4, Math.ceil(d.mensais.length / LINHAS));
  const porColuna = Math.ceil(d.mensais.length / COLUNAS);
  const colunas = Array.from({ length: COLUNAS }, (_, i) => d.mensais.slice(i * porColuna, (i + 1) * porColuna))
    .filter((c) => c.length)
    .map((c) => `<table class="rel-tabela compacta rel-meses">
      <thead><tr><th>Mês</th><th>Carteira</th></tr></thead>
      <tbody>${c.map((m) => `<tr><td class="txt">${esc(m.rotulo)}</td><td class="${sinal(m.retorno)}">${fmt.pct(m.retorno, 2)}</td></tr>`).join('')}</tbody>
    </table>`).join('');

  return moldura(d, {
    titulo: 'Resultados',
    sub: `fechamento de ${fmt.data(d.corte)}`,
    numero: n,
    total,
    corpo: `<div class="rel-destaques" style="grid-template-columns:repeat(${quantasCaixas},1fr)">
      <div class="rel-destaque"><div class="rot">No mês</div><div class="val ${sinal(d.doMes)}">${fmt.pct(d.doMes)}</div><div class="obs">${esc(fmt.data(d.anterior))} a ${esc(fmt.data(d.corte))}</div></div>
      <div class="rel-destaque"><div class="rot">Acumulado</div><div class="val ${sinal(d.acumulado)}">${fmt.pct(d.acumulado)}</div><div class="obs">desde ${esc(fmt.data(d.pontos[0]?.dt))}</div></div>
      <div class="rel-destaque"><div class="rot">vs ${esc(rotuloBench(d))}</div><div class="val ${spread === null ? '' : sinal(spread)}">${emPp(spread)}</div><div class="obs">no acumulado</div></div>
      ${temProvento ? `<div class="rel-destaque"><div class="rot">Proventos no mês</div><div class="val">${fmt.moeda(d.proventosNoMes, true)}</div><div class="obs">creditados na carteira</div></div>` : ''}
      ${mostraYield ? `<div class="rel-destaque"><div class="rot">Dividend yield</div><div class="val">${fmt.pct(d.dy12m, 2, false)}</div><div class="obs">${fmt.moeda(d.proventos12m, true)} em 12 meses</div></div>` : ''}
    </div>
    <div class="rel-bloco" style="flex:0 0 auto"><h3>Retorno acumulado</h3>
      <div class="rel-grafico" style="height:196px;overflow:hidden">${linhaAcumulada({ datas, series, altura: 190, janela: { de: d.anterior, ate: d.corte }, janelas: d.mensais })}</div>
    </div>
    <div class="rel-bloco" style="flex:1 1 auto;min-height:0"><h3>Mês a mês</h3>
      <div style="display:grid;grid-template-columns:repeat(${COLUNAS},1fr);gap:16px;align-items:start">${colunas}</div>
    </div>
    <div class="rel-nota">Cada linha é o intervalo entre dois rebalanceamentos, identificado pelo mês ${baseTecnica(d.corte) ? 'da carteira' : 'em que começa'}.
    Retorno time-weighted, com proventos reinvestidos na data com. ${notaDoIndice(d) ? `${esc(notaDoIndice(d))} ` : ''}Rentabilidade passada não representa garantia de
    resultado futuro.</div>`,
  });
}

function paginaContribuicao(d, n, total) {
  const itens = (d.decomposicao?.itens || []).filter((x) => Number.isFinite(x.retorno) && x.peso > 1e-6);
  const doPapel = itens.map((x) => ({ rotulo: x.ticker, valor: x.retorno })).sort((a, b) => b.valor - a.valor);
  /*
   * A segunda coluna é a contribuição de cada papel para o retorno do período.
   *
   * Só o retorno do papel engana: um papel de 2,5% que sobe 20% aparece do
   * mesmo tamanho de um de 12,5% que sobe 20%, e o segundo moveu cinco vezes
   * mais a carteira. O encadeamento é geométrico e a soma bate com o retorno
   * da carteira; a diferença, quando existe, vem de lançamento feito a preço
   * diferente do fechamento e é dita na nota em vez de sumir nas barras.
   */
  const contrib = itens.map((x) => ({ rotulo: x.ticker, valor: x.contribuicao }))
    .filter((x) => Math.abs(x.valor) > 1e-6)
    .sort((a, b) => b.valor - a.valor);
  const somaContrib = itens.reduce((t, x) => t + x.contribuicao, 0);
  const residuo = Number.isFinite(d.doMes) ? d.doMes - somaContrib : 0;
  const notaResiduo = Math.abs(residuo) >= 0.0005
    ? ` A soma das contribuições dá ${fmt.pct(somaContrib)} e a carteira fez ${fmt.pct(d.doMes)}: os ${fmt.pct(residuo)} restantes vêm de ordens registradas a preço diferente do fechamento.`
    : ' A soma das contribuições é o retorno da carteira no período.';

  return moldura(d, {
    titulo: 'Desempenho por ativo',
    sub: `${fmt.data(d.anterior)} a ${fmt.data(d.corte)}`,
    numero: n,
    total,
    corpo: `<div class="rel-duas">
      <div class="rel-bloco"><h3>Retorno do papel no período</h3>
        <div class="rel-grafico" style="height:452px;overflow:hidden">${barrasAtivos({ itens: doPapel, alturaAlvo: 452 })}</div></div>
      <div class="rel-bloco"><h3>Contribuição para a carteira</h3>
        <div class="rel-grafico" style="height:452px;overflow:hidden">${barrasAtivos({ itens: contrib, alturaAlvo: 452 })}</div></div>
    </div>
    <div class="rel-nota">Papéis que estiveram na carteira entre os dois rebalanceamentos, com proventos. À esquerda, quanto
    cada um variou no período. À direita, quanto cada um pôs no resultado, considerando o peso e o momento em que
    andou.${notaResiduo}</div>`,
  });
}

function paginaRisco(d, n, total) {
  const p = d.painel || {};
  const cx = (rot, val, obs) => `<div class="rel-destaque"><div class="rot">${esc(rot)}</div><div class="val">${val}</div><div class="obs">${esc(obs)}</div></div>`;

  const rets = d.mensais.map((m) => m.retorno).filter(Number.isFinite);
  const positivos = rets.filter((r) => r > 0).length;
  const melhor = rets.length ? Math.max(...rets) : null;
  const pior = rets.length ? Math.min(...rets) : null;
  const melhorMes = d.mensais.find((m) => m.retorno === melhor);
  const piorMes = d.mensais.find((m) => m.retorno === pior);

  return moldura(d, {
    titulo: 'Risco',
    sub: 'desde o início da carteira',
    numero: n,
    total,
    corpo: `<div class="rel-destaques">
      ${cx('Volatilidade anualizada', Number.isFinite(p.volatilidade) ? fmt.pct(p.volatilidade, 1, false) : '–', 'desvio dos retornos diários')}
      ${cx('Índice de Sharpe', Number.isFinite(p.sharpe) ? fmt.numero(p.sharpe) : '–', 'excesso sobre o CDI')}
      ${cx('Queda máxima', Number.isFinite(d.quedaMaxima) ? fmt.pct(d.quedaMaxima, 1) : '–', 'de topo a fundo')}
      ${cx('Beta', Number.isFinite(p.beta) ? fmt.numero(p.beta) : '–', `contra ${rotuloBench(d)}`)}
    </div>
    <div class="rel-duas larga-esq" style="gap:26px">
      <div class="rel-bloco"><h3>Retorno de cada período</h3>
        <div class="rel-grafico" style="height:372px;overflow:hidden">${barrasAtivos({ itens: d.mensais.map((m) => ({ rotulo: m.rotulo, valor: m.retorno })), largura: 620, alturaAlvo: 372 })}</div></div>
      <div class="rel-bloco">
        <h3>Leitura</h3>
        <div class="rel-mini" style="grid-template-columns:1fr 1fr">
          <div><div class="rot">Períodos positivos</div><div class="val">${positivos}/${rets.length}</div></div>
          <div><div class="rot">Taxa de acerto</div><div class="val">${rets.length ? fmt.pct(positivos / rets.length, 0, false) : '–'}</div></div>
          <div><div class="rot">Melhor período</div><div class="val alta">${melhor === null ? '–' : fmt.pct(melhor, 1)}</div></div>
          <div><div class="rot">Pior período</div><div class="val baixa">${pior === null ? '–' : fmt.pct(pior, 1)}</div></div>
        </div>
        <div class="rel-texto" style="margin-top:16px">
          <p>A volatilidade mede a oscilação diária da carteira, anualizada. O índice de Sharpe divide o retorno acima
          do CDI por essa oscilação: quanto maior, melhor a compensação pelo risco corrido.</p>
          <p>A queda máxima é o pior caminho de topo a fundo já percorrido pela carteira, e serve de referência de
          tolerância. O beta indica quanto a carteira se move para cada ponto de movimento do índice de referência.</p>
          <p>O melhor período foi <strong>${esc(melhorMes?.rotulo || '–')}</strong> e o pior,
          <strong>${esc(piorMes?.rotulo || '–')}</strong>.</p>
        </div>
      </div>
    </div>
    <div class="rel-nota">Cálculo sobre a série diária desde ${esc(fmt.data(d.pontos[0]?.dt))}. Medidas de risco
    descrevem o passado e não limitam a perda futura.</div>`,
  });
}

function paginaAtivoTecnica(d, posicao, n, total) {
  /*
   * A série do papel para no fechamento do relatório.
   *
   * O `series` vem até o último pregão baixado, que é depois do corte quando o
   * relatório é gerado dias após o rebalanceamento. O gráfico terminava num
   * preço que a página inteira não menciona: dizia "fechamento de 03/08" e
   * mostrava a cotação do dia 12.
   */
  const s = d.ajustadas?.[posicao.ticker] || d.series?.[posicao.ticker];
  const ateCorte = s?.d ? s.d.findLastIndex((dt) => dt <= d.corte) + 1 : 0;
  const completos = s?.c ? s.c.slice(0, ateCorte) : [];
  const valores = completos.slice(-252);
  const datasDoPapel = s?.d ? s.d.slice(0, ateCorte).slice(-252) : [];
  // Médias calculadas na série inteira e só depois cortadas: a de 200 precisa de 200 pregões antes do gráfico.
  const corte252 = (serie) => serie.slice(-252);
  const mm50 = corte252(serieMediaSimples(completos, 50));
  const mm200 = corte252(serieMediaSimples(completos, 200));
  const tec = leituraTecnica(completos);
  const argTec = argumentoTecnico(tec);
  // Sem o texto de tese sobra altura na página: o gráfico, que é o assunto, fica com ela.
  const altGrafico = baseTecnica(d.corte) ? 300 : 196;
  const num = (v) => (Number.isFinite(v) ? fmt.numero(v, 2) : '–');
  const texto = d.textos[posicao.ticker] || {};
  const noMes = d.doPapelNaJanela.get(posicao.ticker);
  const doze = valores.length > 1 ? valores[valores.length - 1] / valores[0] - 1 : null;
  const paragrafos = (t) => esc(t).split('\n').filter((x) => x.trim()).map((x) => `<p>${x}</p>`).join('');

  return moldura(d, {
    titulo: baseTecnica(d.corte) ? 'Leitura técnica' : 'Tese e leitura técnica',
    sub: esc(posicao.ticker),
    numero: n,
    total,
    corpo: `<div class="rel-ativo-cab">
      <span class="tk">${esc(posicao.ticker)}</span>
      <span class="nome">${esc(posicao.nome || '')}</span>
      <span class="peso">${fmt.pct(posicao.peso, 1, false)} da carteira</span>
    </div>
    <div class="rel-duas larga-dir" style="gap:28px">
      <div class="rel-bloco">
        <h3>Preço, 12 meses, com as médias de 50 e 200 pregões</h3>
        <div class="rel-grafico" style="height:${altGrafico}px;overflow:hidden">${miniLinha({
          valores, datas: datasDoPapel, altura: altGrafico,
          medias: [{ valores: mm50, cor: '#3d6fd8' }, { valores: mm200, cor: '#b07a1c', traco: '2 3' }],
        })}</div>
        <div class="rel-legenda-mm"><span class="mm50"></span>MMS 50 ${num(tec?.mm50)}<span class="mm200"></span>MMS 200 ${num(tec?.mm200)}</div>
        <div class="rel-mini rel-mini-3" style="margin-top:10px">
          <div><div class="rot">No mês</div><div class="val ${Number.isFinite(noMes) ? sinal(noMes) : ''}">${Number.isFinite(noMes) ? fmt.pct(noMes, 1) : '–'}</div></div>
          <div><div class="rot">12 meses</div><div class="val ${doze === null ? '' : sinal(doze)}">${doze === null ? '–' : fmt.pct(doze, 1)}</div></div>
          <div><div class="rot">Peso · entrada</div><div class="val">${fmt.pct(posicao.peso, 1, false)} · ${fmt.numero(posicao.preco ?? posicao.pm)}</div></div>
          <div><div class="rot">Tendência</div><div class="val">${tec?.tendencia ? ROTULO_TENDENCIA[tec.tendencia] : '–'}</div></div>
          <div><div class="rot">IFR 14${tec?.zonaIfr && tec.zonaIfr !== 'neutro' ? ` · ${tec.zonaIfr}` : ''}</div><div class="val">${Number.isFinite(tec?.ifr14) ? fmt.numero(tec.ifr14, 0) : '–'}</div></div>
          <div><div class="rot">Suporte · resistência 3M</div><div class="val">${num(tec?.suporte)} · ${num(tec?.resistencia)}</div></div>
        </div>
      </div>
      ${baseTecnica(d.corte) ? colunaTecnica(d, posicao, tec, texto, paragrafos) : `<div class="rel-bloco${densidadeDoTexto(texto, argTec)}">
        <h3>Histórico da companhia</h3>
        <div class="rel-texto">${texto.historico ? paragrafos(texto.historico) : '<p style="color:#b6bccd">Sem texto cadastrado.</p>'}</div>
        <h3 style="margin-top:14px">Racional da tese</h3>
        <div class="rel-texto">${texto.tese ? paragrafos(texto.tese) : (argTec ? '' : '<p style="color:#b6bccd">Sem texto cadastrado.</p>')}${argTec ? `<p class="rel-argtec">${esc(argTec)}</p>` : ''}</div>
      </div>`}
    </div>`,
  });
}

/** O racional do papel, com a frase da empresa cadastrada; a ordem na carteira só alterna a redação. */
export const racionalDoPapel = (d, posicao, tec) => racionalCorrido(tec, {
  ticker: posicao.ticker,
  contexto: d.textos[posicao.ticker]?.toqueFundamentalista || '',
  n: Math.max(0, d.composicao.findIndex((p) => p.ticker === posicao.ticker)),
});

/** Coluna de texto do formato de base técnica: o racional sai da regra e a companhia é só contexto. */
function colunaTecnica(d, posicao, tec, texto, paragrafos) {
  const racional = racionalDoPapel(d, posicao, tec);
  return `<div class="rel-bloco">
        <h3>Racional da recomendação</h3>
        <div class="rel-texto">${racional.length
          ? racional.map((x) => `<p>${esc(x)}</p>`).join('')
          : '<p>Sem histórico de preço suficiente para a leitura.</p>'}</div>
        ${texto.historicoFactual ? `<h3 style="margin-top:14px">A companhia</h3>
        <div class="rel-texto">${paragrafos(texto.historicoFactual)}</div>` : ''}
      </div>`;
}

function paginaAtivo(d, posicao, n, total) {
  return formatoTecnico(d.corte) ? paginaAtivoTecnica(d, posicao, n, total) : paginaAtivoAntiga(d, posicao, n, total);
}

/* Página do ativo até o fechamento de novembro de 2026, como saiu: sem leitura técnica. */
function paginaAtivoAntiga(d, posicao, n, total) {
  /*
   * A série do papel para no fechamento do relatório.
   *
   * O `series` vem até o último pregão baixado, que é depois do corte quando o
   * relatório é gerado dias após o rebalanceamento. O gráfico terminava num
   * preço que a página inteira não menciona: dizia "fechamento de 03/08" e
   * mostrava a cotação do dia 12.
   */
  const s = d.ajustadas?.[posicao.ticker] || d.series?.[posicao.ticker];
  const ateCorte = s?.d ? s.d.findLastIndex((dt) => dt <= d.corte) + 1 : 0;
  const valores = s?.c ? s.c.slice(0, ateCorte).slice(-252) : [];
  const datasDoPapel = s?.d ? s.d.slice(0, ateCorte).slice(-252) : [];
  const texto = d.textos[posicao.ticker] || {};
  const noMes = d.doPapelNaJanela.get(posicao.ticker);
  const doze = valores.length > 1 ? valores[valores.length - 1] / valores[0] - 1 : null;
  const paragrafos = (t) => esc(t).split('\n').filter((x) => x.trim()).map((x) => `<p>${x}</p>`).join('');

  return moldura(d, {
    titulo: 'Tese',
    sub: esc(posicao.ticker),
    numero: n,
    total,
    corpo: `<div class="rel-ativo-cab">
      <span class="tk">${esc(posicao.ticker)}</span>
      <span class="nome">${esc(posicao.nome || '')}</span>
      <span class="peso">${fmt.pct(posicao.peso, 1, false)} da carteira</span>
    </div>
    <div class="rel-duas larga-dir" style="gap:28px">
      <div class="rel-bloco">
        <h3>Preço, 12 meses</h3>
        <div class="rel-grafico" style="height:230px;overflow:hidden">${miniLinha({ valores, datas: datasDoPapel })}</div>
        <div class="rel-mini" style="grid-template-columns:1fr 1fr;margin-top:16px">
          <div><div class="rot">No mês</div><div class="val ${Number.isFinite(noMes) ? sinal(noMes) : ''}">${Number.isFinite(noMes) ? fmt.pct(noMes, 1) : '–'}</div></div>
          <div><div class="rot">12 meses</div><div class="val ${doze === null ? '' : sinal(doze)}">${doze === null ? '–' : fmt.pct(doze, 1)}</div></div>
          <div><div class="rot">Peso na carteira</div><div class="val">${fmt.pct(posicao.peso, 1, false)}</div></div>
          <div><div class="rot">Preço de entrada</div><div class="val">${fmt.numero(posicao.preco ?? posicao.pm)}</div></div>
        </div>
      </div>
      <div class="rel-bloco">
        <h3>Histórico da companhia</h3>
        <div class="rel-texto">${texto.historico ? paragrafos(texto.historico) : '<p style="color:#b6bccd">Sem texto cadastrado.</p>'}</div>
        <h3 style="margin-top:18px">Racional da tese</h3>
        <div class="rel-texto">${texto.tese ? paragrafos(texto.tese) : '<p style="color:#b6bccd">Sem texto cadastrado.</p>'}</div>
      </div>
    </div>`,
  });
}

/*
 * Os textos dos papéis foram escritos para encher a coluna, e o argumento técnico, gerado
 * sozinho, vem por cima deles. Sem ajuste ele passava do pé da página nos papéis de texto mais
 * longo (PETR4, WEGE3). O impresso não roda script para medir, então a letra desce um degrau
 * pela contagem de caracteres, com limites tirados dos textos de novembro de 2026.
 */
function densidadeDoTexto(texto, argTec) {
  const n = (texto.historico || '').length + (texto.tese || '').length + (argTec || '').length;
  return n > 2400 ? ' rel-ativo-denso rel-ativo-mais' : n > 2000 ? ' rel-ativo-denso' : n > 1750 ? ' rel-ativo-compacto' : '';
}

function paginaInformacoes(d, n, total) {
  const tecnico = formatoTecnico(d.corte);
  const tecnicaPura = baseTecnica(d.corte);
  return moldura(d, {
    titulo: 'Mais informações',
    numero: n,
    total,
    corpo: `<div class="rel-duas">
      <div class="rel-bloco"><h3>Como funciona</h3><div class="rel-texto">
        <p><strong>Público-alvo.</strong> Investidores que buscam valorização do patrimônio e geração de renda através
        de operações de médio e longo prazo${tecnico ? '' : ' com base em análise fundamentalista'}.</p>
        <p><strong>Rebalanceamento.</strong> ${tecnicaPura ? QUANDO_REBALANCEIA : 'Todo primeiro dia útil do mês, no fechamento.'} As posições vigentes são
        encerradas e a nova composição é montada com as cotações de encerramento do mesmo pregão.</p>
        <p><strong>Aplicação mínima sugerida.</strong> R$ 25.000.</p>
        <p><strong>Resgate.</strong> O cliente pode zerar as posições ou cancelar a contratação a qualquer momento.</p>
      </div></div>
      <div class="rel-bloco"><h3>Metodologia dos números</h3><div class="rel-texto">
        <p><strong>Preços.</strong> Série histórica oficial da B3, ajustada por evento societário com a lista oficial
        de desdobramento, grupamento e bonificação.</p>
        <p><strong>Rentabilidade.</strong> Time-weighted, calculada sobre a série diária da carteira, com provento
        creditado na data com e reinvestido.</p>
        <p><strong>Comparação.</strong> O índice de referência é medido no mesmo intervalo de datas da carteira${tecnicaPura ? ', pelo ETF que o replica' : ''}.</p>${tecnicaPura ? `
        <p><strong>Recomendação.</strong> ${esc(CRITERIO_DE_RECOMENDACAO)}</p>` : ''}
      </div>${tecnico ? `
        <h3 style="margin-top:18px">Critério técnico</h3><div class="rel-texto">
        <p>${tecnicaPura ? 'A recomendação de cada ativo se apoia na' : 'Cada posição é acompanhada pela'} mesma regra técnica, fixa, em todos os papéis e todos os meses, e o
        resultado está na página de cada ativo.</p>
        <p><strong>Tendência.</strong> ${esc(CRITERIO_TECNICO.tendencia.replace(/^Tendência pelas/, 'Pelas'))}</p>
        <p><strong>Momento.</strong> ${esc(CRITERIO_TECNICO.momento.replace(/^Momento pelo/, 'Pelo'))}</p>
        <p><strong>Suporte e resistência.</strong> ${esc(CRITERIO_TECNICO.niveis.replace(/^Suporte e resistência pela/, 'Pela'))}${tecnicaPura ? ` ${esc(CRITERIO_TECNICO.regiao)} ${esc(CRITERIO_TECNICO.contexto)}` : ''}</p>
      </div>` : ''}</div>
    </div>
    <div class="rel-nota">Documento gerado pelo Prisma em ${esc(fmt.data(fmt.hoje()))} a partir da base de transações da carteira.</div>`,
  });
}

/*
 * Disclaimer dos relatórios de análise (relatório 16:9 e nota). É o texto exigido
 * pela compliance (Resolução CVM 20, arts. 20 e 21) e não se resume nem se omite
 * trecho: em out/2026 a supervisão do analista cobrou o texto completo e a data de
 * elaboração. Adaptações permitidas: a data entra na primeira frase e "a companhia
 * analisada" vai para o plural, porque a carteira tem várias. Os parágrafos finais
 * são acréscimo da casa, não substituem nada do texto: o da credencial CNPI-T entra a
 * partir do fechamento de 01/12/2026, com a troca de analista (`formatoTecnico`).
 */
export function disclaimerCompleto(corte) {
  const tecnico = formatoTecnico(corte);
  const { nome, credencial } = analistaDe(corte);
  // Até novembro de 2026 a frase saiu sem a credencial depois do nome: o fechamento antigo fica como saiu.
  const quem = tecnico ? `${nome}, ${credencial},` : nome;
  const paragrafos = [
    ['', `Este documento foi elaborado em ${fmt.data(corte)} pelo analista ${quem} unicamente para uso do destinatário original, e tem como objetivo somente informar os investidores, não constituindo oferta de compra ou de venda de nenhum título ou valor mobiliário contido neste relatório. As decisões de investimentos e estratégias financeiras devem ser realizadas pelo próprio leitor. O analista elabora o presente relatório de forma independente, e o conteúdo do mesmo não pode ser copiado, reproduzido ou distribuído, no todo ou em parte, a terceiros, sem prévia e expressa autorização. Todas as informações utilizadas neste documento foram redigidas com base em informações públicas, de fontes consideradas fidedignas. Embora tenham sido tomadas todas as medidas razoáveis para assegurar que as informações aqui contidas não são incertas ou equívocas no momento de sua publicação, o analista não responde pela veracidade das informações do conteúdo. Em observância aos Artigos 20 e 21 da Resolução CVM nº 20/2021, o analista ${nome} declara que:`],
    ['(I)', 'É inteiramente responsável pelas informações e afirmações contidas neste relatório de análise;'],
    ['(II)', 'As recomendações contidas neste relatório refletem única e exclusivamente sua opinião pessoal sobre as companhias analisadas e seus valores mobiliários e foram elaboradas de forma independente e autônoma;'],
    ['(III)', 'Que as informações, opiniões, estimativas e projeções contidas neste documento referem-se à data presente e estão sujeitas a mudanças, não implicando necessariamente na obrigação de qualquer comunicação no sentido de atualização ou revisão com respeito a tal mudança;'],
    ['(IV)', 'Declaro que não possuo qualquer vínculo, interesse financeiro direto ou indireto, ou qualquer outra situação que possa comprometer minha imparcialidade ou configurar conflito de interesses em relação aos valores mobiliários mencionados neste relatório. Caso haja qualquer alteração relevante neste sentido, comprometo-me a divulgar tal informação de maneira clara e com o devido destaque no disclaimer dos relatórios de análise subsequentes.'],
    ['', 'Para mais informações consulte a Resolução CVM nº 20, de 25 de fevereiro de 2021, e também o Código de Conduta da Apimec para o Analista de Valores Mobiliários. Este relatório é destinado exclusivamente ao cliente que o contratou. A sua reprodução ou distribuição não autorizada, sob qualquer forma, no todo ou em parte, implicará em sanções cíveis e criminais cabíveis, incluindo a obrigação de reparação de todas as perdas e danos causados, nos termos da Lei nº 9.610/98 e de outras aplicáveis.'],
    ...(tecnico ? [['', `O analista é credenciado pela Apimec como ${credencial}, habilitação em análise técnica. A leitura técnica de cada ativo segue critérios fixos e objetivos, descritos em "Mais informações": tendência pelas médias móveis de 50 e 200 pregões, momento pelo IFR de 14 pregões, e suporte e resistência pela mínima e pela máxima dos últimos 3 meses. Indicadores técnicos descrevem o comportamento passado do preço e não asseguram o comportamento futuro.`]] : []),
    ['', 'Rentabilidade passada não representa garantia de rentabilidade futura. Investimentos em renda variável estão sujeitos a perdas, inclusive superiores ao capital aplicado no caso de operações alavancadas. Antes de investir, leia atentamente as informações do produto, avalie sua adequação ao seu perfil de risco e, se necessário, consulte seu assessor de investimentos.'],
  ];
  return paragrafos.map(([marca, texto]) => `<p>${marca ? `<b>${marca}</b> ` : ''}${esc(texto)}</p>`).join('');
}

function paginaDisclaimer(d, n, total) {
  return moldura(d, {
    titulo: 'Disclaimer',
    numero: n,
    total,
    corpo: `<div class="rel-disclaimer">${disclaimerCompleto(d.corte)}</div>`,
  });
}

/** Todas as páginas do relatório, em ordem, como uma string de HTML. */
/*
 * O documento leva o nome do mês da COMPOSIÇÃO, e o retorno leva as datas.
 *
 * O relatório publicado no rebalanceamento de agosto traz a carteira de agosto
 * e, junto, o resultado do período que acabou de fechar, que é o de julho. As
 * duas coisas são certas e convivem, mas rotular o retorno com o mês da capa
 * fazia o mesmo +2,30% aparecer como "Agosto de 2026" no destaque e como
 * "jul/26" na tabela ao lado, no mesmo documento. Data resolve sem ambiguidade
 * e sem renomear nada, e combina com o "desde 02/06/2025" do acumulado.
 */
export function paginasDoRelatorio(d) {
  const ativos = d.composicao;
  const total = 6 + ativos.length + 1; // capa não numerada
  let n = 0;
  const partes = [capa(d)];
  partes.push(paginaComposicao(d, ++n, total));
  partes.push(paginaAlteracoes(d, ++n, total));
  partes.push(paginaResultados(d, ++n, total));
  partes.push(paginaContribuicao(d, ++n, total));
  partes.push(paginaRisco(d, ++n, total));
  for (const p of ativos) partes.push(paginaAtivo(d, p, ++n, total));
  partes.push(paginaInformacoes(d, ++n, total));
  partes.push(paginaDisclaimer(d, ++n, total));
  return partes.join('');
}
