// Renda fixa pela ANBIMA (api/_rf-anbima.js): leitura dos arquivos diários e as contas do termômetro, do radar e das
// emissoras da tela #/bw-rf. As linhas abaixo são do arquivo público da ANBIMA de 19/11/2026 (debêntures e títulos
// públicos) e da curva zero do mesmo dia, encurtadas; o resto é montado para isolar cada regra.
import test from 'node:test';
import assert from 'node:assert/strict';
import { numeroBr, dataIso, lerIndice, lerDebentures, lerTitulosPublicos, lerEttj, naEttj, premioDe, variacaoDePreco, montarDia, termometro, radar, emissoras, chaveDeNome } from '../api/_rf-anbima.js';

const CAB_DB = 'ANBIMA - Associação Brasileira das Entidades dos Mercados Financeiro e de Capitais\n\nCódigo@Nome@Repac./  Venc.@Índice/ Correção@Taxa de Compra@Taxa de Venda@Taxa Indicativa@Desvio Padrão@Intervalo Indicativo Minimo@Intervalo Indicativo Máximo@PU@% PU Par / % VNE@Duration@% Reune@Referência NTN-B';
const RSAN26 = 'RSAN26@COMPANHIA RIOGRANDENSE DE SANEAMENTO - CORSAN (*)@15/09/2039@IPCA + 7,4224%@10,9958@10,3768@10,6737@0,3922@10,2815@11,066@889,127597@79,4573@1876,33@35@15/05/2037';
const AALM12 = 'AALM12@AURA ALMAS MINERACAO S.A. (*)@02/10/2030@DI + 1,6%@1,0232@0,8@0,9008@0,027@0,8738@0,928@1032,296667@101,3614@494,36@50@';
const RECV21 = 'RECV21@PETRORECONCAVO S.A.@15/05/2031@PREFIXADO 12,8886%@--@--@16,2396@0,8028@15,4369@17,0425@921,272035@91,9943@713,92@@';
const BHIAA0 = 'BHIAA0@GRUPO CASAS BAHIA S.A. (*) (**)@28/11/2050@100% do DI@--@--@--@--@--@--@0,391724@27,75@N/D@@';
const MS = 'ANBIMA\n\nTitulo@Data Referencia@Codigo SELIC@Data Base/Emissao@Data Vencimento@Tx. Compra@Tx. Venda@Tx. Indicativas@PU@Desvio padrao\nNTN-B@20261119@760199@20000715@20370515@7,86@7,83@7,847@4400,1@0\nLTN@20261119@100000@20250110@20270401@13,9279@13,886@13,9123@955,038091@0,01';
const ETTJ = '19/11/2026;Beta 1;Beta 2\nPREFIXADOS;0,149;-0,01\n\nETTJ Inflação Implicita (IPCA)\nVertices;ETTJ IPCA;ETTJ PREF;Inflação Implícita\n504;7,4835;15,2958;7,2683\n756;7,8339;15,5826;7,1857\n1008;7,9;15,7;7,2\n';

test('números e datas no formato da ANBIMA', () => {
  assert.equal(numeroBr('1.032,2967'), 1032.2967);
  assert.equal(numeroBr('10,6737'), 10.6737);
  assert.equal(numeroBr('--'), null);
  assert.equal(numeroBr('N/D'), null);
  assert.equal(dataIso('15/09/2039'), '2039-09-15');
  assert.equal(dataIso('20370515'), '2037-05-15');
  assert.deepEqual(lerIndice('IPCA + 7,4224%'), { indice: 'IPCA', cupom: 7.4224 });
  assert.deepEqual(lerIndice('DI + 1,6%'), { indice: 'DI', cupom: 1.6 });
  assert.deepEqual(lerIndice('100% do DI'), { indice: '%DI', cupom: 100 });
  assert.deepEqual(lerIndice('PREFIXADO 12,8886%'), { indice: 'PRE', cupom: 12.8886 });
});

test('linha de debênture: taxa indicativa, duration em dias úteis, NTN-B de referência e marcas da ANBIMA', () => {
  const [d, sem] = lerDebentures(`${CAB_DB}\n${RSAN26}\n${BHIAA0}`);
  assert.equal(d.codigo, 'RSAN26');
  assert.equal(d.emissor, 'COMPANHIA RIOGRANDENSE DE SANEAMENTO - CORSAN');
  assert.equal(d.marcas, '(*)');
  assert.equal(d.indicativa, 10.6737);
  assert.equal(d.duracaoDu, 1876.33);
  assert.equal(d.puPar, 79.4573);
  assert.equal(d.refNtnb, '2037-05-15');
  assert.equal(sem.indicativa, null, 'papel sem taxa (Casas Bahia) não vira zero');
  assert.equal(lerTitulosPublicos(MS).find((t) => t.titulo === 'NTN-B').indicativa, 7.847);
  assert.equal(lerEttj(ETTJ).data, '2026-11-19');
  assert.equal(lerEttj(ETTJ).vertices.length, 3);
});

