// O mapa (treemap) do site com `legivel` (research/graficos.js): o cartão do mapa dos EUA na home mostra só as
// maiores, até onde TODOS os blocos mostram o nome (pedidos do dono, 22/11/2026: "remova as que tenha pouco peso";
// "dá pra colocar mais empresas aí"; "eu preciso saber AO MENOS, o nome de todos os quadrados"). O arquivo é script de navegador (window.Graficos): entra aqui num
// contexto à parte, com um elemento de mentira que guarda o HTML. Pesos fictícios, com a cauda longa do S&P 500.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { window: { addEventListener() {} }, document: { documentElement: {} }, getComputedStyle: () => ({ getPropertyValue: () => '' }), Event: class {} };
vm.runInNewContext(fs.readFileSync(new URL('../research/graficos.js', import.meta.url), 'utf8'), ctx);
const G = ctx.window.Graficos;

/** Desenha num "elemento" de w x h e devolve os blocos: ticker, se mostrou o ticker, a variação e o logo. */
function desenhar(grupos, w, h, opcoes) {
  const el = { clientWidth: w, clientHeight: h, innerHTML: '', addEventListener() {}, removeEventListener() {}, querySelector: () => null };
  G.mapa(el, grupos, opcoes);
  return [...el.innerHTML.matchAll(/<a class="tm-no[^"]*"[^>]*aria-label="([^"]*)"[^>]*>(.*?)<\/a>/g)]
    .map((m) => ({ t: m[1], ticker: m[2].includes('<b>'), variacao: m[2].includes('<span>'), logo: m[2].includes('<img'), emPe: m[2].includes('em-pe') }));
}

// 500 empresas em 6 setores, peso caindo como no índice (as 10 maiores com 38%, a 500ª com 0,02%); metade com logo.
const SETORES = ['Tecnologia', 'Financeiro', 'Saúde', 'Consumo', 'Indústria', 'Energia'];
const grupos = SETORES.map((nome) => ({ nome, sub: '', itens: [] }));
for (let i = 0; i < 500; i++) {
  grupos[i % SETORES.length].itens.push({ valor: 8 / (1 + i) ** 1.1, rotulo: `T${String(i).padStart(3, '0')}`, titulo: `T${String(i).padStart(3, '0')}`, sub: '-1,9%', cor: '#888', logo: i % 2 ? null : '/l.svg' });
}

test('legível: só as maiores, até onde todos os blocos mostram o ticker', () => {
  for (const [w, h] of [[660, 512], [501, 481], [297, 520]]) {
    let visto = null;
    const blocos = desenhar(grupos, w, h, { legivel: true, aoDesenhar: (x) => { visto = x; } });
    assert.ok(blocos.length >= 10 && blocos.length < 200, `${w}x${h}: ${blocos.length} blocos`);
    assert.equal(visto.mostrados, blocos.length); // o objeto vem do contexto do vm: campo a campo
    assert.equal(visto.total, 500);
    assert.ok(blocos.every((b) => b.ticker), `${w}x${h}: bloco sem nome`);
    // E não para cedo demais: com uma empresa a mais, algum bloco já fica sem nome.
    const mais = desenhar(grupos.map((g) => ({ ...g, itens: g.itens.filter((f) => Number(f.rotulo.slice(1)) <= blocos.length) })), w, h, { legivel: false });
    assert.ok(mais.some((b) => !b.ticker), `${w}x${h}: cabiam ${blocos.length + 1}`);
    // São as N maiores, nessa ordem de peso: nenhuma menor no lugar de uma maior.
    const numeros = blocos.map((b) => Number(b.t.slice(1))).sort((a, b) => a - b);
    assert.deepEqual(numeros, numeros.map((_, i) => i));
  }
  // Tela maior, mais empresas.
  assert.ok(desenhar(grupos, 660, 512, { legivel: true }).length > desenhar(grupos, 297, 520, { legivel: true }).length);
});

test('sem `legivel` o mapa desenha todas e nenhum ticker em pé, como na página do mapa', () => {
  const todos = desenhar(grupos, 660, 512);
  assert.equal(todos.length, 500);
  assert.ok(!todos.some((b) => b.emPe));
});

test('no cartão, o bloco alto e estreito leva o ticker em pé (o RAIL3 tinha 30 x 94 px)', () => {
  const dois = [{ nome: 'Bens', sub: '', itens: [
    { valor: 9, rotulo: 'WEGE3', titulo: 'WEGE3', sub: '-0,5%', cor: '#888' },
    { valor: 1, rotulo: 'RAIL3', titulo: 'RAIL3', sub: '+0,4%', cor: '#888' },
  ] }];
  const [wege, rail] = desenhar(dois, 300, 120, { legivel: true });
  assert.ok(wege.ticker && !wege.emPe);
  assert.ok(rail.ticker && rail.emPe && !rail.variacao, 'em pé, só o ticker');
  assert.ok(!desenhar(dois, 300, 120)[1].ticker, 'fora do cartão, o mesmo bloco fica sem nome');
});

test('a variação só aparece quando cabe na largura do bloco (o "-13,3%" da AMD saía cortado)', () => {
  const estreito = [{ nome: 'Tecnologia', sub: '', itens: [
    { valor: 9, rotulo: 'AAPL', titulo: 'AAPL', sub: '-1,9%', cor: '#888' },
    { valor: 1, rotulo: 'AMD', titulo: 'AMD', sub: '-13,3%', cor: '#888' },
  ] }];
  const [aapl, amd] = desenhar(estreito, 300, 120);
  assert.ok(aapl.ticker && aapl.variacao);
  assert.ok(amd.ticker && !amd.variacao, 'bloco de ~30 px: o ticker cabe, a variação não');
});
