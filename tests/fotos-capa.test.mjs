// Fotos das capas do site (research/fotos-capa.js): o catálogo contra a pasta research/fotos/, a escolha pelas
// palavras do texto e a regra de não repetir foto na home. O arquivo não tem export: carrega como script comum no
// site e aqui entra só pelo efeito (globalThis.FotosSite).
//
// Rodar: node --test tests/fotos-capa.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../research/fotos-capa.js';
import { esquemaDasFotos, catalogoDasFotos, legendaDaCapa, escolherFotos } from '../scripts/site-textos.mjs';
import { MODELO } from '../api/_claude.js';

const F = globalThis.FotosSite;
const PASTA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'research', 'fotos');

test('catálogo e pasta batem: toda foto do catálogo tem arquivo, e todo arquivo está no catálogo', () => {
  const arquivos = fs.readdirSync(PASTA).filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual([...F.IDS].sort(), arquivos);
  assert.equal(new Set(F.IDS).size, F.IDS.length, 'id repetido no catálogo');
  for (const f of F.CATALOGO) {
    assert.match(f.id, /^[a-z0-9-]+$/, `${f.id}: o nome do arquivo vai na URL e na imagem para baixar`);
    assert.match(f.unsplash, /^\d{10,13}-[0-9a-f]{12}$/, `${f.id}: id do Unsplash`);
    assert.ok(f.mostra && f.usar && f.grupo, `${f.id}: descrição e grupo`);
  }
});

test('o prompt e o esquema da redação levam o catálogo inteiro', () => {
  assert.deepEqual(esquemaDasFotos().items.enum, F.IDS);
  const texto = catalogoDasFotos();
  for (const id of F.IDS) assert.ok(texto.includes(`\n${id}: `), `${id} fora do catálogo do prompt`);
});

test('pelo texto: o assunto específico vem antes da bolsa e do dólar, na ordem em que aparece', () => {
  // O panorama do feriado de 20/11/2026 e o fechamento de 19/11/2026, que saíam os dois com a tela de cotações.
  const pano = F.porTexto(['NOVA YORK · TECNOLOGIA', 'Ações de IA derrubam Wall Street']);
  assert.deepEqual(pano.slice(0, 4), ['wall-street', 'wall-street-placa', 'chips', 'datacenter']);
  const fech = F.porTexto(['Ibovespa cai 0,69% e dólar fecha a R$ 5,93 com indefinição na Fazenda e tombo em Nova York'], { ibovD1: -0.0069 });
  assert.equal(fech[0], 'brasilia');
  // Específicas na ordem do título (Fazenda, Nova York); depois as genéricas, também na ordem (Ibovespa, dólar).
  assert.deepEqual(fech, ['brasilia', 'tres-poderes', 'congresso', 'wall-street', 'wall-street-placa', 'bolsa-queda', 'bolsa', 'dolar', 'dolar-nota', 'real']);
  assert.deepEqual(F.porTexto(['Petróleo sobe com tensão no Irã']).slice(0, 2), ['petroleo', 'petroleiro']);
  assert.deepEqual(F.porTexto(['Boletim Focus']), ['copom', 'real']);
});

test('pelo texto: a foto da bolsa segue o dia, e palavra comum não vira assunto', () => {
  assert.deepEqual(F.porTexto(['Ibovespa sobe 1,2% no dia'], { ibovD1: 0.012 }), ['bolsa-alta', 'bolsa']);
  assert.deepEqual(F.porTexto(['Ibovespa cai 0,8%'], { ibovD1: -0.008 }), ['bolsa-queda', 'bolsa']);
  assert.deepEqual(F.porTexto(['Ibovespa fica estável'], { ibovD1: 0.001 }), ['bolsa']);
  assert.ok(!F.porTexto(['Porto Seguro lucra mais no 3T26']).includes('conteineres'), 'Porto Seguro não é porto');
  assert.ok(!F.porTexto(['Investidor avalia se vale a pena']).includes('mineracao'), '"vale" minúsculo não é a Vale');
  assert.ok(F.porTexto(['Vale sobe com minério']).includes('mineracao'));
  assert.ok(!F.porTexto(['O dia da bolsa']).includes('chips'), '"dia" não é IA');
  // O \b do JavaScript não conhece letra acentuada: "Irã" e "café" nunca casavam, e "IRÃ" casava com o IR do imposto.
  assert.equal(F.porTexto(['Tensão no Irã eleva o petróleo'])[0], 'petroleiro');
  assert.deepEqual(F.porTexto(['IRÃ · PETRÓLEO']).slice(0, 2), ['petroleiro', 'petroleo']);
  assert.ok(!F.porTexto(['IRÃ · PETRÓLEO']).includes('impostos'));
  assert.ok(F.porTexto(['Receita muda o IR das empresas']).includes('impostos'));
  assert.deepEqual(F.porTexto(['a ira do mercado']), []);
  assert.equal(F.porTexto(['Preço do café dispara'])[0], 'cafe');
  // "Rumo" só a empresa, com maiúscula; "sem rumo" é a bolsa.
  assert.ok(!F.porTexto(['Bolsa segue sem rumo']).includes('ferrovia'));
  assert.equal(F.porTexto(['Rumo (RAIL3) sobe'])[0], 'ferrovia');
});

