// Servidor de desenvolvimento do Prisma.
// Serve os arquivos estáticos e expõe as mesmas rotas /api/* que existem na Vercel,
// pra que o app rode igual local e em produção. Zero dependências.
//
//   node server.js            -> http://localhost:5173
//   PORT=8080 node server.js

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  carregarEnv, chamarBrapi, chamarBcb, lerBase, gravarBase,
  lerHistoricoLocal, estadoDoAmbiente, tokenDoCabecalho,
} from './api/_core.js';

carregarEnv();

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PORTA = Number(process.env.PORT || 5173);

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.csv': 'text/csv; charset=utf-8',
};

function responderJson(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(texto),
    'Cache-Control': 'no-store',
  });
  res.end(texto);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let tamanho = 0;
    req.on('data', (parte) => {
      tamanho += parte.length;
      if (tamanho > 32 * 1024 * 1024) { reject(new Error('Corpo grande demais')); req.destroy(); return; }
      partes.push(parte);
    });
    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      if (!texto) return resolve(null);
      try { resolve(JSON.parse(texto)); } catch (erro) { reject(erro); }
    });
    req.on('error', reject);
  });
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORTA}`);
  const rota = url.pathname;

  try {
    // ---------------------------------------------------------------- API
    if (rota === '/api/estado') {
      return responderJson(res, 200, estadoDoAmbiente());
    }

    if (rota === '/api/brapi') {
      const params = Object.fromEntries(url.searchParams.entries());
      const { path: caminho, ...resto } = params;
      const r = await chamarBrapi(caminho, resto);
      return responderJson(res, r.status, r.body);
    }

    if (rota === '/api/bcb') {
      const r = await chamarBcb(url.searchParams.get('serie'), url.searchParams.get('inicio'), url.searchParams.get('fim'));
      return responderJson(res, r.status, r.body);
    }

    if (rota === '/api/historico') {
      return responderJson(res, 200, lerHistoricoLocal(url.searchParams.get('tickers') || ''));
    }

    if (rota === '/api/data') {
      if (req.method === 'GET') {
        const r = await lerBase({ token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const corpo = await lerCorpo(req);
        const r = await gravarBase(corpo);
        return responderJson(res, r.status, r.body);
      }
      return responderJson(res, 405, { erro: 'Método não permitido' });
    }

    if (rota === '/api/simular') {
      const { default: simuladorHandler } = await import('./api/simular.js');
      const corpo = req.method === 'POST' ? await lerCorpo(req) : null;
      return simuladorHandler(
        { method: req.method, headers: req.headers, body: corpo },
        {
          status(codigo) { this._codigo = codigo; return this; },
          json(dados) { responderJson(res, this._codigo || 200, dados); },
        },
      );
    }

    if (rota === '/api/otimizar') {
      const { default: otimizadorHandler } = await import('./api/otimizar.js');
      const corpo = req.method === 'POST' ? await lerCorpo(req) : null;
      return otimizadorHandler(
        { method: req.method, headers: req.headers, body: corpo },
        {
          status(codigo) { this._codigo = codigo; return this; },
          json(dados) { responderJson(res, this._codigo || 200, dados); },
        },
      );
    }

    if (rota.startsWith('/api/')) return responderJson(res, 404, { erro: 'Rota não encontrada' });

    // ------------------------------------------------------------ estático
    let relativo = decodeURIComponent(rota);
    if (relativo === '/' || relativo === '') relativo = '/index.html';

    const arquivo = path.join(RAIZ, relativo);
    if (!arquivo.startsWith(RAIZ)) { res.writeHead(403); return res.end('Proibido'); }

    if (!fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
      // SPA: qualquer rota desconhecida volta pro index e o router do app resolve.
      const indice = fs.readFileSync(path.join(RAIZ, 'index.html'));
      res.writeHead(200, { 'Content-Type': TIPOS['.html'], 'Cache-Control': 'no-store' });
      return res.end(indice);
    }

    const extensao = path.extname(arquivo).toLowerCase();
    res.writeHead(200, {
      'Content-Type': TIPOS[extensao] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(arquivo).pipe(res);
  } catch (erro) {
    console.error('[prisma]', erro);
    responderJson(res, 500, { erro: erro.message });
  }
});

servidor.listen(PORTA, () => {
  const estado = estadoDoAmbiente();
  console.log('');
  console.log('  PRISMA · GTF Capital');
  console.log(`  http://localhost:${PORTA}`);
  console.log('');
  console.log(`  brapi token .... ${estado.brapiToken ? 'configurado' : 'FALTANDO (preencha .env.local)'}`);
  console.log(`  persistência ... ${estado.persistencia}`);
  console.log(`  cotahist ....... ${estado.cotahist ? 'importado' : 'não importado (npm run cotahist)'}`);
  console.log('');
});
