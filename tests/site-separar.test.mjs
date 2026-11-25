// O pacote do site em dois lados (scripts/_site-separar.mjs) e a rota que entrega o lado pago
// (api/_assinaturas.js, ?acao=conteudo e ?acao=raiox). Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { separar, moduloPago, cobrancaLigada, vitrineDoGuia } from '../scripts/_site-separar.mjs';
import { executarAssinatura, conteudoDoNivel, contarRaioX, RAIOX_MINIMO, papeisDaCarteira, usuarioDoToken } from '../api/_assinaturas.js';

const saida = () => ({
  geradoEm: '2026-11-24T22:00:00.000Z', dataPreco: '2026-11-24',
  empresas: {
    AAAA3: { t: 'AAAA3', n: 'Alfa', preco: 10, guia: { livro: 'acoes', rec: 'compra', alvo: 15, alvoEm: '2026-11-18', faixa: 'Bancos', potencial: 0.5 }, v: { veredito: 'armadilha', regua: 'pl', atual: 4, mediana: 6, desconto: -0.33, lucro: 'cai', fora: false, explicacao: { titulo: 'Lucro piorando', texto: 'O lucro caiu.' }, trimestre: { periodo: '3T26' }, juros: -0.05 } },
    BBBB4: { t: 'BBBB4', n: 'Beta', preco: 20, guia: { livro: 'acoes', rec: 'venda', alvo: null, faixa: 'Varejo', potencial: null } },
    CCCC3: { t: 'CCCC3', n: 'Gama', preco: 30, guia: null },
    DDDD34: { t: 'DDDD34', n: 'Delta', preco: 40, guia: { livro: 'bdrs', rec: 'neutro', alvo: 44, potencial: 0.1 } },
    EEEE3: { t: 'EEEE3', n: 'Épsilon', preco: 50, v: { veredito: 'compra', regua: 'pvp', atual: 1, mediana: 2, desconto: -0.5, lucro: 'sobe', fora: false, explicacao: { titulo: 'Desconto confirmado', texto: 'x' } } },
    FFFF3: { t: 'FFFF3', n: 'Zeta', preco: 5, v: { veredito: null, regua: 'pl', atual: 9, trimestre: { periodo: '3T26' } } },
  },
  carteiras: [
    { id: 'gtf-dividendos', nome: 'Dividendos', acumulado: 0.2, composicao: [{ t: 'AAAA3', peso: 0.6, resultado: 0.1 }, { t: 'CCCC3', peso: 0.4, resultado: -0.02 }], prov12: { n: 3, dy: 0.07, meses: [['2026-10', 10]], papeis: [['AAAA3', 7], ['CCCC3', 3]] } },
    { id: 'gtf-bdrs', nome: 'BDRs', acumulado: 0.1, composicao: [{ t: 'DDDD34', peso: 1, resultado: 0.3 }] },
  ],
  guia: { mes: 'Novembro 2026', cobertas: 2 },
  posts: [{ id: 'abertura-2026-11-25' }],
});

test('cobrança desligada: o pacote público é a própria saída, campo a campo', () => {
  const s = saida();
  const { publico, pago } = separar(s, { vitrine: false });
  assert.deepEqual(publico, saida());
  assert.equal(JSON.stringify(publico), JSON.stringify(saida()));
  assert.equal(publico.vitrine, undefined);
  // O lado pago é montado mesmo assim.
  assert.equal(pago.guia.AAAA3.rec, 'compra');
  assert.equal(pago.carteiras['gtf-dividendos'].composicao.length, 2);
});

