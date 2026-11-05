import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buscarRelatorios, compactarCatalogo, criarCarregadorCatalogo, chaveDeRelatorioValida } from '../api/_research.js';
import { publicarResearch } from '../scripts/publicar-research.mjs';

const documento = (nome, campos = {}) => ({ chave: `2026-10/BTG/${nome}.txt`, alvo: nome, dt: '2026-10-13', casa: 'BTG', tipo: 'empresa', ticker: null, nomeConfere: true, ...campos });
const universo = { empresas: {
  CSAN: { nome: 'COSAN', razao: 'COSAN S.A.', ticker: 'CSAN3', tickers: ['CSAN3'], setor: 'Petróleo. Gás e Biocombustíveis', subsetor: 'Petróleo. Gás e Biocombustíveis', segmento: 'Exploração. Refino e Distribuição' },
  PETR: { nome: 'PETROBRAS', ticker: 'PETR4', tickers: ['PETR3', 'PETR4'], setor: 'Petróleo. Gás e Biocombustíveis' },
  YDUQ: { nome: 'YDUQS PART', ticker: 'YDUQ3', tickers: ['YDUQ3'], setor: 'Consumo Cíclico', subsetor: 'Diversos', segmento: 'Serviços Educacionais' },
} };
const base = { geradoEm: '2026-10-16T10:00:00Z', itens: [
  documento('Cosan - BTG - 13-10-26', { alvo: 'Cosan', ticker: 'CSAN3' }),
  documento('Cosan (comentário) - BTG - 13-10-26', { alvo: 'Cosan (comentário)', ticker: 'CSAN3' }),
  documento('Cosan - BTG - 09-10-26', { alvo: 'Cosan', dt: '2026-10-09', casa: '- BTG' }),
  documento('Setorial - Cosan - UBS - 12-10-26', { alvo: 'Setorial - Cosan', tipo: 'setorial', ticker: 'CSAN3', casa: 'UBS', dt: '2026-10-12' }),
  documento('Setorial - Brazil Oil & Gas - XP - 13-10-26', { alvo: 'Setorial - Brazil Oil & Gas', tipo: 'setorial', ticker: 'PETR4', casa: 'XP' }),
  documento('Setorial - Telecom - XP - 13-10-26', { alvo: 'Setorial - Telecom', tipo: 'setorial', ticker: 'PETR4', casa: 'XP' }),
  documento('Setorial - Education - XP - 10-10-26', { alvo: 'Setorial - Education', tipo: 'setorial', casa: 'XP', dt: '2026-10-10' }),
  documento('Setorial - Food Retail - XP - 13-10-26', { alvo: 'Setorial - Food Retail', tipo: 'setorial', casa: 'XP' }),
  documento('Empresa sem ticker - Safra - 13-10-26', { alvo: 'Empresa sem ticker', casa: 'Safra' }),
  documento('Setorial sem data', { alvo: 'Setorial sem data', tipo: 'setorial', dt: null }),
  documento('Macro', { chave: '2026-10/Itaú BBA/Macro/Macro - Brazil - Itaú BBA - 13-10-26.txt', alvo: 'Macro - Brazil', tipo: 'macro', ticker: 'PETR4', casa: 'Itaú BBA' }),
] };
base.itens.push({ ...base.itens[0] });
const deps = { obterCatalogo: async () => base, obterUniverso: async () => universo };
const consulta = async (query = {}) => {
  const r = await buscarRelatorios(query, deps);
  assert.equal(r.status, 200);
  return r.body;
};

