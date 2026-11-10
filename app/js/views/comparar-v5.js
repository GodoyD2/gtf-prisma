// Tela Comparar (#/comparar/PETR4,ITUB4,BBDC4): de dois a seis papéis lado a lado.
//
// A comparação é COMPLETA: tudo o que a base tem de cada empresa, organizado
// em seções que se leem de cima para baixo (o que é, como andou, quanto custa,
// quanto rende, quanto deve, se cresce, quanto paga, o que as casas dizem). O
// quadro de sete linhas do desenho aprovado continua no alto, como resumo.
//
// Três regras valem para todas as linhas:
//   1. cada linha diz a direção (maior ou menor é melhor) e destaca o melhor;
//      empate destaca todos os empatados, empate geral não destaca ninguém;
//   2. "n/a" é indicador que não se aplica ao tipo de empresa (EV/EBITDA de
//      banco); traço é dado que falta. Os dois trazem o motivo na dica;
//   3. linha sem número em nenhum papel sai da tabela, e o pé da seção diz.
//
// Os números chegam prontos do servidor: /api/ativo?comparar= traz a linha do
// universo, os exercícios e o preço ajustado; /api/ativo?ticker= (o mesmo
// corpo da página da empresa, já em cache para quem veio de lá) completa com
// projeções das casas, consenso, trimestres, preço justo e Ibovespa/CDI. Aqui
// só se alinha, formata e desenha; a única conta é a variação entre dois
// períodos publicados, com os dois escritos na célula.
//
// A lista mora na URL (#/comparar/A,B,C) para ser compartilhável, mas mexer
// nela não recarrega a tela: a URL é regravada com replaceState, que não
// dispara o hashchange do roteador. Recarregar a cada papel jogaria fora os
// gráficos, a rolagem e o que já veio do servidor.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, delegar, toast, baixarArquivo } from '../ui.js';
import {
  pegarAtivo, campoDeBusca, limparTicker, lerListaDeComparacao, linkComparar, linkEmpresa, acharNoSetor,
  slugSetor, nomeSetor, traco, recado, lerPreferencia, gravarPreferencia, lerRecentes, lerFavoritos,
  itemDaBusca, rotuloPeriodo, MAXIMO_COMPARAR, nomeBonito,
} from '../ativo/comum.js';
import {
  INDICADOR, FATORES, PERIODOS_RETORNO, valorDaLinha, rotuloDaReceita, formatarIndicador,
  motivoNulo, aplicavel,
} from '../ativo/catalogo.js';
import { paleta, radar, barrasAgrupadas, linhasMultiplas, legendaHtml } from '../ativo/graficos.js';
import { plProjetadoDoAno, textoDaProjecao } from '../ativo/aba-visao.js';

const fin = Number.isFinite;

// ===========================================================================
// O que se compara
// ===========================================================================

// As sete linhas do quadro do desenho aprovado, na ordem dele.
const LINHAS_DO_RESUMO = [
  ['valorDeMercado'], ['dy', 'Dividend yield'], ['pl'], ['pvp'], ['evEbitda'], ['roe'], ['a1', 'Retorno em 12 meses'],
];

// Séries do gráfico "no tempo": as margens do original e os três retornos sobre capital.
const SERIES_NO_TEMPO = ['margemBruta', 'margemEbitda', 'margemEbit', 'margemLiquida', 'roe', 'roic'];
const ROTULO_NO_TEMPO = { margemBruta: 'Margem bruta', margemEbitda: 'Margem EBITDA', margemEbit: 'Margem EBIT', margemLiquida: 'Margem líquida', roe: 'ROE', roic: 'ROIC' };

// Janelas do gráfico, as mesmas do quadro de retornos (e da conta do servidor).
const MESES_DA_JANELA = { m1: 1, m3: 3, m6: 6, a1: 12, a2: 24, a5: 60 };

// Quantos períodos os gráficos mostram: os exercícios que a ficha traz e dois anos de trimestres.
const EXERCICIOS = 6;
const TRIMESTRES = 8;

const FORA_DO_UNIVERSO = 'papel fora do universo de ações (FII, ETF de renda fixa ou sem cadastro na B3): sem indicadores';
const TIPO_DE_PAPEL = { acao: 'Ação', unit: 'Unit', bdr: 'BDR', etf: 'ETF', fii: 'FII' };

// ===========================================================================
// Base 100
// ===========================================================================

