// Juros, Economia e Mercados do site: o extrator do painel macro, o coletor de mercados e as contas sem tela das páginas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filtrar, LISTA_JUROS, LISTA_ECONOMIA, montarDi, vencimentoDoDi, taxasDoTesouro } from '../scripts/site-macro.mjs';
import { velasDoGrafico, lerAnoDaB3, codificar, decodificar, arredondar, resumo, dataNoFuso, ATIVOS } from '../scripts/site-mercados.mjs';
import '../research/macro.js';
import '../research/mercados.js';

const { PrismaMacro: MAC, PrismaMercados: MER } = globalThis;

test('o extrator só passa os campos da lista: conta da casa e o que não está nela ficam de fora', () => {
  const macro = {
    juros: { selic: { valor: 13.75, fonte: 'BCB' }, curvaAtual: { data: '2026-11-24', vertices: [] } },
    bolsa: { valuation: { pl: 9.6, fonte: 'Cálculo Prisma' } },
    inflacao: { ipca12: { valor: 4.63 }, segredo: { valor: 1 } },
    carta: { tese: 'não pode sair' },
  };
  const j = filtrar(macro, LISTA_JUROS);
  assert.deepEqual(Object.keys(j), ['juros']);
  assert.equal(j.juros.selic.valor, 13.75);
  const e = filtrar(macro, LISTA_ECONOMIA);
  assert.equal(e.inflacao.ipca12.valor, 4.63);
  assert.equal(e.inflacao.segredo, undefined);
  assert.equal(e.bolsa, undefined);
  assert.equal(e.carta, undefined);
  // Nenhum caminho das listas aponta para o bloco da bolsa (P/L do Ibovespa é conta da casa).
  assert.ok(![...LISTA_JUROS, ...LISTA_ECONOMIA].some((c) => c.startsWith('bolsa.')));
});

test('DI: vencimento pelo código, curva de uma semana antes pelo arquivo', () => {
  assert.equal(vencimentoDoDi('DI1F31'), '2031-01');
  assert.equal(vencimentoDoDi('DI1N27'), '2027-07');
  assert.equal(vencimentoDoDi('XPTO'), null);
  const dias = [
    { data: '2026-11-04', contratos: { DI1F31: 14.99, DI1F27: 13.6 } },
    { data: '2026-11-17', contratos: { DI1F31: 15.03, DI1F27: 13.68 } },
    { data: '2026-11-24', contratos: { DI1F31: 15.155, DI1F27: 13.684 } },
  ];
  const di = montarDi(dias);
  assert.equal(di.hoje.data, '2026-11-24');
  assert.equal(di.semana.data, '2026-11-17');
  assert.equal(di.mes, null, 'arquivo com 20 dias não tem a curva de um mês antes');
  assert.deepEqual(di.contratos.map((x) => x.c), ['DI1F27', 'DI1F31']);
  assert.deepEqual(di.serie.at(-1), ['2026-11-24', 13.684, 15.155]);
});

test('Tesouro: só título vivo, com a série de taxa a partir da primeira data que ele tem', () => {
  const csv = 'Tipo Titulo;Data Vencimento;Data Base;Taxa Compra Manha;Taxa Venda Manha\n'
    + 'Tesouro Selic;01/03/2027;18/11/2026;0,03;0,04\nTesouro Selic;01/03/2027;19/11/2026;0,04;0,05\n'
    + 'Tesouro Prefixado;01/01/2026;19/11/2026;13,9;14\nTesouro IPCA+;15/05/2035;19/11/2026;7,5;7,6\n';
  const h = taxasDoTesouro(csv, { desde: '2026-01-01', hoje: '2026-11-25' });
  assert.deepEqual(h.datas, ['2026-11-18', '2026-11-19']);
  assert.equal(h.titulos.length, 2, 'o prefixado de 2026 já venceu');
  const ipca = h.titulos.find((t) => t.titulo === 'Tesouro IPCA+');
  assert.equal(ipca.i, 1);
  assert.deepEqual(ipca.v, [7.5]);
  const s = MAC.serieDoTitulo(h, 'Tesouro Selic', '2027-03-01');
  assert.deepEqual(s, { d: ['2026-11-18', '2026-11-19'], v: [0.03, 0.04] });
});

test('velas do Yahoo: a data é a da bolsa de lá e só a última vela, a do pregão em curso, sai', () => {
  // Tóquio: a vela começa às 0h UTC (9h de lá); Nova York: o Brent de ontem continua dentro do período "regular".
  const t = (iso) => Date.parse(iso) / 1000;
  const json = (fuso, ts, close, reg) => ({ chart: { result: [{ meta: { exchangeTimezoneName: fuso, currentTradingPeriod: { regular: reg }, currency: 'USD' }, timestamp: ts, indicators: { quote: [{ open: close, high: close, low: close, close }] } }] } });
  const n225 = velasDoGrafico(json('Asia/Tokyo', [t('2026-11-19T00:00:00Z'), t('2026-11-20T00:00:00Z'), t('2026-11-25T00:00:00Z')], [59444, 56436, 56870], { start: t('2026-11-25T00:00:00Z'), end: t('2026-11-25T06:30:00Z') }), t('2026-11-25T01:00:00Z'));
  assert.deepEqual(n225.dias.map((x) => x.d), ['2026-11-19', '2026-11-20']);
  const brent = velasDoGrafico(json('America/New_York', [t('2026-11-23T05:00:00Z'), t('2026-11-24T05:00:00Z'), t('2026-11-25T01:53:51Z')], [89.37, 91.4, 88.14], { start: t('2026-11-24T05:00:00Z'), end: t('2026-11-25T03:59:00Z') }), t('2026-11-25T02:00:00Z'));
  assert.deepEqual(brent.dias.map((x) => [x.d, x.c]), [['2026-11-23', 89.37], ['2026-11-24', 91.4]]);
  assert.equal(dataNoFuso(Date.parse('2026-11-23T15:00:00Z'), 'Asia/Tokyo'), '2026-11-24');
});

