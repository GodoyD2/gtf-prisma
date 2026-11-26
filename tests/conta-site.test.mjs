// Conta do site público (research/conta.js): as contas puras da entrada e a chave do login na configuração.
// O arquivo é um script comum; sem `document`, deixa só PrismaConta.puro em globalThis.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../research/conta.js';
import { executarAssinatura } from '../api/_assinaturas.js';

const { TERMOS_VERSAO, emailValido, codigoValido, sessaoDe, aceitou, lerVolta, mensagemDeErro, iniciais, voltaSegura, pedidoConfere } = globalThis.PrismaConta.puro;

test('volta do login: código do Google, sessão do link do e-mail e erros', () => {
  assert.deepEqual(lerVolta('?code=abc123', ''), { codigo: 'abc123' });
  assert.deepEqual(lerVolta('', '#access_token=tok&refresh_token=ren&expires_in=3600&token_type=bearer&type=magiclink'),
    { tokens: { access_token: 'tok', refresh_token: 'ren', expires_in: 3600 } });
  // Link vencido: o Supabase devolve o erro no fragmento (e às vezes também na query).
  assert.deepEqual(lerVolta('', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'),
    { erro: { codigo: 'otp_expired', descricao: 'Email link is invalid or has expired' } });
  assert.deepEqual(lerVolta('?error=access_denied&error_description=User+denied', ''), { erro: { codigo: 'access_denied', descricao: 'User denied' } });
  // Rota do site nunca é volta de login, nem com "error" no meio.
  for (const h of ['', '#/', '#/acao/PETR4', '#/entrar', '#/noticias/error', '#error']) assert.equal(lerVolta('', h), null, h);
  assert.equal(lerVolta('?ver=gratuito&login=1', '#/planos'), null);
});

test('mensagens de erro: link vencido, e-mail não confirmado, limite de envio', () => {
  assert.match(mensagemDeErro({ codigo: 'otp_expired' }, 'link'), /link venceu/);
  assert.match(mensagemDeErro({ error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 'codigo'), /Código incorreto ou vencido/);
  assert.match(mensagemDeErro({ error_code: 'email_not_confirmed' }), /ainda não foi confirmado/);
  assert.match(mensagemDeErro({ msg: 'Email not confirmed' }), /ainda não foi confirmado/);
  assert.match(mensagemDeErro({ error_code: 'over_email_send_rate_limit' }), /Espere um minuto/);
  assert.match(mensagemDeErro({ msg: 'For security purposes, you can only request this after 42 seconds.' }), /Espere um minuto/);
  assert.match(mensagemDeErro({ error_code: 'email_address_invalid' }), /não foi aceito/);
  // Quem recusa é o serviço de envio, não o endereço: a saída é o Google.
  assert.match(mensagemDeErro({ error_code: 'email_address_not_authorized', msg: 'Email address not authorized' }), /Entre com o Google/);
  assert.match(mensagemDeErro({ error_code: 'signup_disabled' }), /fechada/);
  assert.match(mensagemDeErro({ error_code: 'email_provider_disabled' }, 'email'), /Use o Google/);
  assert.match(mensagemDeErro({ codigo: 'access_denied' }), /cancelada/);
  // Nada reconhecido: frase geral, sem repetir texto do servidor.
  const geral = mensagemDeErro({ msg: 'internal: stack at foo.go:12' });
  assert.match(geral, /Tente de novo/);
  assert.ok(!geral.includes('foo.go'));
  assert.match(mensagemDeErro(null, 'codigo'), /código/);
  // Sem travessão nem emoji no texto de interface.
  for (const e of [{ codigo: 'otp_expired' }, { error_code: 'email_not_confirmed' }, null]) assert.ok(!/—/.test(mensagemDeErro(e)));
});

test('e-mail, código, sessão e aceite', () => {
  for (const ok of ['a@b.co', 'Nome.Sobrenome+tag@exemplo.com.br']) assert.ok(emailValido(ok), ok);
  for (const ruim of ['', 'a', 'a@b', '@b.com', 'a b@c.com', 'a@b..com', 'a@-b.com', `${'x'.repeat(70)}@b.com`, 'a@b.com,c@d.com', '<a@b.com>']) assert.ok(!emailValido(ruim), ruim);
  assert.ok(codigoValido('123456') && codigoValido('123 456') && codigoValido('12345678'));
  assert.ok(!codigoValido('12345') && !codigoValido('abcdef') && !codigoValido('123456789'));
  const s = sessaoDe({ access_token: 't', refresh_token: 'r', expires_in: 60, user: { id: 'u1', email: 'a@b.co', user_metadata: {} } }, 1000);
  assert.deepEqual(s, { access_token: 't', refresh_token: 'r', expira: 61000, usuario: { id: 'u1', email: 'a@b.co' } });
  assert.equal(sessaoDe({}), null);
  assert.equal(aceitou({ user_metadata: { termos: TERMOS_VERSAO } }), true);
  assert.equal(aceitou({ user_metadata: { termos: '2020-01' } }), false);
  assert.equal(aceitou({}), false);
  assert.equal(iniciais('arthur.godoy@exemplo.com'), 'AG');
  assert.equal(iniciais('maria@exemplo.com'), 'MA');
  assert.equal(iniciais(''), 'EU');
});

test('depois do login só se volta para rota do próprio site', () => {
  assert.equal(voltaSegura('#/acao/PETR4'), '#/acao/PETR4');
  assert.equal(voltaSegura('#/planos'), '#/planos');
  for (const ruim of ['', null, '#/entrar', '#/conta', 'https://exemplo.com', '#//exemplo.com?x=1', 'javascript:alert(1)', '#/a<b']) assert.equal(voltaSegura(ruim), '#/minha-carteira', String(ruim));
});

test('o link do e-mail só entra direto no navegador que pediu aquele e-mail, e por uma hora', () => {
  const agora = 10_000_000;
  assert.equal(pedidoConfere({ email: 'a@b.co', em: agora - 60_000 }, 'A@B.co', agora), true);
  assert.equal(pedidoConfere({ email: 'a@b.co', em: agora - 61 * 60_000 }, 'a@b.co', agora), false, 'pedido velho');
  assert.equal(pedidoConfere({ email: 'outra@b.co', em: agora - 60_000 }, 'a@b.co', agora), false, 'outra conta');
  assert.equal(pedidoConfere(null, 'a@b.co', agora), false, 'navegador que não pediu');
  assert.equal(pedidoConfere({ email: '', em: agora }, '', agora), false);
  assert.equal(pedidoConfere({ email: 'a@b.co', em: agora + 60_000 }, 'a@b.co', agora), false, 'relógio adiantado não vale');
  // Na volta por link a sessão passa pelo `confirmar`; e a caixa de aceite nunca vem marcada.
  const fonte = fs.readFileSync(new URL('../research/conta.js', import.meta.url), 'utf8');
  assert.match(fonte, /admitir\(cfg, sessaoDe\(v\.tokens\), r\.j, \{ confirmar: !pedidoConfere\(/);
  assert.ok(!/id="ct-aceite"[^>]*checked/.test(fonte));
});

const ANON = `x.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.y`;
const ENV = { MEUPRISMA_SUPABASE_URL: 'https://exemplo.supabase.co', MEUPRISMA_SUPABASE_ANON: ANON };
const config = async (env) => (await executarAssinatura({ url: '/api/assinatura?acao=config' }, { env })).corpo;

test('a chave do login na configuração pública: aberta por padrão com o Supabase configurado; MEUPRISMA_LOGIN_ABERTO=0 fecha', async () => {
  assert.equal((await config(ENV)).login, true);
  assert.equal((await config({})).login, false);
  assert.equal((await config({ ...ENV, MEUPRISMA_LOGIN_ABERTO: '0' })).login, false);
  assert.equal((await config({ MEUPRISMA_LOGIN_ABERTO: '1' })).login, false);
  assert.equal((await config({ ...ENV, MEUPRISMA_LOGIN_ABERTO: '1' })).login, true);
  // A configuração pública nunca leva endereço nem chave do Supabase.
  assert.ok(!JSON.stringify(await config({ ...ENV, MEUPRISMA_LOGIN_ABERTO: '1' })).includes('supabase'));
});

test('o e-mail só vai no link de compra com o nome do parâmetro informado', async () => {
  assert.equal((await config(ENV)).emailParametro, null);
  assert.equal((await config({ ...ENV, GURU_CHECKOUT_PARAMETRO_EMAIL: 'email' })).emailParametro, 'email');
  assert.equal((await config({ ...ENV, GURU_CHECKOUT_PARAMETRO_EMAIL: 'e mail&x=1' })).emailParametro, null);
});

test('com a chave desligada o topo do site não muda: o conta.js não toca no HTML fora do pintarTopo', () => {
  const fonte = fs.readFileSync(new URL('../research/conta.js', import.meta.url), 'utf8');
  // Toda mudança de topo passa pela configuração (que só existe com a chave ligada ou o login em teste).
  const topo = fonte.slice(fonte.indexOf('async function pintarTopo()'), fonte.indexOf('/* ------------------------------------------------------------ telas */'));
  assert.match(topo, /const cfg = await config\(\);\s*if \(!cfg\) return;/);
  assert.equal((fonte.match(/classList\.add\('com-login'\)/g) || []).length, 1);
  // E a configuração só é pedida com o login aberto no servidor ou o teste ligado neste navegador.
  assert.match(fonte, /if \(!raiz\.PrismaPlano\?\.estado\?\.\(\)\.login\) return null;/);
  // O script entra antes da Minha Carteira e do plano, para pegar a volta do login primeiro.
  const html = fs.readFileSync(new URL('../research/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('/research/conta.js') > 0 && html.indexOf('/research/conta.js') < html.indexOf('/research/meu-prisma.js'));
});
