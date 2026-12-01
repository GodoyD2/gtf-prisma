import test from 'node:test';
import assert from 'node:assert/strict';
import { lerCsv, planejar, contrapartida, posicoes } from '../scripts/lancar.mjs';

const base = () => ({
  carteiras: [{ id: 'c1', nome: 'C1', caixaAutomatico: true }, { id: 'casa', nome: 'Casa' }],
  transacoes: [
    { id: 'a', carteiraId: 'c1', dt: '2026-09-22', tipo: 'compra', ticker: 'MGLUK610', qtd: 130000, preco: 0.74, taxas: 0 },
    { id: 'a-caixa', carteiraId: 'c1', dt: '2026-09-22', tipo: 'venda', ticker: 'CAIXA', qtd: 96200, preco: 1, taxas: 0, par: 'a' },
    { id: 'b', carteiraId: 'casa', dt: '2026-09-22', tipo: 'compra', ticker: 'MGLUK610', qtd: 5, preco: 1, taxas: 0 },
  ],
});
let n = 0;
const gerarId = () => `id${++n}`;

test('lê o CSV do Importar da tela, com data brasileira e vírgula decimal', () => {
  const { linhas, erros } = lerCsv('data;tipo;ativo;quantidade;preco;taxas;obs\n05/10/2026;venda;mgluk610;65000;3,552923;;tela de ordens');
  assert.deepEqual(erros, []);
  assert.deepEqual(linhas, [{ dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd: 65000, preco: 3.552923, taxas: 0, obs: 'tela de ordens' }]);
});

test('recusa linha que não dá para interpretar, em vez de lançar com zero', () => {
  const { linhas, erros } = lerCsv('data;tipo;ativo;quantidade;preco\n05/10/2026;venda;X;abc;1\n05/10/2026;provento;X;10;1\n05/10/2026;compra;CAIXA;10;2\n31-02;compra;X;1;1');
  assert.equal(linhas.length, 0);
  assert.equal(erros.length, 4);
});

test('venda gera contrapartida de compra em CAIXA pelo líquido, com o id que a tela usa', () => {
  const c = contrapartida({ id: 'z', carteiraId: 'c1', dt: '2026-10-05', tipo: 'venda', ticker: 'X', qtd: 100, preco: 2, taxas: 5 });
  assert.equal(c.id, 'z-caixa');
  assert.equal(c.tipo, 'compra');
  assert.equal(c.qtd, 195);
  assert.equal(c.par, 'z');
  assert.equal(c.obs, 'saldo: venda de X');
});

test('lança a venda com a contrapartida e baixa a posição só da carteira pedida', () => {
  const p = planejar(base(), 'c1', [{ dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd: 65000, preco: 3.552923, taxas: 0, obs: '' }], { gerarId });
  assert.deepEqual(p.erros, []);
  assert.equal(p.novas.length, 2);
  assert.equal(p.novas[1].ticker, 'CAIXA');
  assert.equal(p.posicaoDepois.MGLUK610.qtd, 65000);
  assert.ok(p.novas.every((t) => t.carteiraId === 'c1'));
});

test('carteira sem caixa automático não ganha contrapartida', () => {
  const p = planejar(base(), 'casa', [{ dt: '2026-10-05', tipo: 'compra', ticker: 'Y', qtd: 1, preco: 1, taxas: 0, obs: '' }], { gerarId });
  assert.equal(p.novas.length, 1);
});

test('operação que já está na base é pulada, não duplicada', () => {
  const p = planejar(base(), 'c1', [{ dt: '2026-09-22', tipo: 'compra', ticker: 'MGLUK610', qtd: 130000, preco: 0.74, taxas: 0, obs: '' }], { gerarId });
  assert.equal(p.novas.length, 0);
  assert.equal(p.puladas.length, 1);
});

