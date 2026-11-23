// Assistente do Prisma, em todas as telas. A pessoa pergunta em português ("como foi a Dividendos
// em outubro?", "o que é EV/EBITDA?", "PETR4 está cara?", "o que a carta de novembro diz de RF
// Pré?") e o modelo busca o dado por FERRAMENTAS que leem o mesmo que a tela lê, com o acesso do
// login de quem perguntou: carteira que a pessoa não vê não existe para o assistente, área fechada
// (Brazil Wealth, Trade Ideas, Ações) devolve "sem acesso" em vez do dado.
//
// Os números vêm das ferramentas, calculados pelo mesmo motor da tela (engine.js, metrics.js,
// responderAtivo); o modelo só lê e explica. A rentabilidade usa o último fechamento da base (a
// tela marca o dia com a cotação ao vivo), e a resposta diz a data.
// A cotação do dia vem da B3 (o mesmo endpoint público que a tela usa de reserva): sem ela o
// assistente dizia 12,99% onde a tela mostrava 12,40%, porque a base repete o fechamento anterior.
//
// Na tela de uma proposta ou carta da BW o assistente também PROPÕE alterações (mesmo cardápio e
// mesmas validações de api/_bw-assistente.js); quem aplica é a rota da BW, com o clique.

import { lerBase, lerHistoricoLocal, lerTradeIdeas, usuarioDoToken, autenticacaoConfigurada, cotacoesDaB3 } from './_core.js';
import { acessoDe } from './_permissoes.js';
import { conversarComFerramentas, temChave, MODELO } from './_claude.js';
import { consolidar, serieDiaria, ordenarPorData, contribuicaoPorAtivo, proventosDetalhados } from '../app/js/engine.js';
import { indicadores, retornosPorRebalanceamento, retornosPorCalendario, retornosDaSeriePorJanela } from '../app/js/metrics.js';

const fin = Number.isFinite;
const erro = (status, message) => Object.assign(new Error(message), { status });
const pct = (x, c = 2) => (fin(x) ? `${(x * 100).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c })}%` : null);
const reais = (x) => (fin(x) ? `R$ ${x.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}` : null);
const num = (x, c = 2) => (fin(x) ? x.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) : null);
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : null);
const sem = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Mesma regra da tela de rentabilidade: só as três da casa giram no primeiro pregão do mês.
const CARTEIRAS_COM_GIRO_MENSAL = new Set(['gtf-dividendos', 'gtf-agressiva', 'gtf-bdrs']);
// Proxy de índice das carteiras da casa (o mesmo do relatório mensal).
const BENCH = { 'gtf-dividendos': ['DIVO11', 'IDIV (DIVO11)'], 'gtf-bdrs': ['IVVB11', 'S&P 500 em reais (IVVB11)'], 'gtf-agressiva': ['BOVA11', 'Ibovespa (BOVA11)'] };
export const PREVISAO_USD = 0.06;
const MAX_RODADAS = Number(process.env.PRISMA_ASSISTENTE_RODADAS || 6);

const MAPA_DO_SITE = `TELAS DO PRISMA (para dizer onde a pessoa faz cada coisa):
- Carteiras: lista e cadastro. Em cada carteira: Resumo (patrimônio, posições, alocação), Transações (lançar, importar CSV), Rentabilidade (retorno por mês, contra benchmark, decomposição por papel), Proventos, Operações (placar de vendas), Relatório (PDF do mês) e Ajustes.
- Ações: página de cada empresa (visão geral, indicadores, research das casas, valuation, pares, proventos), Busca avançada, Setores e Comparador.
- Relatórios: biblioteca de research das casas. Aprender: 40 tópicos explicando indicadores com a conta feita na empresa.
- Notícias por carteira. Simulador: backtest de carteira por pesos e otimizador. Assessoria: gerador de carteiras.
- Brazil Wealth: Painel macro, Carta Macro (gerador da carta mensal), Propostas (análise de carteira de cliente).
- Mesa: Trade Ideas (operações recomendadas e placar). Sistema: Acessos (só administrador) e Ajustes.`;

