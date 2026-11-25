// APIs da Área do Investidor da B3 (área logada, só para empresa com contrato): a base da conexão automática
// da Minha Carteira. Aqui está SÓ o que a documentação pública confirma (25/11/2026, "Manual Técnico APIs,
// Área Logada da B3" e "Configuração de API"): o token e a conferência de acesso. Caminhos e campos de
// posição, negociação, movimentação e eventos ficam atrás do login do portal B3 for Developers, liberado com
// o pacote de acesso; entram aqui quando o pacote chegar, lidos da documentação e nunca supostos.
//
// - Token: OAuth client_credentials no login da Microsoft, no tenant e com o scope que vêm no pacote.
//   Vale uma hora (expires_in 3599).
// - Toda chamada à B3 leva o Bearer e o certificado do pacote (mTLS). O pacote traz .cer, .key e .p12;
//   aqui valem o .cer e o .key em PEM, nas variáveis (na Vercel, em base64, porque variável não guarda
//   quebra de linha com segurança).
// - Sem as variáveis, `configuracao()` devolve null e nada chama a B3: a conexão fica desligada.
//
// Variáveis (só no servidor, nunca no navegador nem no git): B3_INV_TENANT, B3_INV_CLIENT_ID,
// B3_INV_CLIENT_SECRET, B3_INV_SCOPE, B3_INV_CERT e B3_INV_KEY (PEM ou base64 do PEM) e, se a B3 der outro
// endereço para o ambiente, B3_INV_HOST (padrão investidor.b3.com.br:2443).
import https from 'node:https';

const HOST_PADRAO = 'investidor.b3.com.br:2443';

/** PEM como veio, ou em base64 (uma linha só). Qualquer outra coisa é variável colada errada. */
export function lerPem(valor) {
  const v = String(valor || '').trim();
  if (!v) return null;
  if (v.includes('-----BEGIN')) return v.replace(/\\n/g, '\n');
  try {
    const t = Buffer.from(v, 'base64').toString('utf8');
    return t.includes('-----BEGIN') ? t : null;
  } catch { return null; }
}

export function configuracao(env = process.env) {
  const c = {
    tenant: (env.B3_INV_TENANT || '').trim(),
    clientId: (env.B3_INV_CLIENT_ID || '').trim(),
    clientSecret: (env.B3_INV_CLIENT_SECRET || '').trim(),
    scope: (env.B3_INV_SCOPE || '').trim(),
    cert: lerPem(env.B3_INV_CERT),
    key: lerPem(env.B3_INV_KEY),
    host: (env.B3_INV_HOST || HOST_PADRAO).trim(),
  };
  // O tenant entra no caminho do pedido de token e o host no de toda chamada: só o formato esperado.
  if (!/^[0-9a-f-]{36}$/i.test(c.tenant)) return null;
  if (!/^[a-z0-9.-]+(:\d{2,5})?$/i.test(c.host)) return null;
  if (!c.clientId || !c.clientSecret || !c.scope || !c.cert || !c.key) return null;
  if (!c.scope.endsWith('/.default')) c.scope += '/.default';
  return c;
}

/** O que falta para ligar, pelo nome da variável, sem mostrar valor nenhum. */
export function oQueFalta(env = process.env) {
  const falta = [];
  for (const k of ['B3_INV_TENANT', 'B3_INV_CLIENT_ID', 'B3_INV_CLIENT_SECRET', 'B3_INV_SCOPE']) if (!(env[k] || '').trim()) falta.push(k);
  for (const k of ['B3_INV_CERT', 'B3_INV_KEY']) if (!lerPem(env[k])) falta.push(k);
  return falta;
}

let guardado = null; // { token, ate, de } — um token por processo, refeito 2 minutos antes de vencer

export async function token(cfg, { fetchFn = fetch, agora = Date.now } = {}) {
  if (guardado && guardado.de === cfg.clientId && guardado.ate > agora()) return guardado.token;
  const corpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: cfg.scope });
  const r = await fetchFn(`https://login.microsoftonline.com/${cfg.tenant}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: corpo.toString(),
  });
  const j = await r.json().catch(() => null);
  // O erro da Microsoft descreve o motivo sem segredo; o corpo do pedido nunca vai para a mensagem.
  if (!r.ok || !j?.access_token) throw new Error(`B3: token recusado (${r.status}${j?.error ? `, ${j.error}` : ''})`);
  guardado = { token: j.access_token, de: cfg.clientId, ate: agora() + (Math.max(300, Number(j.expires_in) || 3599) - 120) * 1000 };
  return guardado.token;
}

export function esquecerToken() { guardado = null; }

/** GET na B3 com Bearer e mTLS. `pedir` é trocável nos testes; o padrão é o node:https com o certificado. */
export async function chamar(cfg, caminho, { fetchFn, pedir = pedirComCertificado, tempoMs = 20000 } = {}) {
  if (!/^\/api\/[A-Za-z0-9/_.?=&%:-]*$/.test(caminho)) throw new Error('B3: caminho fora do esperado');
  const t = await token(cfg, fetchFn ? { fetchFn } : {});
  return pedir(cfg, caminho, t, tempoMs);
}

function pedirComCertificado(cfg, caminho, bearer, tempoMs) {
  const [hostname, porta] = cfg.host.split(':');
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname, port: Number(porta) || 443, path: caminho, method: 'GET', cert: cfg.cert, key: cfg.key,
      headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' }, timeout: tempoMs,
    }, (res) => {
      let corpo = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { corpo += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(corpo); } catch { json = null; }
        resolve({ status: res.statusCode, json, texto: json ? null : corpo.slice(0, 300) });
      });
    });
    req.on('timeout', () => req.destroy(new Error('B3: tempo esgotado')));
    req.on('error', reject);
    req.end();
  });
}

/** A conferência que a própria B3 indica para o pacote: token e certificado aceitos. */
export async function conferirAcesso(cfg, op = {}) {
  const r = await chamar(cfg, '/api/acesso/healthcheck', op);
  return { ok: r.status === 200, status: r.status, mensagem: r.json?.mensagem || r.json?.status || r.texto || null };
}
