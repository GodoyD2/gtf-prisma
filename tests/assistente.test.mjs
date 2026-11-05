// Assistente do Prisma (todas as telas): laço de ferramentas com a API simulada e os dados locais.
import test from 'node:test';
import assert from 'node:assert/strict';

const resposta = (content, stop = 'tool_use') => ({ ok: true, status: 200, json: async () => ({ model: 'claude-sonnet-5-5', stop_reason: stop, content, usage: { input_tokens: 3000, output_tokens: 200 } }) });
const usarFerramenta = (name, input, id = `t${Math.random()}`) => ({ type: 'tool_use', id, name, input });

test('assistente: busca a carteira pela ferramenta, devolve número do motor e responde', async () => {
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const { responderPergunta } = await import('../api/_assistente.js');
  const pedidos = [];
  const roteiro = [
    resposta([usarFerramenta('carteira', { id: 'gtf-dividendos', meses: 3 })]),
    resposta([usarFerramenta('explicar_indicador', { termo: 'P/L' }), usarFerramenta('ativo', { ticker: 'PETR4' })]),
    resposta([usarFerramenta('responder', { resposta: 'A Dividendos rendeu X no ano.', acoes: [] })]),
  ];
  const fetchFn = async (_u, req) => { pedidos.push(JSON.parse(req.body)); return roteiro.shift(); };
  try {
    const r = await responderPergunta({ token: null, pergunta: 'como foi a Dividendos no ano?', rota: { view: 'resumo', carteira: 'gtf-dividendos' }, fetchFn, cotar: async () => ({ cotacoes: {} }) });
    assert.equal(r.resposta, 'A Dividendos rendeu X no ano.');
    assert.deepEqual(r.ferramentas, ['carteira', 'explicar_indicador', 'ativo']);
    assert.deepEqual(r.acoes, [], 'fora da BW não há alteração');
    assert.match(pedidos[0].messages[0].content, /TELA ATUAL: resumo · carteira "gtf-dividendos"/);
    assert.ok(!pedidos[0].tools.some((t) => t.name === 'tela_bw'), 'sem proposta aberta, sem a ferramenta da BW');
    // O resultado da ferramenta volta ao modelo com o número calculado pelo motor.
    const resultados = pedidos[1].messages.at(-1).content;
    const carteira = JSON.parse(resultados[0].content);
    assert.equal(carteira.carteira, 'Dividendos');
    assert.match(carteira.retornoNoAno, /^-?\d+,\d{2}%$/);
    assert.match(carteira.referencia, /fechamento de \d{2}\/\d{2}\/\d{4}/, 'sem cotação do dia, diz a data do último pregão');
    assert.equal(carteira.meses.length, 3);
    assert.match(carteira.mesesSao, /rebalanceamentos/, 'carteira da casa usa a janela de giro, como a tela');
    const [ind, ativo] = pedidos[2].messages.at(-1).content.map((x) => JSON.parse(x.content));
    assert.match(ind.indicadores[0].definicaoNoPrisma, /lucro dos controladores/);
    assert.equal(ativo.ticker, 'PETR4');
    assert.ok(ativo.multiplos.pl, 'ficha com múltiplos');
    assert.ok(r.custo > 0);
  } finally { delete process.env.ANTHROPIC_API_KEY; }
});

test('assistente: na última rodada só a resposta final é permitida, e pergunta vazia é recusada', async () => {
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const { responderPergunta } = await import('../api/_assistente.js');
  const pedidos = [];
  const fetchFn = async (_u, req) => {
    const b = JSON.parse(req.body); pedidos.push(b);
    return b.tool_choice ? resposta([usarFerramenta('responder', { resposta: 'Fim.', acoes: [] })]) : resposta([usarFerramenta('listar_carteiras', {})]);
  };
  try {
    const r = await responderPergunta({ token: null, pergunta: 'quais carteiras existem?', fetchFn, cotar: async () => ({ cotacoes: {} }) });
    assert.equal(r.resposta, 'Fim.');
    assert.deepEqual(pedidos.at(-1).tool_choice, { type: 'tool', name: 'responder' });
    assert.ok(!pedidos.at(-1).thinking, 'ferramenta forçada sai sem pensamento adaptativo');
    assert.ok(pedidos.length <= 6, 'limite de rodadas');
    await assert.rejects(responderPergunta({ token: null, pergunta: ' ', fetchFn }), /Escreva a pergunta/);
  } finally { delete process.env.ANTHROPIC_API_KEY; }
});