test('vitrine: recomendação, alvo e composição saem do pacote público', () => {
  const { publico, pago } = separar(saida(), { vitrine: true });
  assert.equal(publico.vitrine, true);
  const texto = JSON.stringify(publico);
  // Nenhum rótulo, alvo, potencial ou faixa da equipe no que o visitante baixa.
  for (const proibido of ['"rec"', '"alvo":15', '"potencial"', '"alvoEm"', '"faixa"', '"peso"', '"resultado"', '"veredito":"', '"explicacao"', 'Lucro piorando', '"lucro"', '"fora"']) assert.ok(!texto.includes(proibido), `vazou ${proibido}`);
  assert.equal(publico.empresas.AAAA3.guia, null);
  assert.deepEqual(publico.empresas.AAAA3.guiaV, { livro: 'acoes', alvo: true });
  assert.deepEqual(publico.empresas.BBBB4.guiaV, { livro: 'acoes', alvo: false });
  assert.deepEqual(publico.empresas.DDDD34.guiaV, { livro: 'bdrs', alvo: true });
  assert.equal(publico.empresas.CCCC3.guiaV, undefined);
  assert.equal(publico.empresas.EEEE3.guiaV, undefined);
  // Sistema de valor: a leitura sai e fica a marca; a régua, o desconto, o trimestre e o juro continuam.
  assert.deepEqual(publico.empresas.AAAA3.v, { regua: 'pl', atual: 4, mediana: 6, desconto: -0.33, trimestre: { periodo: '3T26' }, juros: -0.05, vV: true });
  assert.equal(publico.empresas.EEEE3.v.vV, true);
  assert.equal('guia' in publico.empresas.EEEE3, false);
  // Sem veredito (fora da régua) não há leitura a esconder: o objeto fica como veio.
  assert.deepEqual(publico.empresas.FFFF3.v, { veredito: null, regua: 'pl', atual: 9, trimestre: { periodo: '3T26' } });
  assert.deepEqual(pago.valor.AAAA3, { veredito: 'armadilha', lucro: 'cai', fora: false, explicacao: { titulo: 'Lucro piorando', texto: 'O lucro caiu.' } });
  assert.deepEqual(Object.keys(pago.valor).sort(), ['AAAA3', 'EEEE3']);
  // O que não é pago continua: preço, desempenho da carteira.
  assert.equal(publico.empresas.AAAA3.preco, 10);
  const c = publico.carteiras[0];
  assert.deepEqual(c.composicao, []);
  assert.equal(c.composicaoN, 2);
  assert.equal(c.acumulado, 0.2);
  assert.deepEqual(c.prov12.papeis, []);
  assert.equal(c.prov12.papeisN, 2);
  assert.equal(c.prov12.dy, 0.07);
  assert.equal(publico.carteiras[1].composicaoN, 1);
  // O lado pago tem tudo, e a entrada não foi alterada.
  assert.equal(pago.guia.BBBB4.rec, 'venda');
  assert.deepEqual(pago.carteiras['gtf-dividendos'].papeis, [['AAAA3', 7], ['CCCC3', 3]]);
  assert.equal(Object.keys(pago.guia).length, 3);
});

test('vitrine + lado pago remontam o pacote completo', () => {
  const { publico, pago } = separar(saida(), { vitrine: true });
  const p = JSON.parse(JSON.stringify(publico));
  for (const t of Object.keys(pago.guia)) { p.empresas[t].guia = pago.guia[t]; delete p.empresas[t].guiaV; }
  for (const t of Object.keys(pago.valor)) { Object.assign(p.empresas[t].v, pago.valor[t]); delete p.empresas[t].v.vV; }
  for (const c of p.carteiras) { c.composicao = pago.carteiras[c.id].composicao; delete c.composicaoN; if (c.prov12) { c.prov12.papeis = pago.carteiras[c.id].papeis; delete c.prov12.papeisN; } }
  delete p.vitrine;
  // A ordem das chaves de `v` muda (a leitura volta para o fim); o conteúdo é o mesmo.
  assert.deepEqual(p, saida());
});

test('o módulo pago é um módulo ES que devolve o pacote', async () => {
  const { pago } = separar(saida(), { vitrine: true });
  const mod = await import(`data:text/javascript,${encodeURIComponent(moduloPago(pago))}`);
  assert.deepEqual(mod.default, pago);
});

test('vitrineDoGuia nunca leva o rótulo nem o valor', () => {
  assert.equal(vitrineDoGuia(null), null);
  assert.equal(vitrineDoGuia({ livro: 'acoes', rec: null, alvo: 10 }), null);
  assert.deepEqual(vitrineDoGuia({ rec: 'venda', alvo: 3.2 }), { livro: 'acoes', alvo: true });
});

test('cobrança ligada ou não: .env.local, depois o site no ar, depois a última resposta', async () => {
  const fora = async () => { throw new Error('sem rede'); };
  const sim = async () => ({ ok: true, json: async () => ({ cobranca: true }) });
  assert.equal((await cobrancaLigada({ env: { PRISMA_COBRANCA: '1' }, fetchFn: fora })).ligada, true);
  assert.equal((await cobrancaLigada({ env: { PRISMA_COBRANCA: '0' }, fetchFn: sim })).ligada, false);
  const doSite = await cobrancaLigada({ env: {}, fetchFn: sim });
  assert.equal(doSite.ligada, true);
  assert.equal(doSite.guardar.ligada, true);
  assert.equal((await cobrancaLigada({ env: {}, fetchFn: fora, guardado: { ligada: true, em: 'x' } })).ligada, true);
  assert.equal((await cobrancaLigada({ env: {}, fetchFn: fora })).ligada, false);
  // Resposta sem o campo não vale como "desligada" por cima da guardada.
  const torta = async () => ({ ok: true, json: async () => ({}) });
  assert.equal((await cobrancaLigada({ env: {}, fetchFn: torta, guardado: { ligada: true } })).ligada, true);
});

/* ------------------------------------------------------------ a rota */

