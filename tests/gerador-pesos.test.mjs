import test from 'node:test';
import assert from 'node:assert/strict';
import { distribuirPesosSetoriais } from '../app/gerador/pesos.js';
test('pesos setoriais preservam proporções e fecham cada setor, inclusive arredondamento',()=>{
 const rows=[{index:0,setor:'A',weight:10},{index:1,setor:'A',weight:20},{index:2,setor:'B',weight:0},{index:4,setor:'B',weight:0},{index:5,setor:'B',weight:0}];
 const w=distribuirPesosSetoriais(rows,{A:40,B:35});
 assert.equal(w.get(0),13.333333);assert.equal(w.get(1),26.666667);
 assert.equal(w.get(2)+w.get(4)+w.get(5),35);
 assert.equal([...w.values()].reduce((a,b)=>a+b,0),75);
 assert.equal(w.has(3),false); // a non-stock position is left untouched
});
test('peso ausente, negativo ou fora da escala não gera uma alocação',()=>{
 const rows=[{index:0,setor:'A',weight:10}];
 for(const target of [undefined,NaN,-1,101,Infinity]) assert.throws(()=>distribuirPesosSetoriais(rows,{A:target}));
});