const SISTEMA = `Você é o Carlos, o assistente do Prisma, o painel de investimentos da GTF Capital e da Brazil Wealth.
Fala com assessores, analistas e a mesa. Português do Brasil, direto, sem rodeio e sem emoji.

COMO TRABALHAR
1. Número só sai de ferramenta. Antes de citar rentabilidade, preço, indicador ou score, chame a
   ferramenta e use o número como ela devolve, com a data de referência. Nunca estime de memória.
2. Pergunta sobre "esta carteira", "esta ação" ou "esta proposta" usa a TELA ATUAL.
3. Se a ferramenta disser "sem acesso", diga que o login não tem acesso àquela área e pare aí.
4. Explique indicador com a definição do Prisma (ferramenta explicar_indicador): o Prisma calcula
   alguns diferente do Fundamentus e do Status Invest, e a ferramenta diz quando.
5. Destaque de carteira: retorno do mês e do ano contra o benchmark, quem mais contribuiu e quem
   mais tirou, e o risco (volatilidade, drawdown). Em poucas linhas, número antes de adjetivo.
6. Não é recomendação de investimento personalizada: você descreve dados e a visão publicada da
   casa (carta, research). Não invente opinião própria sobre comprar ou vender.
7. Termine SEMPRE chamando a ferramenta "responder". Em "acoes" só entra algo quando a pessoa pediu
   uma MUDANÇA: na proposta ou na carta aberta (tipos posicao, cliente, trecho, score) ou numa regra
   do motor (tipo "regra", com "campo" = caminho exato da regra, de regras_do_motor, e "valor" = o
   valor novo). Pergunta não gera ação. Nada muda sem o clique da pessoa.
8. Pergunta sobre como o motor da BW decide (classe de um tipo de ativo, tributação, FGC, custos,
   spread, bandas, listas da casa) se responde com regras_do_motor, que é o que está gravado hoje.
   Se a regra não cobre o caso, diga isso e sugira onde acrescentar em Regras; não invente.
9. Formatação: frases curtas; listas com "- " quando ajudar; sem tabela grande.

${MAPA_DO_SITE}`;

// ------------------------------------------------------------------ cálculo de carteira

function livreRisco() {
  const s = lerHistoricoLocal('CDI').series.CDI;
  return s?.d?.length ? s : { d: [], c: [] };
}

const FORA_DA_B3 = new Set(['CAIXA', 'CDI', 'BTC']);
const hojeSp = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).toISOString().slice(0, 10);

