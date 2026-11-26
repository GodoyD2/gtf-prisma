// Histórico das recomendações: o registro ganha linha só quando a recomendação muda ou o alvo anda 1%, e o retorno de
// cada linha vai até a seguinte do mesmo papel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registrar, comRetornos, placar, precoAte } from '../scripts/site-recomendacoes.mjs';

test('registro: mudança de recomendação ou de alvo de 1% entra; o resto não', () => {
  const reg = [];
  registrar(reg, [{ t: 'A3', rec: 'COMPRA', alvo: 10 }, { t: 'B3', rec: null, alvo: 5 }], { data: '2026-11-24', fonte: 'x' });
  assert.equal(reg.length, 1);
  assert.equal(reg[0].rec, 'compra');
  assert.equal(registrar(reg, [{ t: 'A3', rec: 'compra', alvo: 10.05 }], { data: '2026-11-25', fonte: 'x' }).length, 0);
  const n = registrar(reg, [{ t: 'A3', rec: 'compra', alvo: 11 }], { data: '2026-11-26', fonte: 'x' });
  assert.deepEqual(n.map((e) => [e.alvo, e.antes.alvo]), [[11, 10]]);
  registrar(reg, [{ t: 'A3', rec: 'neutro', alvo: 11 }], { data: '2026-11-27', fonte: 'x' });
  assert.deepEqual(reg.map((e) => e.rec), ['compra', 'compra', 'neutro']);
  // Duas mudanças no mesmo dia: a linha do dia é corrigida, não duplicada.
  registrar(reg, [{ t: 'A3', rec: 'venda', alvo: 9 }], { data: '2026-11-27', fonte: 'x' });
  assert.equal(reg.length, 3);
  assert.equal(reg[2].rec, 'venda');
});

test('retorno até a mudança seguinte, contra o Ibovespa no mesmo período, e placar', () => {
  const datas = ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
  const precos = new Map([['2026-11-24', 10], ['2026-11-25', 11], ['2026-11-26', 12], ['2026-11-27', 9]]);
  const ibov = new Map(datas.map((d, k) => [d, 100 + k]));
  const reg = [{ t: 'A3', data: '2026-11-24', rec: 'compra' }, { t: 'A3', data: '2026-11-26', rec: 'venda' }];
  const es = comRetornos(reg, { datas, precoDe: () => precos, ibov, ultimo: '2026-11-27' });
  const compra = es.find((e) => e.rec === 'compra');
  assert.ok(Math.abs(compra.ret - 0.2) < 1e-12);
  assert.ok(Math.abs(compra.retIbov - 0.02) < 1e-12);
  assert.equal(compra.vigente, false);
  const venda = es.find((e) => e.rec === 'venda');
  assert.ok(Math.abs(venda.ret + 0.25) < 1e-12);
  assert.equal(venda.vigente, true);
  const p = placar(es);
  assert.equal(p.compra.acimaDoIbov, 1);
  assert.equal(precoAte(datas, precos, '2026-12-01').v, 9);
});

test('papel que sai do guia encerra a recomendação; se voltar, abre entrada nova', async () => {
  const { registrar, encerrar, comRetornos } = await import('../scripts/site-recomendacoes.mjs');
  const reg = [];
  registrar(reg, [{ t: 'AAAA34', rec: 'COMPRA', alvo: 10 }, { t: 'BBBB34', rec: 'NEUTRO' }], { data: '2026-11-24', fonte: 'x' });
  assert.deepEqual(encerrar(reg, [], { data: '2026-11-25' }), [], 'lista vazia é leitura que falhou');
  const saem = encerrar(reg, [{ t: 'BBBB34', rec: 'NEUTRO' }, { t: 'CCCC34', rec: null }], { data: '2026-11-25' });
  assert.deepEqual(saem.map((x) => x.t), ['AAAA34']);
  assert.equal(reg.find((x) => x.t === 'AAAA34').fim, '2026-11-25');
  const datas = ['2026-11-24', '2026-11-25', '2026-11-26'];
  const precos = new Map([['2026-11-24', 10], ['2026-11-25', 11], ['2026-11-26', 20]]);
  const es = comRetornos(reg, { datas, precoDe: () => precos, ibov: precos, ultimo: '2026-11-26' });
  const a = es.find((x) => x.t === 'AAAA34');
  assert.equal(a.vigente, false); assert.equal(a.ate, '2026-11-25'); assert.ok(Math.abs(a.ret - 0.1) < 1e-9);
  assert.equal(es.find((x) => x.t === 'BBBB34').vigente, true);
  assert.equal(registrar(reg, [{ t: 'AAAA34', rec: 'COMPRA', alvo: 10 }], { data: '2026-11-26', fonte: 'x' }).length, 1, 'voltou com a mesma recomendação: entrada nova');
});