const SERVICO = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
const ANON = `x.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.y`;
const ENV = { MEUPRISMA_SUPABASE_URL: 'https://exemplo.supabase.co', MEUPRISMA_SUPABASE_ANON: ANON, MEUPRISMA_SUPABASE_SERVICE: SERVICO };
const USUARIO = '11111111-2222-4333-8444-555555555555';
const PAGO = separar(saida(), { vitrine: true }).pago;

/** Supabase de mentira: o token diz o plano ("tok-investidor", "tok-pro", "tok-nada"). */
function fetchDe() {
  return async (url, op = {}) => {
    const u = String(url);
    const aut = op.headers?.Authorization || '';
    if (u.includes('/auth/v1/user')) {
      if (!/tok-(investidor|pro|nada)/.test(aut)) return { ok: false, status: 401, json: async () => ({}) };
      return { ok: true, json: async () => ({ id: USUARIO, email: 'a@exemplo.com', email_confirmed_at: '2026-01-01' }) };
    }
    if (u.includes('/rest/v1/meu_prisma_carteiras')) {
      // O RLS: só com o token da própria pessoa.
      if (!/tok-/.test(aut) || !u.includes(`user_id=eq.${USUARIO}`)) return { ok: true, json: async () => [] };
      return { ok: true, json: async () => (fetchDe.carteira ? [{ dados: fetchDe.carteira }] : []) };
    }
    if (u.includes('/rest/v1/assinaturas')) {
      const plano = fetchDe.plano;
      return { ok: true, json: async () => (plano ? [{ plano, status: 'active', ate: null, estornada: false }] : []) };
    }
    throw new Error(`pedido inesperado: ${u}`);
  };
}
const pedir = (plano, token, env = {}) => {
  fetchDe.plano = plano;
  return executarAssinatura({ metodo: 'GET', url: '/api/assinatura?acao=conteudo', cabecalhos: token ? { authorization: `Bearer ${token}` } : {} }, { env: { ...ENV, ...env }, fetch: fetchDe(), pago: PAGO });
};

test('conteudo: com a cobrança desligada sai tudo, sem token', async () => {
  const r = await pedir(null, null);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.cobranca, false);
  assert.equal(r.corpo.nivel, 'pro');
  assert.equal(r.corpo.guia.AAAA3.rec, 'compra');
  assert.equal(r.corpo.carteiras['gtf-dividendos'].composicao.length, 2);
  assert.match(r.cache, /public/);
});

test('conteudo: com a cobrança ligada, cada plano recebe só o seu', async () => {
  const ligada = { PRISMA_COBRANCA: '1' };
  const semToken = await pedir('pro', null, ligada);
  assert.equal(semToken.corpo.nivel, 'essencial');
  assert.equal(semToken.corpo.guia, null);
  assert.equal(semToken.corpo.carteiras, null);
  assert.equal(semToken.cache, undefined);
  assert.ok(!JSON.stringify(semToken.corpo).includes('compra'));

  const tokenRuim = await pedir('pro', 'qualquer-coisa', ligada);
  assert.equal(tokenRuim.corpo.nivel, 'essencial');
  assert.equal(tokenRuim.corpo.guia, null);

  const semPlano = await pedir(null, 'tok-nada', ligada);
  assert.equal(semPlano.corpo.nivel, 'essencial');
  assert.equal(semPlano.corpo.entrou, true);
  assert.equal(semPlano.corpo.guia, null);

  const inv = await pedir('investidor', 'tok-investidor', ligada);
  assert.equal(inv.corpo.nivel, 'investidor');
  assert.equal(inv.corpo.guia.BBBB4.rec, 'venda');
  assert.equal(inv.corpo.valor.AAAA3.veredito, 'armadilha');
  assert.equal(semPlano.corpo.valor, null);
  assert.equal(inv.corpo.carteiras, null);
  assert.ok(!JSON.stringify(inv.corpo).includes('"peso"'));

  const pro = await pedir('pro', 'tok-pro', ligada);
  assert.equal(pro.corpo.nivel, 'pro');
  assert.equal(pro.corpo.guia.AAAA3.alvo, 15);
  assert.equal(pro.corpo.carteiras['gtf-bdrs'].composicao[0].t, 'DDDD34');
});