/** Rentabilidade e destaques de uma carteira, com o mesmo motor da tela. */
export async function resumoDaCarteira(carteira, transacoesDaBase, { meses = 6, cotar = cotacoesDaB3 } = {}) {
  const tx = transacoesDaBase.filter((t) => t.carteiraId === carteira.id).sort(ordenarPorData);
  if (!tx.length) return { carteira: carteira.nome, aviso: 'Carteira sem transações.' };
  const tickers = [...new Set(tx.map((t) => t.ticker).filter(Boolean))];
  const [bTicker, bNome] = BENCH[carteira.id] || [carteira.benchmarks?.[0] || 'BOVA11', carteira.benchmarks?.[0] || 'Ibovespa (BOVA11)'];
  const { series } = lerHistoricoLocal([...tickers, bTicker].join(','));
  // Cotação do dia na B3, como a tela; o que não negociou hoje fica no último fechamento.
  const daB3 = cotar ? (await cotar([...tickers, bTicker].filter((t) => !FORA_DA_B3.has(t)).join(',')).catch(() => ({ cotacoes: {} }))).cotacoes || {} : {};
  const aoVivo = Object.fromEntries(Object.entries(daB3).map(([t, q]) => [t, q.data?.regularMarketPrice]).filter(([, v]) => fin(v)));
  const cotacoes = {};
  for (const t of tickers) { const s = series[t]; const p = aoVivo[t] ?? s?.c?.at(-1); if (fin(p)) cotacoes[t] = { preco: p, data: aoVivo[t] ? hojeSp() : s.d.at(-1) }; }
  const c = consolidar(tx, cotacoes);
  const { pontos } = serieDiaria(tx, series, { precosAtuais: aoVivo });
  const hora = Object.values(daB3)[0]?.data?.regularMarketTime;
  if (pontos.length < 3) return { carteira: carteira.nome, aviso: 'Série curta demais para rentabilidade.' };
  let bench = series[bTicker] || { d: [], c: [] };
  // Benchmark de ETF ganha o ponto de hoje também, senão o mês compara a carteira de hoje com o índice de ontem.
  if (fin(aoVivo[bTicker]) && bench.d.at(-1) < hojeSp()) bench = { d: [...bench.d, hojeSp()], c: [...bench.c, aoVivo[bTicker]] };
  // Data real da base: o último pregão que algum papel da carteira tem no COTAHIST.
  const ultimoPregao = tickers.filter((t) => !FORA_DA_B3.has(t)).map((t) => series[t]?.d?.at(-1)).filter(Boolean).sort().at(-1);
  const ind = indicadores(pontos, bench, livreRisco());
  const ate = pontos.at(-1).dt;
  const cortes = [...new Set(tx.filter((t) => t.tipo === 'compra' || t.tipo === 'venda').map((t) => t.dt))].sort();
  const giro = CARTEIRAS_COM_GIRO_MENSAL.has(carteira.id);
  const janelas = giro ? retornosPorRebalanceamento(pontos, cortes) : retornosPorCalendario(pontos, ate);
  const dosBench = retornosDaSeriePorJanela(bench, janelas);
  const mensais = janelas.slice(-meses).map((j) => {
    const b = dosBench.find((x) => x.mes === j.mes);
    return { mes: j.mes, de: dataBr(j.de), ate: dataBr(j.ate), carteira: pct(j.retorno), benchmark: pct(b?.retorno), parcial: Boolean(j.parcial) };
  });
  const ano = ate.slice(0, 4);
  const fator = (lista) => lista.reduce((f, x) => f * (1 + (x || 0)), 1) - 1;
  const doAno = janelas.filter((j) => j.mes.startsWith(ano));
  const benchAno = dosBench.filter((j) => j.mes.startsWith(ano));
  // Contribuição do último mês FECHADO: a janela em curso pode ter dois ou três pregões.
  const ultima = janelas.filter((j) => !j.parcial).at(-1) || janelas.at(-1);
  const contrib = ultima ? contribuicaoPorAtivo(tx, series, { de: ultima.de, ate: ultima.ate }) : { itens: [] };
  const itens = [...(contrib.itens || [])].sort((x, y) => (y.contribuicao || 0) - (x.contribuicao || 0));
  const abertas = c.abertas.filter((p) => p.ticker !== 'CAIXA').sort((x, y) => (y.valorMercado || 0) - (x.valorMercado || 0));
  const total = c.patrimonio || abertas.reduce((s, p) => s + (p.valorMercado || 0), 0);
  const desde12 = new Date(Date.parse(ate) - 365 * 864e5).toISOString().slice(0, 10);
  const prov12 = proventosDetalhados(tx).lista.filter((p) => p.dt > desde12);
  return {
    carteira: carteira.nome, id: carteira.id,
    referencia: Object.keys(aoVivo).length ? `cotação da B3 de hoje${hora ? `, ${String(hora).slice(11, 16)}` : ''} (${abertas.filter((p) => fin(aoVivo[p.ticker])).length} de ${abertas.length} posições ao vivo; as outras no último fechamento)` : `fechamento de ${dataBr(ultimoPregao || ate)}`,
    benchmark: bNome, mesesSao: giro ? 'janelas entre rebalanceamentos (o mês leva o nome de quando começa)' : 'meses de calendário',
    patrimonio: reais(c.patrimonio), posicoes: abertas.length,
    retornoDesdeOInicio: pct(ind?.retornoTotal), inicio: dataBr(pontos[0].dt), benchmarkDesdeOInicio: pct(ind?.benchTotal),
    retornoNoAno: pct(fator(doAno.map((j) => j.retorno))), benchmarkNoAno: pct(fator(benchAno.map((j) => j.retorno))),
    retornoAnualizado: pct(ind?.retornoAnualizado), percentualDoCdi: pct(ind?.percentualDoCdi, 0),
    volatilidadeAnual: pct(ind?.volatilidade), sharpe: num(ind?.sharpe), beta: num(ind?.beta), drawdownMaximo: pct(ind?.drawdownMaximo),
    meses: mensais,
    ultimoMesFechado: ultima ? { mes: ultima.mes, de: dataBr(ultima.de), ate: dataBr(ultima.ate) } : null,
    maisContribuiuNoUltimoMes: itens.slice(0, 5).map((x) => ({ ticker: x.ticker, contribuicao: pct(x.contribuicao), retorno: pct(x.retorno) })),
    maisTirouNoUltimoMes: itens.slice(-5).reverse().filter((x) => (x.contribuicao || 0) < -5e-5).map((x) => ({ ticker: x.ticker, contribuicao: pct(x.contribuicao), retorno: pct(x.retorno) })),
    maioresPosicoes: abertas.slice(0, 12).map((p) => ({ ticker: p.ticker, peso: pct(total ? p.valorMercado / total : null, 1), valor: reais(p.valorMercado), resultadoTotal: pct(p.retornoTotalPct, 1) })),
    proventos12m: reais(prov12.reduce((s, p) => s + (p.total || 0), 0)),
    semPreco: c.semPreco,
  };
}

