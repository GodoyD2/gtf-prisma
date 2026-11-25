// Simulador no site: a conta vem de um ponto só (temConta) e as medidas da tabela saem da série em base 100.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/simulador.js';

const S = globalThis.PrismaSimulador;

test('temConta: pergunta primeiro ao módulo de conta; sem ele, a sessão guardada no navegador, se não venceu', async () => {
  const guardado = {};
  globalThis.localStorage = { getItem: (k) => guardado[k] ?? null };
  assert.equal(await S.temConta(), null);
  guardado['prisma.site.meu-prisma.sessao'] = JSON.stringify({ access_token: 'a', expira: Date.now() + 3600e3 });
  assert.equal((await S.temConta()).access_token, 'a');
  guardado['prisma.site.meu-prisma.sessao'] = JSON.stringify({ access_token: 'a', expira: Date.now() - 1 });
  assert.equal(await S.temConta(), null, 'sessão vencida não vale');
  globalThis.PrismaConta = { sessao: async () => ({ access_token: 'b' }) };
  assert.equal((await S.temConta()).access_token, 'b');
  globalThis.PrismaConta = { sessao: async () => null };
  assert.equal(await S.temConta(), null, 'o módulo de conta decide, mesmo com sessão guardada');
  delete globalThis.PrismaConta;
  globalThis.PrismaPlano = { sessao: async () => ({ token: 'c', email: 'x@y' }) };
  assert.equal((await S.temConta()).access_token, 'c', 'sem módulo de conta, o do plano');
  delete globalThis.PrismaPlano; delete globalThis.localStorage;
});

test('medidas: retorno, ao ano e maior queda', () => {
  const datas = ['2024-01-01', '2024-07-01', '2025-01-01'];
  const m = S.medidas([100, 80, 121], datas);
  assert.ok(Math.abs(m.total - 0.21) < 1e-12);
  assert.ok(Math.abs(m.queda + 0.2) < 1e-12);
  assert.ok(Math.abs(m.anual - 0.21) < 0.01);
});

test('carteira: pesos repetidos somam, vazios e negativos saem', () => {
  const c = S.lerCarteira([{ ticker: 'petr4', peso: '30' }, { ticker: 'PETR4', peso: 10 }, { ticker: 'VALE3', peso: '-5' }, { ticker: '', peso: 10 }, { ticker: 'ITUB4', peso: '20,5' }]);
  assert.deepEqual(c.pesos, [{ ticker: 'PETR4', peso: 40 }, { ticker: 'ITUB4', peso: 20.5 }]);
  assert.equal(c.soma, 60.5);
});
