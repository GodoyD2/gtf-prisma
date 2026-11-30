// IF.data por banco (scripts/_bancos-bacen.mjs), com Itaú e Nu de 06/2024 a 06/2026 lidos da API em 30/11/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ligarBanco, trimestreDoBanco, serieDoBanco, mediana, amAntes, NOVO } from '../scripts/_bancos-bacen.mjs';
import { balancoDoBdr, BDRS_DA_CVM } from '../scripts/historico-balancos.mjs';
import '../research/bancos-bacen.js';

const F = JSON.parse(fs.readFileSync(new URL('./fixtures/ifdata-bancos.json', import.meta.url)));
const serie = (pru, fi) => serieDoBanco(Object.keys(F.bases).sort().map((am) => { const d = F.bases[am]; return trimestreDoBanco(am, d[`1-${pru}`], am >= NOVO ? d[`1-${pru}`] : d[`2-${fi}`], F.nomes); }));
const itau = serie('C0080099', 'C0010069'); const nu = serie('C0084693', 'C0052058');
const perto = (a, b, d = 1e-4) => assert.ok(Math.abs(a - b) < d, `${a} não é ${b}`);

test('liga pelo CNPJ ou pela tabela, nunca pelo nome', () => {
  assert.equal(ligarBanco('ITUB4', '60872504000123', F.cadastro).prudencial, 'C0080099');
  assert.equal(ligarBanco('BBAS3', '191', F.cadastro).prudencial, 'C0080329'); // a B3 tira os zeros à esquerda
  assert.equal(ligarBanco('BRBI11', '10739356000103', F.cadastro).cnpj, '13220493');
  const r = ligarBanco('ROXO34', null, F.cadastro); assert.equal(r.prudencial, 'C0084693'); assert.equal(r.financeiro, 'C0052058');
  assert.equal(ligarBanco('PETR4', '33000167000101', F.cadastro), null);
  assert.equal(ligarBanco('XXXX34', '0', F.cadastro), null); // CNPJ zero não é o Banco do Brasil
});
test('Itaú e Nu em 06/2026', () => {
  const i = itau.at(-1); perto(i.inadimplencia, 0.03447); perto(i.basileia, 0.153516); perto(i.cobertura, 1.8741, 1e-3); perto(i.vencido15, 0.0296);
  perto((i.brasil + i.exterior) / 1192.75e9, 1, 1e-3);
  const n = nu.at(-1); perto(n.inadimplencia, 0.09379); perto(n.basileia, 0.155091); assert.equal(n.exterior ?? 0, 0);
});
test('a carteira no Brasil das modalidades fecha com a do relatório 16', () => {
  for (const t of [...itau, ...nu].filter((x) => x.am >= NOVO)) perto(t.brasil / t.carteiraScr, 1, 2e-3);
});
test('o acumulado do semestre vira trimestre', () => {
  const d = F.bases['202606']['1-C0080099']['4']['141870'] - F.bases['202603']['1-C0080099']['4']['141870'];
  perto(itau.at(-1).tri.lucro / d, 1, 1e-9);
  assert.equal(itau[0].tri.lucro, null); // junho sem o março anterior: nulo, nunca o semestre
  perto(itau.at(-1).roe, 0.2109, 2e-3); assert.equal(itau[2].roe, null);
});
test('crédito que não é comparável sai com o motivo', () => {
  const dez = itau.find((t) => t.am === '202412'); assert.equal(dez.vencido15, null); assert.match(dez.motivoCredito, /12\/2024/); assert.ok(dez.basileia > 0.16);
  for (const t of nu.filter((x) => x.am < NOVO)) { assert.equal(t.vencido15, null); assert.ok(t.motivoCredito); }
  assert.equal(itau.find((t) => t.am === '202409').inadimplencia, null); assert.equal(itau.at(-1).riscoEH, null);
});
test('sem dado é nulo, não zero', () => {
  const t = trimestreDoBanco('202606', { 1: {}, 4: {} }, undefined, F.nomes);
  for (const k of ['carteira', 'brasil', 'inadimplencia', 'vencido15', 'cobertura', 'basileia', 'provisao']) assert.equal(t[k], null, k);
  assert.equal(mediana([null, 3, 1, 2, undefined]), 2); assert.equal(mediana([]), null); assert.equal(amAntes('202603', 1), '202512');
});
test('a seção diz a definição, a data-base e que é a operação no Brasil', () => {
  const mod = { pf: nu.at(-1).modPf.map((x) => [...x, null, null]), pj: [] };
  const h = globalThis.PrismaBacen.secao({ em: '2026-11-30', banco: { instituicao: 'Nu', holding: 'Nu Holdings' }, mediana: { n: 15, basileia: 0.15 }, modalidades: mod, t: nu }, { esc: (x) => String(x), num: (v, c) => v.toFixed(c), dataBr: (x) => x });
  assert.match(h, /data-base 06\/2026/); assert.match(h, /operação no Brasil/); assert.match(h, /inadimplida arrastada/); assert.doesNotMatch(h, /NaN|undefined|—/);
});
test('balanço da CVM do BDR só com o CNPJ conferido', async () => {
  assert.equal(await balancoDoBdr('INBR', { empresas: { INBR: { cnpj: '00416968000101', periodos: [] } } }), null);
  assert.equal(await balancoDoBdr('PETR', { empresas: { PETR: { cnpj: '1', periodos: [] } } }), null);
  assert.deepEqual(Object.values(BDRS_DA_CVM).map((x) => x.bdr).sort(), ['AURA33', 'INBR34', 'JBSS32']);
});

