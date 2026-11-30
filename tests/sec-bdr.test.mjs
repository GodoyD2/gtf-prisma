import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerForm4, nomeNatural, contextos, quebraQueFecha, receitaPorSegmento, rotulos, rotuloDoMembro, relatoriosQueValem, nomeParecido, acharCusip, dataSec } from '../scripts/_sec-bdr.mjs';
import '../research/sec-bdr.js';
const { gestora, secao } = globalThis.PrismaSecBdr;
const tx = (c, d, q, p) => `<nonDerivativeTransaction><transactionDate><value>${d}</value></transactionDate><transactionCoding><transactionCode>${c}</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>${q}</value></transactionShares><transactionPricePerShare><value>${p}</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction>`;
const f4 = (t) => `<ownershipDocument><documentType>4</documentType><issuer><issuerCik>0000000123</issuerCik></issuer><reportingOwner><reportingOwnerId><rptOwnerName>Silva Ana B.</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isDirector>true</isDirector><isOfficer>1</isOfficer><officerTitle>CFO &amp; EVP</officerTitle></reportingOwnerRelationship></reportingOwner><aff10b5One>1</aff10b5One><nonDerivativeTable>${t}</nonDerivativeTable></ownershipDocument>`;
test('Formulário 4: só P e S, somados por dia, com o plano e o cargo', () => {
  const r = lerForm4(f4(tx('S', '2026-11-19', 10, 5) + tx('S', '2026-11-19', 10, 7) + tx('F', '2026-11-19', 99, 5) + tx('P', '2026-11-18', 1, 5) + tx('S', '2026-11-17', 5, '')), 123);
  assert.deepEqual(r.linhas, [{ d: '2026-11-19', l: 'S', q: 20, v: 120 }, { d: '2026-11-18', l: 'P', q: 1, v: 5 }]);
  assert.equal(r.plano, true); assert.equal(r.papel, 'CFO & EVP, conselho'); assert.equal(nomeNatural(r.nome), 'Ana B. Silva');
});
test('Formulário 4 de outra companhia, ou que não é 4, não entra', () => { assert.equal(lerForm4(f4(''), 999), null); assert.equal(lerForm4('<html/>', 123), null); });
test('razão social não é invertida', () => { assert.equal(nomeNatural('BERKSHIRE HATHAWAY INC'), 'BERKSHIRE HATHAWAY INC'); assert.equal(nomeNatural('Huang Jen Hsun'), 'Jen Hsun Huang'); assert.equal(nomeNatural('Musk Elon Jr'), 'Elon Musk Jr'); });
test('quebra: o maior conjunto que soma o total, sem contar o grupo e as partes', () => {
  const q = quebraQueFecha([{ m: 'grupo', v: 60 }, { m: 'a', v: 40 }, { m: 'b', v: 20 }, { m: 'c', v: 40 }], 100);
  assert.deepEqual(q.map((x) => x.m).sort(), ['a', 'b', 'c']);
  assert.equal(quebraQueFecha([{ m: 'a', v: 40 }, { m: 'b', v: 20 }], 100), null);
});
test('quebra: coincidência com o grupo e as partes dele não vale, e a folga é só a do arredondamento', () => {
  const q = quebraQueFecha([{ m: 'software', v: 50e9 }, { m: 'suporte', v: 30e9 }, { m: 'licenca', v: 20e9 }, { m: 'nuvem', v: 100.1e9 }, { m: 'outro', v: 7e9 }], 157.1e9);
  assert.deepEqual(q.map((x) => x.m).sort(), ['licenca', 'nuvem', 'outro', 'suporte']);
  assert.equal(quebraQueFecha([{ m: 'a', v: 60e9 }, { m: 'b', v: 39.8e9 }], 100e9).length, 2);
  assert.equal(quebraQueFecha([{ m: 'a', v: 60e9 }, { m: 'b', v: 39e9 }], 100e9), null);
});
const ctx = (id, ate, dim = '') => `<context id="${id}"><entity>${dim}</entity><period><startDate>${Number(ate.slice(0, 4)) - 1}-12-31</startDate><endDate>${ate}</endDate></period></context>`;
const mem = (e, m) => `<segment><xbrldi:explicitMember dimension="us-gaap:${e}">${m}</xbrldi:explicitMember></segment>`;
const op = '<segment><xbrldi:explicitMember dimension="srt:ConsolidationItemsAxis">us-gaap:OperatingSegmentsMember</xbrldi:explicitMember><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:BMember</xbrldi:explicitMember></segment>';
const rec = (c, v, k = 'Revenues') => `<us-gaap:${k}
      contextRef="${c}" unitRef="usd" decimals="-6">${v}</us-gaap:${k}>`;