/** Mesma conta de `menosMeses` em api/_indicadores.js: dia 31 vira o último dia do mês. */
function menosMeses(iso, meses) {
  let m = Number(iso.slice(5, 7)) - 1 - meses;
  const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  const ultimoDia = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(iso.slice(8, 10)), ultimoDia)).padStart(2, '0')}`;
}

/** Último índice com data <= alvo, ou -1. */
function indiceAte(datas, alvo) {
  let baixo = 0;
  let alto = datas.length - 1;
  let resposta = -1;
  while (baixo <= alto) {
    const meio = (baixo + alto) >> 1;
    if (datas[meio] <= alvo) { resposta = meio; baixo = meio + 1; } else alto = meio - 1;
  }
  return resposta;
}

/*
 * Séries em base 100 no mesmo calendário.
 *
 * A base é o último fechamento até o corte da janela, a mesma convenção dos
 * retornos do servidor: com todos os papéis cobrindo a janela, o fim da linha
 * bate com o "12 meses" da tabela. Quem começa a negociar depois do corte
 * empurra a base de TODOS para a estreia dele, porque base 100 só compara com
 * o mesmo ponto de partida; a tela diz quem empurrou.
 *
 * Papel que não negociou num dia repete o último fechamento (é o preço que
 * valia), mas só dentro da própria série: depois do último negócio a linha
 * para em vez de ficar reta até hoje.
 */
function emBase100(itens, periodo, modo) {
  const series = [];
  const semSerie = [];
  for (const it of itens) {
    const p = it.dado?.precoAjustado;
    const d = Array.isArray(p?.d) ? p.d : [];
    const total = modo === 'total' && Array.isArray(p?.total) && p.total.length === d.length ? p.total : null;
    const v = total || p?.c;
    if (d.length < 2 || !Array.isArray(v)) { semSerie.push(it.ticker); continue; }
    series.push({ ...it, d, v, semTotal: modo === 'total' && !total });
  }
  if (!series.length) return { series: [], semSerie };

  const fim = series.reduce((m, s) => (s.d[s.d.length - 1] > m ? s.d[s.d.length - 1] : m), '');
  const corte = periodo === 'ytd' ? `${Number(fim.slice(0, 4)) - 1}-12-31` : menosMeses(fim, MESES_DA_JANELA[periodo] || 12);

  let natural = '';
  for (const s of series) {
    const i = indiceAte(s.d, corte);
    if (i >= 0 && s.d[i] > natural) natural = s.d[i];
  }
  let base = natural;
  let empurrou = null;
  for (const s of series) {
    if (!base || s.d[0] > base) { base = s.d[0]; empurrou = s.ticker; }
  }
  if (natural && base === natural) empurrou = null;

  const calendario = new Set([base]);
  for (const s of series) {
    for (let i = Math.max(0, indiceAte(s.d, base) + 1); i < s.d.length; i++) calendario.add(s.d[i]);
  }
  const datas = [...calendario].sort();

  const saida = [];
  for (const s of series) {
    const i0 = indiceAte(s.d, base);
    const v0 = s.v[i0];
    if (!(fin(v0) && v0 > 0)) { semSerie.push(s.ticker); continue; }
    const ultimo = s.d[s.d.length - 1];
    let j = i0;
    const valores = datas.map((dt) => {
      if (dt > ultimo) return null;
      while (j + 1 < s.d.length && s.d[j + 1] <= dt) j++;
      return fin(s.v[j]) && s.v[j] > 0 ? (s.v[j] / v0) * 100 : null;
    });
    saida.push({ ticker: s.ticker, cor: s.cor, valores, ultimo, semTotal: s.semTotal, referencia: !!s.referencia });
  }
  return { datas, base, fim, empurrou, series: saida, semSerie };
}

// ===========================================================================
// Linhas: o modelo de uma linha de comparação
// ===========================================================================

/*
 * Uma linha é { id, rotulo, dica, direcao, valores, texto(), ... }. A tela e o
 * CSV saem do mesmo modelo, então o que se exporta é o que se vê.
 */

const FORMATAR = {
  '%': (v, casas = 1, sinal = false) => fmt.pct(v, casas, sinal),
  x: (v, casas = 1) => `${fmt.numero(v, casas)}x`,
  'R$': (v) => fmt.moeda(v),
  'R$ curto': (v) => fmt.moedaCurta(v),
  int: (v) => fmt.numero(v, 0),
  n: (v, casas = 2) => fmt.numero(v, casas),
  data: (v) => fmt.data(v),
};

const UNIDADE = { '%': '%', x: 'x', 'R$': 'R$', 'R$ curto': 'R$', pontos: 'pontos', nota: '0 a 100' };

// Número cru para planilha: vírgula decimal, sem milhar, percentual em pontos.
function numeroDeCsv(formato, v) {
  if (!fin(v)) return '';
  const casas = formato === 'R$ curto' || formato === 'int' || formato === 'pontos' || formato === 'nota' ? (Number.isInteger(v) ? 0 : 2) : 2;
  return (formato === '%' ? v * 100 : v).toFixed(casas).replace('.', ',');
}

/** Índices em destaque: o melhor e quem empata com ele; empate de todos não destaca ninguém. */
function destacadosDe(linha) {
  if (!linha.direcao) return new Set();
  const numeros = linha.valores.map((v) => (fin(v) ? v : null));
  const validos = numeros.filter((v) => v !== null);
  if (validos.length < 2) return new Set();
  const melhor = linha.direcao === 'menor' ? Math.min(...validos) : Math.max(...validos);
  const empatados = numeros.map((v, i) => (v === melhor ? i : -1)).filter((i) => i >= 0);
  return new Set(empatados.length === validos.length ? [] : empatados);
}

const TEXTO_DA_DIRECAO = { maior: 'maior é melhor', menor: 'menor é melhor' };

/*
 * Fábrica das linhas de uma comparação. `itens` são as colunas (um papel
 * cada), `detalhes` o corpo de /api/ativo?ticker= de cada um, quando já chegou.
 */
function fabricaDeLinhas(itens, detalhes) {
  const L = itens.map((it) => it.dado?.linha || null);
  const D = itens.map((it) => detalhes.get(it.ticker) || null);

  /** Linha do catálogo: rótulo, formato, direção, explicação e motivo do nulo saem de lá. */
  const cat = (chave, o = {}) => {
    const e = INDICADOR[chave];
    const direcao = o.direcao !== undefined ? o.direcao : (e.menorEhMelhor == null ? null : e.menorEhMelhor ? 'menor' : 'maior');
    return {
      id: chave,
      rotulo: o.rotulo || e.rotulo,
      dica: e.explicacao,
      direcao,
      dirTexto: o.dirTexto || null,
      sinal: !!e.sinal,
      formato: e.formato,
      valores: L.map((l) => (l ? valorDaLinha(l, chave) : null)),
      vazio: e.formato === 'bool' ? (v) => typeof v !== 'boolean' : e.formato === 'texto' ? (v) => v == null || v === '' : (v) => !fin(v),
      texto: (v, i) => formatarIndicador(chave, v, { max: chave === 'piotroski' ? L[i]?.scores?.piotroskiMax : null }),
      html: o.html || null,
      nota: o.nota || null,
      motivo: (i) => (L[i] ? motivoNulo(chave, { linha: L[i], motivos: D[i]?.ficha?.motivos }) : FORA_DO_UNIVERSO),
      na: (i) => !!L[i] && !aplicavel(chave, L[i]),
      csv: (v) => (e.formato === 'bool' ? (v ? 'sim' : 'não') : e.formato === 'texto' ? String(v) : numeroDeCsv(e.formato, v)),
    };
  };

  /** Linha numérica fora do catálogo (projeção das casas, preço justo, variação entre períodos). */
  const num = (id, rotulo, valores, o = {}) => {
    const formato = o.formato || 'n';
    return {
      id, rotulo,
      dica: o.dica || '',
      direcao: o.direcao || null,
      dirTexto: o.dirTexto || null,
      sinal: !!o.sinal,
      formato,
      valores,
      vazio: (v) => !fin(v),
      texto: (v) => FORMATAR[formato](v, o.casas, o.sinal),
      html: o.html || null,
      nota: o.nota || null,
      motivo: o.motivo || (() => 'sem dado'),
      na: o.na || (() => false),
      detalhe: !!o.detalhe,
      csv: (v) => (formato === 'data' ? fmt.data(v) : numeroDeCsv(formato, v)),
    };
  };

  /** Linha de texto (setor, base do cálculo): não tem melhor. */
  const txt = (id, rotulo, valores, o = {}) => ({
    id, rotulo,
    dica: o.dica || '',
    direcao: null,
    sinal: false,
    formato: 'texto',
    valores,
    vazio: (v) => v == null || v === '',
    texto: (v) => esc(v),
    html: null,
    nota: o.nota || null,
    motivo: o.motivo || ((i) => (L[i] ? 'sem dado' : FORA_DO_UNIVERSO)),
    na: () => false,
    detalhe: !!o.detalhe,
    csv: (v) => String(v),
  });

  return { L, D, cat, num, txt };
}

// ===========================================================================
// Seções
// ===========================================================================

function segmento(grupo, opcoes, atual, rotulo) {
  return `<div class="segmento" role="group" aria-label="${esc(rotulo)}">
    ${opcoes.map(([valor, texto]) => `<button type="button" data-cp-escolha="${esc(grupo)}" data-valor="${esc(valor)}" class="${valor === atual ? 'ativo' : ''}"
      aria-pressed="${valor === atual}">${esc(texto)}</button>`).join('')}
  </div>`;
}

const porFim = (a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : 0);
const lucroDe = (p) => (fin(p?.lucroControladores) ? p.lucroControladores : p?.lucroLiquido);

/** Variação entre dois períodos publicados; base negativa ou zero não tem variação com leitura. */
function variacao(atual, anterior) {
  return fin(atual) && fin(anterior) && anterior > 0 ? atual / anterior - 1 : null;
}

/** Mesmo trimestre do ano anterior: mesma data final, um ano antes. */
function mesmoTrimestreAnterior(trimestres, ultimo) {
  if (!ultimo?.fim) return null;
  const alvo = `${Number(ultimo.fim.slice(0, 4)) - 1}${ultimo.fim.slice(4, 7)}`;
  return trimestres.find((t) => t.fim?.slice(0, 7) === alvo) || null;
}

/*
 * Monta as seções: cada uma é { id, titulo, sub, blocos, notas }, e cada bloco
 * é um gráfico ({ grafico }) ou uma tabela ({ titulo?, linhas }).
 */
function montarSecoes(itens, detalhes, { dataPreco, escolhas, carregandoDetalhes }) {
  const { L, D, cat, num, txt } = fabricaDeLinhas(itens, detalhes);
  const anuais = itens.map((it) => (it.dado?.anual || []).filter((p) => p?.fim).sort(porFim));
  const trimestres = D.map((d) => (d?.ficha?.historico?.trimestral || []).filter((p) => p?.fim).sort(porFim));
  const ano = Number(String(dataPreco || fmt.hoje()).slice(0, 4));
  const financeiras = itens.filter((it, i) => L[i]?.financeira).map((it) => it.ticker);
  const algumaFinanceira = financeiras.length > 0;
  const semDetalhe = (i) => (D[i] ? 'sem dado' : 'detalhe da empresa não carregou');
  const secoes = [];

  // ------------------------------------------------------------------ Visão
  {
    const faixa = L.map((l) => {
      const { min52, max52 } = l?.risco || {};
      return fin(min52) && fin(max52) && fin(l?.preco) && max52 > min52 ? Math.max(0, Math.min(1, (l.preco - min52) / (max52 - min52))) : null;
    });
    const receita = cat('receita12m');
    if (algumaFinanceira) {
      receita.nota = (i) => (L[i]?.plano && L[i].plano !== 'industrial' ? esc(rotuloDaReceita(L[i].plano).toLowerCase()) : '');
    }
    secoes.push({
      id: 'visao', titulo: 'Visão', sub: 'o que é cada papel, quanto vale e quanto gira',
      blocos: [
        { linhas: [
          txt('setor', 'Setor', L.map((l) => nomeSetor(l?.setor) || null), { dica: 'Classificação setorial da B3.' }),
          txt('subsetor', 'Subsetor', L.map((l) => nomeSetor(l?.subsetor) || null)),
          txt('segmento', 'Segmento', L.map((l) => nomeSetor(l?.segmento) || null)),
          txt('tipo', 'Tipo de papel', L.map((l) => (l?.tipo ? TIPO_DE_PAPEL[l.tipo] || l.tipo : null))),
        ] },
        { titulo: 'Preço e tamanho', linhas: [
          cat('preco'),
          cat('d1', { rotulo: 'Variação no dia', direcao: null }),
          num('faixa52', 'Posição na faixa de 52 semanas', faixa, {
            formato: '%', casas: 0,
            dica: 'Onde o preço está entre a mínima (0%) e a máxima (100%) das últimas 52 semanas.',
            html: (v, i) => `<span class="es-cp-faixa" title="${esc(`mínima ${fmt.moeda(L[i].risco.min52)}, máxima ${fmt.moeda(L[i].risco.max52)}, preço ${fmt.moeda(L[i].preco)}`)}"><span><i style="left:${(v * 100).toFixed(1)}%"></i></span>${fmt.pct(v, 0, false)}</span>`,
            motivo: () => 'sem mínima e máxima de 52 semanas na base de preço',
          }),
          cat('valorDeMercado'),
          cat('ev'),
          cat('liquidez', { rotulo: 'Liquidez média diária' }),
          num('acoes', 'Ações emitidas', L.map((l) => (fin(l?.acoes) ? l.acoes : null)), {
            formato: 'int', dica: 'Quantidade de ações da companhia, da B3, somando as classes.',
            html: (v) => (v >= 1e9 ? `${fmt.numero(v / 1e9, 2)} bi` : `${fmt.numero(v / 1e6, 1)} mi`),
            motivo: (i) => (L[i] ? 'sem quantidade de ações na B3' : FORA_DO_UNIVERSO),
          }),
        ] },
        { titulo: 'Resultado de 12 meses e balanço', linhas: [
          receita, cat('ebitda12m'), cat('ebit12m'), cat('lucro12m'), cat('patrimonio'), cat('ativoTotal'),
          txt('base', 'Base dos indicadores', L.map((l) => (l?.baseIndicadores?.fim ? `${l.baseIndicadores.tipo || 'período'} até ${fmt.data(l.baseIndicadores.fim)}` : null)), {
            dica: 'Período das demonstrações que alimenta os indicadores de resultado desta tela.',
            motivo: (i) => (L[i] ? 'sem demonstrações na CVM' : FORA_DO_UNIVERSO),
          }),
        ] },
      ],
      notas: algumaFinanceira && financeiras.length < itens.length
        ? [`Em financeira a "receita" é outra grandeza (margem financeira ou prêmios) e não se compara com venda: ${financeiras.join(', ')}.`] : [],
    });
  }

  // ------------------------------------------------------------- Desempenho
  {
    const periodos = PERIODOS_RETORNO.map((p) => [p.chave, p.rotulo]);
    secoes.push({
      id: 'desempenho', titulo: 'Desempenho', sub: 'preço na mesma base e retorno por janela',
      blocos: [
        { grafico: 'preco', html: `<div class="es-cp-ctrl">
            <span class="es-cp-graf-tit"><b>Base 100</b><span data-cp-base-rotulo></span></span>
            <span class="es-cp-ctrl-lado">
              <span class="es-cp-refs" role="group" aria-label="Referências">
                <button type="button" class="es-chip" data-cp-ref="ibov" aria-pressed="${escolhas.ibov}">Ibovespa</button>
                <button type="button" class="es-chip" data-cp-ref="cdi" aria-pressed="${escolhas.cdi}">CDI</button>
              </span>
              ${segmento('base', [['preco', 'Preço'], ['total', 'Com proventos']], escolhas.base, 'Série')}
              ${segmento('periodo', periodos, escolhas.periodo, 'Período')}
            </span>
          </div>
          <div data-cp-grafico="preco"></div>
          <div class="ac-cmp-resumo" data-cp-chips></div>
          <div class="es-cp-recados" data-cp-nota="preco"></div>` },
        { titulo: 'Retorno do preço', linhas: ['d1', 'm1', 'm3', 'm6', 'ytd', 'a1', 'a2', 'a5'].map((k) => cat(k)) },
        { titulo: 'Retorno total, com proventos reinvestidos', linhas: ['m1', 'm3', 'm6', 'ytd', 'a1', 'a2', 'a5'].map((k) => cat(`${k}Total`, { rotulo: INDICADOR[k].rotulo })) },
      ],
      notas: ['Preço ajustado por desdobramento e grupamento. O retorno total reinveste os proventos na data-com.'],
    });
  }

  // ------------------------------------------------------------------ Risco
  {
    const pertoDeZero = 'mais perto de zero é melhor';
    secoes.push({
      id: 'risco', titulo: 'Risco', sub: 'oscilação, sensibilidade ao mercado e quedas',
      blocos: [{ linhas: [
        cat('vol1a'), cat('beta1a'),
        cat('drawdownMax5a', { dirTexto: pertoDeZero }), cat('drawdownAtual', { dirTexto: pertoDeZero }), cat('distMax52', { dirTexto: pertoDeZero }),
        cat('min52'), cat('max52'), cat('mm50'), cat('mm200'), cat('acimaMm200'),
      ] }],
      notas: [],
    });
  }

  // -------------------------------------------------------------- Valuation
  {
    const projecao = (anoDaProjecao) => {
      const projs = D.map((d, i) => (d ? plProjetadoDoAno(d, L[i]?.preco, anoDaProjecao) : null));
      return num(`pl${anoDaProjecao}`, `P/L ${anoDaProjecao}E`, projs.map((p) => (p ? p.pl : null)), {
        formato: 'x', direcao: 'menor', detalhe: true,
        dica: `Preço de hoje sobre a mediana do lucro por ação que as casas projetam para ${anoDaProjecao}. Só a última projeção de cada casa, em real.`,
        nota: (i) => (projs[i] ? `<span title="${esc(textoDaProjecao(projs[i], L[i].preco))}">${projs[i].casas === 1 ? '1 casa' : `${projs[i].casas} casas`}</span>` : ''),
        motivo: (i) => (D[i] ? `sem projeção de lucro por ação para ${anoDaProjecao} no acervo de research` : semDetalhe(i)),
      });
    };
    const daHistoria = (chave, rotulo) => num(`${chave}Historico`, rotulo, D.map((d) => {
      const v = d?.ficha?.multiplosNoTempo?.estatisticas?.[chave]?.media;
      return fin(v) ? v : null;
    }), {
      formato: 'x', casas: chave === 'pvp' ? 2 : 1, detalhe: true,
      dica: `Média harmônica do ${INDICADOR[chave].rotulo} mensal do próprio papel na base (até 5 anos).`,
      motivo: (i) => (L[i] && !aplicavel(chave, L[i]) ? INDICADOR[chave].motivoFinanceira : D[i] ? 'sem série histórica do múltiplo' : semDetalhe(i)),
      na: (i) => !!L[i] && !aplicavel(chave, L[i]),
    });
    const doGrupo = (chave, rotulo) => num(`${chave}Grupo`, rotulo, D.map((d) => {
      const v = d?.setor?.medianas?.[chave];
      return fin(v) ? v : null;
    }), {
      formato: 'x', casas: chave === 'pvp' ? 2 : 1, detalhe: true,
      dica: `Mediana do ${INDICADOR[chave].rotulo} no grupo setorial de cada papel (segmento, subsetor ou setor da B3, o primeiro com três empresas).`,
      nota: (i) => (D[i]?.setor?.nome ? `<span title="${esc(`${nomeSetor(D[i].setor.nome)}, ${D[i].setor.empresas} empresas`)}">${esc(nomeSetor(D[i].setor.nome))}</span>` : ''),
      motivo: (i) => (L[i] && !aplicavel(chave, L[i]) ? INDICADOR[chave].motivoFinanceira : D[i] ? 'grupo setorial sem mediana (menos de três empresas com o múltiplo)' : semDetalhe(i)),
      na: (i) => !!L[i] && !aplicavel(chave, L[i]),
    });
    const METODOS = [
      ['graham', 'Graham', '√(22,5 × LPA × VPA): preço que paga no máximo 15 vezes o lucro e 1,5 vez o patrimônio.'],
      ['bazin', 'Bazin', 'Provento médio por ação dos últimos anos dividido pela taxa mínima de 6% ao ano.'],
      ['gordon', 'Gordon', 'Proventos do próximo ano sobre (retorno exigido menos crescimento).'],
      ['historico', 'P/L histórico', 'LPA vezes o P/L médio do próprio papel.'],
      ['setorial', 'Múltiplos do setor', 'Média de LPA vezes o P/L mediano e VPA vezes o P/VP mediano do grupo setorial.'],
    ];
    const justo = METODOS.map(([id, rotulo, dica]) => {
      const precos = D.map((d) => {
        const v = d?.ficha?.valuation?.[id]?.preco;
        return fin(v) && v > 0 ? v : null;
      });
      return num(`justo-${id}`, rotulo, precos, {
        formato: 'R$', detalhe: true,
        dica: `Preço justo por ${rotulo}. ${dica} Embaixo, a distância até o preço de hoje. É conta de premissa fixa, não recomendação.`,
        nota: (i) => {
          const pot = fin(precos[i]) && fin(L[i]?.preco) && L[i].preco > 0 ? precos[i] / L[i].preco - 1 : null;
          return fin(pot) ? `<span class="${fmt.classeSinal(pot)}">${fmt.pct(pot, 0)}</span>` : '';
        },
        motivo: (i) => D[i]?.ficha?.valuation?.motivos?.[id] || (D[i] ? 'o método não fecha para este papel' : semDetalhe(i)),
      });
    });
    secoes.push({
      id: 'valuation', titulo: 'Valuation', sub: 'múltiplos de 12 meses, projetados pelas casas e contra a história',
      blocos: [
        { titulo: 'Lucro e patrimônio', linhas: [cat('pl'), projecao(ano), projecao(ano + 1), cat('pvp'), cat('peg'), cat('ey'), cat('dy', { rotulo: 'Dividend yield' })] },
        { titulo: 'Valor da firma e receita', linhas: [cat('evEbitda'), cat('evEbit'), cat('pEbitda'), cat('pEbit'), cat('psr'), cat('pAtivo'), cat('pCapGiro'), cat('pAtivoCircLiq')] },
        { titulo: 'Por ação', linhas: [cat('lpa'), cat('vpa')] },
        { titulo: 'Contra a própria história e o setor', linhas: [
          daHistoria('pl', 'P/L médio histórico'), doGrupo('pl', 'P/L mediano do grupo'),
          daHistoria('pvp', 'P/VP médio histórico'), doGrupo('pvp', 'P/VP mediano do grupo'),
          daHistoria('evEbitda', 'EV/EBITDA médio histórico'), doGrupo('evEbitda', 'EV/EBITDA mediano do grupo'),
        ] },
        { titulo: 'Preço justo por método', linhas: justo },
      ],
      notas: [
        'Múltiplos sobre os últimos doze meses publicados. P/L e ROE pelo lucro dos controladores quando a demonstração separa.',
        ...(algumaFinanceira ? [`Banco e seguradora não têm EV, EBIT nem EBITDA${financeiras.length < itens.length ? ` (${financeiras.join(', ')})` : ''}: as linhas saem como n/a.`] : []),
      ],
    });
  }

  // ------------------------------------------------ Rentabilidade e margens
  secoes.push({
    id: 'rentabilidade', titulo: 'Rentabilidade e margens', sub: 'quanto rende o capital e quanto sobra da receita',
    blocos: [
      { titulo: 'Retorno sobre o capital', linhas: [cat('roe'), cat('roa'), cat('roic'), cat('giroAtivos')] },
      { titulo: 'Margens', linhas: [cat('margemBruta'), cat('margemEbitda'), cat('margemEbit'), cat('margemLiquida')] },
      { grafico: 'tempo', html: `<div class="es-cp-ctrl">
          <span class="es-cp-graf-tit"><b>No tempo</b><span>por exercício</span></span>
          ${segmento('tempo', SERIES_NO_TEMPO.map((k) => [k, ROTULO_NO_TEMPO[k].replace(/^Margem\s+/, '').replace(/^./, (c) => c.toUpperCase())]), escolhas.tempo, 'Indicador')}
        </div>
        <div data-cp-grafico="tempo"></div>
        <div class="es-cp-recados" data-cp-nota="tempo"></div>` },
    ],
    notas: [],
  });

  // ---------------------------------------------------------- Endividamento
  secoes.push({
    id: 'endividamento', titulo: 'Endividamento', sub: 'quanto deve e com que folga',
    blocos: [{ linhas: [
      cat('dividaLiquida'), cat('divLiqEbitda'), cat('divLiqEbit'), cat('divLiqPl'), cat('plAtivos'), cat('passivosAtivos'), cat('liquidezCorrente'),
    ] }],
    notas: algumaFinanceira ? [`Dívida líquida não se aplica a financeira: as aplicações são a carteira, não caixa sobrando${financeiras.length < itens.length ? ` (${financeiras.join(', ')})` : ''}.`] : [],
  });

  // ------------------------------------------------------------ Crescimento
  {
    const ultimo = anuais.map((a) => a.at(-1) || null);
    const anterior = anuais.map((a) => a.at(-2) || null);
    const par = (i) => (ultimo[i] && anterior[i] ? `${rotuloPeriodo(ultimo[i].fim)} contra ${rotuloPeriodo(anterior[i].fim)}` : '');
    const semPar = (campo) => (i) => (!ultimo[i] || !anterior[i] ? 'menos de dois exercícios publicados na CVM' : `${campo} do exercício anterior negativo ou zero: a variação não tem leitura`);
    secoes.push({
      id: 'crescimento', titulo: 'Crescimento', sub: 'receita e lucro por exercício',
      blocos: [
        { linhas: [
          cat('cagrReceita5'), cat('cagrLucro5'),
          num('receitaAno', 'Receita, último exercício', ultimo.map((u, i) => variacao(u?.receita, anterior[i]?.receita)), {
            formato: '%', sinal: true, direcao: 'maior', nota: par, motivo: semPar('receita'),
            dica: 'Receita do último exercício publicado sobre a do anterior, menos 1. Os dois exercícios vão escritos embaixo.',
          }),
          num('lucroAno', 'Lucro, último exercício', ultimo.map((u, i) => variacao(lucroDe(u), lucroDe(anterior[i]))), {
            formato: '%', sinal: true, direcao: 'maior', nota: par, motivo: semPar('lucro'),
            dica: 'Lucro dos controladores (quando a DRE separa) do último exercício sobre o do anterior, menos 1.',
          }),
        ] },
        { grafico: 'anual', html: `<div class="es-cp-duo">
            <div><div class="es-cp-graf-tit"><b>Receita por exercício</b><span>demonstração anual da CVM</span></div>
              <div data-cp-grafico="receita"></div><div class="es-cp-recados" data-cp-nota="receita"></div></div>
            <div><div class="es-cp-graf-tit"><b>Lucro por exercício</b><span>dos controladores, quando a DRE separa</span></div>
              <div data-cp-grafico="lucro"></div><div class="es-cp-recados" data-cp-nota="lucro"></div></div>
          </div>` },
      ],
      notas: [],
    });
  }

  // ------------------------------------------------------------- Dividendos
  {
    const anosDeDy = [...new Set(D.flatMap((d) => (d?.ficha?.dyPorAno || []).filter((x) => !x.parcial && fin(x.dy)).map((x) => x.ano)))].sort().slice(-5);
    const dyDoAno = anosDeDy.map((a) => num(`dy${a}`, `DY em ${a}`, D.map((d) => {
      const x = (d?.ficha?.dyPorAno || []).find((y) => y.ano === a && !y.parcial);
      return fin(x?.dy) ? x.dy : null;
    }), {
      formato: '%', casas: 2, direcao: 'maior', detalhe: true,
      dica: `Proventos com data-com em ${a} sobre o preço do fim do ano, sem restituição de capital.`,
      motivo: semDetalhe,
    }));
    secoes.push({
      id: 'dividendos', titulo: 'Dividendos', sub: 'quanto paga e quanto do lucro distribui',
      blocos: [
        { linhas: [
          cat('dy', { rotulo: 'Dividend yield 12m' }), cat('dyComRestituicao'), cat('proventos12m', { rotulo: 'Proventos 12m por ação' }),
          cat('payout'),
          txt('payoutBase', 'Base do payout', L.map((l) => (l?.payout?.base ? `${l.payout.base}${l.payout.exercicio ? ` de ${l.payout.exercicio}` : ''}${l.payout.aproximado ? ', aproximado' : ''}` : null)), {
            dica: 'De onde sai o payout: a distribuição da DVA do exercício ou os proventos pagos sobre o lucro.',
            motivo: (i) => (L[i] ? 'sem payout calculado' : FORA_DO_UNIVERSO),
          }),
        ] },
        ...(dyDoAno.length ? [{ titulo: 'Dividend yield por ano', linhas: dyDoAno }] : []),
        ...(dyDoAno.length || carregandoDetalhes ? [{ grafico: 'dy', html: `<div class="es-cp-graf-tit"><b>Dividend yield por ano</b><span>proventos do ano sobre o preço do fim do ano</span></div>
          <div data-cp-grafico="dy"></div><div class="es-cp-recados" data-cp-nota="dy"></div>` }] : []),
      ],
      notas: ['DY sem restituição de capital; a linha "com restituição" soma a devolução. Provento ajustado por desdobramento posterior.'],
    });
  }

  // ---------------------------------------------------------------- Consenso
  {
    const semCobertura = (i) => (L[i]?.research ? 'sem preço-alvo em real no acervo' : 'sem cobertura de research no acervo');
    const doConsenso = (campo) => D.map((d) => (fin(d?.ativo?.consenso?.[campo]) ? d.ativo.consenso[campo] : null));
    const daPesquisa = (campo) => L.map((l) => (fin(l?.research?.[campo]) ? l.research[campo] : null));
    const recomendacoes = L.map((l) => (l?.research ? (l.research.compra || 0) + (l.research.neutro || 0) + (l.research.venda || 0) : null));
    secoes.push({
      id: 'consenso', titulo: 'Consenso das casas', sub: 'a última palavra de cada casa nos últimos 12 meses',
      blocos: [
        { titulo: 'Preço-alvo', linhas: [
          cat('alvoMediano'),
          num('alvoMinimo', 'Menor preço-alvo', doConsenso('alvoMinimo'), { formato: 'R$', detalhe: true, dica: 'O menor preço-alvo em real entre as casas do consenso.', motivo: (i) => (D[i] ? semCobertura(i) : semDetalhe(i)) }),
          num('alvoMaximo', 'Maior preço-alvo', doConsenso('alvoMaximo'), { formato: 'R$', detalhe: true, dica: 'O maior preço-alvo em real entre as casas do consenso.', motivo: (i) => (D[i] ? semCobertura(i) : semDetalhe(i)) }),
          cat('upside', { rotulo: 'Potencial até o alvo mediano' }),
        ] },
        { titulo: 'Cobertura e recomendação', linhas: [
          cat('casas', { rotulo: 'Casas que cobrem' }),
          num('comPrecoAlvo', 'Casas com preço-alvo', daPesquisa('comPrecoAlvo'), { formato: 'int', dica: 'Casas com preço-alvo em real dentro de um ano: as que entram na mediana.', motivo: semCobertura }),
          num('recomendacoes', 'Recomendações', recomendacoes.map((v) => (v ? v : null)), {
            formato: 'int', dica: 'Recomendação mais recente de cada casa: compra, neutro e venda.',
            html: (v, i) => {
              const { compra = 0, neutro = 0, venda = 0 } = L[i].research;
              const pedaco = (n, classe) => (n ? `<i class="${classe}" style="flex:${n}"></i>` : '');
              return `<span class="es-cp-rec" title="${esc(`${compra} compra, ${neutro} neutro, ${venda} venda`)}"><span>${pedaco(compra, 'c')}${pedaco(neutro, 'n')}${pedaco(venda, 'v')}</span></span>`;
            },
            motivo: (i) => (L[i]?.research ? 'nenhuma casa com recomendação no acervo' : 'sem cobertura de research no acervo'),
          }),
          num('compra', 'Compra', daPesquisa('compra'), { formato: 'int', dica: 'Casas com recomendação de compra.', motivo: semCobertura }),
          num('neutro', 'Neutro', daPesquisa('neutro'), { formato: 'int', dica: 'Casas com recomendação neutra.', motivo: semCobertura }),
          num('venda', 'Venda', daPesquisa('venda'), { formato: 'int', dica: 'Casas com recomendação de venda.', motivo: semCobertura }),
          txt('ultimo', 'Último relatório', L.map((l) => (l?.research?.ultimo ? fmt.data(l.research.ultimo) : null)), { dica: 'Data do relatório mais recente da empresa no acervo.', motivo: semCobertura }),
          num('documentos', 'Relatórios no acervo', daPesquisa('documentos'), { formato: 'int', dica: 'Quantos relatórios da empresa o acervo tem.', motivo: semCobertura }),
        ] },
      ],
      notas: ['Só alvo em real entra na mediana; casa que não fala há mais de um ano sai do consenso. O potencial é medido contra o último fechamento.'],
    });
  }

  // ------------------------------------------------------- Fatores e scores
  {
    const barra = (v) => `<span class="es-cp-fator">${fmt.numero(v, 0)}<span><i style="width:${Math.max(0, Math.min(100, v)).toFixed(1)}%"></i></span></span>`;
    secoes.push({
      id: 'fatores', titulo: 'Fatores e scores', sub: 'percentil no mercado, 100 é o melhor',
      blocos: [
        { grafico: 'radar', html: '<div data-cp-grafico="radar"></div><div class="es-cp-recados" data-cp-nota="radar"></div>' },
        { titulo: 'Fatores, de 0 a 100', linhas: FATORES.map((f) => cat(f.indicador, { html: barra })) },
        { titulo: 'Scores', linhas: [cat('piotroski'), cat('altman'), cat('altmanZona'), cat('ey'), cat('roicG'), cat('magicRank')] },
      ],
      notas: algumaFinanceira ? ['Em financeira os fatores usam só o que existe (sem EV, ROIC, dívida líquida e Piotroski), e os scores não se aplicam.'] : [],
    });
  }

  // -------------------------------------------------- Resultados trimestrais
  {
    const ultimo = trimestres.map((t) => t.at(-1) || null);
    const anterior = trimestres.map((t, i) => mesmoTrimestreAnterior(t, ultimo[i]));
    const semTrimestre = (i) => (D[i] ? 'sem demonstrações trimestrais na CVM' : semDetalhe(i));
    const par = (i) => (ultimo[i] && anterior[i] ? `contra ${rotuloPeriodo(anterior[i].fim, 'trimestral')}` : '');
    const semPar = (campo) => (i) => (!ultimo[i] ? semTrimestre(i) : !anterior[i] ? 'sem o mesmo trimestre do ano anterior na base' : `${campo} do trimestre anterior negativo ou zero: a variação não tem leitura`);
    const doTrimestre = (id, rotulo, ler, o = {}) => num(id, rotulo, ultimo.map((u) => {
      const v = u ? ler(u) : null;
      return fin(v) ? v : null;
    }), { formato: 'R$ curto', detalhe: true, motivo: semTrimestre, ...o });
    const temAlgum = trimestres.some((t) => t.length) || carregandoDetalhes;
    if (temAlgum) {
      secoes.push({
        id: 'resultados', titulo: 'Resultados trimestrais', sub: 'os últimos trimestres publicados na CVM',
        blocos: [
          { grafico: 'trimestral', html: `<div class="es-cp-duo">
              <div><div class="es-cp-graf-tit"><b>Receita por trimestre</b><span>trimestre isolado</span></div>
                <div data-cp-grafico="receitaTri"></div><div class="es-cp-recados" data-cp-nota="receitaTri"></div></div>
              <div><div class="es-cp-graf-tit"><b>Lucro por trimestre</b><span>dos controladores, quando a DRE separa</span></div>
                <div data-cp-grafico="lucroTri"></div><div class="es-cp-recados" data-cp-nota="lucroTri"></div></div>
            </div>` },
          { titulo: 'Último trimestre publicado', linhas: [
            txt('trimestre', 'Trimestre', ultimo.map((u) => (u ? `${rotuloPeriodo(u.fim, 'trimestral')}, até ${fmt.data(u.fim)}` : null)), { detalhe: true, motivo: semTrimestre }),
            doTrimestre('receitaTri', 'Receita', (u) => u.receita, { dica: 'Receita do trimestre isolado (em financeira, margem financeira ou prêmios).' }),
            num('receitaTriVar', 'Receita, contra um ano antes', ultimo.map((u, i) => variacao(u?.receita, anterior[i]?.receita)), {
              formato: '%', sinal: true, direcao: 'maior', detalhe: true, nota: par, motivo: semPar('receita'),
              dica: 'Receita do último trimestre sobre a do mesmo trimestre do ano anterior, menos 1.',
            }),
            doTrimestre('ebitdaTri', 'EBITDA', (u) => u.ebitda, {
              dica: 'EBIT mais depreciação e amortização do trimestre.',
              na: (i) => !!L[i]?.financeira, motivo: (i) => (L[i]?.financeira ? INDICADOR.evEbitda.motivoFinanceira : semTrimestre(i)),
            }),
            doTrimestre('lucroTri', 'Lucro', lucroDe, { dica: 'Lucro do trimestre, dos controladores quando a DRE separa.' }),
            num('lucroTriVar', 'Lucro, contra um ano antes', ultimo.map((u, i) => variacao(lucroDe(u), lucroDe(anterior[i]))), {
              formato: '%', sinal: true, direcao: 'maior', detalhe: true, nota: par, motivo: semPar('lucro'),
              dica: 'Lucro do último trimestre sobre o do mesmo trimestre do ano anterior, menos 1.',
            }),
            num('margemTri', 'Margem líquida do trimestre', ultimo.map((u) => (fin(u?.margemLiquida) ? u.margemLiquida : null)), {
              formato: '%', direcao: 'maior', detalhe: true, motivo: semTrimestre, dica: 'Lucro líquido sobre a receita do trimestre.',
            }),
          ] },
        ],
        notas: ['O 4º trimestre é derivado do exercício menos os três ITR. Os papéis podem estar em trimestres diferentes: a linha "Trimestre" diz qual é o de cada um.'],
      });
    }
  }

  return secoes;
}

// ===========================================================================
// HTML das linhas e das seções
// ===========================================================================

function rotuloDaLinhaHtml(linha) {
  const dir = linha.direcao
    ? `<i class="es-cp-dir" title="${esc(linha.dirTexto || TEXTO_DA_DIRECAO[linha.direcao])}" aria-label="${esc(linha.dirTexto || TEXTO_DA_DIRECAO[linha.direcao])}">${linha.direcao === 'menor' ? '↓' : '↑'}</i>`
    : '';
  return `<span role="rowheader" class="es-cp-rot"><span${linha.dica ? ` title="${esc(linha.dica)}"` : ''}>${esc(linha.rotulo)}</span>${dir}</span>`;
}

function celulaHtml(linha, i, it, destacado, carregandoDetalhes) {
  const v = linha.valores[i];
  const espera = '<span role="cell" class="es-cp-c"><span class="es-cp-esp" title="carregando">…</span></span>';
  if (it.pendente) return espera;
  if (linha.vazio(v)) {
    if (linha.detalhe && carregandoDetalhes) return espera;
    if (linha.na(i)) return `<span role="cell" class="es-cp-c"><span class="es-cp-na" title="${esc(linha.motivo(i))}">n/a</span></span>`;
    return `<span role="cell" class="es-cp-c">${traco(linha.motivo(i))}</span>`;
  }
  const miolo = linha.html ? linha.html(v, i) : linha.texto(v, i);
  const cor = linha.sinal && fin(v) && !destacado ? fmt.classeSinal(v) : '';
  const nota = linha.nota ? linha.nota(i) : '';
  const titulo = destacado ? ` title="${esc(`melhor entre os comparados: ${linha.dirTexto || TEXTO_DA_DIRECAO[linha.direcao]}`)}"` : '';
  return `<span role="cell" class="es-cp-c${cor ? ` ${cor}` : ''}${nota ? ' es-cp-c-nota' : ''}"${titulo}>${destacado ? `<b class="es-cp-m">${miolo}</b>` : miolo}${nota ? `<small>${nota}</small>` : ''}</span>`;
}

/** Linha pronta, ou '' quando nenhum papel tem o número (o pé da seção lista). */
function linhaHtml(linha, itens, carregandoDetalhes, vazias) {
  const temValor = linha.valores.some((v, i) => !itens[i].pendente && !linha.vazio(v));
  const esperando = (linha.detalhe && carregandoDetalhes) || itens.some((it) => it.pendente);
  if (!temValor && !esperando) { vazias?.push(linha.rotulo); return ''; }
  const destacados = destacadosDe(linha);
  return `<div class="es-cp-l" role="row">${rotuloDaLinhaHtml(linha)}${itens.map((it, i) => celulaHtml(linha, i, it, destacados.has(i), carregandoDetalhes)).join('')}</div>`;
}

function secaoHtml(secao, itens, { carregandoDetalhes, fechadas }) {
  const vazias = [];
  let quantas = 0;
  const blocos = secao.blocos.map((b) => {
    if (b.grafico) return `<div class="es-cp-graf">${b.html}</div>`;
    const prontas = b.linhas.map((l) => linhaHtml(l, itens, carregandoDetalhes, vazias)).filter(Boolean);
    const linhas = prontas.join('');
    quantas += prontas.length;
    if (!linhas) return '';
    return `<div class="es-cp-rola"><div class="es-cp-tab" role="table" aria-label="${esc(b.titulo || secao.titulo)}">
      ${b.titulo ? `<div class="es-cp-sub" role="row"><span role="columnheader">${esc(b.titulo)}</span></div>` : ''}${linhas}
    </div></div>`;
  }).join('');
  const notas = [...(secao.notas || [])];
  if (vazias.length) notas.push(`Sem número para nenhum dos papéis, e por isso fora da tabela: ${vazias.join(', ').replace(/\.$/, '')}.`);
  return `<details class="es-cp-sec" data-cp-sec="${esc(secao.id)}"${fechadas.has(secao.id) ? '' : ' open'}>
    <summary><h2>${esc(secao.titulo)}</h2><span>${esc(secao.sub || '')}</span>${quantas ? `<em>${quantas} ${quantas === 1 ? 'linha' : 'linhas'}</em>` : ''}</summary>
    <div class="es-cp-corpo">${blocos || '<p class="es-cp-sem">Nenhum dos papéis tem dado para esta seção.</p>'}</div>
    ${notas.length ? `<div class="es-cp-notas">${notas.map((n) => recado(n)).join('')}</div>` : ''}
  </details>`;
}

function resumoHtml(itens, detalhes) {
  const { cat } = fabricaDeLinhas(itens, detalhes);
  const linhas = LINHAS_DO_RESUMO.map(([chave, rotulo]) => linhaHtml(cat(chave, rotulo ? { rotulo } : {}), itens, false, null)).join('');
  return `<section class="es-cp-sec es-cp-resumo" data-cp-sec="resumo" aria-labelledby="es-cp-resumo-tit">
    <div class="es-cp-resumo-cab"><h2 id="es-cp-resumo-tit">Resumo</h2><span>${itens.length > 1 ? 'em destaque, o melhor de cada linha' : 'adicione outro papel para comparar'}</span></div>
    <div class="es-cp-rola"><div class="es-cp-tab" role="table" aria-label="Resumo da comparação">${linhas}</div></div>
    <div class="es-cp-legenda">
      <span><b class="es-cp-m">Em destaque</b> o melhor da linha</span>
      <span><i class="es-cp-dir">↑</i> maior é melhor</span>
      <span><i class="es-cp-dir">↓</i> menor é melhor</span>
      <span>sem seta: não tem melhor (tamanho, preço, cobertura)</span>
      <span><span class="es-cp-na">n/a</span> não se aplica ao tipo de empresa</span>
      <span><span class="ac-traco">–</span> sem dado, com o motivo na dica</span>
    </div>
  </section>`;
}

/** Tudo o que a tela mostra em tabela, no mesmo recorte e na mesma ordem, para planilha. */
function csvDaComparacao(secoes, itens, nomes, dataPreco) {
  const cel = (t) => { const s = String(t ?? ''); return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const saida = [
    ['Seção', 'Grupo', 'Indicador', 'Unidade', 'Melhor', ...itens.map((it) => it.ticker)],
    ['Papel', '', 'Empresa', '', '', ...itens.map((it) => nomes(it.ticker))],
  ];
  for (const s of secoes) {
    for (const b of s.blocos) {
      if (!b.linhas) continue;
      for (const l of b.linhas) {
        if (!l.valores.some((v) => !l.vazio(v))) continue;
        saida.push([s.titulo, b.titulo || '', l.rotulo, UNIDADE[l.formato] || '', l.direcao ? (l.dirTexto || TEXTO_DA_DIRECAO[l.direcao]) : '',
          ...l.valores.map((v, i) => (l.vazio(v) ? (l.na(i) ? 'n/a' : '') : l.csv(v, i)))]);
      }
    }
  }
  saida.push([]);
  saida.push([`Prisma, comparação de ações.${dataPreco ? ` Preços de ${fmt.data(dataPreco)}.` : ''} Percentuais em pontos, valores em reais.`]);
  return `﻿${saida.map((l) => l.map(cel).join(';')).join('\r\n')}`;
}

/** Períodos presentes em algum dos papéis, os mais recentes. */
function periodosDe(listas, modo, quantos) {
  const fins = new Map();
  for (const lista of listas) for (const p of lista) if (p?.fim) fins.set(rotuloPeriodo(p.fim, modo), p.fim.slice(0, 7));
  return [...fins.entries()].filter(([r]) => r !== '–').sort((a, b) => (a[1] < b[1] ? -1 : 1)).slice(-quantos).map(([r]) => r);
}

function valoresPorPeriodo(lista, rotulos, modo, ler) {
  const porRotulo = new Map(lista.map((p) => [rotuloPeriodo(p.fim, modo), p]));
  return rotulos.map((r) => {
    const p = porRotulo.get(r);
    const v = p ? ler(p) : null;
    return fin(v) ? v : null;
  });
}

const listaDeNomes = (tickers) => tickers.join(', ');

// ===========================================================================
// Tela
// ===========================================================================

export default {
  precisaCarteira: false,

  // A casca esconde o cabeçalho nesta rota: o título é o da própria tela.
  titulo: () => '<h1>Comparar</h1>',

  async montar(raiz, _ctx, estadoDaRota) {
    let vivo = true;
    let lista = lerListaDeComparacao(estadoDaRota?.alvo);
    const dados = new Map();
    const detalhes = new Map();
    const detalhesPedidos = new Set();
    const indiceDeCor = new Map();
    const pendentes = new Set();
    const avisos = [];
    const fechadas = new Set();
    let erroDeCarga = null;
    let dataPreco = null;
    let listaDaBusca = null;
    let setores = null;
    let secoesAtuais = [];

    const escolhas = {
      periodo: lerPreferencia('comparar.periodo', 'a1'),
      base: lerPreferencia('comparar.base', 'preco'),
      tempo: lerPreferencia('comparar.tempo', 'margemLiquida'),
      ibov: lerPreferencia('comparar.ibov', true) === true,
      cdi: lerPreferencia('comparar.cdi', false) === true,
    };
    if (!PERIODOS_RETORNO.some((p) => p.chave === escolhas.periodo)) escolhas.periodo = 'a1';
    if (!['preco', 'total'].includes(escolhas.base)) escolhas.base = 'preco';
    if (!SERIES_NO_TEMPO.includes(escolhas.tempo)) escolhas.tempo = 'margemLiquida';

    /*
     * A cor fica presa ao papel enquanto ele está na lista: tirar o segundo
     * não pode fazer o terceiro trocar de cor em todos os gráficos, senão a
     * leitura cruzada (a linha azul é a barra azul) se perde a cada clique.
     */
    const atribuirCor = (t) => {
      if (indiceDeCor.has(t)) return;
      const usados = new Set(indiceDeCor.values());
      let i = 0;
      while (usados.has(i) && i < paleta().length - 1) i++;
      indiceDeCor.set(t, i);
    };
    const corDe = (t) => paleta()[indiceDeCor.get(t) ?? 0];
    lista.forEach(atribuirCor);

    const gravarUrl = () => {
      const novo = linkComparar(lista);
      if (location.hash !== novo) history.replaceState(history.state, '', novo);
    };

    const nomeDe = (t) => {
      const linha = dados.get(t)?.linha;
      // Nome de leitura do módulo único (app/js/nomes.js), o mesmo da busca, do Guia e do Resumo.
      return nomeBonito(linha?.nome || itemDaBusca(listaDaBusca, t)?.n || '', linha?.prefixo || dados.get(t)?.prefixo || t);
    };

    // --------------------------------------------------------------- dados

    const remover = (t) => {
      lista = lista.filter((x) => x !== t);
      indiceDeCor.delete(t);
    };

    const carregar = async (tickers, { forcar = false } = {}) => {
      const pedir = tickers.filter((t) => !dados.has(t));
      if (!pedir.length) return;
      pedir.forEach((t) => pendentes.add(t));
      try {
        const r = await pegarAtivo({ comparar: pedir }, { forcar });
        dataPreco = r?.dataPreco || dataPreco;
        erroDeCarga = null;
        for (const it of r?.itens || []) {
          const pedido = it.pedido;
          pendentes.delete(pedido);
          if (!lista.includes(pedido)) continue;
          if (!it.encontrado) {
            avisos.push(`${pedido} não está na base de preços nem no universo de ações.`);
            remover(pedido);
            continue;
          }
          // O servidor resolve o papel ("PETR" vira PETR4): a lista e a cor passam para o nome resolvido.
          const t = it.ticker || pedido;
          if (t !== pedido) {
            if (lista.includes(t)) lista = lista.filter((x) => x !== pedido);
            else {
              lista = lista.map((x) => (x === pedido ? t : x));
              indiceDeCor.set(t, indiceDeCor.get(pedido));
            }
            indiceDeCor.delete(pedido);
          }
          dados.set(t, it);
        }
      } catch (erro) {
        erroDeCarga = erro.message || 'erro desconhecido';
        avisos.push(`${pedir.join(', ')} não carregou: ${erroDeCarga}.`);
      } finally {
        pedir.forEach((t) => pendentes.delete(t));
      }
      if (vivo) gravarUrl();
    };

    /*
     * O detalhe de cada papel (projeções, consenso, trimestres, preço justo,
     * Ibovespa e CDI) é o corpo da página da empresa. Falha aqui não derruba
     * a comparação: as linhas que dependem dele ficam sem o papel, com o motivo.
     */
    const carregarDetalhes = async () => {
      const pedir = lista.filter((t) => dados.has(t) && !detalhes.has(t) && !detalhesPedidos.has(t));
      if (!pedir.length) return false;
      pedir.forEach((t) => detalhesPedidos.add(t));
      await Promise.all(pedir.map(async (t) => {
        try {
          const d = await pegarAtivo({ ticker: t });
          if (d) detalhes.set(t, d);
        } catch { /* a linha diz que o detalhe não carregou */ }
        detalhesPedidos.delete(t);
      }));
      return true;
    };
    const carregandoDetalhes = () => lista.some((t) => detalhesPedidos.has(t));

    const itensDaLista = () => lista.map((t) => ({
      ticker: t, cor: corDe(t), dado: dados.get(t) || null, pendente: pendentes.has(t),
    }));
    const itensProntos = () => itensDaLista().filter((it) => it.dado);

    // ---------------------------------------------------------- esqueleto

    // Com menos de dois papéis não há o que comparar: a escolha de papéis já abre.
    let trocando = lista.length < 2;
    raiz.innerHTML = `<div class="es es-cp" data-cp-raiz>
      <header class="es-cp-topo">
        <div class="es-cp-tit"><h1>Comparar lado a lado</h1><div data-cp-contagem></div></div>
        <button type="button" class="es-bt" data-cp-copiar title="Copia o endereço desta comparação">Copiar link</button>
        <button type="button" class="es-bt" data-cp-csv title="Baixa todas as tabelas desta tela em CSV">Exportar CSV</button>
        <button type="button" class="es-bt" data-cp-todas>Recolher tudo</button>
        <a class="es-bt" href="#/acoes">Fechar</a>
      </header>
      <div class="es-cp-sentinela" data-cp-sentinela aria-hidden="true"></div>
      <div class="es-cp-fixo" data-cp-fixo><div class="es-cp-fixo-cartao">
        <div class="es-cp-rola"><div class="es-cp-tab es-cp-papeis" role="table" aria-label="Papéis comparados" data-cp-papeis></div></div>
        <div class="es-cp-troca" id="es-cp-troca" data-cp-troca${trocando ? '' : ' hidden'}>
          <div class="es-cp-troca-linha">
            <div class="ac-cmp-campo" data-cp-campo></div>
            <button type="button" class="es-cp-limpar esconde" data-cp-limpar>Tirar todos</button>
          </div>
          <div class="ac-cmp-sugestoes" data-cp-sugestoes></div>
        </div>
        <nav class="es-cp-indice" data-cp-indice aria-label="Seções da comparação"></nav>
      </div></div>
      <div class="es-cp-avisos" data-cp-avisos></div>
      <div class="es-cp-conteudo" data-cp-conteudo></div>
    </div>`;
    const el = (seletor) => raiz.querySelector(seletor);
    const raizEs = el('[data-cp-raiz]');
    const fixo = el('[data-cp-fixo]');
    const rolador = raiz.closest('.tela') || document.scrollingElement;

    const busca = campoDeBusca({
      placeholder: 'Adicionar papel: ticker ou nome',
      autofoco: !lista.length,
      excluir: lista,
      onEscolher: (item) => adicionar(item.t),
    });
    el('[data-cp-campo]').appendChild(busca.el);

    // ----------------------------------------------------------- topo

    const papelDoTopoHtml = (it) => {
      const t = it.ticker;
      const linha = it.dado?.linha;
      const falhou = !it.pendente && !it.dado;
      const d1 = linha?.retornos?.d1;
      const setor = nomeSetor(linha?.segmento || linha?.setor || '');
      const estado = it.pendente ? '<span class="es-cp-papel-nome">carregando…</span>'
        : falhou ? '<span class="es-cp-papel-nome" title="tire e adicione de novo">não carregou</span>'
          : `<span class="es-cp-papel-nome" title="${esc(linha?.razao || '')}">${esc(nomeDe(t)) || '&nbsp;'}</span>
            <span class="es-cp-papel-setor es-cp-so-cheio" title="${esc([linha?.setor, linha?.subsetor, linha?.segmento].filter(Boolean).map(nomeSetor).join(' › '))}">${esc(setor) || (linha ? '&nbsp;' : 'fora do universo de ações')}</span>
            <span class="es-cp-papel-preco">${fin(linha?.preco) ? `<b>${fmt.moeda(linha.preco)}</b>` : traco(linha ? 'sem cotação na base da B3' : FORA_DO_UNIVERSO)}${fin(d1) ? `<span class="${fmt.classeSinal(d1)}" title="variação no último pregão">${fmt.pct(d1, 2)}</span>` : ''}</span>
            <span class="es-cp-papel-vm es-cp-so-cheio" title="valor de mercado">${fin(linha?.valorDeMercado) ? fmt.moedaCurta(linha.valorDeMercado) : '&nbsp;'}</span>`;
      return `<div class="es-cp-papel${falhou ? ' es-cp-papel-falhou' : ''}" role="columnheader" style="--cp-cor:${esc(it.cor)}">
        <span class="es-cp-papel-topo">
          <a href="${esc(linkEmpresa(t))}" title="Abrir a página de ${esc(t)}"><i></i><b>${esc(t)}</b></a>
          <button type="button" class="es-cp-tira" data-cp-remover="${esc(t)}" aria-label="Tirar ${esc(t)} da comparação" title="Tirar da comparação"><svg><use href="#i-fechar"/></svg></button>
        </span>
        ${estado}
      </div>`;
    };

    const sugestaoHtml = (t) => `<button type="button" class="pilula ac-cmp-sugestao" data-cp-adicionar="${esc(t)}"
      title="${esc(nomeDe(t) || t)}"><svg><use href="#i-mais"/></svg><b>${esc(t)}</b></button>`;

    /*
     * Atalhos para montar a comparação sem digitar: vazia, os papéis vistos e
     * os favoritos; com papel, os pares do mesmo grupo setorial do primeiro,
     * que é a comparação que quase sempre se quer fazer em seguida.
     */
    const sugestoesHtml = () => {
      if (lista.length >= MAXIMO_COMPARAR) return '';
      if (!lista.length) {
        const vistos = [...new Set([...lerRecentes(), ...lerFavoritos()])].slice(0, 8);
        return vistos.length
          ? `<span class="ac-cmp-sugestoes-rotulo">Vistos e favoritos</span>${vistos.map(sugestaoHtml).join('')}`
          : '';
      }
      const primeiro = lista.map((t) => dados.get(t)).find((it) => it?.linha?.grupoSetorial?.caminho?.length);
      if (!primeiro || !setores?.arvore) return '';
      const g = primeiro.linha.grupoSetorial;
      const achado = acharNoSetor(setores.arvore, slugSetor(g.caminho));
      if (!achado) return '';
      const prefixosNaLista = new Set(lista.map((t) => dados.get(t)?.prefixo || t.replace(/\d+$/, '')));
      const pares = achado.prefixos
        .filter((p) => !prefixosNaLista.has(p) && setores.empresas?.[p]?.t)
        .map((p) => setores.empresas[p])
        .sort((a, b) => (b.vm || 0) - (a.vm || 0))
        .slice(0, Math.min(5, MAXIMO_COMPARAR - lista.length))
        .map((e) => e.t);
      if (!pares.length) return '';
      return `<span class="ac-cmp-sugestoes-rotulo">Mesmo grupo de ${esc(primeiro.ticker)}: ${esc(nomeSetor(g.nome))}</span>
        ${pares.map(sugestaoHtml).join('')}`;
    };

    const INDICE_FIXO = [['resumo', 'Resumo']];
    let htmlDoIndice = null;
    const desenharIndice = () => {
      const pilulas = [...INDICE_FIXO, ...secoesAtuais.map((s) => [s.id, s.titulo.replace(/ das casas| e margens| e scores| trimestrais/, '')])];
      const html = itensProntos().length
        ? pilulas.map(([id, rotulo]) => `<button type="button" data-cp-ir="${esc(id)}">${esc(rotulo)}</button>`).join('')
        : '';
      const indice = el('[data-cp-indice]');
      // Só troca o índice quando a lista de seções muda: redesenhar apagaria a rolagem lateral dele.
      if (htmlDoIndice !== html) { htmlDoIndice = html; indice.innerHTML = html; }
      marcarSecaoAtual();
    };

    const desenharTopo = () => {
      if (!vivo) return;
      const itens = itensDaLista();
      const cheio = lista.length >= MAXIMO_COMPARAR;
      raizEs.style.setProperty('--cp-n', String(Math.max(1, itens.length)));
      el('[data-cp-contagem]').textContent = lista.length
        ? `${lista.length} ${lista.length === 1 ? 'papel' : 'papéis'}${dataPreco ? `, preços de ${fmt.data(dataPreco)}` : ''}`
        : `até ${MAXIMO_COMPARAR} papéis`;
      el('[data-cp-papeis]').innerHTML = `<div class="es-cp-l es-cp-l-topo" role="row">
        <span class="es-cp-canto" role="columnheader">
          <button type="button" class="es-bt es-cp-mais" data-cp-trocar aria-label="Adicionar papel" aria-expanded="${trocando}" aria-controls="es-cp-troca"
            ${cheio ? `disabled title="Limite de ${MAXIMO_COMPARAR} papéis. Tire um para trocar."` : ''}><svg><use href="#i-mais"/></svg><span class="es-cp-mais-texto">Adicionar papel</span></button>
          <span class="es-cp-conta es-cp-so-cheio">${lista.length} de ${MAXIMO_COMPARAR}</span>
        </span>
        ${itens.map(papelDoTopoHtml).join('')}
      </div>`;
      el('[data-cp-limpar]').classList.toggle('esconde', !lista.length);
      if (cheio) trocando = false;
      el('[data-cp-troca]').hidden = !trocando;
      busca.definirExcluidos(lista);
      el('[data-cp-sugestoes]').innerHTML = sugestoesHtml();
      el('[data-cp-avisos]').innerHTML = avisos.slice(-3).map((a) => recado(a)).join('');
      for (const b of raiz.querySelectorAll('[data-cp-copiar], [data-cp-csv], [data-cp-todas]')) b.disabled = !itensProntos().length;
      medirFixo();
    };

    // -------------------------------------------------------- gráficos

    let limpezasDoConteudo = {};
    const limpar = (nome) => {
      if (nome) { limpezasDoConteudo[nome]?.(); delete limpezasDoConteudo[nome]; return; }
      Object.values(limpezasDoConteudo).forEach((f) => { try { f(); } catch { /* ok */ } });
      limpezasDoConteudo = {};
    };
    const caixa = (nome) => el(`[data-cp-grafico="${nome}"]`);
    const nota = (nome, html) => { const alvo = el(`[data-cp-nota="${nome}"]`); if (alvo) alvo.innerHTML = html; };
    const graficoVazio = (texto) => `<div class="vazio ac-grafico-vazio"><p>${esc(texto)}</p></div>`;

    /*
     * Ibovespa (BOVA11) e CDI vêm no detalhe de cada papel, alinhados ao
     * calendário dele: vale o do papel com a série mais longa, que cobre
     * qualquer janela que os outros cobrem.
     */
    const referencias = () => {
      let melhor = null;
      for (const t of lista) {
        const d = detalhes.get(t);
        const datas = d?.precoAjustado?.d;
        if (!Array.isArray(datas) || !d?.bench) continue;
        if (!melhor || datas.length > melhor.datas.length) melhor = { datas, bench: d.bench };
      }
      if (!melhor) return [];
      const serie = (nome, cor, valores) => (Array.isArray(valores) && valores.length === melhor.datas.length
        ? [{ ticker: nome, cor, referencia: true, dado: { precoAjustado: { d: melhor.datas, c: valores, total: valores } } }] : []);
      return [
        ...(escolhas.ibov ? serie('Ibovespa', 'var(--neutro)', melhor.bench.ibov) : []),
        ...(escolhas.cdi ? serie('CDI', 'var(--txt)', melhor.bench.cdi) : []),
      ];
    };

    const desenharPreco = () => {
      limpar('preco');
      const alvo = caixa('preco');
      if (!alvo) return;
      const itens = itensProntos();
      const calculo = emBase100([...itens, ...referencias()], escolhas.periodo, escolhas.base);
      const chips = el('[data-cp-chips]');
      const rotulo = el('[data-cp-base-rotulo]');
      if (!calculo.series.some((s) => !s.referencia)) {
        alvo.innerHTML = graficoVazio('Sem série de preço para os papéis escolhidos.');
        chips.innerHTML = '';
        rotulo.textContent = '';
        nota('preco', '');
        return;
      }
      // A partir de 6 meses o eixo marca a virada do mês com mês/ano, como na página da empresa.
      const porMes = !['m1', 'm3'].includes(escolhas.periodo);
      const formatarRotulo = porMes ? fmt.mesAno : (d) => fmt.dataCurta(d).slice(0, 5);
      limpezasDoConteudo.preco = linhasMultiplas(alvo, {
        porMes,
        rotulos: calculo.datas,
        series: calculo.series.map((s) => ({
          nome: s.ticker, cor: s.cor, valores: s.valores, tracejada: s.referencia, largura: s.referencia ? 1.4 : undefined,
          formatar: (v) => `${fmt.numero(v, 1)} · ${fmt.pct(v / 100 - 1, 1)}`,
        })),
        altura: 320,
        formatar: (v) => fmt.numero(v, 1),
        formatarEixo: (v) => fmt.numero(v, 0),
        formatarRotulo,
        formatarTitulo: fmt.data,
        referencias: [{ valor: 100 }],
        pontos: false,
      });

      rotulo.textContent = `em ${fmt.data(calculo.base)}${escolhas.base === 'total' ? ', proventos reinvestidos' : ', preço ajustado'}`;
      // O número de cada papel é o fim da própria linha: o que o gráfico mostra, e nada além.
      chips.innerHTML = calculo.series.map((s) => {
        const ultimo = [...s.valores].reverse().find(fin);
        const variacaoNoPeriodo = fin(ultimo) ? ultimo / 100 - 1 : null;
        return `<span class="ac-cmp-res${s.referencia ? ' es-cp-res-ref' : ''}"><i style="background:${esc(s.cor)}"></i><b>${esc(s.ticker)}</b>${fin(variacaoNoPeriodo)
          ? `<span class="num ${fmt.classeSinal(variacaoNoPeriodo)}">${fmt.pct(variacaoNoPeriodo, 1)}</span>` : traco('sem preço no período')}</span>`;
      }).join('');

      const notas = [];
      if (calculo.empurrou) notas.push(`A base está em ${fmt.data(calculo.base)}, o primeiro pregão de ${calculo.empurrou}: base 100 só compara a partir do mesmo dia.`);
      const parados = calculo.series.filter((s) => !s.referencia && s.ultimo < calculo.fim);
      if (parados.length) notas.push(`Sem negócio até ${fmt.data(calculo.fim)}: ${parados.map((s) => `${s.ticker} (último em ${fmt.data(s.ultimo)})`).join(', ')}.`);
      const semTotal = calculo.series.filter((s) => s.semTotal).map((s) => s.ticker);
      if (semTotal.length) notas.push(`Sem série com proventos, desenhado só o preço: ${listaDeNomes(semTotal)}.`);
      if (calculo.semSerie.length) notas.push(`Sem série de preço: ${listaDeNomes(calculo.semSerie)}.`);
      if (calculo.series.some((s) => s.referencia)) notas.push('Ibovespa pelo BOVA11, que acumula os proventos; CDI diário do Banco Central.');
      nota('preco', notas.map((n) => recado(n)).join(''));
    };

    const desenharRadar = () => {
      limpar('radar');
      const alvo = caixa('radar');
      if (!alvo) return;
      const itens = itensProntos();
      const com = itens.filter((it) => FATORES.some((f) => fin(it.dado.linha?.fatores?.[f.chave])));
      const sem = itens.filter((it) => !com.includes(it)).map((it) => it.ticker);
      if (!com.length) alvo.innerHTML = graficoVazio('Nenhum dos papéis tem fatores calculados.');
      else {
        limpezasDoConteudo.radar = radar(alvo, {
          eixos: FATORES,
          series: com.map((it) => ({ nome: it.ticker, cor: it.cor, valores: it.dado.linha.fatores })),
          altura: 320,
        });
      }
      nota('radar', `${com.length ? legendaHtml(com.map((it) => ({ nome: it.ticker, cor: it.cor }))) : ''}
        ${sem.length ? recado(`Sem fatores: ${listaDeNomes(sem)} (fora do universo de ações ou sem dado para o percentil).`) : ''}`);
    };

    const anuaisDe = (it) => it.dado.anual || [];
    const trimestresDe = (it) => detalhes.get(it.ticker)?.ficha?.historico?.trimestral || [];

    const desenharNoTempo = () => {
      limpar('tempo');
      const alvo = caixa('tempo');
      if (!alvo) return;
      const itens = itensProntos();
      const chave = escolhas.tempo;
      const anos = periodosDe(itens.map(anuaisDe), 'anual', EXERCICIOS);
      const series = itens.map((it) => ({ nome: it.ticker, cor: it.cor, valores: valoresPorPeriodo(anuaisDe(it), anos, 'anual', (p) => p[chave]) }));
      const com = series.filter((s) => s.valores.some(fin));
      if (!anos.length || !com.length) alvo.innerHTML = graficoVazio(`Sem ${ROTULO_NO_TEMPO[chave].toLowerCase()} nos exercícios publicados.`);
      else {
        limpezasDoConteudo.tempo = linhasMultiplas(alvo, {
          rotulos: anos,
          series: com,
          altura: 260,
          formatar: (v) => fmt.pct(v, 1, false),
          formatarEixo: (v) => fmt.pct(v, 0, false),
          legenda: true,
        });
      }
      // Quem ficou de fora, e por quê: banco não tem margem bruta, BDR não tem CVM.
      const fora = itens.filter((it) => !com.some((s) => s.nome === it.ticker)).map((it) => {
        const linha = it.dado.linha;
        const motivo = !anuaisDe(it).length ? 'sem demonstrações anuais na CVM'
          : linha?.financeira && INDICADOR[chave].naoSeAplicaAFinanceira ? 'não se aplica a financeira'
            : 'sem o dado nos exercícios publicados';
        return `${it.ticker} (${motivo})`;
      });
      nota('tempo', fora.length ? recado(`Fora do gráfico: ${fora.join('; ')}.`) : '');
    };

    /** Barras por período; devolve quem ficou sem série. */
    const desenharBarras = (nome, { fonte, modo, quantos, ler, formatar, formatarEixo, vazio }) => {
      limpar(nome);
      const alvo = caixa(nome);
      if (!alvo) return null;
      const itens = itensProntos();
      const rotulos = periodosDe(itens.map(fonte), modo, quantos);
      const series = itens.map((it) => ({ nome: it.ticker, cor: it.cor, valores: valoresPorPeriodo(fonte(it), rotulos, modo, ler) }));
      const com = series.filter((s) => s.valores.some(fin));
      if (!rotulos.length || !com.length) alvo.innerHTML = graficoVazio(vazio);
      else {
        limpezasDoConteudo[nome] = barrasAgrupadas(alvo, {
          rotulos, series: com, altura: 250, legenda: true,
          ...(formatar ? { formatar } : {}), ...(formatarEixo ? { formatarEixo } : {}),
        });
      }
      return itens.filter((it) => !com.some((s) => s.nome === it.ticker)).map((it) => it.ticker);
    };

    /*
     * "Receita" de banco é a margem financeira e de seguradora são os prêmios:
     * não é a mesma grandeza da venda de uma indústria, e a barra ao lado
     * engana se ninguém disser.
     */
    const notaDeOutrosPlanos = (fonte) => {
      const outros = itensProntos().filter((it) => {
        const plano = it.dado.linha?.plano || fonte(it).at(-1)?.plano;
        return plano && plano !== 'industrial' && fonte(it).length;
      }).map((it) => `${it.ticker}, ${rotuloDaReceita(it.dado.linha?.plano || fonte(it).at(-1)?.plano).toLowerCase()}`);
      return outros.length ? `Em financeira a linha é outra grandeza e não se compara com venda: ${outros.join('; ')}.` : '';
    };

    const desenharAnuais = () => {
      const base = { fonte: anuaisDe, modo: 'anual', quantos: EXERCICIOS, vazio: 'Sem demonstrações anuais para os papéis escolhidos.' };
      const semReceita = desenharBarras('receita', { ...base, ler: (p) => p.receita });
      nota('receita', [notaDeOutrosPlanos(anuaisDe), semReceita?.length ? `Sem demonstrações anuais na CVM: ${listaDeNomes(semReceita)}.` : '']
        .filter(Boolean).map((n) => recado(n)).join(''));
      const semLucro = desenharBarras('lucro', { ...base, ler: lucroDe });
      nota('lucro', semLucro?.length ? recado(`Sem demonstrações anuais na CVM: ${listaDeNomes(semLucro)}.`) : '');
    };

    const desenharTrimestrais = () => {
      if (!caixa('receitaTri')) return;
      if (carregandoDetalhes()) {
        for (const nome of ['receitaTri', 'lucroTri']) { limpar(nome); caixa(nome).innerHTML = '<div class="esqueleto es-cp-espera-graf"></div>'; }
        return;
      }
      const base = { fonte: trimestresDe, modo: 'trimestral', quantos: TRIMESTRES, vazio: 'Sem demonstrações trimestrais para os papéis escolhidos.' };
      const semReceita = desenharBarras('receitaTri', { ...base, ler: (p) => p.receita });
      nota('receitaTri', [notaDeOutrosPlanos(trimestresDe), semReceita?.length ? `Sem trimestres na CVM: ${listaDeNomes(semReceita)}.` : '']
        .filter(Boolean).map((n) => recado(n)).join(''));
      const semLucro = desenharBarras('lucroTri', { ...base, ler: lucroDe });
      nota('lucroTri', semLucro?.length ? recado(`Sem trimestres na CVM: ${listaDeNomes(semLucro)}.`) : '');
    };

    const desenharDy = () => {
      limpar('dy');
      const alvo = caixa('dy');
      if (!alvo) return;
      if (carregandoDetalhes()) { alvo.innerHTML = '<div class="esqueleto es-cp-espera-graf"></div>'; return; }
      const itens = itensProntos();
      const porAno = (it) => detalhes.get(it.ticker)?.ficha?.dyPorAno || [];
      const anos = [...new Set(itens.flatMap((it) => porAno(it).filter((x) => fin(x.dy)).map((x) => x.ano)))].sort().slice(-EXERCICIOS);
      const parcial = anos.map((a) => itens.some((it) => porAno(it).find((x) => x.ano === a)?.parcial));
      const series = itens.map((it) => ({
        nome: it.ticker, cor: it.cor,
        valores: anos.map((a) => { const x = porAno(it).find((y) => y.ano === a); return fin(x?.dy) ? x.dy : null; }),
      }));
      const com = series.filter((s) => s.valores.some(fin));
      if (!anos.length || !com.length) { alvo.innerHTML = graficoVazio('Sem proventos por ano para os papéis escolhidos.'); nota('dy', ''); return; }
      limpezasDoConteudo.dy = barrasAgrupadas(alvo, {
        rotulos: anos.map((a, i) => `${a}${parcial[i] ? '*' : ''}`), series: com, altura: 240, legenda: true,
        formatar: (v) => fmt.pct(v, 2, false), formatarEixo: (v) => fmt.pct(v, 0, false),
      });
      const sem = itens.filter((it) => !com.some((s) => s.nome === it.ticker)).map((it) => it.ticker);
      nota('dy', [
        parcial.some(Boolean) ? '* Ano em curso: proventos com data-com até agora, sobre o último fechamento.' : '',
        sem.length ? `Sem proventos na base: ${listaDeNomes(sem)}.` : '',
      ].filter(Boolean).map((n) => recado(n)).join(''));
    };

    // -------------------------------------------------------- conteúdo

    const desenharConteudo = () => {
      if (!vivo) return;
      limpar();
      const conteudo = el('[data-cp-conteudo]');
      const itens = itensDaLista();
      const prontos = itens.filter((it) => it.dado);
      const rolagem = rolador?.scrollTop || 0;

      if (!lista.length) {
        secoesAtuais = [];
        conteudo.innerHTML = `<div class="es-cp-sec">${estadoVazio({
          titulo: 'Escolha os papéis',
          texto: `Busque pelo ticker ou pelo nome e compare até ${MAXIMO_COMPARAR}: resumo, desempenho, valuation, rentabilidade, dívida, crescimento, dividendos, consenso das casas, fatores e resultados. A comparação também abre da seleção em Encontrar ações.`,
        })}</div>`;
      } else if (!prontos.length) {
        secoesAtuais = [];
        conteudo.innerHTML = erroDeCarga
          ? `<div class="es-cp-sec">${estadoVazio({
            titulo: 'Comparação indisponível',
            texto: `Os dados não carregaram: ${erroDeCarga}.`,
            acao: '<button type="button" class="btn" data-cp-recarregar>Tentar de novo</button>',
          })}</div>`
          : '<div class="esqueleto es-cp-espera"></div><div class="esqueleto es-cp-espera"></div>';
      } else {
        const esperando = carregandoDetalhes();
        secoesAtuais = montarSecoes(itens, detalhes, { dataPreco, escolhas, carregandoDetalhes: esperando });
        conteudo.innerHTML = `${resumoHtml(itens, detalhes)}
          ${secoesAtuais.map((s) => secaoHtml(s, itens, { carregandoDetalhes: esperando, fechadas })).join('')}
          ${dataPreco ? `<p class="es-cp-pe">Preços de ${fmt.data(dataPreco)}. Indicadores sobre os doze meses publicados na CVM; exercícios da DFP e trimestres do ITR. Research: acervo da casa. A comparação abre a partir de qualquer lista ou da página da empresa.</p>` : ''}`;
        desenharPreco();
        desenharRadar();
        desenharNoTempo();
        desenharAnuais();
        desenharTrimestrais();
        desenharDy();
      }
      if (rolador && Math.abs(rolador.scrollTop - rolagem) > 1) rolador.scrollTop = rolagem;
      desenharIndice();
      atualizarBotaoDeTodas();
    };

    /** Base primeiro, detalhe depois: a tela abre com o que já tem e completa quando o resto chega. */
    const carregarEDesenhar = async (tickers, opcoes) => {
      await carregar(tickers, opcoes);
      if (!vivo) return;
      const promessa = carregarDetalhes();
      desenharTopo();
      desenharConteudo();
      if (await promessa) { if (vivo) desenharConteudo(); }
    };

    // ------------------------------------------- cabeçalho preso e índice

    /*
     * O cabeçalho dos papéis fica preso no alto enquanto a tela rola, e preso
     * ele encolhe (some setor e valor de mercado). A margem de baixo devolve
     * ao fluxo a altura que ele perdeu: sem ela o conteúdo daria um salto no
     * instante em que o cabeçalho prende.
     */
    let alturaCheia = 0;
    let alturaPresa = 0;
    function medirFixo() {
      const preso = fixo.classList.contains('es-cp-preso');
      fixo.classList.remove('es-cp-preso');
      fixo.style.marginBottom = '';
      alturaCheia = fixo.offsetHeight;
      fixo.classList.add('es-cp-preso');
      alturaPresa = fixo.offsetHeight;
      fixo.classList.toggle('es-cp-preso', preso);
      if (preso) fixo.style.marginBottom = `${Math.max(0, alturaCheia - alturaPresa)}px`;
    }
    const prender = (preso) => {
      if (fixo.classList.contains('es-cp-preso') === preso) return;
      fixo.classList.toggle('es-cp-preso', preso);
      fixo.style.marginBottom = preso ? `${Math.max(0, alturaCheia - alturaPresa)}px` : '';
    };
    /*
     * O `top` do que prende conta de dentro do recuo da área que rola, e o
     * recuo muda com a casca e com a largura. Negativo do recuo, a moldura
     * prende encostada no alto, e é ela (com o fundo da página) que tampa o
     * que rola por trás dos cantos arredondados do cartão.
     */
    const RESPIRO_DO_FIXO = 10; // o padding-top da moldura, no CSS
    if (rolador instanceof Element) {
      const recuo = parseFloat(getComputedStyle(rolador).paddingTop);
      if (fin(recuo)) fixo.style.top = `${-recuo}px`;
    }
    const observadorDoFixo = typeof IntersectionObserver === 'function' && rolador instanceof Element
      ? new IntersectionObserver(([entrada]) => prender(!entrada.isIntersecting && entrada.boundingClientRect.top < (entrada.rootBounds?.top ?? 0) + 1),
        { root: rolador, threshold: 0, rootMargin: `-${RESPIRO_DO_FIXO + 1}px 0px 0px 0px` })
      : null;
    observadorDoFixo?.observe(el('[data-cp-sentinela]'));

    const secaoEl = (id) => el(`[data-cp-sec="${id}"]`);
    function marcarSecaoAtual() {
      const botoes = [...raiz.querySelectorAll('[data-cp-ir]')];
      if (!botoes.length) return;
      const limite = fixo.getBoundingClientRect().bottom + 24;
      let atual = botoes[0].dataset.cpIr;
      for (const b of botoes) {
        const alvo = secaoEl(b.dataset.cpIr);
        if (alvo && alvo.getBoundingClientRect().top <= limite) atual = b.dataset.cpIr;
      }
      for (const b of botoes) {
        const ligar = b.dataset.cpIr === atual;
        if (ligar && !b.classList.contains('on')) {
          // No celular o índice rola de lado: a pílula da seção em leitura vem para dentro da faixa.
          const faixa = b.parentElement;
          if (b.offsetLeft < faixa.scrollLeft + 8) faixa.scrollLeft = Math.max(0, b.offsetLeft - 12);
          else if (b.offsetLeft + b.offsetWidth > faixa.scrollLeft + faixa.clientWidth - 8) faixa.scrollLeft = b.offsetLeft + b.offsetWidth - faixa.clientWidth + 12;
        }
        b.classList.toggle('on', ligar);
      }
    }
    let quadroDaRolagem = 0;
    const aoRolar = () => {
      if (quadroDaRolagem) return;
      quadroDaRolagem = requestAnimationFrame(() => { quadroDaRolagem = 0; if (vivo) marcarSecaoAtual(); });
    };
    rolador?.addEventListener('scroll', aoRolar, { passive: true });
    // Largura nova pode quebrar o cabeçalho em mais linhas: as duas alturas são medidas de novo.
    const aoRedimensionar = () => { if (vivo) { medirFixo(); marcarSecaoAtual(); } };
    window.addEventListener('resize', aoRedimensionar);

    // As tabelas rolam de lado juntas, com o cabeçalho, quando a tela é estreita para tantos papéis.
    const aoRolarDeLado = (ev) => {
      const origem = ev.target;
      if (!(origem instanceof Element) || !origem.classList.contains('es-cp-rola')) return;
      for (const outra of raiz.querySelectorAll('.es-cp-rola')) {
        if (outra !== origem && Math.abs(outra.scrollLeft - origem.scrollLeft) > 1) outra.scrollLeft = origem.scrollLeft;
      }
    };
    raizEs.addEventListener('scroll', aoRolarDeLado, true);

    const aoAlternar = (ev) => {
      const sec = ev.target;
      if (!(sec instanceof HTMLDetailsElement) || !sec.dataset.cpSec) return;
      if (sec.open) fechadas.delete(sec.dataset.cpSec); else fechadas.add(sec.dataset.cpSec);
      atualizarBotaoDeTodas();
    };
    raizEs.addEventListener('toggle', aoAlternar, true);

    function atualizarBotaoDeTodas() {
      const botao = el('[data-cp-todas]');
      const algumaAberta = !secoesAtuais.length || secoesAtuais.some((s) => !fechadas.has(s.id));
      botao.textContent = algumaAberta ? 'Recolher tudo' : 'Abrir tudo';
    }

    // --------------------------------------------------------- gestos

    const adicionar = (bruto) => {
      const t = limparTicker(bruto);
      if (!t) return;
      if (lista.includes(t)) { toast(`${t} já está na comparação.`, 'info'); return; }
      if (lista.length >= MAXIMO_COMPARAR) { toast(`O comparador aceita até ${MAXIMO_COMPARAR} papéis.`, 'alerta'); return; }
      lista = [...lista, t];
      atribuirCor(t);
      gravarUrl();
      const precisa = !dados.has(t);
      if (precisa) pendentes.add(t);
      desenharTopo();
      desenharConteudo();
      if (precisa) carregarEDesenhar([t]);
      else carregarDetalhes().then((mudou) => { if (mudou && vivo) desenharConteudo(); });
    };

    delegar(raiz, 'click', '[data-cp-trocar]', () => {
      trocando = !trocando;
      desenharTopo();
      if (trocando) busca.focar();
    });
    delegar(raiz, 'click', '[data-cp-remover]', (ev, botao) => {
      remover(botao.dataset.cpRemover);
      if (lista.length < 2) trocando = true;
      gravarUrl();
      desenharTopo();
      desenharConteudo();
    });
    delegar(raiz, 'click', '[data-cp-adicionar]', (ev, botao) => adicionar(botao.dataset.cpAdicionar));
    delegar(raiz, 'click', '[data-cp-limpar]', () => {
      lista = [];
      indiceDeCor.clear();
      avisos.length = 0;
      trocando = true;
      gravarUrl();
      desenharTopo();
      desenharConteudo();
      busca.focar();
    });
    delegar(raiz, 'click', '[data-cp-recarregar]', () => {
      erroDeCarga = null;
      desenharConteudo();
      carregarEDesenhar(lista, { forcar: true });
    });

    delegar(raiz, 'click', '[data-cp-ir]', (ev, botao) => {
      const id = botao.dataset.cpIr;
      const alvo = secaoEl(id);
      if (!alvo || !rolador) return;
      if (alvo instanceof HTMLDetailsElement && !alvo.open) alvo.open = true;
      if (id === 'resumo') { rolador.scrollTop = 0; return; }
      const topo = alvo.getBoundingClientRect().top - rolador.getBoundingClientRect().top + rolador.scrollTop;
      rolador.scrollTop = Math.max(0, topo - alturaPresa - 14);
    });

    delegar(raiz, 'click', '[data-cp-todas]', () => {
      const recolher = secoesAtuais.some((s) => !fechadas.has(s.id));
      for (const sec of raiz.querySelectorAll('details[data-cp-sec]')) sec.open = !recolher;
      fechadas.clear();
      if (recolher) secoesAtuais.forEach((s) => fechadas.add(s.id));
      atualizarBotaoDeTodas();
    });

    delegar(raiz, 'click', '[data-cp-copiar]', async () => {
      const endereco = `${location.origin}${location.pathname}${linkComparar(lista)}`;
      try {
        await navigator.clipboard.writeText(endereco);
        toast('Link da comparação copiado.', 'ok');
      } catch {
        // Sem permissão de área de transferência (aba sem foco, http): o endereço vai selecionado para copiar à mão.
        window.prompt('Copie o link da comparação:', endereco);
      }
    });

    delegar(raiz, 'click', '[data-cp-csv]', () => {
      const itens = itensProntos();
      if (!itens.length) return;
      if (carregandoDetalhes()) { toast('Ainda carregando o detalhe das empresas. Tente em um instante.', 'info'); return; }
      const secoes = montarSecoes(itens, detalhes, { dataPreco, escolhas, carregandoDetalhes: false });
      baixarArquivo(`comparar-${itens.map((it) => it.ticker).join('-')}${dataPreco ? `-${dataPreco}` : ''}.csv`, csvDaComparacao(secoes, itens, nomeDe, dataPreco), 'text/csv');
      toast('CSV da comparação baixado.', 'ok');
    });

    // Os seletores redesenham só o próprio gráfico.
    const REDESENHO = { periodo: desenharPreco, base: desenharPreco, tempo: desenharNoTempo };
    delegar(raiz, 'click', '[data-cp-escolha]', (ev, botao) => {
      const chave = botao.dataset.cpEscolha;
      const valor = botao.dataset.valor;
      escolhas[chave] = valor;
      gravarPreferencia(`comparar.${chave}`, valor);
      for (const b of raiz.querySelectorAll(`[data-cp-escolha="${chave}"]`)) {
        const ativo = b.dataset.valor === valor;
        b.classList.toggle('ativo', ativo);
        b.setAttribute('aria-pressed', String(ativo));
      }
      REDESENHO[chave]?.();
    });
    delegar(raiz, 'click', '[data-cp-ref]', (ev, botao) => {
      const chave = botao.dataset.cpRef;
      escolhas[chave] = !escolhas[chave];
      gravarPreferencia(`comparar.${chave}`, escolhas[chave]);
      botao.setAttribute('aria-pressed', String(escolhas[chave]));
      desenharPreco();
    });

    // ------------------------------------------------------ carga inicial

    lista.forEach((t) => pendentes.add(t));
    desenharTopo();
    desenharConteudo();

    // Nome dos papéis ainda sem dado (atalhos, lista em carga): a lista do hub, já em cache para o campo de busca.
    pegarAtivo().then((hub) => {
      listaDaBusca = Array.isArray(hub?.busca) ? hub.busca : null;
      if (listaDaBusca) busca.definirLista(listaDaBusca);
      desenharTopo();
    }).catch(() => {});

    // Os pares só servem de atalho: se a árvore não vier, a tela segue sem eles.
    const carregarSetores = () => pegarAtivo({ setores: 1 }).then((s) => { setores = s; desenharTopo(); }).catch(() => {});

    // Sem await: a limpeza precisa estar registrada no roteador antes de os dados chegarem.
    carregarEDesenhar(lista).then(carregarSetores);

    return () => {
      vivo = false;
      limpar();
      busca.destruir();
      observadorDoFixo?.disconnect();
      rolador?.removeEventListener('scroll', aoRolar);
      window.removeEventListener('resize', aoRedimensionar);
      if (quadroDaRolagem) cancelAnimationFrame(quadroDaRolagem);
    };
  },
};