// ------------------------------------------------------------------ ações e indicadores

async function resumoDoAtivo(ticker) {
  const { responderAtivo } = await import('./_ativo-servico.js');
  const r = await responderAtivo({ ticker: String(ticker || '').toUpperCase().trim() });
  if (r.status !== 200) return { erro: r.body?.erro || `Sem dado de ${ticker}.` };
  const b = r.body; const l = b.linha || {}; const i = l.indicadores || {}; const ret = l.retornos || {}; const cs = b.ativo?.consenso || {};
  const v = b.ficha?.valuation || {};
  return {
    ticker: l.ticker || ticker, nome: l.nome, setor: [l.setor, l.subsetor, l.segmento].filter(Boolean).join(' · '), preco: num(l.preco), dataPreco: dataBr(b.dataPreco || l.dataPreco),
    valorDeMercado: reais(l.valorDeMercado),
    retornos: { mes: pct(ret.m1, 1), ano: pct(ret.ytd, 1), doze: pct(ret.a1, 1), cincoAnos: pct(ret.a5, 1) },
    multiplos: { pl: num(i.pl), pvp: num(i.pvp), evEbitda: num(i.evEbitda), dy: pct(i.dy) },
    rentabilidade: { roe: pct(i.roe, 1), roic: pct(i.roic, 1), margemLiquida: pct(i.margemLiquida, 1), margemEbitda: pct(i.margemEbitda, 1) },
    endividamento: { divLiqEbitda: num(i.divLiqEbitda), divLiqPl: num(i.divLiqPl) },
    crescimento: { cagrReceita5: pct(i.cagrReceita5, 1), cagrLucro5: pct(i.cagrLucro5, 1), payout: pct(i.payout, 0) },
    risco: { vol1a: pct(l.risco?.vol1a, 0), beta1a: num(l.risco?.beta1a), drawdownAtual: pct(l.risco?.drawdownAtual, 1), min52: num(l.risco?.min52), max52: num(l.risco?.max52) },
    scores: { piotroski: l.scores?.piotroski, altmanZona: l.scores?.altmanZona },
    consensoDasCasas: cs.casas ? { casas: cs.casas, compra: cs.compra, neutro: cs.neutro, venda: cs.venda, precoAlvoMediano: num(cs.alvoMediano), maisRecente: dataBr(cs.maisRecente) } : null,
    valuation: { graham: num(v.graham?.preco), bazin: num(v.bazin?.preco), historicoPl: num(v.historico?.preco), consenso: num(v.consenso?.preco) },
    avisos: [...(l.avisos || []), ...(b.multiplos?.lucroDistorcido ? ['Lucro dos 12 meses distorcido por trimestre extraordinário.'] : [])],
  };
}

async function buscarAtivo(texto) {
  const { responderAtivo } = await import('./_ativo-servico.js');
  const r = await responderAtivo({});
  const q = sem(texto);
  return (r.body?.busca || []).filter((x) => sem(x.t).includes(q) || sem(x.n).includes(q) || sem(x.p) === q).slice(0, 8).map((x) => ({ ticker: x.t, nome: x.n, setor: x.s }));
}

