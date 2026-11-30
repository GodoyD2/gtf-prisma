import test from 'node:test';
import assert from 'node:assert/strict';

// Supabase simulado: só o Auth e a linha de permissões importam aqui.
const linhas = new Map();
const usuarios = { 'tok-adm': { id: 'u-adm', email: 'asouza@brazilwealth.com.br' }, 'tok-ana': { id: 'u-ana', email: 'ana@x' }, 'tok-bia': { id: 'u-bia', email: 'bia@x' } };
process.env.SUPABASE_URL = 'https://sb.teste';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
globalThis.fetch = async (url, op = {}) => {
  const u = new URL(url);
  const ok = (corpo) => ({ ok: true, status: 200, json: async () => corpo, text: async () => '' });
  if (u.pathname === '/auth/v1/user') {
    const eu = usuarios[String(op.headers?.Authorization || '').replace('Bearer ', '')];
    return eu ? ok(eu) : { ok: false, status: 401, json: async () => ({}), text: async () => '' };
  }
  if (u.pathname === '/rest/v1/sx_base') {
    const l = linhas.get(decodeURIComponent(u.searchParams.get('id').replace(/^eq\./, '')));
    return ok(l ? [{ payload: l }] : []);
  }
  throw new Error(`fetch inesperado ${url}`);
};

// api/_relatorios/ é gerado por scripts/publicar-relatorios.mjs e fica fora do git: sem ele, os testes que leem um PDF pulam.
const { INDICE } = await import('../api/_relatorios/_indice.js').catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; return { INDICE: [] }; });
const { executarRelatoriosPdf, cabecalhosDoPdf } = INDICE.length ? await import('../api/_relatorios-pdf.js') : {};
const { PADRAO_INICIAL, esquecerPermissoes } = await import('../api/_permissoes.js');

test('PDF pronto só sai para quem tem login e vê a carteira', async (t) => {
  if (!INDICE.length) return t.skip('nenhum relatório publicado no bundle');
  const alvo = INDICE[0];
  const outra = INDICE.find((i) => i.carteiraId !== alvo.carteiraId);
  linhas.set('permissoes', {
    versao: 1,
    padrao: PADRAO_INICIAL,
    usuarios: {
      'ana@x': { ...PADRAO_INICIAL, carteiras: [alvo.carteiraId] },
      'bia@x': { ...PADRAO_INICIAL, bloqueado: true },
    },
  });
  esquecerPermissoes();

  assert.equal((await executarRelatoriosPdf({ token: null })).status, 401);
  assert.equal((await executarRelatoriosPdf({ chave: alvo.chave, token: 'tok-falso' })).status, 401);
  assert.equal((await executarRelatoriosPdf({ token: 'tok-bia' })).status, 403);

  const adm = await executarRelatoriosPdf({ token: 'tok-adm' });
  assert.equal(adm.body.relatorios.length, INDICE.length);

  const ana = await executarRelatoriosPdf({ token: 'tok-ana' });
  assert.ok(ana.body.relatorios.length > 0);
  assert.ok(ana.body.relatorios.every((i) => i.carteiraId === alvo.carteiraId));

  const arquivo = await executarRelatoriosPdf({ chave: alvo.chave, token: 'tok-ana' });
  assert.equal(arquivo.status, 200);
  assert.equal(arquivo.pdf.length, alvo.bytes);
  assert.equal(arquivo.pdf.subarray(0, 5).toString(), '%PDF-');

  // Carteira que ela não vê e chave malformada: nenhuma das duas entrega arquivo.
  if (outra) assert.equal((await executarRelatoriosPdf({ chave: outra.chave, token: 'tok-ana' })).status, 404);
  assert.equal((await executarRelatoriosPdf({ chave: '../_core', token: 'tok-adm' })).status, 400);
});

test('nome com acento e apóstrofo vira cabeçalho válido', (t) => {
  if (!cabecalhosDoPdf) return t.skip('nenhum relatório publicado no bundle');
  const c = cabecalhosDoPdf("Carteira BDR's - Relatório 01.10.2026.pdf", 10);
  assert.match(c['Content-Disposition'], /filename="Carteira BDR's - Relatorio 01\.10\.2026\.pdf"/);
  assert.match(c['Content-Disposition'], /filename\*=UTF-8''Carteira%20BDR/);
  assert.ok(/^[\x20-\x7e]*$/.test(c['Content-Disposition']));
});
