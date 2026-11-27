// Estante de relatórios da home do site (research/estante.js, que entra só pelo efeito e deixa tudo em
// globalThis.PrismaEstante). Pacote fictício, nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/capas-arte.js';
import '../research/estante.js';

const S = globalThis.PrismaEstante;
const emp = (t, livro, rec, faixa) => ({ t, guia: { livro, rec, faixa } });
const pacote = () => ({
  hoje: '2026-11-24',
  guia: { mes: 'Novembro 2026', cobertas: 4 },
  guiaBdrs: { mes: 'Novembro 2026', cobertas: 2 },
  empresas: {
    A: emp('A', 'acoes', 'compra', 'Bancos'), B: emp('B', 'acoes', 'neutro', 'Bancos'), C: emp('C', 'acoes', 'compra', 'Energia elétrica'),
    D: emp('D', 'acoes', 'venda', 'Construção civil'), E: emp('E', 'bdrs', 'compra', 'Semicondutores'), F: emp('F', 'bdrs', 'neutro', 'Bancos'),
    G: { t: 'G' },
  },
  carteiras: [{ nome: 'Dividendos', cor: '#35d6a4', ultimoRebalanceamento: '2026-11-03' }, { nome: 'Agressiva', cor: '#f2724b' }, { nome: "BDR's", cor: '#4ea8f5' }],
  posts: [{ id: 'fechamento-2026-11-23', tipo: 'Fechamento', data: '2026-11-23', hora: '18:21', titulo: 'Ibovespa cai' }, { id: 'abertura-2026-11-24', tipo: 'Abertura', data: '2026-11-24', hora: '08:32', titulo: 'Petrobras <eleva> investimento' }],
});

test('os cinco relatórios, com o que o pacote diz de cada um', () => {
  const l = S.itens(pacote());
  assert.deepEqual(l.map((x) => x.id), ['guia', 'bdrs', 'setor', 'cart', 'dia']);
  const [guia, bdrs, setor, cart, dia] = l;
  assert.equal(guia.ed, 'Novembro 2026'); assert.match(guia.desc, /para 4 empresas/);
  assert.deepEqual(guia.pe, [['4', 'empresas'], ['2', 'compras']], 'compras só das ações, sem os BDRs');
  assert.match(bdrs.desc, /Os 2 BDRs/);
  assert.equal(setor.href, undefined, 'em breve não leva a lugar nenhum');
  assert.deepEqual(setor.setores, [['Bancos', 2], ['Construção civil', 1], ['Energia elétrica', 1]], 'setores do Guia de Ações, os BDRs fora');
  assert.equal(setor.desc, 'Um relatório por setor da cobertura do Guia: bancos, construção civil e energia elétrica.');
  assert.equal(cart.desc, "Dividendos, Agressiva e BDR's, com a tese de cada ação, remontadas no primeiro dia útil do mês.");
  assert.equal(dia.href, '#/post/abertura-2026-11-24', 'o post mais novo');
  assert.equal(dia.ed, 'Hoje, 08:32'); assert.equal(dia.trava, false); assert.equal(dia.fech, false);
});

test('a seção: links, selo de assinante, em breve sem link e texto escapado', () => {
  const h = S.html(pacote(), {});
  assert.equal((h.match(/<a class="est-item"/g) || []).length, 4);
  assert.equal((h.match(/<div class="est-item est-item-breve"/g) || []).length, 1);
  assert.equal((h.match(/class="est-cad"/g) || []).length, 4, 'guias, setoriais e carteiras; a abertura é aberta');
  assert.match(h, /href="#\/guia\/acoes"/); assert.match(h, /href="#\/guia\/bdrs"/); assert.match(h, /href="#\/carteiras"/); assert.match(h, /href="#\/planos"/);
  assert.ok(h.includes('Petrobras &lt;eleva&gt; investimento') && !h.includes('<eleva>'));
  assert.match(h, /class="est-moldura" aria-hidden="true"/, 'a capa é decoração; quem lê é o texto embaixo');
});

