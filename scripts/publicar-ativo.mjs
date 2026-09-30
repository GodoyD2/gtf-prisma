// Embute o acervo de research, as bases de mercado, os fundamentos, o universo
// e as fichas no bundle da função da tela Ativo.
//
//   npm run publicar:ativo                  regenera o universo se estiver velho
//   npm run publicar:ativo -- --sem-universo publica o universo que houver
//
// Por que não servir os arquivos de `cache/` direto: na Vercel tudo que está
// na raiz do projeto vira arquivo estático PÚBLICO. `cache/sellside.json`
// ficaria baixável em `/cache/sellside.json`, entregando research de terceiros
// para quem soubesse a URL. Arquivo dentro de `api/` começando com `_` entra
// no bundle da função e não é servido: é o mesmo caminho do `api/_base.js`.
//
// São CINCO módulos, e a separação é o ponto. A busca (a chamada sem ticker, a
// mais frequente) precisa do acervo e do universo; se tudo morasse num arquivo
// só, cada busca faria a função carregar os 15 MB de demonstrações da CVM, a
// base de preço inteira e as fichas das 460 empresas para não usar nenhum
// deles. Cada leitor importa só o seu módulo, com `import()` preguiçoso:
//
//   api/_ativo-dados.js        acervo enxuto, nomes, ações e setores da B3
//   api/_ativo-precos.js       base de preço COMPLETA, eventos, proventos e CDI
//   api/_ativo-fundamentos.js  demonstrações da CVM
//   api/_ativo-universo.js     uma linha por empresa, árvore setorial e rankings
//   api/_ativo-fichas.js       o que só a página da empresa usa
//
// O índice de research publicado é ENXUTO. A tela usa só o que está atribuído
// a uma empresa; setorial e macro entram apenas como contagem, para o acervo
// poder dizer o seu tamanho sem carregar 5.000 registros que ninguém consulta.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = path.join(RAIZ, 'api');
const CACHE = path.join(RAIZ, 'cache');

function ler(nome) {
  try { return JSON.parse(fs.readFileSync(path.join(CACHE, nome), 'utf8')); } catch { return null; }
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const mtime = (nome) => { try { return fs.statSync(path.join(CACHE, nome)).mtimeMs; } catch { return 0; } };

/*
 * O dado vai como TEXTO de JSON dentro do módulo, não como literal de objeto.
 *
 * Um literal de 15 MB passa pelo analisador de JavaScript inteiro, que é mais
 * lento que o de JSON; `JSON.parse` sobre uma string é o caminho que o V8
 * recomenda para objeto grande, e é o que pesa na partida a frio da função.
 * O literal vai entre aspas simples: JSON tem aspas duplas em toda chave, e
 * escapá-las poria 10% a mais no arquivo. Basta escapar a barra invertida e o
 * apóstrofo (o "D'Or" do catálogo).
 */
const literal = (texto) => `'${texto.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function gravarModulo(arquivo, exportacoes, comentario) {
  const partes = [
    `// GERADO por scripts/publicar-ativo.mjs. Não edite à mão.`,
    `// ${comentario}`,
    `// Dentro de api/ e começando com _, entra no bundle e não é servido como estático.`,
  ];
  for (const [nome, valor] of Object.entries(exportacoes)) {
    partes.push(`export const ${nome} = JSON.parse(${literal(JSON.stringify(valor))});`);
  }
  const destino = path.join(API, arquivo);
  const parcial = `${destino}.parcial`;
  fs.writeFileSync(parcial, `${partes.join('\n')}\n`);
  fs.renameSync(parcial, destino);
  return fs.statSync(destino).size;
}

/*
 * Universo velho publicado é número velho com cara de novo.
 *
 * O job diário roda os coletores e depois este script; se o universo não for
 * refeito, o ranking de maiores altas do dia sairia com o pregão de ontem ao
 * lado do gráfico de hoje. Então, quando qualquer base de que ele depende é
 * mais nova que ele, ou quando o último pregão mudou, ele é refeito aqui. Se
 * falhar, publica o que havia e diz, em vez de travar a publicação de preço.
 */