test('duas ordens idênticas no mesmo dia são duas operações, não uma repetida', () => {
  const l = { dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd: 1000, preco: 3.5, taxas: 0, obs: '' };
  const p = planejar(base(), 'c1', [l, { ...l }], { gerarId });
  assert.equal(p.novas.filter((t) => !t.par).length, 2);
  assert.equal(p.puladas.length, 0);
  assert.equal(p.posicaoDepois.MGLUK610.qtd, 128000);
});

test('rodar o mesmo CSV de novo não lança nada, e uma a mais no CSV lança só a que falta', () => {
  const l = { dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd: 1000, preco: 3.5, taxas: 0, obs: '' };
  const b = base();
  const primeira = planejar(b, 'c1', [l, { ...l }], { gerarId });
  b.transacoes.push(...primeira.novas);
  const denovo = planejar(b, 'c1', [l, { ...l }], { gerarId });
  assert.equal(denovo.novas.length, 0);
  assert.equal(denovo.puladas.length, 2);
  const comUmaAMais = planejar(b, 'c1', [l, { ...l }, { ...l }], { gerarId });
  assert.equal(comUmaAMais.novas.filter((t) => !t.par).length, 1);
});

test('preço com seis casas relido da base casa com o do CSV', () => {
  const b = base();
  b.transacoes.push({ id: 'z', carteiraId: 'c1', dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd: 65000, preco: 3.552923, taxas: 0 });
  const { linhas } = lerCsv('data;tipo;ativo;quantidade;preco\n05/10/2026;venda;MGLUK610;65000;3,552923');
  assert.equal(planejar(b, 'c1', linhas, { gerarId }).puladas.length, 1);
});

test('venda maior que a posição é recusada, e a posição da outra carteira não empresta', () => {
  const p = planejar(base(), 'c1', [{ dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd: 130001, preco: 3.5, taxas: 0, obs: '' }], { gerarId });
  assert.equal(p.novas.length, 0);
  assert.match(p.erros[0], /só tem 130000/);
});

test('vendas em sequência no mesmo CSV enxergam a baixa da anterior', () => {
  const v = (qtd) => ({ dt: '2026-10-05', tipo: 'venda', ticker: 'MGLUK610', qtd, preco: 3.5, taxas: 0, obs: '' });
  const p = planejar(base(), 'c1', [v(100000), v(40000)], { gerarId });
  assert.equal(p.novas.filter((t) => !t.par).length, 1);
  assert.equal(p.erros.length, 1);
});

test('carteira que não existe é erro, não carteira nova', () => {
  const p = planejar(base(), 'privada-c2', [{ dt: '2026-10-05', tipo: 'compra', ticker: 'Y', qtd: 1, preco: 1, taxas: 0, obs: '' }], { gerarId });
  assert.match(p.erros[0], /não existe/);
});

test('posição ignora CAIXA e marca papel com evento societário', () => {
  const pos = posicoes([...base().transacoes, { carteiraId: 'c1', tipo: 'desdobramento', ticker: 'MGLUK610', qtd: 0 }], 'c1');
  assert.equal(pos.CAIXA, undefined);
  assert.equal(pos.MGLUK610.evento, true);
});

test('compra que cobre o vendido credita no saldo só o resultado', () => {
  const base = { carteiras: [{ id: 'x', caixaAutomatico: true }], transacoes: [{ id: 'v', carteiraId: 'x', dt: '2026-11-06', tipo: 'venda', ticker: 'AAAA3', qtd: 100, preco: 10, taxas: 0, descoberto: true }] };
  const l = (qtd, preco) => ({ dt: '2026-11-26', tipo: 'compra', ticker: 'AAAA3', qtd, preco, taxas: 0, obs: '' });
  const { novas, erros } = planejar(base, 'x', [l(40, 12), l(60, 9)]);
  assert.deepEqual(erros, []);
  assert.deepEqual(novas.filter((t) => t.par).map((t) => [t.tipo, t.qtd, t.semFluxo]), [['venda', 80, true], ['compra', 60, true]]);
  assert.ok(novas.filter((t) => !t.par).every((t) => t.cobre));
  assert.equal(planejar(base, 'x', [l(101, 9)]).erros.length, 1);
});