test('índice da B3: tabela dia x mês do download anual', () => {
  const texto = 'Dia;Jan;Fev;Mar;Abr;Mai;Jun;Jul;Ago;Set;Out;Nov;Dez\n2;3.467,64;;;;;;;;;;;\n1;;3.500,10;;;;;;;;;;\nMÍNIMO;1;2;\n';
  assert.deepEqual(lerAnoDaB3(texto, 2026), [{ d: '2026-01-02', c: 3467.64 }, { d: '2026-02-01', c: 3500.1 }]);
});

test('arquivo do ativo: codificar e decodificar devolvem as mesmas velas; série só de fechamento não leva velas', () => {
  const dias = [{ d: '2026-11-20', o: 1, h: 2, l: 0.5, c: 1.5 }, { d: '2026-11-23', o: 1.5, h: 1.6, l: 1.4, c: 1.45 }];
  const arq = codificar(dias, { id: 'X' });
  assert.deepEqual(arq.dd, [0, 3]);
  assert.deepEqual(decodificar(arq).map((x) => x.d), ['2026-11-20', '2026-11-23']);
  const cli = MER.decodificar(arq);
  assert.equal(cli.soFechamento, false);
  assert.deepEqual(cli.h, [2, 1.6]);
  const so = codificar([{ d: '2026-11-20', c: 5 }, { d: '2026-11-21', c: 6 }], {});
  assert.equal(so.o, undefined);
  assert.equal(MER.decodificar(so).soFechamento, true);
});

test('arredondar guarda o iene e o Dow com algarismos de sobra', () => {
  assert.equal(arredondar(0.037282449), 0.0372824);
  assert.equal(arredondar(50018.71234), 50018.7);
  assert.equal(arredondar(5.928312), 5.92831);
});

test('resumo: variação do dia, no ano contra o último fechamento do ano anterior e 12 meses', () => {
  const dias = [{ d: '2025-11-24', c: 100 }, { d: '2025-12-31', c: 110 }, { d: '2026-11-23', c: 120 }, { d: '2026-11-24', c: 132 }];
  const r = resumo({ id: 'X', n: 'X', g: 'globais', u: 'pontos' }, dias);
  assert.ok(Math.abs(r.d1 - 0.1) < 1e-12);
  assert.ok(Math.abs(r.ret.ano - 0.2) < 1e-12);
  assert.ok(Math.abs(r.ret.a1 - 0.32) < 1e-12);
});

test('catálogo: ids únicos e cada ativo com uma fonte', () => {
  const ids = ATIVOS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const a of ATIVOS) assert.ok(a.y || a.b3 || a.bcb, a.id);
});

test('curva: interpolação nos vértices e nada fora dela', () => {
  const v = [{ anos: 1, pre: 14 }, { anos: 2, pre: 15 }, { anos: 5, pre: 15.6 }];
  assert.equal(MAC.naCurva(v, 1.5, 'pre'), 14.5);
  assert.equal(MAC.naCurva(v, 5, 'pre'), 15.6);
  assert.equal(MAC.naCurva(v, 10, 'pre'), null);
  assert.equal(MAC.bps(15.155, 15.03), 13);
  assert.equal(MAC.rotuloDi('DI1F31'), 'jan/31');
});

test('Tesouro do dia agrupado pelo tipo, na ordem de sempre, com a taxa da semana anterior', () => {
  const g = MAC.tesouroPorTipo({
    titulos: [{ titulo: 'Tesouro IPCA+', vencimento: '2035-05-15', taxaCompra: 7.5 }, { titulo: 'Tesouro Selic', vencimento: '2029-03-01', taxaCompra: 0.1 }, { titulo: 'Tesouro Selic', vencimento: '2027-03-01', taxaCompra: 0.03 }],
    titulosSemanaAntes: [{ titulo: 'Tesouro IPCA+', vencimento: '2035-05-15', taxaCompra: 7.4 }],
  });
  assert.deepEqual(g.map((x) => x.tipo), ['Tesouro Selic', 'Tesouro IPCA+']);
  assert.deepEqual(g[0].titulos.map((x) => x.vencimento), ['2027-03-01', '2029-03-01']);
  assert.equal(g[1].titulos[0].antes.taxaCompra, 7.4);
});

test('busca dos mercados: código, nome e o grupo inteiro por palavra', () => {
  const ativos = [{ id: 'SPX', y: '^GSPC', n: 'S&P 500', g: 'globais', sub: 'As 500 maiores' }, { id: 'USDBRL', y: 'BRL=X', n: 'Dólar', g: 'cambio', sub: 'Real por dólar' }, { id: 'OURO', y: 'GC=F', n: 'Ouro', g: 'commodities', sub: 'COMEX' }];
  assert.equal(MER.achar('dolar', 6, ativos)[0].id, 'USDBRL');
  assert.equal(MER.achar('ouro', 6, ativos)[0].exata, true);
  assert.deepEqual(MER.achar('câmbio', 6, ativos).map((a) => a.id), ['USDBRL']);
  assert.deepEqual(MER.achar('gspc', 6, ativos).map((a) => a.id), ['SPX']);
  assert.deepEqual(MER.achar('', 6, ativos), []);
});