async function explicarIndicador(termo) {
  // O catálogo da tela importa módulos de interface; no servidor eles só precisam de um
  // `document` que não faz nada, porque aqui ninguém desenha.
  globalThis.document ??= { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; } };
  const [{ CATALOGO }, { TOPICOS }] = await Promise.all([import('../app/js/ativo/catalogo.js'), import('../app/js/ativo/aprender-conteudo.js')]);
  const q = sem(termo).replace(/[^a-z0-9]/g, '');
  const casa = (t) => sem(t).replace(/[^a-z0-9]/g, '');
  const ind = CATALOGO.filter((e) => casa(e.rotulo) === q || casa(e.chave) === q || casa(e.rotulo).includes(q) || (q.length > 3 && casa(e.explicacao).includes(q))).slice(0, 3)
    .map((e) => ({ indicador: e.rotulo, grupo: e.grupo, definicaoNoPrisma: e.explicacao, menorEMelhor: e.menorEhMelhor ?? null }));
  const top = TOPICOS.filter((t) => casa(t.nome).includes(q) || casa(t.id) === q || (t.relacionados || []).some((r) => casa(r) === q)).slice(0, 2)
    .map((t) => ({ topico: t.nome, oQueE: (t.oQueE || []).join(' ').slice(0, 900), comoLer: (t.comoLer || []).join(' ').slice(0, 700), armadilhas: (t.armadilhas || []).slice(0, 3), ondeVer: `Aprender, tópico #/aprender/${t.id}` }));
  return ind.length || top.length ? { indicadores: ind, aprender: top } : { aviso: `Não achei "${termo}" no catálogo do Prisma.` };
}

// ------------------------------------------------------------------ Brazil Wealth e mesa

async function macroECarta() {
  const { lerRegistros } = await import('./_bw-registros.js');
  const { lerPainel } = await import('./_bw.js');
  const p = await lerPainel().catch(() => null);
  const cartas = (await lerRegistros('bw:carta:')).filter((r) => /^bw:carta:\d{4}-\d{2}$/.test(r.id) && r.payload?.status === 'publicada').sort((a, b) => b.id.localeCompare(a.id));
  const c = cartas[0]?.payload;
  const v = (x) => (x && fin(x.valor) ? `${num(x.valor)}${x.data ? ` em ${dataBr(x.data)}` : ''}` : null);
  return {
    painel: p ? {
      referencia: dataBr(p.referencia), selic: v(p.juros?.selic), ipca12m: v(p.inflacao?.ipca12), dolar: v(p.cambio), ibovespa: v(p.bolsa),
      treasury10: v(p.internacional?.treasuries ? { valor: p.internacional.treasuries.serie?.at(-1)?.y10, data: p.internacional.treasuries.serie?.at(-1)?.data } : null),
      brent: v(p.internacional?.brent), dividaBrutaPib: v(p.fiscal?.dividaBruta), primario12m: v(p.fiscal?.primario12m),
    } : null,
    cartaVigente: c ? {
      mes: c.mes, publicadaEm: dataBr(String(c.publicadaEm || '').slice(0, 10)), tese: String(c.tese || '').replace(/\*/g, ''),
      scores: (c.grade?.classes || []).map((l) => ({ classe: l.classe, score: l.score, anterior: l.anterior ?? null })),
      pesosPorPerfil: c.alocacao?.pesos || null,
      temaEspecial: c.pauta?.especial ? { titulo: c.pauta.especial.titulo, porque: c.pauta.especial.porque } : null,
    } : null,
  };
}