test('prêmio: IPCA sobre a NTN-B de referência do mesmo dia; DI+ é a própria taxa; prefixado contra a curva pré', () => {
  const dia = montarDia({ data: '2026-11-19', db: `${CAB_DB}\n${RSAN26}\n${AALM12}\n${RECV21}\n${BHIAA0}`, ms: MS, ettj: ETTJ });
  const p = Object.fromEntries(dia.papeis.map((x) => [x.codigo, x]));
  assert.ok(Math.abs(p.RSAN26.spread - (10.6737 - 7.847)) < 1e-9);
  assert.equal(p.RSAN26.referenciaPor, 'NTN-B 2037-05-15');
  assert.equal(p.AALM12.spread, 0.9008);
  // RECV21: 713,92 du fica entre os vértices 504 e 756 da curva pré.
  const curva = naEttj(lerEttj(ETTJ).vertices, 713.92, 'pre');
  assert.ok(curva > 15.2958 && curva < 15.5826);
  assert.ok(Math.abs(p.RECV21.spread - (16.2396 - curva)) < 1e-9);
  assert.equal(p.BHIAA0.spread, null);
  // Sem a NTN-B de referência no arquivo do dia, vale a curva IPCA na duration, e a origem fica dita.
  const semRef = premioDe({ indice: 'IPCA', indicativa: 8, refNtnb: '2045-05-15', duracaoDu: 756 }, { ntnb: new Map(), ettj: lerEttj(ETTJ) });
  assert.equal(semRef.referenciaPor, 'ETTJ IPCA');
  assert.ok(Math.abs(semRef.spread - (8 - 7.8339)) < 1e-9);
});

test('variação de preço pela duration modificada: a Safra 62 bps abaixo da ANBIMA na RSAN26 são uns 4% de preço', () => {
  const v = variacaoDePreco(1876.33, 10.6737, -0.6237);
  assert.ok(v > 4 && v < 4.4, `esperava perto de 4,2%, deu ${v}`);
  assert.ok(variacaoDePreco(1876.33, 10.6737, 0.5) < 0, 'taxa que sobe derruba o preço');
});

const dia = (data, papeis) => ({ data, papeis });
const p = (codigo, spread, extra = {}) => ({ codigo, emissor: extra.emissor || 'EMISSORA S.A.', indice: 'IPCA', indicativa: 7 + spread, spread, duracaoDu: 1260, ...extra });

test('termômetro: a variação compara as mesmas debêntures, e papel que entra no arquivo não mexe nela', () => {
  const d1 = dia('2026-11-18', [p('A', 0.5), p('B', 1.0)]);
  const d2 = dia('2026-11-19', [p('A', 0.6), p('B', 1.1), p('NOVA', 5.0)]);
  const t = termometro([d1, d2]);
  assert.equal(t.serie[1].IPCA.n, 3);
  assert.equal(t.serie[1].IPCA.mediana, 1.1, 'o nível do dia inclui a nova');
  assert.equal(t.mudancas.IPCA.dia.n, 2);
  assert.ok(Math.abs(t.mudancas.IPCA.dia.mediana - 0.1) < 1e-9, 'a variação, não');
});

test('radar: a NTN-B subir e a debênture subir junto não é piora de crédito', () => {
  const antes = dia('2026-11-18', [p('JUNTO', 1.0), p('PIOROU', 1.0)]);
  // JUNTO: taxa +0,20 e referência +0,20, prêmio parado. PIOROU: prêmio +0,80.
  const depois = dia('2026-11-19', [{ ...p('JUNTO', 1.0), indicativa: 8.2 }, p('PIOROU', 1.8)]);
  const r = radar([antes, depois], { janela: 1 });
  assert.deepEqual(r.piora.map((x) => x.codigo), ['PIOROU']);
  assert.ok(r.piora[0].precoPeloPremio < 0);
  assert.equal(r.melhora.length, 0);
});

test('emissoras: fatos por emissora e o grupo só pela tabela conferida à mão', () => {
  const d1 = dia('2026-10-26', [p('X1', 1.0, { emissor: 'ENERGISA MATO GROSSO - DISTRIBUIDORA DE ENERGIA S.A. (*)' })]);
  const d2 = dia('2026-11-19', [p('X1', 1.2, { emissor: 'ENERGISA MATO GROSSO - DISTRIBUIDORA DE ENERGIA S.A.' }), p('X2', 0.8, { emissor: 'ENERGISA MATO GROSSO - DISTRIBUIDORA DE ENERGIA S.A.', indice: 'DI' }), p('Y1', 2, { emissor: 'SEM GRUPO S.A.' })]);
  const grupos = new Map([[chaveDeNome('ENERGISA MATO GROSSO - DISTRIBUIDORA DE ENERGIA S.A.'), { ticker: 'ENGI11', relacao: 'grupo' }]]);
  const e = emissoras([d1, d2], { grupos });
  const eng = e.find((x) => x.grupo);
  assert.equal(eng.series, 2);
  assert.equal(eng.grupo.ticker, 'ENGI11');
  assert.ok(Math.abs(eng.porIndice.IPCA.desdeInicio - 0.2) < 1e-9);
  assert.equal(e.find((x) => x.emissor === 'SEM GRUPO S.A.').grupo, null);
});
