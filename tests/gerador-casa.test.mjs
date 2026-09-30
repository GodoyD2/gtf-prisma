import test from 'node:test';
import assert from 'node:assert/strict';
import { combinarCarteiras } from '../app/gerador/casa.js';
import { consolidar } from '../app/js/engine.js';

test('combinação soma ativos repetidos e fecha 100% sem alterar a origem', () => {
  const source = [{id:'a',ativos:[{ticker:'ITUB4',pct:60},{ticker:'VALE3',pct:40}]},
    {id:'b',ativos:[{ticker:'ITUB4',pct:20},{ticker:'PETR4',pct:80}]}];
  const before = structuredClone(source);
  const mix = combinarCarteiras(source,{a:25,b:75});
  assert.deepEqual(Object.fromEntries(mix.map(a=>[a.ticker,a.pct])),{PETR4:60,ITUB4:30,VALE3:10});
  assert.deepEqual(source,before);
  const thirds = [{id:'a',ativos:['A','B','C'].map(ticker=>({ticker,pct:100/3}))}];
  assert.ok(Math.abs(combinarCarteiras(thirds,{a:100}).reduce((s,a)=>s+a.pct,0)-100)<1e-9);
});

test('carteira segue transações e pesos atuais do mesmo consolidado de Carteiras', () => {
  const tx = [
    {dt:'2026-01-01',tipo:'compra',ticker:'ITUB4',qtd:10,preco:20},
    {dt:'2026-01-01',tipo:'compra',ticker:'VALE3',qtd:10,preco:20},
  ];
  const cotacoes = {ITUB4:{preco:30},VALE3:{preco:10}};
  const source = () => [{id:'casa',ativos:consolidar(tx,cotacoes).abertas.map(p=>({ticker:p.ticker,pct:p.peso*100}))}];
  assert.equal(combinarCarteiras(source(),{casa:100}).find(a=>a.ticker==='ITUB4').pct,75);
  tx.push({dt:'2026-02-01',tipo:'venda',ticker:'VALE3',qtd:10,preco:10});
  assert.deepEqual(combinarCarteiras(source(),{casa:100}).map(a=>[a.ticker,a.pct]),[['ITUB4',100]]);
});

test('não aplica seleção incompleta, indisponível ou pesos inválidos', () => {
  const source = [{id:'a',ativos:[{ticker:'ITUB4',pct:100}]},{id:'vazia',ativos:[]}];
  for (const mix of [{},{a:99},{a:-10},{a:NaN},{a:Infinity},{a:101},{vazia:100},{removida:100}])
    assert.throws(()=>combinarCarteiras(source,mix));
  assert.throws(()=>combinarCarteiras([{id:'a',ativos:[{ticker:'ITUB4',pct:50}]}],{a:100}));
});