test('Cosan e CSAN3 encontram documentos distintos, inclusive sem ticker, sem deduplicar uma casa no mesmo dia', async () => {
  const porNome = await consulta({ busca: 'cOsÁn' });
  const porTicker = await consulta({ busca: 'csan3' });
  assert.equal(porNome.total, 4);
  assert.deepEqual(porTicker.itens, porNome.itens);
  assert.equal(porNome.acervo.total, base.itens.length - 1);
  assert.equal(porNome.itens.filter((i) => i.data === '2026-10-13').length, 2);
  assert.equal(porNome.itens.find((i) => i.data === '2026-10-09').ticker, 'CSAN3');
  assert.equal(porNome.itens.find((i) => i.tipo === 'setorial').empresa, null);
  assert.equal(porNome.itens.find((i) => i.tipo === 'setorial').setor, null);
});

test('filtro de setor reúne empresas oficiais e títulos setoriais; ticker incidental não classifica o relatório', async () => {
  const energia = await consulta({ setor: 'Petróleo. Gás e Biocombustíveis' });
  assert.equal(energia.total, 4);
  assert.ok(energia.itens.some((i) => i.titulo === 'Brazil Oil & Gas'));
  assert.ok(!energia.itens.some((i) => i.titulo === 'Telecom' || i.tipo === 'macro'));
  const telecom = await consulta({ setor: 'Comunicações' });
  assert.equal(telecom.total, 1);
  assert.equal(telecom.itens[0].titulo, 'Telecom');
  assert.equal(telecom.itens[0].ticker, null);
  const educacao = await consulta({ busca: 'educação' });
  assert.equal(educacao.total, 1);
  assert.equal(educacao.itens[0].titulo, 'Education');
  const alimentar = await consulta({ setor: 'Consumo não Cíclico' });
  assert.equal(alimentar.total, 1);
  assert.equal(alimentar.itens[0].titulo, 'Food Retail');
  assert.ok(!(await consulta({ setor: 'Consumo Cíclico' })).itens.some((i) => i.titulo === 'Food Retail'));
});

test('macro, relatórios sem ticker e sem data continuam acessíveis; facetas vêm do catálogo inteiro', async () => {
  const macro = await consulta({ tipo: 'macro', casa: 'Itaú BBA' });
  assert.equal(macro.total, 1);
  assert.equal(macro.itens[0].titulo, 'Brazil');
  assert.equal(macro.itens[0].setor, null);
  assert.equal(macro.itens[0].ticker, null);
  assert.ok(macro.filtros.casas.includes('Safra'));
  assert.ok(macro.filtros.setores.includes('Comunicações'));
  assert.equal(macro.acervo.ultimaData, '2026-10-13');
  assert.equal((await consulta({ busca: 'empresa sem ticker' })).total, 1);
  const todos = await consulta({ porPagina: '50' });
  assert.equal(todos.itens.at(-1).data, null);
  assert.equal((await consulta({ de: '2026-10-12', ate: '2026-10-13', tipo: 'macro' })).total, 1);
  assert.equal((await consulta({ de: '2026-10-12', tipo: 'setorial' })).total, 4);
});

test('paginação mantém ordem estável e campos internos não são publicados', async () => {
  const todos = await consulta({ porPagina: 50 });
  const um = await consulta({ porPagina: 3, pagina: 1 });
  const dois = await consulta({ porPagina: 3, pagina: 2 });
  assert.deepEqual([...um.itens, ...dois.itens], todos.itens.slice(0, 6));
  assert.equal(um.paginas, Math.ceil(todos.total / 3));
  assert.equal((await consulta({ pagina: '100000' })).itens.length, 0);
  assert.deepEqual(Object.keys(um.itens[0]).sort(), ['casa', 'chave', 'data', 'empresa', 'setor', 'ticker', 'tipo', 'titulo'].sort());
  assert.equal((await consulta({ busca: 'inexistente' })).paginas, 0);
});