test('receita por segmento: fecha com o total, com o ano anterior; eixo que não fecha não sai', () => {
  const x = ctx('t', '2025-12-31') + ctx('u', '2024-12-31') + ctx('a', '2025-12-31', mem('StatementBusinessSegmentsAxis', 'x:AMember')) + ctx('a0', '2024-12-31', mem('StatementBusinessSegmentsAxis', 'x:AMember')) + ctx('b', '2025-12-31', op) + ctx('g', '2025-12-31', mem('StatementGeographicalAxis', 'country:US'))
    + rec('t', 100) + rec('u', 80) + rec('a', 70) + rec('a0', 50) + rec('b', 30) + rec('g', 55);
  assert.equal(contextos(x).size, 6);
  const r = receitaPorSegmento(x);
  assert.equal(r.fim, '2025-12-31'); assert.equal(r.moeda, 'USD');
  assert.deepEqual(r.segmento, [{ m: 'x:AMember', v: 70, antes: 50 }, { m: 'x:BMember', v: 30, antes: null }]); assert.equal(r.regiao, undefined);
});
test('rótulos: o curto vence, sem [Member]; país e região em português', () => {
  const lab = rotulos('<link:loc xlink:label="l1" xlink:href="x.xsd#nvda_DataCenterMember"/><link:labelArc xlink:from="l1" xlink:to="r1"/><link:label xlink:label="r1" xlink:role="http://x/role/label">Data Center Long [Member]</link:label><link:label xlink:label="r1" xlink:role="http://x/role/terseLabel">Data Center &amp; AI</link:label>');
  assert.equal(rotuloDoMembro('nvda:DataCenterMember', lab), 'Data Center & AI'); assert.equal(rotuloDoMembro('country:TW', lab), 'Taiwan'); assert.equal(rotuloDoMembro('srt:EuropeMember', lab), 'Europa'); assert.equal(rotuloDoMembro('x:CloudServicesMember', lab), 'Cloud Services');
});
test('13F: vale o último relatório inteiro e os acréscimos depois dele', () => {
  const s = (a, d, t = '13F-HR') => ({ ACCESSION_NUMBER: a, CIK: '1', SUBMISSIONTYPE: t, PERIODOFREPORT: '30-JUN-2026', data: d });
  const capas = new Map([['a', { FILINGMANAGER_NAME: 'G' }], ['b', { AMENDMENTTYPE: 'RESTATEMENT', FILINGMANAGER_NAME: 'G' }], ['c', { AMENDMENTTYPE: 'NEW HOLDINGS', FILINGMANAGER_NAME: 'G' }]]);
  assert.deepEqual([...relatoriosQueValem([s('a', '2026-08-01'), s('b', '2026-08-05', '13F-HR/A'), s('c', '2026-08-09', '13F-HR/A')], capas, '30-JUN-2026').keys()], ['b', 'c']);
  assert.equal(relatoriosQueValem([s('a', '2026-08-01')], capas, '31-MAR-2026').size, 0);
});
test('CUSIP pelo nome e pelo preço do fim do trimestre', () => {
  assert.ok(nomeParecido('NVIDIA CORPORATION', 'NVIDIA CORP')); assert.ok(!nomeParecido('NVIDIA CORP', 'NETFLIX INC'));
  const c = [{ cusip: '1', nome: 'ALPHABET INC', preco: 180, acoes: 5 }, { cusip: '2', nome: 'ALPHABET INC', preco: 181.5, acoes: 9 }, { cusip: '3', nome: 'OUTRA', preco: 180, acoes: 99 }];
  assert.equal(acharCusip('Alphabet Inc.', 180, c), '2'); assert.equal(acharCusip('Alphabet Inc.', 300, c), null);
});
test('nome em caixa alta vira nome próprio; nome invertido do 13F', () => { assert.equal(nomeNatural('IGER ROBERT A'), 'Robert A Iger'); assert.ok(nomeParecido('DISNEY WALT CO', 'Walt Disney Co')); assert.ok(!nomeParecido('WALMART INC', 'Walt Disney Co')); });
test('data da SEC', () => { assert.equal(dataSec('30-JUN-2026'), '2026-06-30'); assert.equal(dataSec('x'), null); });

test('nome da gestora sem a forma jurídica e sem caixa alta', () => { assert.equal(gestora('VANGUARD CAPITAL MANAGEMENT LLC'), 'Vanguard Capital Management'); assert.equal(gestora('BlackRock, Inc.'), 'BlackRock'); assert.equal(gestora('FMR LLC'), 'FMR'); assert.equal(gestora('JPMORGAN CHASE & CO'), 'JPMorgan Chase & Co'); assert.equal(gestora('BANK OF AMERICA CORP /DE/'), 'Bank of America'); });
test('seção: o texto da SEC é escapado, link só para a SEC, sem dado não há seção', () => {
  const dd = { esc: (s) => String(s).replace(/</g, '&lt;'), num: (v, c) => v.toFixed(c), dataBr: (d) => d };
  assert.equal(secao({ t: 'X', em: '2026-11-30' }, dd), '');
  const z = { v: 0, n: 0 }; const h = secao({ t: 'X', em: '2026-11-30', neg: { l: [['2026-11-01', 'S', 1, 5e6, '<b>', 'CEO', 1, 'javascript:x']], v3: z, c3: z, v12: z, c12: z, completo: true } }, dd);
  assert.ok(h.includes('&lt;b>') && !h.includes('javascript:')); assert.ok(/Venda<span[^>]*>plano</.test(h));
});
