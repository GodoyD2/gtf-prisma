import test from 'node:test';
import assert from 'node:assert/strict';
import { configuracao, oQueFalta, lerPem, token, esquecerToken, conferirAcesso, chamar } from '../api/_b3-investidor.js';

const PEM = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----';
const env = (mais = {}) => ({
  B3_INV_TENANT: '11111111-2222-3333-4444-555555555555', B3_INV_CLIENT_ID: 'cliente', B3_INV_CLIENT_SECRET: 'segredo',
  B3_INV_SCOPE: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', B3_INV_CERT: PEM, B3_INV_KEY: Buffer.from(PEM).toString('base64'), ...mais,
});
const respostaToken = (seg = 3599) => ({ ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: seg }) });

test('sem variáveis a conexão fica desligada, e o que falta sai pelo nome', () => {
  assert.equal(configuracao({}), null);
  assert.deepEqual(oQueFalta({ B3_INV_TENANT: 'x' }), ['B3_INV_CLIENT_ID', 'B3_INV_CLIENT_SECRET', 'B3_INV_SCOPE', 'B3_INV_CERT', 'B3_INV_KEY']);
});

test('PEM direto ou em base64; lixo não vale', () => {
  assert.equal(lerPem(PEM), PEM);
  assert.equal(lerPem(Buffer.from(PEM).toString('base64')), PEM);
  assert.equal(lerPem('qualquer coisa'), null);
});

test('configuração completa: scope ganha /.default e host tem padrão', () => {
  const c = configuracao(env());
  assert.equal(c.scope, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/.default');
  assert.equal(c.host, 'investidor.b3.com.br:2443');
  assert.equal(configuracao(env({ B3_INV_TENANT: '../outro' })), null);
  assert.equal(configuracao(env({ B3_INV_HOST: 'evil.com/x' })), null);
});

test('token: client_credentials no tenant, guardado até perto de vencer', async () => {
  esquecerToken();
  const c = configuracao(env());
  const pedidos = [];
  const fetchFn = async (url, op) => { pedidos.push({ url, op }); return respostaToken(); };
  let t = 1_000_000;
  assert.equal(await token(c, { fetchFn, agora: () => t }), 'tok');
  assert.equal(await token(c, { fetchFn, agora: () => t + 3000 * 1000 }), 'tok');
  assert.equal(pedidos.length, 1);
  assert.match(pedidos[0].url, /login\.microsoftonline\.com\/11111111-2222-3333-4444-555555555555\/oauth2\/v2\.0\/token$/);
  assert.match(pedidos[0].op.body, /grant_type=client_credentials/);
  assert.match(pedidos[0].op.body, /scope=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee%2F\.default/);
  t += 3500 * 1000;
  await token(c, { fetchFn, agora: () => t });
  assert.equal(pedidos.length, 2);
});

test('token recusado não leva segredo para a mensagem', async () => {
  esquecerToken();
  const c = configuracao(env());
  const fetchFn = async () => ({ ok: false, status: 401, json: async () => ({ error: 'invalid_client' }) });
  await assert.rejects(token(c, { fetchFn }), (e) => /401, invalid_client/.test(e.message) && !/segredo/.test(e.message));
});

test('conferência de acesso e caminho fora do esperado', async () => {
  esquecerToken();
  const c = configuracao(env());
  const fetchFn = async () => respostaToken();
  const vistos = [];
  const pedir = async (cfg, caminho, bearer) => { vistos.push([caminho, bearer]); return { status: 200, json: { status: 'Sucesso', mensagem: 'validado' } }; };
  assert.deepEqual(await conferirAcesso(c, { fetchFn, pedir }), { ok: true, status: 200, mensagem: 'validado' });
  assert.deepEqual(vistos[0], ['/api/acesso/healthcheck', 'tok']);
  await assert.rejects(chamar(c, 'https://outro.com/api/x', { fetchFn, pedir }), /caminho fora/);
});
