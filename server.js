// Servidor de desenvolvimento do Prisma.
// Serve os arquivos estáticos e expõe as mesmas rotas /api/* que existem na Vercel,
// pra que o app rode igual local e em produção. Zero dependências.
//
//   node server.js            -> http://localhost:5173
//   PORT=8080 node server.js
//   HOST=0.0.0.0 node server.js   -> expõe na rede local (só de propósito, ver `HOST`)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  carregarEnv, chamarBrapi, cotacoesDaB3, cotacoesLaFora, cotacoesIntradiarias, chamarBcb, lerBase, gravarBase,
  lerHistoricoLocal, estadoDoAmbiente, tokenDoCabecalho,
  lerTradeIdeas,
  gravarTradeIdeas,
  executarAcessos,
} from './api/_core.js';
import { responderAtivo } from './api/_ativo-servico.js';
import { consultarRelatorio } from './api/_relatorio-sellside.js';
import { executarGerador } from './api/_gerador.js';
import { executarNoticias } from './api/_noticias.js';

carregarEnv();
// Telas que dependem do disco desta máquina (saúde lida dos logs): ligadas aqui, desligadas
// na Vercel. PRISMA_RECURSOS_LOCAIS=0 no .env.local simula a produção (ver api/_casca.js).
if (process.env.PRISMA_RECURSOS_LOCAIS === undefined) process.env.PRISMA_RECURSOS_LOCAIS = '1';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PORTA = Number(process.env.PORT || 5173);
/*
 * Só a própria máquina, a menos que se peça outra coisa.
 *
 * O servidor ouvia em todas as interfaces, sem login no /api/ativo, e servia a
 * pasta do projeto: qualquer um na mesma rede lia a base inteira. Quem precisa
 * abrir de outro aparelho passa HOST=0.0.0.0 sabendo disso.
 */