const B = globalThis.PrismaBacen;
const arq = (ts) => ({ base: ts.at(-1).am, t: ts, modalidades: { pf: ts.at(-1).modPf, pj: ts.at(-1).modPj } });
const numF = (v, c) => v.toFixed(c);
test('Comparar: a composição soma a carteira no Brasil e o cartão do Nu e do Itaú confere', () => {
  for (const ts of [itau, nu]) { const c = B.composicao(arq(ts)); perto(c.total / ts.at(-1).brasil, 1, 1e-9); }
  const i = B.composicao(arq(itau)); perto(i.partes.cartao.v, 151294834668.42, 1);
  perto(i.partes.cartao.v / i.total, 0.188, 1e-3); perto(i.partes.rural.v, 6029637501.27 + 18746468423.84, 1);
});
test('Comparar: direção só onde é clara, fora do ranking, e quem não tem dado fica sem número', () => {
  const c = B.comparar({ ITUB4: arq(itau), ROXO34: arq(nu), PETR4: null }, { num: numF });
  assert.ok(c.grupos.every((g) => !g.rank)); assert.ok(c.grupos[1].linhas.every((l) => !l.dir));
  const l = c.grupos[0].linhas.find((x) => x.rot === 'Inadimplência'); assert.equal(l.dir, -1); perto(l.v({ t: 'ITUB4' }), 0.03447); assert.equal(l.v({ t: 'PETR4' }), null);
  assert.match(c.fora.join(), /PETR4/); assert.match(c.grupos[0].nome, /06\/2026/);
  for (const b of c.barras) perto(b.partes.reduce((a, p) => a + p[1], 0), 1, 1e-9);
  assert.doesNotMatch(B.quadroComparar(c, { esc: String, num: numF }), /NaN|undefined|—/);
  assert.equal(B.comparar({ PETR4: null }, { num: numF }), null);
});
test('Comparar: banco em outra data-base não é comparado', () => {
  const velho = { ...arq(itau.slice(0, -1)), base: '202603' };
  const c = B.comparar({ ITUB4: velho, ROXO34: arq(nu) }, { num: numF });
  assert.equal(c.grupos[0].linhas[0].v({ t: 'ITUB4' }), null); assert.match(c.fora.join(), /03\/2026/);
});