test('o post da vez: na noite do fechamento, a abertura de amanhã ainda não vale (a regra do carrossel)', () => {
  const posts = [{ id: 'abertura-2026-11-25', tipo: 'Abertura', data: '2026-11-25', hora: '08:30' }, { id: 'fechamento-2026-11-24', tipo: 'Fechamento', data: '2026-11-24', hora: '18:22' }];
  assert.equal(S.postDaVez(posts, { dia: '2026-11-24', min: 18 * 60 + 40 }).id, 'fechamento-2026-11-24');
  assert.equal(S.postDaVez(posts, { dia: '2026-11-25', min: 6 * 60 + 59 }).id, 'fechamento-2026-11-24');
  assert.equal(S.postDaVez(posts, { dia: '2026-11-25', min: 7 * 60 }).id, 'abertura-2026-11-25');
  assert.equal(S.postDaVez(posts).id, 'abertura-2026-11-25', 'sem relógio, o mais novo');
  const p = pacote(); p.posts = posts.map((x) => ({ ...x, titulo: x.id }));
  assert.equal(S.itens(p, { dia: '2026-11-24', min: 19 * 60 }).at(-1).ed, 'Hoje, 18:22');
});

test('sem dado, o relatório sai; sem nenhum, a seção some; post de outro dia leva a data', () => {
  const p = pacote();
  delete p.guiaBdrs; for (const k of ['E', 'F']) delete p.empresas[k];
  p.posts = [{ id: 'fechamento-2026-11-23', tipo: 'Fechamento', data: '2026-11-23', hora: '18:21', titulo: 'Ibovespa cai' }];
  const l = S.itens(p);
  assert.deepEqual(l.map((x) => x.id), ['guia', 'setor', 'cart', 'dia']);
  assert.equal(l.at(-1).ed, '23 de novembro, 18:21'); assert.equal(l.at(-1).fech, true);
  assert.equal(S.html({}, {}), '', 'só o "em breve" não justifica a seção');
  assert.equal(S.html(null, {}), '');
});

test('capas dos relatórios: cada um com a sua tinta e o seu desenho, e os setoriais levam à página de setores', () => {
  const C = globalThis.PrismaCapas;
  assert.deepEqual(C.RELATORIOS, ['acoes', 'bdrs', 'setores']);
  assert.equal(new Set(C.RELATORIOS.map((r) => C.fundo(r))).size, 3, 'uma tinta por relatório');
  assert.equal(new Set(C.RELATORIOS.map((r) => C.arte(r))).size, 3, 'um desenho por relatório');
  assert.match(C.arte('acoes', { cls: 'x', id: 'y' }), /^<svg class="x" viewBox="0 0 400 250" aria-hidden="true">/);
  assert.match(C.arte('acoes', { id: 'y' }), /id="y-acoes-b"/, 'ids internos separados por quem pede');
  assert.equal(C.arte('outro'), ''); assert.equal(C.fundo('outro'), '');

  const h = S.html(pacote(), { setores: true });
  assert.equal((h.match(/class="est-capa-arte"/g) || []).length, 3, 'os dois guias e os setoriais');
  for (const r of C.RELATORIOS) assert.ok(h.includes(`style="background:${C.fundo(r)}"`), `tinta de ${r}`);
  assert.equal((h.match(/<a class="est-item"/g) || []).length, 5);
  assert.match(h, /href="#\/setores"/); assert.doesNotMatch(h, /est-item-breve/);
  assert.equal((h.match(/class="est-cad"/g) || []).length, 3, 'a página de setores é aberta');
  const setor = S.itens(pacote(), undefined, { setores: true }).find((x) => x.id === 'setor');
  assert.equal(setor.href, '#/setores'); assert.equal(setor.trava, false);
});