test('entradas inválidas são recusadas antes de consultar as fontes', async () => {
  const semLeitura = { obterCatalogo: async () => { throw new Error('Não deveria ler'); } };
  for (const query of [
    { busca: 'a'.repeat(201) }, { busca: ['Cosan'] }, { casa: '\0' }, { setor: 'a'.repeat(121) },
    { tipo: 'outro' }, { de: '2026-02-30' }, { ate: '2026-13-01' }, { de: '2026-10-14', ate: '2026-10-13' },
    { pagina: '1.5' }, { pagina: 0 }, { pagina: -1 }, { pagina: 100001 }, { porPagina: 51 }, { porPagina: [] },
    new URLSearchParams('busca=Cosan&busca=Petrobras'),
  ]) assert.equal((await buscarRelatorios(query, semLeitura)).status, 400, JSON.stringify(query));
});

test('chave segura aceita Macro e títulos Unicode; veta travessia e caminhos fora do formato', () => {
  for (const chave of ['2026-10/BTG/Cosan.txt', '2026-10/Itaú BBA/Macro/Inflação brasileira.txt']) assert.equal(chaveDeRelatorioValida(chave), true);
  for (const chave of ['', null, '../2026-10/BTG/Cosan.txt', '2026-00/BTG/Cosan.txt', '2026-13/BTG/Cosan.txt',
    '2026-10/../Cosan.txt', '2026-10/BTG/../Cosan.txt', '2026-10/BTG/Macro/../Cosan.txt', '2026-10/BTG/Outros/Cosan.txt',
    '2026-10\\BTG\\Cosan.txt', '2026-10/BTG/Cosan\0.txt', '/2026-10/BTG/Cosan.txt', '2026-10/BTG/Cosan.pdf']) assert.equal(chaveDeRelatorioValida(chave), false, String(chave));
});

test('catálogo renovável usa arquivo novo e preserva a última base válida durante falha', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-research-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const arquivo = path.join(dir, 'sellside.json');
  const remoto = compactarCatalogo({ geradoEm: '2026-10-12T10:00:00Z', itens: [documento('Antigo')] });
  let falhar = false;
  const carregar = criarCarregadorCatalogo({ arquivo, consultarRemoto: async () => { if (falhar) throw new Error('offline'); return remoto; }, importarBundle: async () => { throw new Error('Não precisa de bundle'); } });
  assert.equal((await carregar()).itens[0].alvo, 'Antigo');
  const atual = { geradoEm: '2026-10-16T10:00:00Z', itens: [documento('Novo'), documento('Novo sem ticker')] };
  fs.writeFileSync(arquivo, JSON.stringify(atual));
  assert.equal((await carregar()).total, 2);
  falhar = true;
  fs.writeFileSync(arquivo, 'arquivo temporariamente ilegível');
  assert.equal((await carregar()).itens[0].alvo, 'Novo');
  const seguinte = { geradoEm: '2026-10-17T10:00:00Z', itens: [documento('Atualização seguinte')] };
  fs.writeFileSync(arquivo, JSON.stringify(seguinte));
  assert.equal((await carregar()).itens[0].alvo, 'Atualização seguinte');
});

test('bundle mínimo permite pesquisar sem cache, Drive, ou banco; gerador mantém só metadados', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-research-bundle-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'cache'));
  const origem = { ...base, itens: base.itens.map((i) => ({ ...i, textoIntegral: 'Não publicar', projecoes: { 2026: { lucro: 100 } } })) };
  fs.writeFileSync(path.join(dir, 'cache', 'sellside.json'), JSON.stringify(origem));
  const publicado = publicarResearch(dir);
  const fonte = fs.readFileSync(publicado.arquivo, 'utf8');
  assert.ok(!fonte.includes('Não publicar'));
  assert.ok(!fonte.includes('projecoes'));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(fonte).toString('base64')}`);
  const carregar = criarCarregadorCatalogo({ arquivo: path.join(dir, 'ausente.json'), consultarRemoto: async () => null, importarBundle: async () => mod.catalogo });
  const r = await buscarRelatorios({ busca: 'CSAN3' }, { obterCatalogo: carregar, obterUniverso: async () => universo });
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 4);
  assert.equal(publicado.documentos, base.itens.length - 1);
});