test('conteudo: banco fora ou sem o pacote não libera nem quebra', async () => {
  const semBanco = await pedir('pro', 'tok-pro', { PRISMA_COBRANCA: '1', MEUPRISMA_SUPABASE_SERVICE: '' });
  assert.equal(semBanco.corpo.nivel, 'essencial');
  assert.equal(semBanco.corpo.guia, null);
  const semPacote = await executarAssinatura({ metodo: 'GET', url: '/api/assinatura?acao=conteudo' }, { env: ENV, pago: null });
  assert.equal(semPacote.status, 200);
  assert.equal(semPacote.corpo.semPacote, true);
  assert.deepEqual(semPacote.corpo.guia, {});
  assert.equal((await executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=conteudo' }, { env: ENV, pago: PAGO })).status, 405);
});

test('conteudoDoNivel', () => {
  assert.deepEqual(conteudoDoNivel(PAGO, 'essencial'), { guia: null, valor: null, carteiras: null });
  assert.equal(conteudoDoNivel(PAGO, 'investidor').carteiras, null);
  assert.ok(conteudoDoNivel(PAGO, 'pro').carteiras['gtf-bdrs']);
  assert.deepEqual(conteudoDoNivel(PAGO, 'outro'), { guia: null, valor: null, carteiras: null });
});

test('raio-X: só números, e nem a divisão por tipo com poucos papéis cobertos', async () => {
  const r = contarRaioX(PAGO, ['aaaa3', 'BBBB4', 'CCCC3', 'DDDD34', 'ZZZZ3', 'AAAA3', 'x', null]);
  assert.deepEqual(r, { papeis: 5, com: 3, comAlvo: 2, compra: 1, neutro: 1, venda: 1 });
  const pouco = contarRaioX(PAGO, ['BBBB4', 'CCCC3']);
  assert.deepEqual(pouco, { papeis: 2, com: 1, poucos: true });
  assert.ok(RAIOX_MINIMO >= 3);
  assert.deepEqual(contarRaioX(PAGO, 'AAAA3'), { papeis: 0, com: 0, poucos: true });

  const rota = await executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=raiox', corpo: JSON.stringify({ papeis: ['AAAA3', 'BBBB4', 'DDDD34'] }) }, { env: ENV, pago: PAGO });
  assert.equal(rota.status, 200);
  assert.equal(rota.corpo.venda, 1);
  // A resposta não tem ticker nenhum.
  assert.ok(!/[A-Z]{4}\d/.test(JSON.stringify(rota.corpo)));
  assert.equal((await executarAssinatura({ metodo: 'GET', url: '/api/assinatura?acao=raiox' }, { env: ENV, pago: PAGO })).status, 405);
  assert.equal((await executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=raiox', corpo: { x: 1 } }, { env: ENV, pago: PAGO })).status, 422);
  assert.equal((await executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=raiox', corpo: { papeis: [] } }, { env: ENV, pago: null })).status, 503);
});

test('raio-X com a cobrança ligada: exige a conta e conta só a carteira guardada nela', async () => {
  const env = { ...ENV, PRISMA_COBRANCA: '1' };
  const pedirRx = (token, corpo) => executarAssinatura({ metodo: 'POST', url: '/api/assinatura?acao=raiox', cabecalhos: token ? { authorization: `Bearer ${token}` } : {}, corpo }, { env, fetch: fetchDe(), pago: PAGO });
  fetchDe.carteira = { v: 5, lancamentos: [{ t: 'AAAA3', tipo: 'inicial', qtd: 10 }, { t: 'BBBB4', tipo: 'compra', qtd: 5 }, { t: 'DDDD34', tipo: 'compra', qtd: 1 }, { t: 'CCCC3', tipo: 'compra', qtd: 3 }, { t: 'CCCC3', tipo: 'venda', qtd: 3 }] };
  // Sem conta, nada: nem a lista do corpo vale.
  assert.equal((await pedirRx(null, { papeis: ['AAAA3', 'BBBB4', 'DDDD34'] })).status, 401);
  assert.equal((await pedirRx('token-invalido', { papeis: ['AAAA3'] })).status, 401);
  // Com conta, a lista do corpo é ignorada: quem pergunta por um papel só recebe a conta da carteira guardada.
  const r = await pedirRx('tok-nada', { papeis: ['AAAA3'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { papeis: 3, com: 3, comAlvo: 2, compra: 1, neutro: 1, venda: 1, daConta: true });
  fetchDe.carteira = null;
  assert.deepEqual((await pedirRx('tok-nada', { papeis: ['AAAA3', 'BBBB4', 'DDDD34'] })).corpo, { papeis: 0, com: 0, poucos: true, daConta: true });
});

test('papéis da carteira guardada', () => {
  assert.deepEqual(papeisDaCarteira({ lancamentos: [{ t: 'aaaa3', tipo: 'inicial', qtd: 2 }, { t: 'BBBB4', tipo: 'compra', qtd: 1 }, { t: 'BBBB4', tipo: 'venda', qtd: 1 }] }), ['AAAA3']);
  assert.deepEqual(papeisDaCarteira(null), []);
});

test('usuarioDoToken é exportada (o /api/simular usa)', () => {
  assert.equal(typeof usuarioDoToken, 'function');
});