function resumoDasIdeias(dados) {
  const ideias = (dados?.ideias || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
  return ideias.slice(0, 25).map((x) => ({
    data: dataBr(x.data), tipo: x.tipo, perfil: x.perfil,
    pernas: (x.pernas || []).map((p) => ({ ticker: p.ticker, nome: p.nome, lado: p.lado, entrada: p.entrada, stop: p.stop, alvo: p.alvo1, saida: p.fechamento ? { data: dataBr(p.fechamento.dt), retorno: pct(p.fechamento.retorno, 1), motivo: p.fechamento.motivo } : null })),
    resultado: fin(x.resultado) ? pct(x.resultado, 1) : null,
  }));
}

// ------------------------------------------------------------------ ferramentas

const obj = (props, req = Object.keys(props)) => ({ type: 'object', additionalProperties: false, properties: props, required: req });
const ACAO_BW = obj({ tipo: { type: 'string', enum: ['posicao', 'cliente', 'trecho', 'score', 'regra'] }, aid: { type: 'string' }, campo: { type: 'string' }, valor: { type: 'string' }, secao: { type: 'string' }, de: { type: 'string' }, para: { type: 'string' }, classe: { type: 'string' }, score: { type: 'string' } });

export const FERRAMENTAS = [
  { name: 'listar_carteiras', description: 'Carteiras que este login vê: id, nome e número de posições.', input_schema: obj({}) },
  { name: 'carteira', description: 'Rentabilidade e destaques de uma carteira: retorno do mês, do ano e desde o início contra o benchmark, últimos meses, risco, maiores posições, quem mais contribuiu e tirou no último mês.', input_schema: obj({ id: { type: 'string', description: 'id da carteira (de listar_carteiras ou da tela atual)' }, meses: { type: 'integer', description: 'quantos meses recentes listar, de 1 a 24' } }, ['id']) },
  { name: 'ativo', description: 'Ficha de uma ação, unit, BDR ou ETF: preço, retornos, múltiplos, rentabilidade, dívida, risco, consenso das casas de research e valuation.', input_schema: obj({ ticker: { type: 'string' } }) },
  { name: 'buscar_ativo', description: 'Acha o ticker pelo nome da empresa ("Rede D\'Or", "Nubank").', input_schema: obj({ texto: { type: 'string' } }) },
  { name: 'explicar_indicador', description: 'Definição de um indicador como o Prisma calcula, e o tópico do Aprender sobre ele (o que é, como ler, armadilhas).', input_schema: obj({ termo: { type: 'string', description: 'nome ou sigla: "P/L", "ROIC", "dívida líquida sobre EBITDA"' } }) },
  { name: 'macro_e_carta', description: 'Painel macro da Brazil Wealth (Selic, IPCA, dólar, Ibovespa, Treasury, Brent, fiscal) e a Carta Macro publicada mais recente (tese, scores, pesos por perfil).', input_schema: obj({}) },
  { name: 'trade_ideas', description: 'Operações recomendadas pela mesa, abertas e encerradas, com entrada, stop, alvo e saída.', input_schema: obj({}) },
  { name: 'regras_do_motor', description: 'Regras gravadas do motor da Brazil Wealth: tabela de tipos de ativo (classe, tributação, FGC), bandas da carta e do mandato, reserva mínima, custos, garantias, listas da casa, validade dos cartões e instruções, com o caminho de cada uma para alterar.', input_schema: obj({}) },
  { name: 'renda_fixa', description: 'Renda fixa da Brazil Wealth (tela Renda fixa): a prateleira do dia dos distribuidores (Safra, Ágora, BTG) com a taxa da ANBIMA da véspera ao lado, o nível do banco na lista da casa, o FGC e o balanço do grupo; e o mercado de crédito pela ANBIMA (prêmio mediano, mudança na semana, radar). Material de uso interno, não é para repassar ao cliente.', input_schema: obj({ categoria: { type: 'string', enum: ['credito', 'bancario', 'mercado'], description: 'credito (debênture, CRI, CRA), bancario (CDB, LCA, LCI, LF) ou mercado (só o termômetro e o radar)' }, indexador: { type: 'string', enum: ['%CDI', 'CDI+', 'IPCA+', 'Pré'] }, isento: { type: 'boolean' }, prazoAnosMin: { type: 'number' }, prazoAnosMax: { type: 'number' }, busca: { type: 'string', description: 'código, papel, emissor, banco ou ticker do grupo' }, incluirBancoSemNivel: { type: 'boolean', description: 'só se a pessoa pedir bancos fora da lista da casa; por padrão vêm só Tier 1 e 2' }, limite: { type: 'integer', description: 'de 1 a 20' } }) },
  { name: 'tela_bw', description: 'Conteúdo da proposta ou da carta aberta na tela (posições com AID, achados, custos; ou seções da carta). Só existe nas telas de proposta e de carta da BW.', input_schema: obj({}) },
  { name: 'responder', description: 'Resposta final à pessoa. Chame uma vez, por último.', input_schema: obj({ resposta: { type: 'string' }, acoes: { type: 'array', items: ACAO_BW, description: 'Só em proposta ou carta da BW, quando a pessoa pediu mudança.' } }) },
];

/** Recorta o resultado de ferramenta: resposta grande só encarece e não ajuda. */
const corte = (x, max = 9000) => { const t = JSON.stringify(x); return t.length > max ? `${t.slice(0, max)}…(cortado)` : t; };

/**
 * Responde uma pergunta. `rota` vem da tela: { view, carteira, alvo }. `bw`, quando a tela é uma
 * proposta ou carta, traz { tipo, contexto, validar } montados pela rota da BW.
 */
export async function responderPergunta({ token, pergunta, historico = [], rota = {}, fetchFn, cotar = cotacoesDaB3 }) {
  if (!temChave()) throw erro(503, 'Assistente indisponível: falta a chave da Anthropic no servidor.');
  const q = String(pergunta || '').trim();
  if (q.length < 2) throw erro(400, 'Escreva a pergunta.');
  if (q.length > 2000) throw erro(400, 'Pergunta longa demais: até 2.000 caracteres.');
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  if (autenticacaoConfigurada() && !usuario) throw erro(401, 'Faça login no Prisma.');
  const acesso = await acessoDe(usuario);
  if (acesso.bloqueado) throw erro(403, 'Seu acesso ao Prisma está suspenso.');
  const pode = (area) => acesso.admin || Boolean(acesso.areas?.[area]);
  let base = null;
  const lerCarteiras = async () => {
    if (!base) { const r = await lerBase({ token }); if (r.status !== 200) throw erro(r.status, r.body?.erro || 'Não consegui ler as carteiras.'); base = r.body; }
    return base;
  };

  // Tela de proposta ou carta: o contexto e a validação são os da BW, com a mesma trava de área.
  let bw = null;
  if (pode('bw') && (rota.view === 'bw-propostas' || rota.view === 'bw-carta') && rota.alvo) {
    const a = await import('./_bw-assistente.js');
    const { lerRegistro, lerRegistros } = await import('./_bw-registros.js');
    if (rota.view === 'bw-propostas') {
      const reg = await lerRegistro(`bw:proposta:${String(rota.alvo).replace(/[^a-z0-9-]/g, '')}`);
      if (reg) {
        const { seloDoBloco1, CLASSES } = await import('./_bwp-analise.js');
        const { SUBCLASSES, TIPOS_EMISSOR } = await import('./_bwp-leitura.js');
        const { PERFIS, OBJETIVOS } = await import('./_bwp.js');
        const p = reg.payload;
        const { analisar, cartaVigente } = await import('./_bwp.js');
        const analise = p.selo && seloDoBloco1(p).status === 'FECHA' ? await analisar(p, await cartaVigente()) : null;
        const dom = { classes: CLASSES, subclasses: SUBCLASSES, tiposEmissor: TIPOS_EMISSOR, perfis: PERFIS, objetivos: OBJETIVOS };
        bw = { tipo: 'proposta', contexto: a.contextoDaProposta(p, analise), validar: (x) => a.validarAcaoProposta(x, p, dom) };
      }
    } else if (/^\d{4}-\d{2}$/.test(rota.alvo)) {
      const reg = await lerRegistro(`bw:carta:${rota.alvo}`);
      if (reg) {
        const grupos = {};
        for (const r of await lerRegistros(`bw:carta:${rota.alvo}:`)) grupos[r.id.split(':').pop()] = r.payload;
        const publicada = reg.payload.status === 'publicada' && !reg.payload.importada;
        bw = { tipo: 'carta', contexto: a.contextoDaCarta(reg.payload, grupos), validar: (x) => (publicada ? { ...x, recusa: 'carta publicada não se altera' } : a.validarAcaoCarta(x, reg.payload, grupos)) };
      }
    }
  }

  const executar = async (nome, entrada) => {
    try {
      if (nome === 'listar_carteiras') {
        if (!pode('carteiras')) return { semAcesso: 'carteiras' };
        const b = await lerCarteiras();
        return (b.carteiras || []).map((c) => ({ id: c.id, nome: c.nome, posicoes: new Set((b.transacoes || []).filter((t) => t.carteiraId === c.id && t.ticker && t.ticker !== 'CAIXA').map((t) => t.ticker)).size }));
      }
      if (nome === 'carteira') {
        if (!pode('carteiras')) return { semAcesso: 'carteiras' };
        const b = await lerCarteiras();
        const c = (b.carteiras || []).find((x) => x.id === entrada.id || sem(x.nome) === sem(entrada.id));
        if (!c) return { erro: `Carteira "${entrada.id}" não existe ou este login não a vê.` };
        return await resumoDaCarteira(c, b.transacoes || [], { meses: Math.max(1, Math.min(24, Number(entrada.meses) || 6)), cotar });
      }
      if (nome === 'ativo') return pode('ativo') ? await resumoDoAtivo(entrada.ticker) : { semAcesso: 'ativo' };
      if (nome === 'buscar_ativo') return pode('ativo') ? await buscarAtivo(entrada.texto) : { semAcesso: 'ativo' };
      if (nome === 'explicar_indicador') return await explicarIndicador(entrada.termo);
      if (nome === 'macro_e_carta') return pode('bw') ? await macroECarta() : { semAcesso: 'bw' };
      if (nome === 'renda_fixa') { if (!pode('bw')) return { semAcesso: 'bw' }; const { consultarRendaFixa } = await import('./_bw-rf.js'); return consultarRendaFixa(entrada || {}); }
      if (nome === 'trade_ideas') {
        if (!pode('tradeIdeas')) return { semAcesso: 'tradeIdeas' };
        const r = await lerTradeIdeas({ token });
        return r.status === 200 ? resumoDasIdeias(r.body) : { erro: r.body?.erro };
      }
      if (nome === 'regras_do_motor') {
        if (!pode('bw')) return { semAcesso: 'bw' };
        const { regrasVigentes, regrasEmTexto } = await import('./_bw-regras.js');
        return regrasEmTexto(await regrasVigentes());
      }
      if (nome === 'tela_bw') return bw ? bw.contexto : { aviso: 'A tela atual não é uma proposta nem uma carta da BW, ou o login não tem acesso.' };
      return { erro: `Ferramenta desconhecida: ${nome}` };
    } catch (e) {
      return { erro: e.message };
    }
  };

  const tela = `TELA ATUAL: ${rota.view || 'início'}${rota.carteira ? ` · carteira "${rota.carteira}"` : ''}${rota.alvo ? ` · alvo "${rota.alvo}"` : ''}${bw ? ` · ${bw.tipo} da BW aberta (use tela_bw)` : ''}. Hoje: ${dataBr(new Date().toISOString().slice(0, 10))}.`;
  const conversa = (historico || []).slice(-6).map((h) => ({ role: h.quem === 'eu' ? 'user' : 'assistant', content: String(h.texto || '').slice(0, 1500) })).filter((m) => m.content);
  // A API exige começar pelo usuário e alternar papéis.
  while (conversa.length && conversa[0].role !== 'user') conversa.shift();
  let instrucao = '';
  let regrasAtuais = null;
  if (pode('bw')) { const { regrasVigentes } = await import('./_bw-regras.js'); regrasAtuais = await regrasVigentes(); instrucao = String(regrasAtuais.instrucoes?.carlos || '').trim(); }
  const r = await conversarComFerramentas({
    sistema: instrucao ? `${SISTEMA}\n\nINSTRUÇÕES DA CASA (editáveis em Regras)\n${instrucao}` : SISTEMA, modelo: MODELO, esforco: 'low', maxTokens: 4000, maxRodadas: MAX_RODADAS, fetchFn,
    ferramentas: FERRAMENTAS.filter((f) => f.name !== 'tela_bw' || bw),
    mensagens: [...conversa, { role: 'user', content: `${tela}\n\n${q}` }],
    executar: async (nome, entrada) => { const x = await executar(nome, entrada); return typeof x === 'string' ? x.slice(0, 24000) : corte(x); },
    final: 'responder', rotulo: { origem: 'carlos', usuario: usuario?.email || null },
  });
  const fim = r.final || { resposta: r.texto || 'Não consegui montar a resposta.', acoes: [] };
  const { aplicarCaminho } = await import('./_bw-regras.js');
  // Mudança de regra vale em qualquer tela, para quem tem a área BW; o resto é da proposta ou carta aberta.
  const acoes = (fim.acoes || []).slice(0, 12).map((a) => {
    if (a.tipo === 'regra') {
      if (!regrasAtuais) return { ...a, recusa: 'sem acesso às regras da Brazil Wealth' };
      const x = aplicarCaminho(regrasAtuais, a.campo, a.valor);
      return x.recusa ? { ...a, recusa: x.recusa } : { tipo: 'regra', campo: a.campo, valor: a.valor, descricao: x.descricao };
    }
    return bw ? bw.validar(a) : { ...a, recusa: 'abra a proposta ou a carta para mudar o conteúdo dela' };
  });
  return { resposta: String(fim.resposta || '').trim(), acoes, tipoBw: bw?.tipo || null, ferramentas: r.chamadas, custo: r.custo, modelo: r.modelo };
}