test('pelo texto: os temas de 07/12/2026 têm foto própria em vez de cair no genérico', () => {
  const primeira = (s) => F.porTexto([s])[0];
  assert.equal(primeira('Soja sobe com compras da China'), 'soja');
  assert.equal(primeira('Sabesp lucra mais no 3T26'), 'saneamento');
  assert.equal(primeira('Pânico em Wall Street derruba bolsas'), 'tempestade');
  assert.equal(primeira('Vendas de Natal crescem 4%'), 'natal');
  assert.equal(primeira('Rússia ataca Ucrânia e petróleo sobe'), 'russia');
  assert.equal(primeira('Milei anuncia pacote na Argentina'), 'argentina');
  assert.equal(primeira('Eleição americana mexe com o dólar'), 'eleicoes-eua', 'a eleição de lá não é Brasília');
  assert.equal(primeira('Congresso americano aprova orçamento'), 'casa-branca');
  assert.equal(primeira('Câmara dos Deputados aprova isenção do IR'), 'congresso');
  assert.equal(primeira('BYD amplia fábrica na Bahia'), 'carro-eletrico');
  assert.equal(primeira('Leilão de energia solar e eólica'), 'solar');
  assert.equal(primeira('Gás natural sobe na Europa'), 'gas');
  assert.equal(primeira('CCR muda de nome'), 'rodovias');
  assert.equal(primeira('TIM e Vivo disputam o 5G'), 'telecom');
  assert.deepEqual(F.porTexto(['Itaú lucra R$ 11 bi']), ['bancos', 'bancos-predio', 'sao-paulo']);
});

test('legenda da abertura: conferida à parte; recusada, sai sem ela e o texto fica', () => {
  const pac = { texto: '## Próximos dias (agenda)\n- 25/11/2026 10:30 · EUA · PCE e renda pessoal de outubro · BEA\nA agenda de hoje traz o Focus.', fontes: new Map() };
  assert.deepEqual(legendaDaCapa({ capaKicker: 'hoje · 10h30 · eua', capaTitulo: 'PCE de outubro' }, pac), { capaKicker: 'HOJE · 10H30 · EUA', capaTitulo: 'PCE de outubro' });
  const avisos = [];
  assert.deepEqual(legendaDaCapa({ capaKicker: 'HOJE · EUA', capaTitulo: 'Powell fala em Washington' }, pac, (e) => avisos.push(e)), {});
  assert.match(avisos[0], /nome que não está no pacote: Powell/);
  assert.deepEqual(legendaDaCapa({ capaKicker: 'HOJE · EUA', capaTitulo: 'Um título longo demais para caber na legenda da foto' }, pac), {});
});

test('escolha das fotos: chamada à parte, com o texto pronto; id fora do catálogo sai; erro devolve vazio', async () => {
  let pedido = null;
  const chamar = async (p) => { pedido = p; return { json: { fotos: ['petroleiro', 'inventada', 'petroleiro', 'plataforma'] }, custo: 0.004 }; };
  const r = await escolherFotos({ tipo: 'panorama', titulo: 'Petróleo dispara', linhaFina: 'O Irã fechou o estreito.', legenda: 'IRÃ · PETRÓLEO · Estreito fechado', corpo: ['Primeiro.', 'Segundo.'], chamar });
  assert.deepEqual(r, { fotos: ['petroleiro', 'plataforma'], custo: 0.004 });
  assert.equal(pedido.modelo, MODELO, 'Sonnet, não o modelo da redação');
  assert.equal(pedido.esforco, 'low');
  assert.equal(pedido.tempoMs, 30000, 'prazo próprio: a escolha não segura o texto');
  assert.deepEqual(pedido.esquema.properties.fotos.items.enum, F.IDS);
  assert.match(pedido.insumos, /Legenda da capa: IRÃ · PETRÓLEO · Estreito fechado\nTítulo: Petróleo dispara/);
  assert.ok(!pedido.insumos.includes('Segundo.'), 'só o primeiro parágrafo');
  assert.ok(pedido.sistema.includes('\npetroleiro: '), 'o catálogo vai no prompt da escolha');
  const avisos = [];
  const falha = await escolherFotos({ tipo: 'abertura', titulo: 't', linhaFina: 'l', avisar: (e) => avisos.push(e), chamar: async () => { throw new Error('rede caiu'); } });
  assert.deepEqual(falha, { fotos: [], custo: 0 });
  assert.match(avisos[0], /fotos abertura: escolha falhou \(rede caiu\)/);
});

test('opções: a escolha da redação primeiro, sem id que não existe, e a bolsa no fim', () => {
  const o = F.opcoes({ escolhidas: ['gado', 'nao-existe', 'gado', 'cana'], textos: ['Petróleo cai'], legado: 'china' });
  assert.deepEqual(o.slice(0, 2), ['gado', 'cana']);
  assert.ok(!o.includes('nao-existe'));
  assert.ok(o.indexOf('petroleo') > 1 && o.indexOf('china') > o.indexOf('petroleo') && o.at(-1) === 'bolsa', o.join(', '));
  assert.deepEqual(F.validas(['a', 'chips', 'chips', 'fed', 'ouro', 'gado']), ['chips', 'fed', 'ouro']);
});

test('escolher: a home não repete foto; depois da lista, o grupo da primeira opção; tudo ocupado, repete', () => {
  const usadas = new Set();
  const pega = (ops) => { const f = F.escolher(ops, usadas); usadas.add(f); return f; };
  assert.equal(pega(['bolsa', 'dolar']), 'bolsa');
  assert.equal(pega(['bolsa', 'dolar']), 'dolar');
  assert.equal(pega(['bolsa']), 'bolsa-queda', 'outra do grupo da bolsa');
  assert.equal(pega(['chips']), 'chips');
  assert.equal(pega(['chips']), 'datacenter');
  assert.equal(pega(['chips']), 'sao-paulo', 'grupo ocupado: uma das gerais que sobrou');
  assert.equal(F.escolher(['chips'], new Set(F.IDS)), 'chips');
});
