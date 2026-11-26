// PDF do Guia de Ações e do Guia de BDRs no site (scripts/_guias-pdf.mjs e a rota de api/_assinaturas.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moduloDoPdf, moduloDoIndiceDosGuias, nomeDoArquivo, LIVROS_DO_SITE } from '../scripts/_guias-pdf.mjs';
import { executarAssinatura } from '../api/_assinaturas.js';

const PDF = Buffer.from('%PDF-1.4 conteúdo fictício');
const GUIAS = {
  META: { acoes: { nome: 'Guia de Ações', estado: 'rascunho', mes: '2026-12', arquivo: 'Guia de Ações - 2026-12 (rascunho).pdf' } },
  CARREGAR: { acoes: async () => ({ default: PDF.toString('base64') }) },
};
const pedir = (q, env = {}, extra = {}) => executarAssinatura({ url: `/api/assinatura?${q}`, ...extra }, { env, guias: GUIAS, fetch: async () => { throw new Error('sem rede'); } });

test('o módulo do PDF devolve os mesmos bytes', async () => {
  const src = moduloDoPdf(PDF);
  const mod = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  assert.deepEqual(Buffer.from(mod.default, 'base64'), PDF);
});

test('o índice tem um import literal por livro conhecido e ignora o resto', () => {
  const s = moduloDoIndiceDosGuias(['acoes', 'bdrs', 'outro'], { acoes: { a: 1 }, bdrs: { b: 2 }, outro: {} });
  assert.match(s, /import\('\.\/acoes\.js'\)/);
  assert.match(s, /import\('\.\/bdrs\.js'\)/);
  assert.doesNotMatch(s, /outro/);
  assert.deepEqual(LIVROS_DO_SITE, ['acoes', 'bdrs']);
});

test('nome do arquivo diz o mês e o rascunho', () => {
  assert.equal(nomeDoArquivo({ nome: 'Guia de BDRs', edicao: { mes: '2026-12' }, rascunho: true }), 'Guia de BDRs - 2026-12 (rascunho).pdf');
  assert.equal(nomeDoArquivo({ nome: 'Guia de Ações', edicao: { mes: '2026-11' }, rascunho: false }), 'Guia de Ações - 2026-11.pdf');
});

test('guias devolve os dados do mês, sem o PDF', async () => {
  const r = await pedir('acao=guias');
  assert.equal(r.status, 200);
  assert.equal(r.corpo.guias.acoes.estado, 'rascunho');
  assert.equal(r.binario, undefined);
});

test('cobrança desligada: qualquer um recebe o PDF', async () => {
  const r = await pedir('acao=guia-pdf&livro=acoes');
  assert.equal(r.status, 200);
  assert.equal(r.tipo, 'application/pdf');
  assert.deepEqual(r.binario, PDF);
  assert.match(r.arquivo, /rascunho/);
});

test('cobrança ligada: sem plano é 403, antes de carregar o PDF', async () => {
  let carregou = false;
  const guias = { ...GUIAS, CARREGAR: { acoes: async () => { carregou = true; return { default: '' }; } } };
  const r = await executarAssinatura({ url: '/api/assinatura?acao=guia-pdf&livro=acoes' }, { env: { PRISMA_COBRANCA: '1' }, guias });
  assert.equal(r.status, 403);
  assert.equal(carregou, false);
});

test('cobrança ligada: o login da casa passa com casa=1', async () => {
  const r = await executarAssinatura({ url: '/api/assinatura?acao=guia-pdf&livro=acoes&casa=1' }, { env: { PRISMA_COBRANCA: '1' }, guias: GUIAS, casa: async () => true });
  assert.equal(r.status, 200);
});

test('livro desconhecido é 404, e sem os PDFs gerados é 503', async () => {
  assert.equal((await pedir('acao=guia-pdf&livro=bdrs')).status, 404);
  const r = await executarAssinatura({ url: '/api/assinatura?acao=guias' }, { env: {}, guias: null });
  assert.equal(r.status, 503);
});