function universoEmDia() {
  const universo = ler('universo.json');
  if (!universo) return { ok: false, motivo: 'cache/universo.json não existe' };
  const precos = ler('simulador-precos.json');
  const ultimo = precos?.datas?.[precos.datas.length - 1] || null;
  if (ultimo && universo.dataPreco !== ultimo) return { ok: false, motivo: `cache/universo.json é de ${universo.dataPreco} e a base de preço vai até ${ultimo}` };
  const feito = mtime('universo.json');
  const bases = ['simulador-precos.json', 'simulador-proventos.json', 'simulador-eventos.json', 'fundamentos.json', 'sellside.json', 'acoes.json', 'simulador-setores.json'];
  const nova = bases.find((b) => mtime(b) > feito);
  if (nova) return { ok: false, motivo: `cache/${nova} é mais nova que cache/universo.json` };
  return { ok: true };
}

function principal() {
  const semUniverso = process.argv.includes('--sem-universo');
  const sellside = ler('sellside.json');
  const fundamentos = ler('fundamentos.json');

  if (!sellside) {
    console.error('\n  Falta cache/sellside.json. Rode `npm run sellside` antes.\n');
    process.exit(1);
  }

  console.log('');
  if (!semUniverso) {
    const estado = universoEmDia();
    if (!estado.ok) {
      console.log(`  ${estado.motivo}: refazendo com npm run universo...`);
      const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts', 'universo.mjs')], { cwd: RAIZ, encoding: 'utf8' });
      if (r.status !== 0) {
        console.log(`  AVISO: npm run universo falhou (${(r.stderr || '').trim().split('\n').pop()}); publico o universo que houver.`);
      } else {
        const tempo = (r.stdout.match(/Tempo: .*/) || [''])[0];
        console.log(`  Universo refeito. ${tempo}`);
      }
    }
  }

  /*
   * Só os campos que a tela lê.
   *
   * O registro completo carrega tamanho do arquivo, versão do extrator e a
   * marca de conferência de nome, que servem ao script e não à tela. Deixar
   * tudo dentro do bundle da função é peso que ninguém usa em produção.
   */
  const itens = sellside.itens
    .filter((i) => i.tipo === 'empresa' && i.ticker && i.dt)
    .map((i) => ({
      chave: i.chave, casa: i.casa, tipo: i.tipo, alvo: i.alvo, dt: i.dt, ticker: i.ticker,
      rating: i.rating ?? null, ratingBruto: i.ratingBruto ?? null,
      precoAlvo: i.precoAlvo ?? null, preco: i.preco ?? null,
      upside: i.upside ?? null, dividendYield: i.dividendYield ?? null,
      moeda: i.moeda ?? 'BRL', tickerDe: i.tickerDe ?? null,
      projecoes: i.projecoes ?? null,
    }));
  // Trava, não enfeite: relatório setorial ou macro é material de terceiros
  // que a tela não consulta, e não tem por que ir para o servidor.
  if (itens.some((i) => i.tipo !== 'empresa')) throw new Error('Registro que não é de empresa no acervo publicado.');

  const enxuto = {
    geradoEm: sellside.geradoEm,
    // O total do acervo é o que a tela carimba, e inclui setorial e macro.
    total: sellside.total ?? sellside.itens.length,
    porTipo: sellside.itens.reduce((m, i) => ({ ...m, [i.tipo]: (m[i.tipo] || 0) + 1 }), {}),
    casas: [...new Set(sellside.itens.map((i) => i.casa))].sort(),
    itens,
    pendencias: sellside.pendencias?.length || 0,
  };

  // O nome da empresa, para a busca funcionar por nome e não só por código.
  const catalogo = ler('empresas-b3.json');
  const nomes = {};
  for (const e of catalogo?.empresas || []) if (e.prefixo && !nomes[e.prefixo]) nomes[e.prefixo] = e.pregao || e.razao || '';

  const acoes = ler('acoes.json')?.emissores || {};
  // Setor da B3: é o que separa quem tem EV de quem não tem, e o plano de
  // contas não separa (a BR Partners escritura como indústria).
  const setores = ler('simulador-setores.json')?.setores || {};

  /*
   * A base de preço vai INTEIRA.
   *
   * Antes ia só a dos papéis com research, desde o primeiro relatório: a tela
   * era a do acervo. Agora qualquer empresa do universo tem página, com
   * retorno de cinco anos, drawdown e múltiplos no tempo, e o recorte
   * deixaria a página de quem não tem research sem gráfico. Eventos e
   * proventos vão junto porque a página ajusta a série de QUALQUER papel na
   * hora, e o CDI é o benchmark de renda fixa do gráfico.
   */
  const precos = ler('simulador-precos.json') || { datas: [], series: {} };
  const eventos = { series: ler('simulador-eventos.json')?.series || {} };
  const proventos = { geradoEm: ler('simulador-proventos.json')?.geradoEm || null, series: ler('simulador-proventos.json')?.series || {} };
  const cdi = ler('simulador-cdi.json') || { d: [], t: [] };

  const universo = ler('universo.json');
  const fichas = ler('fichas.json');
  if (!universo) console.log('  AVISO: sem cache/universo.json; a tela sai sem busca completa, rankings e setores.');

  const tamanhos = {
    '_ativo-dados.js': gravarModulo('_ativo-dados.js', { sellside: enxuto, nomes, acoes, setores },
      'Acervo de research (só relatórios de empresa), nomes, quantidade de ações e setores da B3.'),
    '_ativo-precos.js': gravarModulo('_ativo-precos.js', { precos, eventos, proventos, cdi: { d: cdi.d || [], t: cdi.t || [] } },
      'Base de preço completa do simulador (COTAHIST), eventos societários da B3, proventos e CDI.'),
    '_ativo-fundamentos.js': gravarModulo('_ativo-fundamentos.js', { fundamentos: fundamentos || { empresas: {} } },
      'Demonstrações da CVM (DFP e ITR).'),
    '_ativo-universo.js': gravarModulo('_ativo-universo.js', { universo: universo || { empresas: {}, setores: { arvore: [] }, mercado: { rankings: {} }, papeis: {} } },
      'Universo de ações: uma linha por empresa, árvore setorial e rankings (scripts/universo.mjs).'),
    '_ativo-fichas.js': gravarModulo('_ativo-fichas.js', { fichas: fichas || {} },
      'Fichas das empresas: histórico, múltiplos no tempo, proventos, valuation e scores (scripts/universo.mjs).'),
  };

  console.log(`  ${enxuto.total} documentos no acervo · ${itens.length} atribuídos a empresa`);
  console.log(`  por tipo: ${Object.entries(enxuto.porTipo).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  console.log(`  ${Object.keys(fundamentos?.empresas || {}).length} empresas com fundamentos da CVM`);
  console.log(`  ${Object.keys(precos.series).length} papéis com preço desde ${precos.datas[0] || '?'} até ${precos.datas[precos.datas.length - 1] || '?'} · ${Object.keys(proventos.series).length} com proventos · ${Object.keys(eventos.series).length} com eventos`);
  console.log(`  ${Object.keys(nomes).length} nomes · ${Object.keys(acoes).length} emissores com ações · ${Object.keys(setores).length} emissores com setor`);
  if (universo) console.log(`  universo de ${universo.dataPreco}: ${Object.keys(universo.empresas || {}).length} linhas · ${Object.keys(fichas || {}).length} fichas`);
  for (const [arquivo, tamanho] of Object.entries(tamanhos)) console.log(`  api/${arquivo.padEnd(24)} ${mb(tamanho).padStart(8)}`);
  console.log(`  total ${mb(Object.values(tamanhos).reduce((a, b) => a + b, 0))}`);
  console.log('');
}

principal();