const HOST = process.env.HOST || '127.0.0.1';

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

    if (rota === '/api/cotacao-b3') {
      const intra = url.searchParams.get('intradiario');
      if (intra) {
        const r = await cotacoesIntradiarias(intra, url.searchParams.get('intervalo'), { laFora: url.searchParams.get('lafora') === '1' });
        return responderJson(res, r.erro ? r.status || 502 : 200, r.erro ? { erro: r.erro } : r);
      }
      const fora = url.searchParams.get('fora');
      return responderJson(res, 200, fora ? await cotacoesLaFora(fora) : await cotacoesDaB3(url.searchParams.get('tickers') || ''));
    }

    if (rota === '/api/bcb') {
      const r = await chamarBcb(url.searchParams.get('serie'), url.searchParams.get('inicio'), url.searchParams.get('fim'));
      return responderJson(res, r.status, r.body);
    }

    if (rota === '/api/historico') {
      return responderJson(res, 200, lerHistoricoLocal(url.searchParams.get('tickers') || ''));
    }

    if (rota === '/api/relatorio-sellside') {
      const alvo = await consultarRelatorio(url.searchParams.get('chave') || '', { formato: url.searchParams.get('formato') });
      if (alvo.body) return responderJson(res, alvo.status, alvo.body);
      if (alvo.url) { res.writeHead(302, { Location: alvo.url, 'Cache-Control': 'private, no-store' }); return res.end(); }
      const pdf = alvo.pdf;
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(alvo.nome)}`,
        'Content-Length': pdf.length,
        'Cache-Control': 'private, no-store',
      });
      return res.end(pdf);
    }

    if (rota === '/api/ativo') {
      // Mesma função da Function da Vercel, sem o login, como sempre foi aqui.
      if (url.searchParams.has('setoresDe')) {
        const { setoresDosPapeis } = await import('./api/_ativo-servico.js');
        const r = await setoresDosPapeis(url.searchParams.get('setoresDe'));
        return responderJson(res, r.status, r.body);
      }
      const r = await responderAtivo(Object.fromEntries(url.searchParams.entries()));
      return responderJson(res, r.status, r.body);
    }

    // A sala do dia do Trading Floor (api/_sala.mjs).
    if (rota === '/api/sala') {
      const { default: sala } = await import('./api/_sala.mjs');
      return sala(req, res);
    }
    // As últimas notícias do webhook (api/_ultimas.mjs): a lista pública e, com o segredo, o recebimento.
    if (rota === '/api/ultimas') {
      const { default: ultimas } = await import('./api/_ultimas.mjs');
      return ultimas(req, res);
    }

    if (rota === '/api/noticias') {
      const r = await executarNoticias({method:req.method,query:Object.fromEntries(url.searchParams),body:['POST','PUT'].includes(req.method)?await lerCorpo(req):{},token:tokenDoCabecalho(req.headers)});
      return responderJson(res,r.status,r.body);
    }

    if (rota === '/api/assistente') {
      if (req.method !== 'POST') return responderJson(res, 405, { erro: 'Método não permitido' });
      const { responderPergunta } = await import('./api/_assistente.js');
      const corpo = (await lerCorpo(req)) || {};
      try {
        return responderJson(res, 200, await responderPergunta({ token: tokenDoCabecalho(req.headers), pergunta: corpo.pergunta, historico: corpo.historico, rota: corpo.rota || {} }));
      } catch (e) {
        return responderJson(res, e.status || 500, { erro: e.message });
      }
    }

    if (rota === '/api/bw') {
      const { executarBwCarta } = await import('./api/_bw-carta.js');
      const r = await executarBwCarta({ method: req.method, query: Object.fromEntries(url.searchParams), body: ['PUT', 'POST'].includes(req.method) ? (await lerCorpo(req)) || {} : {}, token: tokenDoCabecalho(req.headers) });
      return responderJson(res, r.status, r.body);
    }

    if (rota === '/api/gerador') {
      const r = await executarGerador({ method: req.method, query: Object.fromEntries(url.searchParams), body: ['PUT', 'POST', 'DELETE'].includes(req.method) ? await lerCorpo(req) : {}, token: tokenDoCabecalho(req.headers) });
      return responderJson(res, r.status, r.body);
    }

    // Casca nova (prévia v5): Hoje, saúde dos dados e Guia de Ações (api/_casca.js). Na Vercel
    // entram por /api/data?acao=...; aqui valem os dois caminhos.
    const acaoDaCasca = rota === '/api/data' ? url.searchParams.get('acao') : rota.startsWith('/api/') ? rota.slice(5) : null;
    if (acaoDaCasca && ['hoje', 'agenda', 'saude', 'guia', 'guia-casas', 'guia-editar', 'guia-publicar',
      'guia-bdrs', 'guia-bdrs-casas', 'guia-bdrs-editar', 'guia-bdrs-publicar', 'valor-regras'].includes(acaoDaCasca)) {
      const { executarCasca } = await import('./api/_casca.js');
      const r = await executarCasca({ acao: acaoDaCasca, method: req.method, query: Object.fromEntries(url.searchParams), body: req.method === 'POST' ? (await lerCorpo(req)) || {} : null, token: tokenDoCabecalho(req.headers) });
      return responderJson(res, r.status, r.body);
    }

    if (rota === '/api/data') {
      if (url.searchParams.get('acao') === 'acessos') {
        const r = await executarAcessos({ method: req.method, body: ['PUT', 'POST'].includes(req.method) ? await lerCorpo(req) : null, token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      const acao = url.searchParams.get('acao');
      if (acao === 'bw-macro') {
        const { executarBwMacro } = await import('./api/_bw.js');
        const r = await executarBwMacro({ token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      if (acao === 'bw-rf') {
        const { executarBwRf } = await import('./api/_bw-rf.js');
        const r = await executarBwRf({ token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      if (acao === 'relatorios' || acao === 'relatorio-pdf') {
        if (req.method !== 'GET') return responderJson(res, 405, { erro: 'Método não permitido' });
        const { executarRelatoriosPdf, cabecalhosDoPdf } = await import('./api/_relatorios-pdf.js');
        const r = await executarRelatoriosPdf({ chave: acao === 'relatorio-pdf' ? url.searchParams.get('chave') || 'x' : null, token: tokenDoCabecalho(req.headers) });
        if (!r.pdf) return responderJson(res, r.status, r.body);
        res.writeHead(200, cabecalhosDoPdf(r.nome, r.pdf.length));
        return res.end(r.pdf);
      }
      if (req.method === 'GET') {
        const r = await lerBase({ token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const corpo = await lerCorpo(req);
        const r = await gravarBase(corpo, { token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      return responderJson(res, 405, { erro: 'Método não permitido' });
    }

    if (rota === '/api/trade-ideas') {
      if (req.method === 'GET') {
        const r = await lerTradeIdeas({ token: tokenDoCabecalho(req.headers) });
        return responderJson(res, r.status, r.body);
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const corpo = await lerCorpo(req);
        const r = await gravarTradeIdeas(corpo, { token: tokenDoCabecalho(req.headers) });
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

    // Assinaturas do site público (api/assinatura.js na Vercel). Sem as variáveis da cobrança no .env.local, a
    // configuração diz "cobrança desligada" e o resto responde 503 ou 401, como em produção sem elas.
    if (rota === '/api/assinatura') {
      const { executarAssinatura } = await import('./api/_assinaturas.js');
      const corpo = req.method === 'POST' ? await lerCorpo(req).catch(() => null) : null;
      const r = await executarAssinatura({ metodo: req.method, url: req.url, cabecalhos: req.headers, corpo });
      if (r.binario) { res.writeHead(r.status, { 'Content-Type': r.tipo || 'application/octet-stream', 'Cache-Control': 'no-store', ...(r.arquivo ? { 'Content-Disposition': `inline; filename="guia.pdf"; filename*=UTF-8''${encodeURIComponent(r.arquivo)}` } : {}) }); return res.end(r.binario); }
      if (typeof r.texto === 'string') { res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(r.texto); }
      return responderJson(res, r.status, r.corpo);
    }

    // Configuração pública da conta do site (api/meu-prisma-config.js na Vercel): sem as variáveis no
    // .env.local devolve {} e a Minha Carteira segue sem login, como em produção sem elas.
    if (rota === '/api/meu-prisma-config') {
      const { default: configDaConta } = await import('./api/meu-prisma-config.js');
      let status = 200;
      return configDaConta({ url: req.url }, { setHeader() {}, status(c) { status = c; return this; }, json(j) { responderJson(res, status, j); return this; } });
    }

    if (rota.startsWith('/api/')) return responderJson(res, 404, { erro: 'Rota não encontrada' });

    // ------------------------------------------------------------ estático
    // Normalizado ANTES do filtro: "/app/..%2Fcache/x" só vira "/cache/x" depois de decodificar.
    let relativo = path.posix.normalize(decodeURIComponent(rota));
    /*
     * Dados privados e fontes de servidor não são conteúdo estático.
     *
     * `cache/` entra na lista pelo mesmo motivo de estar no `.vercelignore`: ali
     * mora o acervo de research de terceiros (`sellside.json`, 9,8 MB com os
     * setoriais e macro que o /api/ativo nunca expõe), o universo e as fichas.
     * Servido como estático, saía inteiro para quem soubesse a URL. Sem
     * diferenciar maiúscula: o disco do Mac não diferencia, e "/CACHE/" abria
     * o mesmo arquivo.
     */
    if (/^\/(?:api|cache|data|dados|scripts|private|\.git|\.vercel)(?:\/|$)/i.test(relativo) || relativo.split('/').some(p => p.toLowerCase().startsWith('.env'))) {
      res.writeHead(404); return res.end('Não encontrado');
    }
    if (relativo === '/' || relativo === '') relativo = '/index.html';

    let arquivo = path.join(RAIZ, relativo);
    if (!arquivo.startsWith(RAIZ)) { res.writeHead(403); return res.end('Proibido'); }
    // Pasta com index.html próprio (o site público em research/) abre a página dela, como na Vercel.
    if (fs.existsSync(arquivo) && fs.statSync(arquivo).isDirectory() && fs.existsSync(path.join(arquivo, 'index.html'))) {
      arquivo = path.join(arquivo, 'index.html');
    }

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

servidor.listen(PORTA, HOST, () => {
  const estado = estadoDoAmbiente();
  console.log('');
  console.log('  PRISMA · GTF Capital');
  console.log(`  http://localhost:${PORTA}${HOST === '127.0.0.1' ? '' : `  (ouvindo em ${HOST})`}`);
  console.log('');
  console.log(`  brapi token .... ${estado.brapiToken ? 'configurado' : 'FALTANDO (preencha .env.local)'}`);
  console.log(`  persistência ... ${estado.persistencia}`);
  console.log(`  cotahist ....... ${estado.cotahist ? 'importado' : 'não importado (npm run cotahist)'}`);
  console.log('');
});
