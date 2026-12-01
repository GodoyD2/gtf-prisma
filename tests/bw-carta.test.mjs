import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { catalogoDoPainel } from '../api/_bw-fatos.js';
import { extrairNumeros, verificarCarta, avaliarConta } from '../api/_bw-verificar.js';
import { textoDoDocx, executarBwCarta, herdarDeclaracoes, alocacaoDosScores, fatosDaPesquisa, removerFrases } from '../api/_bw-carta.js';
import { pesosPublicaveis, pesosExatos } from '../api/_bw-motor.js';
import { verificarVoz, checarScores } from '../api/_bw-verificar.js';
import { lerStream } from '../api/_claude.js';
import { CLASSES as CLASSES_11, CLASSES_10, PERFIS } from '../api/_bw-prompts.js';

// As cartas de setembro a novembro de 2026 têm 10 classes (sem Fundos Imobiliários): os testes delas usam a
// lista de 10. Dezembro em diante tem 11 (Revisão 2 do Comitê), e os testes de dezembro usam CLASSES_11.
const CLASSES = CLASSES_10;

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PAINEL_3010 = path.join(AQUI, 'fixtures', 'bw-macro-2026-10-30.json');
const painel = JSON.parse(fs.readFileSync(PAINEL_3010, 'utf8'));
const catalogo = catalogoDoPainel(painel);

// Scores do Comitê: outubro (carta de 05/10/2026) e novembro (comitê de 28/10/2026).
const OUTUBRO = { 'RF Pós-fixada': 90, 'RF Inflação': 90, 'RF Pré': 75, 'RF Exterior': 60, Multimercados: 0, 'RV Conservadora': 75, 'RV Agressiva': 50, 'RV Exterior': 55, Alternativos: 20, Previdência: 0 };
const NOVEMBRO = { 'RF Pós-fixada': 100, 'RF Inflação': 60, 'RF Pré': 30, 'RF Exterior': 80, Multimercados: 0, 'RV Conservadora': 50, 'RV Agressiva': 25, 'RV Exterior': 60, Alternativos: 20, Previdência: 0 };

// A tabela da Carta de novembro de 2026, como ela é impressa (com a variação contra outubro entre parênteses).
const TABELA_NOVEMBRO = `Classe\tConservador\tModerado\tArrojado\tAgressivo
RF Pós-fixada 43,58% (+2,56) 28,94% (+2,17) 16,91% (+1,27) 7,57% (+0,95)
RF Inflação 17,82% (−0,98) 15,04% (−1,03) 17,01% (−0,87) 5,56% (−1,06)
RF Pré 10,34% (−2,10) 8,87% (−1,29) 5,36% (−1,38) 4,04% (−1,87)
RF Exterior 13,22% (+1,61) 10,80% (+1,20) 7,24% (+1,04) 6,57% (+1,37)
Multimercados 0,00% 0,00% 0,00% 0,00%
RV Conservadora 4,79% (−0,74) 12,05% (−0,88) 16,45% (−0,62) 15,15% (−1,40)
RV Agressiva 3,83% (−0,78) 10,61% (−0,93) 15,04% (−0,68) 22,73% (−0,91)
RV Exterior 5,17% (+0,38) 10,03% (+0,61) 17,01% (+1,02) 31,31% (+2,47)
Alternativos 1,25% (+0,05) 3,66% (+0,15) 4,98% (+0,22) 7,07% (+0,45)
Previdência 0,00% 0,00% 0,00% 0,00%
Total 100,00% 100,00% 100,00% 100,00%`;

/** .docx mínimo: um zip com word/document.xml comprimido (deflate), como o Word grava. */
function docxCom(paragrafos) {
  const xml = `<?xml version="1.0"?><w:document><w:body>${paragrafos.map((p) => `<w:p><w:r><w:t>${p.replace(/&/g, '&amp;')}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
  const dados = zlib.deflateRawSync(Buffer.from(xml));
  const nome = Buffer.from('word/document.xml');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(xml.length, 22); local.writeUInt16LE(nome.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(dados.length, 20); central.writeUInt32LE(xml.length, 24); central.writeUInt16LE(nome.length, 28); central.writeUInt32LE(0, 42);
  const inicioCentral = local.length + nome.length + dados.length;
  const fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(1, 8); fim.writeUInt16LE(1, 10);
  fim.writeUInt32LE(central.length + nome.length, 12); fim.writeUInt32LE(inicioCentral, 16);
  return Buffer.concat([local, nome, dados, central, nome, fim]);
}

test('extrai números da carta e ignora datas, anos, ordinais e nomes com número', () => {
  const t = 'Fed manteve 3,75-4,00% em 28/10. Ibovespa −18,12% (pior desde mar/2020), 167.922 pontos, máxima de 209.067. R$ 5,44 e US$ 113,41; +117 bps no 2º turno, 3T26, 1S27, às 10h, em 2032, S&P 500, COP31 e G7.';
  assert.deepEqual(extrairNumeros(t).map((n) => n.bruto), ['3,75', '4,00%', '−18,12%', '167.922 pontos', '209.067', 'R$ 5,44', 'US$ 113,41', '+117 bps']);
  const [a, b] = extrairNumeros('3,75-4,00%');
  assert.equal(a.valor, 3.75); assert.equal(b.valor, 4, 'o traço de uma faixa não vira sinal de menos');
  assert.equal(extrairNumeros('−0,67% do PIB')[0].valor, -0.67);
  // Nome com número e prazo como rótulo não são dado (falsos alarmes da carta de novembro em produção).
  assert.deepEqual(extrairNumeros('O IPCA-15 de outubro e o juro real de 5 anos em 8,03%; alta de 5% em 3 meses; 17 pregões.').map((n) => n.bruto), ['8,03%', '5%', '17']);
});

test('catálogo do painel de 30/10 tem os números da carta de novembro', () => {
  const v = (id) => catalogo.find((f) => f.id === id)?.valor;
  assert.equal(v('selic'), 13.75);
  assert.equal(v('td.ipca2032@2026-10-30'), 7.89);
  assert.equal(v('focus.IPCA.2027.hoje').toFixed(2), '4.76');
  assert.equal(Math.round(v('ibov@2026-10-30')), 167922);
  assert.equal(Math.round(v('ibov.max')), 209067);
  assert.equal(v('brent@2026-10-30').toFixed(2), '113.43');
  assert.equal(new Set(catalogo.map((f) => f.id)).size, catalogo.length, 'id repetido quebraria a verificação');
});

test('conta só aceita aritmética sobre ids do catálogo', () => {
  const porId = new Map(catalogo.map((f) => [f.id, f]));
  assert.equal(Math.round(avaliarConta('({td.ipca2032@2026-10-30} - {td.ipca2032@2026-10-23}) * 100', porId).valor), 113);
  assert.match(avaliarConta('{nao.existe} * 2', porId).erro, /fora do catálogo/);
  // 7,89 − 6,76 dá 113 bps com os valores cheios e com os exibidos; a conta exibida arredonda cada parcela.
  assert.equal(avaliarConta('{td.ipca2032@2026-10-30}', porId, { comoExibido: true }).valor, 7.89);
  assert.equal(porId.get('meta.teto').valor, 4.5);
  assert.match(avaliarConta('process.exit(1)', porId).erro, /sem nenhum id/);
  assert.match(avaliarConta('{selic} + process.exit(1)', porId).erro, /não aritmético/);
});

test('verificação: confere cada número e bloqueia o que não tem origem ou não bate', () => {
  const secoes = [{
    id: 'domestico', titulo: 'Cenário Doméstico', manchete: 'Juro real acima de 7,5% e pré acima de 15%.',
    blocos: [
      { tipo: 'paragrafo', titulo: '', texto: 'Em 30/10, Tesouro IPCA+ 2032 a IPCA + 7,89% (6,76% em 23/10), alta de 113 bps. Selic em 13,75%.' },
      { tipo: 'paragrafo', titulo: '', texto: 'O Ibovespa fecha outubro em 167.922 pontos, 19,7% abaixo da máxima de 209.067. Focus de IPCA 2027 em 4,76%.' },
      { tipo: 'paragrafo', titulo: '', texto: 'RF Pré vai de 75 para 30. O comitê vê inflação de 5,20% no ano. Dez classes, [VERIFICAR: capex da Alphabet no 3T].' },
      { tipo: 'paragrafo', titulo: '', texto: 'Erros de propósito: IPCA 12 meses em 4,57%, alta de +117 bps, dólar a R$ 5,44, 17 pregões.' },
    ],
  }];
  const numeros = [
    { trecho: '7,89%', origem: 'painel', ref: 'td.ipca2032@2026-10-30' },
    { trecho: '6,76%', origem: 'painel', ref: 'td.ipca2032@2026-10-23' },
    { trecho: '113 bps', origem: 'conta', conta: '({td.ipca2032@2026-10-30} - {td.ipca2032@2026-10-23}) * 100' },
    { trecho: '13,75%', origem: 'painel', ref: 'selic' },
    { trecho: '167.922', origem: 'painel', ref: 'ibov@2026-10-30' },
    { trecho: '19,7%', origem: 'conta', conta: '(1 - {ibov@2026-10-30} / {ibov.max}) * 100' },
    { trecho: '209.067', origem: 'painel', ref: 'ibov.max' },
    { trecho: '4,76%', origem: 'painel', ref: 'focus.IPCA.2027.hoje' },
    { trecho: '75', origem: 'comite', ref: 'score_anterior.RF Pré' },
    { trecho: '30', origem: 'comite', ref: 'score.RF Pré' },
    { trecho: '5,20%', origem: 'transcricao', citacao: 'perspectiv fechar o ano na casa de 5,20 a inflação' },
    { trecho: '7,5%', origem: 'carta_anterior', citacao: 'juro real acima de 7,5% em todos os vértices longos' },
    { trecho: '15%', origem: 'estrutural' },
    { trecho: '4,57%', origem: 'painel', ref: 'ipca.12m@2026-09' },
    { trecho: '+117 bps', origem: 'conta', conta: '({td.ipca2032@2026-10-30} - {td.ipca2032@2026-10-23}) * 100' },
    { trecho: '17', origem: 'estrutural' },
  ];
  const carta = { grade: { classes: [{ classe: 'RF Pré', anterior: 75, score: 30 }] } };
  const v = verificarCarta({
    secoes, numeros, catalogo, carta,
    transcricao: 'Então, perspectiv fechar o ano na casa de 5,20 a inflação e esse juro',
    anterior: 'A carta registrou juro real acima de 7,5% em todos os vértices longos.',
  });
  const status = (trecho) => v.itens.filter((i) => i.trecho === trecho).map((i) => i.status);
  for (const t of ['7,89%', '6,76%', '113 bps', '13,75%', '167.922 pontos', '19,7%', '209.067', '4,76%', '75', '30', '5,20%']) assert.deepEqual(status(t), ['ok'], t);
  assert.deepEqual(status('7,5%'), ['revisar'], 'dado da carta anterior pede revisão');
  assert.deepEqual(status('15%'), ['bloqueado'], 'percentual não é contagem');
  assert.deepEqual(status('4,57%'), ['bloqueado'], 'o IBGE publicou 4,58%');
  assert.deepEqual(status('+117 bps'), ['bloqueado'], 'a conta oficial dá 113 bps');
  assert.deepEqual(status('R$ 5,44'), ['bloqueado'], 'sem origem declarada');
  assert.deepEqual(status('17'), ['ok'], 'inteiro pequeno sem unidade pode ser contagem');
  assert.ok(v.itens.some((i) => i.origem === 'pendencia' && i.status === 'bloqueado'));
  assert.equal(v.itens.find((i) => i.trecho === '4,57%').motivo.includes('4,58'), true);
});

test('transcrição em .docx vira texto, parágrafo por parágrafo', () => {
  const texto = textoDoDocx(docxCom(['Comitê de Investimentos & BW', 'Felipe: reverter os movimentos de setembro.']));
  assert.equal(texto, 'Comitê de Investimentos & BW\nFelipe: reverter os movimentos de setembro.');
  assert.throws(() => textoDoDocx(Buffer.from('não é zip')), /docx válido/);
  const real = path.join(os.homedir(), 'Downloads', 'Comitê de Investimentos __ BW - 2026_10_28 14_57 GMT-03_00 - Anotações do Gemini.docx');
  if (fs.existsSync(real)) assert.match(textoDoDocx(fs.readFileSync(real)), /Felipe von Eye Corleta/);
});

/** Os pesos e as variações da tabela impressa, lidos linha a linha. */
function tabelaImpressa() {
  const pesos = Object.fromEntries(PERFIS.map((p) => [p, {}]));
  const variacoes = Object.fromEntries(PERFIS.map((p) => [p, {}]));
  for (const linha of TABELA_NOVEMBRO.split('\n')) {
    const classe = CLASSES.find((c) => linha.startsWith(`${c} `));
    if (!classe) continue;
    const pares = [...linha.slice(classe.length).matchAll(/(\d+,\d+)%(?:\s*\(([+−]\d+,\d+)\))?/g)];
    PERFIS.forEach((p, i) => {
      pesos[p][classe] = Number(pares[i][1].replace(',', '.'));
      variacoes[p][classe] = pares[i][2] ? Number(pares[i][2].replace('−', '-').replace(',', '.')) : 0;
    });
  }
  return { pesos, variacoes };
}

test('motor reproduz os 40 pesos e as 40 variações da carta de novembro, ao centésimo', () => {
  const impressa = tabelaImpressa();
  const a = alocacaoDosScores(CLASSES.map((c) => ({ classe: c, score: NOVEMBRO[c], anterior: OUTUBRO[c] })), '2026');
  for (const p of PERFIS) {
    for (const c of CLASSES) {
      assert.equal(a.pesos[p][c], impressa.pesos[p][c], `${p} ${c}`);
      assert.equal(a.variacoes[p][c], impressa.variacoes[p][c], `variação ${p} ${c}`);
    }
    assert.equal(Math.round(Object.values(a.pesos[p]).reduce((x, y) => x + y, 0) * 100), 10000, `${p} soma 100,00`);
  }
  // Sem arredondar, o motor fica a menos de 0,015 pp do impresso (critério da especificação, 6.4).
  const exatos = pesosExatos(NOVEMBRO, '2026');
  for (const p of PERFIS) for (const c of CLASSES) assert.ok(Math.abs(exatos[p][c] - impressa.pesos[p][c]) < 0.015, `${p} ${c}`);
  assert.throws(() => pesosPublicaveis({ ...NOVEMBRO, 'RF Pré': 120 }, '2026'), /inválido/);
  assert.throws(() => pesosPublicaveis(NOVEMBRO), /versão SAA/, 'sem versão, erro: a vigente tem 11 classes');
  assert.equal(alocacaoDosScores(CLASSES.map((c) => ({ classe: c, score: c === 'RF Pré' ? null : 50 })), '2026'), null, 'score faltando não gera alocação');
});

// Tabelas impressas (Carta Macro técnica do Comitê): setembro e outubro de 2026, na ordem das classes.
const SETEMBRO_SCORES = { 'RF Pós-fixada': 100, 'RF Inflação': 75, 'RF Pré': 50, 'RF Exterior': 75, Multimercados: 0, 'RV Conservadora': 75, 'RV Agressiva': 30, 'RV Exterior': 65, Alternativos: 20, Previdência: 0 };
const coluna = (linhas) => Object.fromEntries(PERFIS.map((p, k) => [p, Object.fromEntries(CLASSES.map((c, i) => [c, linhas[i][k]]))]));
const SETEMBRO_IMPRESSO = coluna([[42.29, 27.99, 16.36, 7.21], [18.12, 15.39, 17.27, 6.01], [11.15, 9.33, 5.91, 4.81], [12.55, 10.26, 6.82, 6.01], [0, 0, 0, 0], [5.58, 13.06, 17.27, 16.83], [3.90, 10.54, 14.82, 22.12], [5.20, 9.89, 16.73, 30.28], [1.21, 3.54, 4.82, 6.73], [0, 0, 0, 0]]);
const OUTUBRO_IMPRESSO = coluna([[41.02, 26.77, 15.64, 6.62], [18.80, 16.07, 17.88, 6.62], [12.44, 10.16, 6.74, 5.91], [11.61, 9.60, 6.20, 5.20], [0, 0, 0, 0], [5.53, 12.93, 17.07, 16.55], [4.61, 11.54, 15.72, 23.64], [4.79, 9.42, 15.99, 28.84], [1.20, 3.51, 4.76, 6.62], [0, 0, 0, 0]]);
const OUTUBRO_VARIACAO = coluna([[-1.27, -1.22, -0.72, -0.59], [0.68, 0.68, 0.61, 0.61], [1.29, 0.83, 0.83, 1.10], [-0.94, -0.66, -0.62, -0.81], [0, 0, 0, 0], [-0.05, -0.13, -0.20, -0.28], [0.71, 1.00, 0.90, 1.52], [-0.41, -0.47, -0.74, -1.44], [-0.01, -0.03, -0.06, -0.11], [0, 0, 0, 0]]);

test('motor reproduz a carta de outubro, e a variação parte dos pesos IMPRESSOS de setembro', () => {
  const classes = CLASSES.map((c) => ({ classe: c, score: OUTUBRO[c], anterior: SETEMBRO_SCORES[c] }));
  const a = alocacaoDosScores(classes, '2026', SETEMBRO_IMPRESSO);
  for (const p of PERFIS) {
    for (const c of CLASSES) {
      assert.equal(a.pesos[p][c], OUTUBRO_IMPRESSO[p][c], `${p} ${c}`);
      assert.equal(a.variacoes[p][c], OUTUBRO_VARIACAO[p][c], `variação ${p} ${c}`);
    }
  }
  // Setembro arredondou o Agressivo por outra regra; recalcular setembro pelo motor erra duas variações.
  const recalculado = alocacaoDosScores(classes, '2026');
  assert.equal(recalculado.variacoes.Agressivo['RF Pós-fixada'], -0.58);
  assert.deepEqual(PERFIS.map((p) => [a.agregados[p]['Exterior (RF + RV)'], Math.round((a.agregados[p]['Exterior (RF + RV)'] - a.agregadosAntes[p]['Exterior (RF + RV)']) * 100) / 100]),
    [[16.40, -1.35], [19.02, -1.13], [22.19, -1.36], [34.04, -2.25]], 'linha Exterior (RF + RV) da carta de outubro');
});

test('linhas de total da carta de novembro: Exterior e RV Brasil, com a variação', () => {
  const a = alocacaoDosScores(CLASSES.map((c) => ({ classe: c, score: NOVEMBRO[c] })), '2026', OUTUBRO_IMPRESSO);
  const linha = (nome) => PERFIS.map((p) => [a.agregados[p][nome], Math.round((a.agregados[p][nome] - a.agregadosAntes[p][nome]) * 100) / 100]);
  assert.deepEqual(linha('Exterior (RF + RV)'), [[18.39, 1.99], [20.83, 1.81], [24.25, 2.06], [37.88, 3.84]]);
  assert.deepEqual(linha('RV Brasil (Cons. + Agr.)'), [[8.62, -1.52], [22.66, -1.81], [31.49, -1.30], [37.88, -2.31]]);
});

test('voz BW: termo vetado e número fora do padrão bloqueiam; palavra parecida não', () => {
  const itens = verificarVoz([{ id: 's', manchete: 'Acreditamos num colchão de liquidez.', blocos: [{ titulo: '', texto: 'Selic a 13.75% e dólar a R$5,40. Revemos a robustez do caixa.' }] }]);
  assert.deepEqual(itens.map((i) => i.trecho), ['Acreditamos', 'colchão', '13.75%', 'R$5']);
  assert.ok(itens.every((i) => i.status === 'bloqueado'));
  assert.equal(verificarVoz([{ id: 's', manchete: '', blocos: [{ titulo: '', texto: 'x'.repeat(600) }] }])[0].status, 'revisar');
});

test('voz BW: "não é X, é Y" mais de uma vez na seção pede revisão; uma vez não', () => {
  const um = verificarVoz([{ id: 's', manchete: 'O problema não é o juro, é o fiscal.', blocos: [{ titulo: 'Inflação', texto: 'A meta não foi alterada, e a transição segue. Não é possível dizer, e sim esperar.' }] }]);
  assert.deepEqual(um, [], 'uma vez é ênfase, e "não foi alterada, e a transição" não é reenquadramento');
  const tres = verificarVoz([{ id: 's', manchete: 'O problema não é o juro, é o fiscal.', blocos: [{ titulo: '', texto: 'A inflação não está no teto: está acima. O dólar não vem do exterior, mas vem daqui.' }] }]);
  assert.deepEqual(tres.map((i) => [i.onde, i.trecho, i.status]), [['bloco 1', 'não está no teto: está', 'revisar'], ['bloco 1', 'não vem do exterior, mas vem', 'revisar']]);
  assert.match(tres[0].motivo, /3 vezes na seção/);
  const separadas = verificarVoz([{ id: 'a', blocos: [{ texto: 'Não é o juro, é o fiscal.' }] }, { id: 'b', blocos: [{ texto: 'Não é o câmbio, é o serviço.' }] }]);
  assert.deepEqual(separadas, [], 'cada seção conta a sua');
});

test('regras da redação: as lições da revisão da carta de dezembro de 2026', async () => {
  const { REGRAS, promptSecoes } = await import('../api/_bw-prompts.js');
  assert.match(REGRAS, /"não é X, é Y"[^.]*no\s+máximo uma vez por seção/);
  assert.match(REGRAS, /Variação "no ano"[^.]*"em 12 meses" são\s+dados diferentes/);
  assert.match(REGRAS, /casa\.primarioestabiliza\.base[\s\S]*casa\.distanciafiscal\.base[\s\S]*só entram como sensibilidade/);
  assert.match(REGRAS, /CARTÕES \(blocos "destaque"\)[\s\S]*COMEÇA pelo\s+número/);
  assert.match(promptSecoes('abertura', null), /formato de CARTÕES/);
  assert.match(promptSecoes('posicionamento', null), /Limite em\s+número para uma sub-classe[\s\S]*só se o Comitê o deu/);
  assert.doesNotMatch(promptSecoes('posicionamento', null), /o limite para Papel High Yield/, 'o teto não é pedido ao modelo sem decisão do Comitê');
  assert.match(promptSecoes('economia', null), /casa\.distanciafiscal\.base/);
});

test('checagens de coerência dos scores (especificação 5.3) com o painel de 30/10', () => {
  const classes = (s) => CLASSES.map((c) => ({ classe: c, score: s[c] }));
  // Novembro: curva pré inclinada com RF Pré em 30 gera alerta; o resto passa.
  const nov = checarScores(classes(NOVEMBRO), painel);
  assert.equal(nov.length, 1); assert.match(nov[0], /Curva pré inclinada/);
  const ruim = checarScores(classes({ ...NOVEMBRO, 'RF Inflação': 30, 'RF Pós-fixada': 30, Multimercados: 50, 'RV Agressiva': 5, 'RV Conservadora': 5, 'RV Exterior': 5, Alternativos: 0 }), painel);
  assert.ok(ruim.some((a) => /IPCA em 12 meses de 4,58%/.test(a)));
  assert.ok(ruim.some((a) => /Selic em 13,75%/.test(a)));
  assert.ok(ruim.some((a) => /Multimercados com score 50/.test(a)));
  assert.ok(ruim.some((a) => /5 classes na faixa extrema 0-10/.test(a)));
});

test('número corrigido à mão herda a origem e é conferido de novo', () => {
  const antes = [{ id: 'resumo', manchete: '', blocos: [{ titulo: '', texto: 'IPCA+ 2032 a 7,89% (6,72% em 23/10), alta de +117 bps.' }] }];
  const depois = [{ id: 'resumo', manchete: '', blocos: [{ titulo: '', texto: 'IPCA+ 2032 a 7,89% (6,76% em 23/10), alta de +113 bps.' }] }];
  const conta = '({td.ipca2032@2026-10-30} - {td.ipca2032@2026-10-23}) * 100';
  const numeros = [
    { trecho: '7,89%', origem: 'painel', ref: 'td.ipca2032@2026-10-30' },
    { trecho: '6,72%', origem: 'painel', ref: 'td.ipca2032@2026-10-23' },
    { trecho: '+117 bps', origem: 'conta', conta },
  ];
  const herdadas = herdarDeclaracoes(antes, depois, numeros);
  assert.deepEqual(herdadas.slice(0, 2).map((d) => [d.trecho, d.herdadaDe]), [['6,76%', '6,72%'], ['+113 bps', '+117 bps']]);
  const v = verificarCarta({ secoes: depois, numeros: herdadas, catalogo });
  assert.deepEqual(v.resumo, { ok: 3, revisar: 0, bloqueado: 0 });
  // Herdar não é aceitar: trocar por um valor que a origem não sustenta continua bloqueado.
  const errado = [{ id: 'resumo', manchete: '', blocos: [{ titulo: '', texto: 'IPCA+ 2032 a 7,89% (6,80% em 23/10), alta de +113 bps.' }] }];
  assert.equal(verificarCarta({ secoes: errado, numeros: herdarDeclaracoes(antes, errado, numeros), catalogo }).resumo.bloqueado, 1);
});

// ------------------------------------------------------------------ fluxo com a API simulada

function sse(json, { stop = 'end_turn', model = 'claude-sonnet-5-5' } = {}) {
  const texto = JSON.stringify(json);
  const ev = (o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`;
  const corpo = [
    ev({ type: 'message_start', message: { model, usage: { input_tokens: 10, cache_read_input_tokens: 5 } } }),
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }),
    ev({ type: 'content_block_stop', index: 0 }),
    ev({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }),
    // Partido no meio para exercitar a remontagem dos pedaços.
    ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: texto.slice(0, 40) } }),
    ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: texto.slice(40) } }),
    ev({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 99 } }),
    ev({ type: 'message_stop' }),
  ].join('');
  const bytes = new TextEncoder().encode(corpo);
  return new Response(new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 77)); c.enqueue(bytes.slice(77)); c.close(); } }), { status: 200 });
}

test('leitura do stream remonta o texto e lê o motivo de parada', async () => {
  const r = await lerStream(sse({ ok: 1 }).body);
  assert.equal(r.texto, '{"ok":1}'); assert.equal(r.stopReason, 'end_turn'); assert.equal(r.uso.output_tokens, 99);
});

test('fluxo: criar, transcrição, proposta, decisões, redação, bloqueio e publicação', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  const fetchOriginal = globalThis.fetch;
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const pedidos = [];
  let erroDeProposito = true;
  globalThis.fetch = async (url, req) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    const b = JSON.parse(req.body);
    pedidos.push(b);
    assert.equal(req.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    assert.equal(b.model, /TAREFA: corrigir/.test(b.messages[0].content.at(-1).text) ? 'claude-sonnet-5-5' : 'claude-opus-5-5', 'proposta e redação no Opus; correção no Sonnet'); assert.equal(b.output_config.effort, 'low'); assert.equal(b.stream, true); assert.deepEqual(b.thinking, { type: 'adaptive' });
    assert.equal(b.fallbacks, 'default'); assert.equal(b.output_config.format.type, 'json_schema');
    assert.ok(b.system[0].cache_control, 'regras em cache');
    const tarefa = b.messages[0].content.at(-1).text;
    if (/PROPOR/.test(tarefa)) {
      return sse({
        teses: [{ tese: 'Liquidez no teto.', quandoVale: 'Continuidade.' }, { tese: 'Risco de volta.', quandoVale: 'Alternância.' }], fatos: [{ titulo: 'Virada', resumo: 'Lula reeleito.' }], pendencias: [],
        projecoes: [{ indicador: 'Selic (fim)', ano: '2027', valor: 15, citacao: '' }],
        scores: CLASSES.map((c) => ({ classe: c, score: c === 'RF Pré' ? 30 : 50, justificativa: 'teste', citacoes: [] })),
      });
    }
    if (/TAREFA: corrigir/.test(tarefa)) {
      // O modelo de correção devolve a capa sem o dólar sem fonte e a manchete com outro número sem fonte.
      const secoes = JSON.parse(tarefa.slice(tarefa.indexOf('SEÇÕES:') + 7));
      return sse({ secoes: secoes.map((s) => (s.id === 'capa' ? { ...s, manchete: 'Selic em 13,75%. Ibovespa a 999.999 pontos.', blocos: [{ tipo: 'paragrafo', titulo: '', texto: 'RF Pré vai a 30.' }] } : s)), numeros: [], pendencias: [] });
    }
    const id = (tarefa.match(/- id "([a-z]+)"/g) || []).map((x) => x.slice(6, -1));
    return sse({
      secoes: id.map((s) => ({ id: s, titulo: s, manchete: 'Selic em 13,75%.', blocos: [{ tipo: 'paragrafo', titulo: '', texto: erroDeProposito && s === 'capa' ? 'Dólar a R$ 5,44.' : 'RF Pré vai a 30.' }] })),
      numeros: [{ trecho: '13,75%', origem: 'painel', ref: 'selic', conta: '', citacao: '' }, { trecho: '30', origem: 'comite', ref: 'score.RF Pré', conta: '', citacao: '' }],
      pendencias: [],
    });
  };
  try {
    const chamar = (method, acao, body = {}, query = {}) => executarBwCarta({ method, query: { acao, mes: '2026-11', ...query }, body });
    let r = await chamar('POST', 'criar', { mes: '2026-11', comite: '2026-10-28' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    let versao = r.body.versao;
    assert.equal((await chamar('POST', 'criar', { mes: '2026-11' })).status, 409, 'não cria duas vezes');
    assert.equal((await chamar('POST', 'redigir', { grupo: 'abertura' })).status, 409, 'sem transcrição não redige');

    const transcricao = Array.from({ length: 30 }, (_, i) => `Fala ${i}: reverter os movimentos e voltar a ficar underweight em pré.`);
    r = await chamar('PUT', 'transcricao', { versao, nome: 'comite.docx', base64: docxCom(transcricao).toString('base64') });
    assert.equal(r.status, 200, JSON.stringify(r.body)); versao = r.body.versao;
    assert.equal((await chamar('PUT', 'notas', { versao: 'velha', notas: 'x' })).status, 409, 'versão velha não grava');

    r = await chamar('POST', 'propor');
    assert.equal(r.status, 200, JSON.stringify(r.body)); versao = r.body.versao;
    assert.match(pedidos.at(-1).messages[0].content[0].text, /CATÁLOGO DO PAINEL[\s\S]*td\.ipca2032@2026-10-30 \| 7,89%/);
    assert.ok(pedidos.at(-1).messages[0].content[0].cache_control, 'insumos em cache');
    {
      // A proposta é aplicada sozinha: tese escolhida, scores e alocação, marcados como decisão do modelo.
      const c = (await chamar('GET', 'carta')).body;
      assert.equal(c.carta.decisoesPeloModelo, true);
      assert.equal(c.carta.tese, 'Liquidez no teto.');
      assert.equal(c.carta.grade.confirmada, true);
      assert.ok(c.carta.alocacao.pesos, 'alocação calculada junto');
      assert.equal(c.carta.custos.length, 1, 'o custo da proposta fica registrado'); assert.equal(c.carta.custos[0].etapa, 'proposta');
    }

    r = await chamar('PUT', 'decisoes', { versao, classes: [{ classe: 'Multimercados', score: 50 }], confirmarGrade: true });
    assert.equal(r.status, 400, 'banda assimétrica vai até 10');
    const decisoesDeNovembro = CLASSES.map((c) => ({ classe: c, score: NOVEMBRO[c], anterior: OUTUBRO[c] }));
    r = await chamar('PUT', 'decisoes', { versao, classes: decisoesDeNovembro, tese: '', confirmarGrade: true });
    assert.equal(r.status, 200); versao = r.body.versao;
    assert.equal((await chamar('GET', 'carta')).body.carta.grade.confirmada, false, 'sem tese escolhida, nada se confirma');
    r = await chamar('PUT', 'decisoes', { versao, classes: decisoesDeNovembro, tese: 'Liquidez no teto.', confirmarGrade: true });
    assert.equal(r.status, 200, JSON.stringify(r.body)); versao = r.body.versao;
    {
      const c = (await chamar('GET', 'carta')).body.carta;
      assert.equal(c.grade.confirmada, true); assert.equal(c.teseConfirmada, true);
      assert.equal(c.grade.classes.find((l) => l.classe === 'RF Inflação').justificativa, '', 'score mudado pela equipe perde a justificativa da proposta');
      assert.equal(c.grade.classes.find((l) => l.classe === 'RF Pré').justificativa, 'teste', 'score igual ao proposto mantém a justificativa');
      // Novembro criado agora nasce na 2026-11-04, a versão da carta republicada (Revisão 1: Conservador sem RV).
      assert.equal(c.alocacao.politica, '2026-11-04');
      assert.equal(c.alocacao.pesos.Conservador['RF Pós-fixada'], 63.61, 'RF Pós do Conservador da carta republicada');
      assert.equal(c.alocacao.pesos.Conservador['RV Conservadora'], 0, 'Revisão 1: Conservador sem RV');
      assert.equal(c.alocacao.pesos.Moderado['RF Pós-fixada'], 28.94, 'alocação calculada pelo motor, igual à impressa');
      assert.equal(c.alocacao.variacoes.Conservador['RF Pré'], -2.15, 'contra outubro, pela mesma versão');
      assert.equal(c.alocacao.confirmada, true);
    }

    for (const grupo of ['abertura', 'posicionamento', 'internacional', 'domestico', 'economia', 'politica']) {
      r = await chamar('POST', 'redigir', { grupo });
      assert.equal(r.status, 200, `${grupo}: ${JSON.stringify(r.body)}`);
    }
    assert.match(pedidos.at(-1).messages[0].content.at(-1).text, /RF Pré: 75 -> 30[\s\S]*ids: score_anterior\.RF Pré = 75 \| score\.RF Pré = 30 \| score_delta\.RF Pré = −45/, 'decisão confirmada vai no fim do pedido, com os ids exatos');
    // O bloco cacheado é o MESMO na proposta e nas seis partes: a proposta grava, a redação só lê.
    const cacheados = pedidos.map((b) => b.messages[0].content[0]);
    assert.ok(cacheados.every((c) => c.cache_control && c.text === cacheados[0].text), 'insumos idênticos em todas as chamadas');
    assert.doesNotMatch(cacheados[0].text, /DECISÕES CONFIRMADAS|SCORES DA CARTA ANTERIOR/, 'o que muda fica fora do cache');

    r = await chamar('GET', 'carta');
    assert.equal(r.status, 200);
    assert.equal(r.body.verificacao.resumo.bloqueado, 1, 'o R$ 5,44 sem origem');
    assert.equal(r.body.carta.transcricao.texto, undefined, 'a tela não recebe a transcrição inteira');
    versao = r.body.versao;
    r = await chamar('POST', 'publicar', { versao });
    assert.equal(r.status, 409); assert.match(r.body.erro, /bloqueado/);

    // A correção automática: o modelo tira o dólar sem fonte, mas inventa outro número na manchete,
    // e essa frase sai no último recurso. Nenhum número sem fonte sobra.
    r = await chamar('POST', 'corrigir');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, { corrigidos: 1, removidos: 1 });
    const capa = (await chamar('GET', 'carta')).body.grupos.abertura.secoes.find((s) => s.id === 'capa');
    assert.equal(capa.manchete, 'Selic em 13,75%.', 'a frase com número inventado saiu, o resto ficou');
    assert.equal(capa.blocos[0].texto, 'RF Pré vai a 30.');
    r = await chamar('GET', 'carta');
    assert.equal(r.body.verificacao.resumo.bloqueado, 0);
    assert.equal(r.body.verificacao.podePublicar, true);
    r = await chamar('POST', 'publicar', { versao: r.body.versao });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await chamar('PUT', 'notas', { versao: r.body.versao, notas: 'x' })).status, 409, 'publicada não muda');

    // Dezembro parte de novembro: scores e alocação de novembro viram "anterior".
    erroDeProposito = false;
    r = await chamar('POST', 'criar', { mes: '2026-12', anteriorMes: '2026-11' }, { mes: '2026-12' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const dez = (await executarBwCarta({ method: 'GET', query: { acao: 'carta', mes: '2026-12' } })).body;
    assert.equal(dez.carta.grade.classes.find((c) => c.classe === 'RF Pré').anterior, 30);
    // Revisão 2: 11 classes, Fundos Imobiliários entre RV Agressiva e RV Exterior, sem score herdado.
    assert.deepEqual(dez.carta.grade.classes.map((c) => c.classe), CLASSES_11);
    assert.equal(dez.carta.alocacao.politica, '2026-12');
    const fiiDez = dez.carta.grade.classes.find((c) => c.classe === 'Fundos Imobiliários');
    assert.deepEqual([fiiDez.score, fiiDez.anterior, fiiDez.nova], [null, null, true], 'classe nova: sem score, sem anterior');
    assert.equal(dez.fiiPendente, true);
    r = await executarBwCarta({ method: 'PUT', query: { acao: 'decisoes', mes: '2026-12' }, body: { versao: dez.versao, classes: [] } });
    assert.equal((await executarBwCarta({ method: 'GET', query: { acao: 'carta', mes: '2026-12' } })).body.carta.alocacao.pesos, null, 'sem o score de FII não há alocação');
    // O toque humano na linha de FII (D11): 50 é o neutro da classe, e no Conservador (0 · 0 · 5) já põe 2,19%.
    r = await executarBwCarta({ method: 'PUT', query: { acao: 'decisoes', mes: '2026-12' }, body: { versao: r.body.versao, classes: [{ classe: 'Fundos Imobiliários', score: 50 }], tese: 'Liquidez no teto.', confirmarGrade: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const dezDepois = (await executarBwCarta({ method: 'GET', query: { acao: 'carta', mes: '2026-12' } })).body;
    const dezAloc = dezDepois.carta.alocacao;
    assert.equal(dezDepois.carta.grade.confirmada, true, 'FII mexido na tela: confirma');
    assert.equal(dezDepois.fiiPendente, false);
    assert.ok(dezDepois.carta.grade.classes.find((c) => c.classe === 'Fundos Imobiliários').confirmadoPor);
    assert.equal(dezAloc.anteriores.Conservador['RF Pós-fixada'], 63.61, 'a alocação anterior de dezembro é a publicada em novembro (2026-11-04)');
    assert.equal(dezAloc.pesos.Conservador['Fundos Imobiliários'], 2.19, 'caso C3-FII50 do pacote');
    assert.equal(dezAloc.variacoes.Conservador['Fundos Imobiliários'], null, 'classe nova: variação "nova", não zero');
    assert.equal(dezAloc.variacoes.Conservador['RF Pós-fixada'], -1.38, 'os mesmos scores, com 2,19% indo para FII');
    assert.equal(dezAloc.agregados.Moderado['Renda variável total'], Math.round((dezAloc.pesos.Moderado['RV Conservadora'] + dezAloc.pesos.Moderado['RV Agressiva'] + dezAloc.pesos.Moderado['Fundos Imobiliários'] + dezAloc.pesos.Moderado['RV Exterior']) * 100) / 100);
    // Estreia dos FIIs: RV Brasil sem comparação, renda variável total contra RV Cons + RV Agr + RV Ext de novembro,
    // e a frase da transição na alocação, na leitura do motor e nas decisões, sem o nome da política.
    assert.equal(dezAloc.agregadosAntes.Moderado['RV Brasil (Cons. + Agr.)'], undefined, 'RV Brasil sem comparação na estreia dos FIIs');
    assert.equal(dezAloc.agregadosAntes.Moderado['Renda variável total'], Math.round((dezAloc.anteriores.Moderado['RV Conservadora'] + dezAloc.anteriores.Moderado['RV Agressiva'] + dezAloc.anteriores.Moderado['RV Exterior']) * 100) / 100);
    assert.deepEqual(dezAloc.transicao.afetadas, ['RV Conservadora', 'RV Agressiva']);
    assert.deepEqual(dezAloc.transicao.perfis, ['Moderado', 'Arrojado', 'Agressivo']);
    assert.deepEqual(dezAloc.transicao.aditivos, ['Conservador']);
    assert.equal(dezAloc.transicao.mesmaSoma, true);
    assert.match(dezAloc.transicao.frase, /^Entrada dos Fundos Imobiliários/);
    assert.ok(dezAloc.transicao.frase.includes('RV Brasil (Cons. + Agr.)'));
    assert.doesNotMatch(dezAloc.transicao.frase, /2026-11-04|2026-12|SAA/);
    const ctx = await import('../api/_bw-contexto.js');
    assert.ok(ctx.fraseDoEfeitoCruzado(ctx.efeitoCruzado(dezDepois.carta), dezDepois.carta).startsWith(dezAloc.transicao.frase));
    const { decisoesEmTexto: decisoes } = await import('../api/_bw-carta.js');
    const decDez = decisoes(dezDepois.carta);
    assert.match(decDez, /PRIMEIRA EDIÇÃO COM FUNDOS IMOBILIÁRIOS/);
    assert.doesNotMatch(decDez, /política SAA/);
    assert.equal(dez.carta.anterior.mes, '2026-11');
    const lista = (await executarBwCarta({ method: 'GET', query: { acao: 'lista' } })).body.cartas.map((c) => `${c.mes}:${c.status}`);
    assert.deepEqual(lista, ['2026-12:rascunho', '2026-11:publicada']);
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL; delete process.env.ANTHROPIC_API_KEY;
    fs.rmSync(dir, { recursive: true });
  }
});

test('contas da casa no catálogo: CDI real, diferencial, limiar de 8% e r − g', () => {
  const v = (id) => catalogo.find((f) => f.id === id)?.valor;
  assert.equal(v('casa.cdireal').toFixed(2), '8.77', '(1,1375 / 1,0458) − 1');
  assert.equal(v('casa.selicmenosfed'), 9.75);
  assert.equal(v('casa.juroreal.pico').toFixed(2), '8.01', 'a carta de novembro: "8,00-8,01% nos vértices de 4 e 5 anos"');
  assert.ok(Math.abs(v('casa.juroreal.distancia8') - (v('casa.juroreal.pico') - 8)) < 1e-12);
  const s = catalogo.filter((f) => /^casa\.primarioestabiliza\.r\d/.test(f.id));
  assert.equal(s.length, 4);
  for (const f of s) assert.ok(f.valor > 4 && f.valor < 7, `${f.id} = ${f.valor}`);
  assert.ok(v('casa.distanciafiscal') > 5, 'o primário observado é déficit');
  // O número da casa é o dos cartões e do mapa de calor do PDF: juro real de 5 anos e PIB Focus do ano
  // seguinte. Na revisão de dezembro de 2026 a manchete saiu com outra combinação de r e g.
  const prim = painel.fiscal.primario12m.valor;
  assert.equal(v('casa.primarioestabiliza.base'), v('casa.primarioestabiliza.r5a.g2027'));
  assert.equal(v('casa.distanciafiscal.base'), v('casa.primarioestabiliza.r5a.g2027') - prim);
  // A distância de sempre continua sendo a combinação mais favorável: carta já escrita cita esse id.
  assert.equal(v('casa.distanciafiscal'), Math.min(...s.map((f) => f.valor)) - prim);
  assert.match(catalogo.find((f) => f.id === 'casa.distanciafiscal').rotulo, /Sensibilidade, não o número da casa/);
});

test('pesquisa na web: só trecho citado vira fato; conferência usa o texto da fonte', () => {
  // Forma real da resposta (conferida em 04/11/2026): fragmentos citados entremeados com ligações sem citação.
  const cit = (url, cited_text) => [{ type: 'web_search_result_location', url, title: url, cited_text, encrypted_index: 'x' }];
  const blocos = [
    { type: 'server_tool_use', name: 'web_search', input: { query: 'fed' } },
    { type: 'text', text: 'GLOBAL:\n**Fed:** O FOMC ' },
    { type: 'text', text: 'manteve a faixa de 3,75% a 4,00% em 28/10', citations: cit('https://www.poder360.com.br/a', 'manteve nesta 4ª feira (28.out.2026) a taxa de juros na faixa de 3,75% a 4,00% ao ano') },
    { type: 'text', text: ', por ' },
    { type: 'text', text: '10 votos a 2', citations: cit('https://www.infomoney.com.br/b', 'A decisão do FOMC foi tomada por 10 votos a 2.') },
    { type: 'text', text: '.\n\nComentário sem fonte, que não pode virar fato.\n\nBRASIL:\n' },
    { type: 'text', text: 'O Tesouro recomprou R$ 31,6 bi em títulos até 29/10.', citations: cit('https://valor.globo.com/z', 'Tesouro recomprou R$ 31,6 bilhões em títulos públicos até 29/10') },
  ];
  const fatos = fatosDaPesquisa(blocos);
  assert.equal(fatos.length, 2, 'parágrafo partido em fragmentos volta a ser um fato; parágrafo sem citação fica de fora');
  assert.equal(fatos[0].secao, 'GLOBAL'); assert.equal(fatos[0].fontes.length, 2);
  assert.equal(fatos[0].texto, 'Fed: O FOMC manteve a faixa de 3,75% a 4,00% em 28/10, por 10 votos a 2.');
  assert.equal(fatos[1].secao, 'BRASIL');
  const pesquisa = fatos.flatMap((f) => f.fontes.map((x) => x.trecho)).join('\n');
  const secoes = [{ id: 'domestico', manchete: '', blocos: [{ titulo: '', texto: 'O Tesouro recomprou R$ 31,6 bi até 29/10, e a Selic segue em 13,75%.' }] }];
  const base = { secoes, catalogo, pesquisa };
  const ok = verificarCarta({ ...base, numeros: [{ trecho: 'R$ 31,6 bi', origem: 'pesquisa', citacao: 'Tesouro recomprou R$ 31,6 bilhões em títulos públicos até 29/10' }, { trecho: '13,75%', origem: 'painel', ref: 'selic' }] });
  assert.deepEqual(ok.resumo, { ok: 2, revisar: 0, bloqueado: 0 });
  // Citar o RESUMO do modelo em vez do trecho da fonte não vale.
  const resumo = verificarCarta({ ...base, numeros: [{ trecho: 'R$ 31,6 bi', origem: 'pesquisa', citacao: 'O Tesouro recomprou R$ 31,6 bi em títulos até 29/10' }] });
  assert.equal(resumo.itens.find((i) => i.trecho === 'R$ 31,6 bi').status, 'bloqueado');
});

test('conta pode usar decisão do Comitê: projeção BW menos Focus', () => {
  const carta = { projecoes: [{ indicador: 'Selic (fim)', ano: '2027', valor: 15 }] };
  const secoes = [{ id: 'economia', manchete: '', blocos: [{ titulo: '', texto: 'A casa projeta Selic de 15,00% no fim de 2027, 2,50 pp acima do Focus.' }] }];
  const v = verificarCarta({ secoes, catalogo, carta, numeros: [
    { trecho: '15,00%', origem: 'comite', ref: 'projecao.Selic (fim).2027' },
    { trecho: '2,50 pp', origem: 'conta', conta: '{projecao.Selic (fim).2027} - {focus.Selic.2027.hoje}' },
  ] });
  assert.deepEqual(v.resumo, { ok: 2, revisar: 0, bloqueado: 0 });
});

test('último recurso: tira só a frase barrada; bloco vazio some', () => {
  const secoes = [{ id: 'x', manchete: 'Título.', blocos: [
    { tipo: 'paragrafo', titulo: '', texto: 'Frase boa com 13,75%. Frase ruim [VERIFICAR: dado]. Outra boa.' },
    { tipo: 'risco', titulo: '', texto: 'Só a frase ruim, com 17 pregões.' },
  ] }];
  const itens = [{ secao: 'x', onde: 'bloco 1', trecho: '[VERIFICAR: dado]' }, { secao: 'x', onde: 'bloco 2', trecho: '17' }];
  const r = removerFrases(secoes, itens);
  assert.equal(r[0].blocos.length, 1);
  assert.equal(r[0].blocos[0].texto, 'Frase boa com 13,75%. Outra boa.');
});

test('teto de US$ 5 por edição: recusa o que passaria dele, antes de chamar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  const fetchOriginal = globalThis.fetch;
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  let chamadas = 0;
  globalThis.fetch = async () => { chamadas++; throw new Error('não podia chamar'); };
  try {
    const q = (acao) => ({ acao, mes: '2026-11' });
    let r = await executarBwCarta({ method: 'POST', query: q('criar'), body: { mes: '2026-11' } });
    r = await executarBwCarta({ method: 'PUT', query: q('transcricao'), body: { versao: r.body.versao, texto: 'fala do comitê. '.repeat(60) } });
    const linhas = JSON.parse(fs.readFileSync(process.env.PRISMA_BW_ARQUIVO, 'utf8'));
    linhas['bw:carta:2026-11'].payload.custos = [{ etapa: 'pesquisa', usd: 1.9 }, { etapa: 'proposta', usd: 2.6 }];
    fs.writeFileSync(process.env.PRISMA_BW_ARQUIVO, JSON.stringify(linhas));
    for (const acao of ['propor', 'levantar']) {
      r = await executarBwCarta({ method: 'POST', query: q(acao), body: {} });
      assert.equal(r.status, 402, acao); assert.match(r.body.erro, /US\$ 4,50.*passando do teto de US\$ 5,00/);
    }
    assert.equal(chamadas, 0, 'nenhuma chamada à API');
    assert.equal((await executarBwCarta({ method: 'GET', query: q('carta') })).body.custoTotal, 4.5);
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL; delete process.env.ANTHROPIC_API_KEY;
    fs.rmSync(dir, { recursive: true });
  }
});

test('sem chave, a geração falha com recado claro e não grava nada', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  const chave = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  try {
    await executarBwCarta({ method: 'POST', query: { acao: 'criar' }, body: { mes: '2026-11' } });
    const r = await executarBwCarta({ method: 'POST', query: { acao: 'importar' }, body: { mes: '2026-10', pdfBase64: 'eA==' } });
    assert.equal(r.status, 503); assert.match(r.body.erro, /ANTHROPIC_API_KEY/);
  } finally {
    if (chave) process.env.ANTHROPIC_API_KEY = chave;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL;
    fs.rmSync(dir, { recursive: true });
  }
});

test('Context Pack: macro-vigente.md sai da edição, passa no checklist e declara o efeito cruzado', async () => {
  const { contextPackDaCarta, conferirContextPack, efeitoCruzado, foraDaBanda } = await import('../api/_bw-contexto.js');
  const classes = CLASSES.map((c) => ({ classe: c, score: NOVEMBRO[c], anterior: OUTUBRO[c] }));
  const alocacao = { ...alocacaoDosScores(classes, '2026', OUTUBRO_IMPRESSO), confirmada: true };
  const carta = { mes: '2026-11', comite: '2026-10-28', status: 'publicada', tese: 'Liquidez no teto, *juro real contratado*.', painel, grade: { classes, confirmada: true }, alocacao, projecoes: [{ indicador: 'IPCA', ano: '2026', valor: 5.2 }] };
  const diretrizes = { secoes: [{ id: 'classes', manchete: 'Carrego e inflação.', blocos: CLASSES.flatMap((c) => [{ tipo: 'classe', titulo: c, texto: `Leitura de ${c}.` }, { tipo: 'diretriz', titulo: c, texto: `Diretriz de ${c}: instrumento e prazo.` }]) }] };
  const grupos = { posicionamento: { secoes: [{ id: 'posicionamento', manchete: 'Sete scores revistos, *liquidez no teto*.' }, ...diretrizes.secoes] } };
  const md = contextPackDaCarta(carta, grupos);
  assert.deepEqual(conferirContextPack(md), []);
  assert.match(md, /^vigencia_ate: 2026-12-31$/m, 'a carta vale até o fim do mês seguinte (Regras da casa §7)');
  assert.match(md, /^politica_saa: 2026$/m); assert.match(md, /^classes: 10$/m);
  assert.match(md, /status: VIGENTE/);
  const json = JSON.parse(md.match(/```json\n([\s\S]*?)\n```/)[1]);
  assert.deepEqual([json.versao, json.politica_saa, Object.keys(json.scores).length, json.grades], ['2026-11', '2026', 10, []]);
  assert.match(md, /\| RF Pré \| 30 \| 75 \| Underweight \|/);
  assert.match(md, /\| Multimercados \| 0 \| 0 \| Sem alocação/, 'score 0 em MM é o neutro, não Strong UW');
  assert.match(md, /\| RF Pós-fixada \| 43,58 \| 28,94 \|/, 'pesos impressos na carta de novembro');
  assert.match(md, /R1 .*teto = máximo da banda do perfil: Conservador 15%, Moderado 12%, Arrojado 8,5%, Agressivo 7,5%/, 'teto de RF Pré por perfil (régua única)');
  assert.doesNotMatch(md, /\| R1a \|/, 'o conflito de bandas acabou com a régua única (D3)');
  assert.doesNotMatch(md, /\| R5 \||\| R6 \||AV-13/, 'a 2026 dá RV ao Conservador e não tem Fundos Imobiliários');
  assert.match(md, /\| RF Inflação \| Diretriz de RF Inflação: instrumento e prazo\. \|/, '§2d com o texto da carta, sem edição');
  assert.match(md, /Carta de 10 classes: fundo imobiliário entra pela sub-classe/);
  assert.ok(!/\*(liquidez|juro)/.test(md), 'marca de destaque do modelo não vai para a versão máquina');
  assert.deepEqual(conferirContextPack(contextPackDaCarta(carta, {})), ['§2d sem diretriz para RF Pós-fixada, RF Inflação, RF Pré, RF Exterior, Multimercados, RV Conservadora, RV Agressiva, RV Exterior, Alternativos e Previdência']);
  assert.deepEqual(conferirContextPack(md.replace(/```json[\s\S]*?```/, '')), ['sem o bloco JSON (versao, politica_saa, scores, grades)']);
  // Alternativos ficou em 20 e subiu de 0,05 a 0,45 pp (revisão do motor, 03/11/2026).
  const alt = efeitoCruzado(carta).find((x) => x.classe === 'Alternativos');
  assert.equal(alt.de, 0.05);
  assert.equal(alt.ate, 0.45);
  // Achado da revisão do motor (ponto 3): a normalização tira o peso final da banda. Na carta de
  // novembro o Agressivo saiu com RF Pós em 7,57% contra o teto de 7,5%.
  assert.deepEqual(foraDaBanda(carta).map((f) => `${f.perfil}:${f.classe}:${f.peso}`), ['Agressivo:RF Pós-fixada:7.57']);
  assert.match(md, /RF Pós-fixada no Agressivo em 7,57% contra \[2,5-7,5\]/);
  assert.deepEqual(conferirContextPack(md.replace('## 7. LIMITES', '## 7. OUTRA')), ['sem seção de limites']);
  assert.ok(conferirContextPack(`${md}\nAcreditamos que o juro cai.`).length);
});

// ------------------------------------------------------------------ pauta do mês (estrutura adaptável)

test('pauta: estrutura proposta pelo modelo, seção especial com gráfico do painel, redação e PDF seguem a pauta', async () => {
  const { sanearPauta } = await import('../api/_bw-carta.js');
  const { promptSecoes } = await import('../api/_bw-prompts.js');
  const pautaDoModelo = {
    leitura: 'A tese de IA perdeu força e o fluxo foi para commodities.',
    secoes: [
      { secao: 'internacional', subsecoes: [{ titulo: 'Fed e Treasuries', foco: 'Corte adiado.', graficos: [] }, { titulo: 'China e metais', foco: 'Estímulo.', graficos: [{ series: ['minerio'], janela: '6m', titulo: 'Minério' }] }] },
      { secao: 'inexistente', subsecoes: [{ titulo: 'x', foco: 'y', graficos: [] }] },
    ],
    especial: { titulo: 'A rotação saiu da tecnologia', sobretitulo: 'Rotação para commodities', porque: 'Muda RV Exterior e RF Exterior.', subsecoes: [{ titulo: 'Bolsa americana contra petróleo', foco: 'O S&P devolve, o Brent sobe.', graficos: [{ series: ['sp500', 'brent'], janela: '12m', titulo: 'S&P 500 contra Brent' }, { series: ['naoexiste'], janela: '12m', titulo: 'x' }] }] },
  };
  const p = sanearPauta(pautaDoModelo, painel);
  assert.deepEqual(p.secoes.map((x) => x.secao), ['internacional'], 'só as quatro seções flexíveis');
  assert.equal(p.secoes[0].subsecoes[1].graficos.length, 0, 'série que o painel não tem sai');
  assert.ok(p.recusados.some((x) => /minerio/.test(x)), 'e a recusa fica registrada');
  assert.deepEqual(p.especial.subsecoes[0].graficos.map((g) => g.tipo), ['comparacao'], 'duas séries viram comparação em base 100; id fora do cardápio sai');
  assert.equal(sanearPauta({ leitura: '', secoes: [], especial: { titulo: 'Sem subseção', sobretitulo: '', porque: '', subsecoes: [] } }, painel).especial, null, 'especial sem subseção não existe');

  assert.equal(promptSecoes('especial', null), null, 'sem especial na pauta, nada a redigir');
  assert.match(promptSecoes('especial', p), /- id "especial": titulo "A rotação saiu da tecnologia"[\s\S]*"Bolsa americana contra petróleo"/);
  assert.match(promptSecoes('internacional', p), /PAUTA DO MÊS[\s\S]*1\. "Fed e Treasuries"[\s\S]*2\. "China e metais"/);
  assert.doesNotMatch(promptSecoes('domestico', p), /PAUTA DO MÊS/, 'seção sem pauta segue a lista padrão');

  // Fluxo: a proposta grava a pauta; a especial passa a ser exigida para publicar; o PDF a desenha.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  const fetchOriginal = globalThis.fetch;
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const tarefas = [];
  globalThis.fetch = async (_url, req) => {
    const tarefa = JSON.parse(req.body).messages[0].content.at(-1).text;
    tarefas.push(tarefa);
    if (/PROPOR/.test(tarefa)) return sse({ teses: [{ tese: 'Rotação.', quandoVale: 'x' }], fatos: [], pendencias: [], projecoes: [], scores: CLASSES.map((c) => ({ classe: c, score: c === 'Multimercados' || c === 'Previdência' ? 0 : 50, justificativa: 't', citacoes: [] })), pauta: pautaDoModelo });
    const ids = (tarefa.match(/- id "([a-z]+)"/g) || []).map((x) => x.slice(6, -1));
    return sse({ secoes: ids.map((s) => ({ id: s, titulo: s, manchete: 'Manchete.', blocos: s === 'especial' ? [{ tipo: 'subsecao', titulo: 'Bolsa americana contra petróleo', texto: 'O S&P devolve.' }, { tipo: 'paragrafo', titulo: '', texto: 'Texto.' }] : [{ tipo: 'paragrafo', titulo: '', texto: 'Texto.' }] })), numeros: [], pendencias: [] });
  };
  try {
    const chamar = (method, acao, body = {}) => executarBwCarta({ method, query: { acao, mes: '2026-11' }, body });
    let r = await chamar('POST', 'criar', { mes: '2026-11', comite: '2026-10-28' });
    r = await chamar('PUT', 'transcricao', { versao: r.body.versao, nome: 'comite.txt', texto: 'Fala do comitê sobre a rotação para commodities e a queda da tecnologia. '.repeat(20) });
    r = await chamar('POST', 'propor');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(tarefas.at(-1), /CARDÁPIO DE SÉRIES PARA GRÁFICO[\s\S]*- sp500 \| S&P 500/, 'o modelo recebe o cardápio do painel');
    let c = (await chamar('GET', 'carta')).body;
    assert.equal(c.carta.pauta.especial.titulo, 'A rotação saiu da tecnologia');
    assert.ok(c.verificacao.gruposFaltando.includes('especial'), 'com especial na pauta, ela é parte obrigatória');
    for (const g of ['abertura', 'posicionamento', 'especial', 'internacional', 'domestico', 'economia', 'politica']) assert.equal((await chamar('POST', 'redigir', { grupo: g })).status, 200, g);
    c = (await chamar('GET', 'carta')).body;
    assert.deepEqual(c.verificacao.gruposFaltando, []);
    globalThis.document ??= { addEventListener() {}, getElementById() { return null; } };
    const { documentoDaCarta } = await import('../app/js/bw-documento.js');
    const html = documentoDaCarta(c.carta, c.grupos, Object.keys(c.grupos));
    assert.match(html, /Em foco · Rotação para commodities/);
    assert.match(html, /S&amp;P 500, Brent · base 100 em/, 'gráfico da pauta desenhado do painel');
    assert.ok(html.indexOf('Em foco') < html.indexOf('03 · Cenário internacional'), 'a especial vem antes dos cenários');

    // Tirar a especial da pauta tira a seção da carta e a exigência.
    r = await chamar('PUT', 'pauta', { versao: c.versao, pauta: { ...c.carta.pauta, especial: null } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    c = (await chamar('GET', 'carta')).body;
    assert.ok(!c.grupos.especial, 'seção especial de pauta antiga não entra');
    assert.equal((await chamar('POST', 'redigir', { grupo: 'especial' })).body.vazio, true, 'e não é cobrada');
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL; delete process.env.ANTHROPIC_API_KEY;
  }
});

test('saa.json: três versões, a 2026b saiu (D4) e os alvos do Arrojado somam 104,5 nas três (D2)', async () => {
  const { POLITICAS, POLITICA_VIGENTE, classesDa } = await import('../api/_bw-motor.js');
  assert.equal(POLITICA_VIGENTE, '2026-12');
  assert.deepEqual(Object.keys(POLITICAS).sort(), ['2026', '2026-11-04', '2026-12']);
  assert.deepEqual(classesDa('2026'), CLASSES_10);
  assert.deepEqual(classesDa('2026-11-04'), CLASSES_10);
  assert.deepEqual(classesDa('2026-12'), CLASSES_11);
  for (const id of Object.keys(POLITICAS)) {
    const somas = PERFIS.map((p, k) => Math.round(classesDa(id).reduce((s, c) => s + POLITICAS[id][c][k][1], 0) * 100) / 100);
    assert.deepEqual(somas, [100, 100, 104.5, 100], `${id}: o motor normaliza o Arrojado, a tabela fica`);
  }
  // Revisão 1: o Conservador sai de RV e de Alternativos; o resto da 2026 fica.
  for (const c of ['RV Conservadora', 'RV Agressiva', 'RV Exterior', 'Alternativos']) assert.deepEqual(POLITICAS['2026-11-04'][c][0], [0, 0, 0], c);
  assert.deepEqual(POLITICAS['2026-11-04']['RF Pós-fixada'][0], [51, 61, 71]);
  assert.deepEqual(POLITICAS['2026-12']['Fundos Imobiliários'], [[0, 0, 5], [5, 7.5, 10], [5, 7.5, 10], [3, 6, 9]]);
});

test('casos C1 a C3 do pacote pelo _bw-motor.js do Prisma, ao centésimo', async () => {
  const casos = JSON.parse(fs.readFileSync(path.join(AQUI, 'fixtures', 'casos_teste_motor.json'), 'utf8'));
  const { pesosPublicaveis: publicaveis } = await import('../api/_bw-motor.js');
  const daCarta = casos.casos.filter((c) => /^C[123]/.test(c.id));
  assert.deepEqual(daCarta.map((c) => c.id), ['C1', 'C2', 'C3-FII0', 'C3-FII50', 'C3-FII100']);
  for (const caso of daCarta) {
    // Os casos omitem Multimercados e Previdência, que o motor do pacote completa com 0; a carta do Prisma
    // sempre grava o score de toda classe, e o _bw-motor.js exige.
    const pesos = publicaveis({ Multimercados: 0, Previdência: 0, ...caso.scores }, caso.versao_saa);
    for (const perfil of PERFIS) {
      assert.deepEqual(Object.keys(pesos[perfil]), Object.keys(caso.esperado[perfil]), `${caso.id} ${perfil}: as classes da versão, na ordem`);
      for (const [classe, v] of Object.entries(caso.esperado[perfil])) assert.ok(Math.abs(pesos[perfil][classe] - v) <= 0.01 + 1e-9, `${caso.id} ${perfil} ${classe}: ${pesos[perfil][classe]} contra ${v}`);
    }
  }
});

// ------------------------------------------------------------------ grades condicionadas (pacote v3, Etapa 2)

test('grades condicionadas: saneadas, pesos pelo motor, ids nas decisões, status só pela ação e depois da data', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  try {
    const { decisoesEmTexto } = await import('../api/_bw-carta.js');
    const { fatosDoComite } = await import('../api/_bw-verificar.js');
    const { lerRegistro, gravarRegistro } = await import('../api/_bw-registros.js');
    const { contextPackDaCarta, conferirContextPack } = await import('../api/_bw-contexto.js');
    const chamar = (method, acao, body = {}) => executarBwCarta({ method, query: { acao, mes: '2026-12' }, body });
    let r = await chamar('POST', 'criar', { mes: '2026-12', comite: '2026-11-26' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const NOV = { ...NOVEMBRO, 'Fundos Imobiliários': 50 };
    const grades = [
      { nome: 'Alternância', evento: 'Segundo turno com troca de governo', data: '2026-11-10', scores: { 'RF Pré': 50, 'RV Agressiva': 45, Inexistente: 10 }, confirmada: true, status: 'materializada', statusFonte: 'quem gravou' },
      { nome: 'Continuidade', evento: 'Copom de janeiro', data: '2027-01-15', scores: { 'RF Pré': 20 }, confirmada: true },
      { nome: 'Talvez', evento: 'x', data: '2026-11-01', scores: { 'RF Exterior': 90 }, confirmada: false },
      { nome: 'Alternância', evento: 'repetida', scores: { 'RF Pré': 0 }, confirmada: true },
      { nome: 'Vazia', evento: 'sem score', scores: {}, confirmada: true },
      { nome: 'Larga', evento: 'muda tudo', data: '2027-02-01', scores: { 'RF Pós-fixada': 50, 'RF Inflação': 50, 'RF Pré': 50, 'RF Exterior': 50, 'RV Conservadora': 50, 'RV Agressiva': 50 }, confirmada: false },
    ];
    r = await chamar('PUT', 'decisoes', { versao: r.body.versao, classes: CLASSES_11.map((c) => ({ classe: c, score: NOV[c] })), tese: 'Carrego e inflação.', confirmarGrade: true, grades });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    let d = (await chamar('GET', 'carta')).body;
    const c = d.carta;
    assert.deepEqual(c.grades.map((g) => g.nome), ['Alternância', 'Continuidade', 'Talvez', 'Larga'], 'nome repetido e grade sem score saem');
    const alt = c.grades[0];
    assert.deepEqual(alt.scores, { 'RF Pré': 50, 'RV Agressiva': 45 }, 'classe que a carta não tem sai');
    assert.deepEqual([alt.status, alt.statusFonte], ['pendente', undefined], 'o status não vem de quem grava a grade');
    // Pesos da grade: a grade principal com as classes que ela troca, pelo mesmo motor e a mesma versão.
    assert.deepEqual(alt.pesos, pesosPublicaveis({ ...NOV, 'RF Pré': 50, 'RV Agressiva': 45 }, '2026-12'));
    assert.equal(c.grades[2].pesos, undefined, 'grade não aprovada não tem pesos');
    // Alertas que não bloqueiam (ESPECIFICACAO-CARTA §3).
    assert.ok(d.alertasScores.some((a) => /Fundos Imobiliários com score 50: 2,19% do Conservador/.test(a)), d.alertasScores.join(' | '));
    assert.ok(d.alertasScores.some((a) => /Grade "Alternância": o evento \(10\/11\/2026\) é anterior ao comitê \(26\/11\/2026\)/.test(a)));
    assert.ok(d.alertasScores.some((a) => /Grade "Larga" muda 6 classes/.test(a)));
    // Ids por extenso nas decisões e na conferência de números (origem "comite").
    const texto = decisoesEmTexto(c);
    assert.match(texto, /- grade\.Alternância\.evento: Segundo turno com troca de governo/);
    assert.match(texto, /- grade\.Alternância\.score\.RF Pré = 50/);
    assert.match(texto, new RegExp(`- grade\\.Alternância\\.alocacao\\.Moderado\\.RF Pré = ${String(alt.pesos.Moderado['RF Pré']).replace('.', ',')}`));
    assert.doesNotMatch(texto, /grade\.Talvez/, 'grade não aprovada não vai ao modelo');
    const fatos = fatosDoComite(c);
    assert.equal(fatos.get('grade.Alternância.score.RV Agressiva'), 45);
    assert.equal(fatos.get('grade.Alternância.alocacao.Arrojado.RV Agressiva'), alt.pesos.Arrojado['RV Agressiva']);
    assert.ok(!fatos.has('grade.Talvez.score.RF Exterior'));
    // Status só pela ação, depois da data, com fonte e só em grade aprovada.
    let v = d.versao;
    assert.equal((await chamar('PUT', 'grade-status', { versao: v, nome: 'Talvez', status: 'descartada', fonte: 'x' })).status, 409, 'não aprovada');
    assert.equal((await chamar('PUT', 'grade-status', { versao: v, nome: 'Continuidade', status: 'materializada', fonte: 'x' })).status, 409, 'antes da data do evento');
    assert.equal((await chamar('PUT', 'grade-status', { versao: v, nome: 'Alternância', status: 'materializada' })).status, 400, 'sem fonte');
    assert.equal((await chamar('PUT', 'grade-status', { versao: v, nome: 'Nenhuma', status: 'materializada', fonte: 'x' })).status, 404);
    r = await chamar('PUT', 'grade-status', { versao: v, nome: 'Alternância', status: 'materializada', fonte: 'TSE, resultado oficial de 10/11/2026' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const depois = (await lerRegistro('bw:carta:2026-12')).payload.grades[0];
    assert.deepEqual([depois.status, depois.statusFonte], ['materializada', 'TSE, resultado oficial de 10/11/2026']);
    // Regravar as grades pela tela não desfaz o status.
    r = await chamar('PUT', 'decisoes', { versao: r.body.versao, grades: grades.slice(0, 2).map((g) => ({ ...g, status: 'pendente' })) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await lerRegistro('bw:carta:2026-12')).payload.grades[0].status, 'materializada');
    // Carta publicada: o texto não muda, o status sim, e o Context Pack sai de novo com ele.
    const reg = await lerRegistro('bw:carta:2026-12');
    const pub = { ...reg.payload, status: 'publicada', publicadaEm: '2026-11-28T12:00:00Z' };
    pub.contextPack = contextPackDaCarta(pub, {});
    await gravarRegistro('bw:carta:2026-12', pub, reg.atualizado_em);
    d = (await chamar('GET', 'carta')).body;
    assert.equal((await chamar('PUT', 'decisoes', { versao: d.versao, tese: 'outra' })).status, 409, 'carta publicada não recebe decisão');
    r = await chamar('PUT', 'grade-status', { versao: d.versao, nome: 'Alternância', status: 'descartada', fonte: 'Recontagem do TSE' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const pack = (await lerRegistro('bw:carta:2026-12')).payload.contextPack;
    assert.match(pack, /\*\*Grade "Alternância"\*\* · evento: Segundo turno com troca de governo · data: 10\/11\/2026 · \*\*status: descartada\*\* \(fonte: Recontagem do TSE\)/);
    const json = JSON.parse(pack.match(/```json\n([\s\S]*?)\n```/)[1]);
    assert.deepEqual(json.grades.map((g) => [g.nome, g.status]), [['Alternância', 'descartada'], ['Continuidade', 'pendente']], 'só as aprovadas, com o status');
    assert.match(pack, /^politica_saa: 2026-12$/m); assert.match(pack, /^classes: 11$/m);
    assert.match(pack, /\| R5 \| Classe com banda 0 · 0 · 0 no perfil \(hoje: RV Conservadora, RV Agressiva, RV Exterior e Alternativos no Conservador\)/);
    assert.match(pack, /\| R6 \| Fundos Imobiliários no Conservador \| só Papel High Grade, até 5%/);
    assert.match(pack, /AV-13/); assert.match(pack, /\| Fundos Imobiliários \| 50 \| nova \| Neutro \| Alvo na meta neutra da banda; no Conservador, só Papel High Grade \|/);
    assert.match(pack, /\| \*\*Renda variável total \(RV Brasil \+ FII \+ RV Exterior\)\*\* \| 2,19 \|/);
    assert.deepEqual(conferirContextPack(pack), ['§2d sem diretriz para RF Pós-fixada, RF Inflação, RF Pré, RF Exterior, Multimercados, RV Conservadora, RV Agressiva, Fundos Imobiliários, RV Exterior, Alternativos e Previdência'], 'sem o texto da carta, a §2d fica cobrada');
  } finally {
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL;
    fs.rmSync(dir, { recursive: true });
  }
});

test('IFIX no painel: catálogo com ids ifix@data, cardápio de gráficos e linha no Context Pack', async () => {
  const { serieDoPainel, cardapioDeSeries } = await import('../app/js/bw-series.js');
  const serie = Array.from({ length: 40 }, (_, i) => ({ data: `2026-10-${String(i % 30 + 1).padStart(2, '0')}`, valor: 3500 + i })).filter((p, i, a) => a.findIndex((x) => x.data === p.data) === i);
  const comFii = { ...painel, fii: { ifix: { data: '2026-10-30', valor: 3646.62, fonte: 'B3 · IFIX, fechamento diário' }, serie, fonte: 'B3 · IFIX, fechamento diário' } };
  const cat = catalogoDoPainel(comFii);
  const f = cat.find((x) => x.id === 'ifix@2026-10-30');
  assert.ok(f, 'o último fechamento entra no catálogo da carta');
  assert.equal(f.valor, 3646.62);
  assert.ok(serieDoPainel(comFii, 'ifix'), 'série disponível para gráfico');
  assert.ok(cardapioDeSeries(comFii).some((x) => x.id === 'ifix'));
  assert.equal(serieDoPainel(painel, 'ifix'), null, 'painel antigo, sem IFIX: fica de fora, sem erro');
  const { contextPackDaCarta } = await import('../api/_bw-contexto.js');
  const classes = CLASSES.map((c) => ({ classe: c, score: NOVEMBRO[c], anterior: OUTUBRO[c] }));
  const md = contextPackDaCarta({ mes: '2026-11', comite: '2026-10-28', status: 'rascunho', painel: comFii, grade: { classes }, alocacao: alocacaoDosScores(classes, '2026-11-04') }, {});
  assert.match(md, /\| IFIX \| 3\.646,62 pts \| 30\/10\/2026 \|/);
});

test('pronto da Etapa 2: carta de dezembro com 11 classes gera, para no FII, confere, publica e sai com o Context Pack completo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  const fetchOriginal = globalThis.fetch;
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  process.env.ANTHROPIC_API_KEY = 'teste-sem-valor';
  const DEZ = { ...NOVEMBRO, 'Fundos Imobiliários': 50 };
  // API simulada: nenhuma chamada sai da máquina.
  globalThis.fetch = async (url, req) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    const tarefa = JSON.parse(req.body).messages[0].content.at(-1).text;
    if (/PROPOR/.test(tarefa)) {
      assert.match(tarefa, /11 classes/, 'a proposta pede os 11 scores');
      return sse({
        teses: [{ tese: 'Carrego e inflação.', quandoVale: 'Continuidade.' }], fatos: [], pendencias: ['Score de Fundos Imobiliários sem decisão do Comitê na transcrição: confirmar.'], projecoes: [],
        scores: CLASSES_11.map((c) => ({ classe: c, score: DEZ[c], justificativa: 'teste', citacoes: [] })),
        grades: [{ nome: 'Alternância', evento: 'Copom de janeiro corta a Selic', data: '2027-01-27', scores: [{ classe: 'RF Pré', score: 50 }], citacoes: ['se o Copom cortar em janeiro, a pré volta'] }],
      });
    }
    const ids = (tarefa.match(/- id "([a-z]+)"/g) || []).map((x) => x.slice(6, -1));
    const secao = (s) => (s === 'classes'
      ? { id: s, titulo: 'Visão por Classe de Ativo', manchete: 'Carrego e inflação.', blocos: CLASSES_11.flatMap((c) => [{ tipo: 'classe', titulo: c, texto: `Leitura de ${c}: sem mudança de tese.` }, { tipo: 'diretriz', titulo: c, texto: c === 'Fundos Imobiliários' ? 'Preferência por Papel High Grade, depois Tijolo; no Conservador, só Papel High Grade.' : `Implementação de ${c} por título público e emissor de primeira linha.` }]) }
      : { id: s, titulo: s, manchete: 'Selic em 13,75%.', blocos: [{ tipo: 'paragrafo', titulo: '', texto: 'Carrego em CDI.' }] });
    return sse({ secoes: ids.map(secao), numeros: [{ trecho: '13,75%', origem: 'painel', ref: 'selic', conta: '', citacao: '' }], pendencias: [] });
  };
  try {
    const { lerRegistro, gravarRegistro } = await import('../api/_bw-registros.js');
    const { conferirContextPack } = await import('../api/_bw-contexto.js');
    // Novembro republicado (2026-11-04), como a carta anterior de dezembro.
    const nov = CLASSES.map((c) => ({ classe: c, score: NOVEMBRO[c], anterior: OUTUBRO[c] }));
    await gravarRegistro('bw:carta:2026-11', { mes: '2026-11', status: 'publicada', publicadaEm: '2026-11-05T12:00:00Z', comite: '2026-10-28', tese: 'Liquidez no teto.', texto: 'Carta de novembro.', painel, grade: { classes: nov, confirmada: true }, alocacao: { ...alocacaoDosScores(nov, '2026-11-04'), confirmada: true }, projecoes: [], custos: [] }, null);
    const chamar = (method, acao, body = {}) => executarBwCarta({ method, query: { acao, mes: '2026-12' }, body });
    let r = await chamar('POST', 'criar', { mes: '2026-12', comite: '2026-11-26', anteriorMes: '2026-11' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    r = await chamar('PUT', 'transcricao', { versao: r.body.versao, nome: 'comite.txt', texto: 'Comitê de dezembro. '.repeat(40) + 'Se o Copom cortar em janeiro, a pré volta.' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await chamar('POST', 'propor');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    let d = (await chamar('GET', 'carta')).body;
    assert.equal(d.carta.grade.confirmada, false, 'D11: score de FII só do modelo não confirma');
    assert.equal(d.fiiPendente, true);
    assert.equal(d.carta.grades[0].confirmada, false, 'grade proposta pelo modelo nasce sem aprovação');
    assert.equal((await chamar('POST', 'redigir', { grupo: 'abertura' })).status, 409, 'sem a confirmação, não redige (nem cobra)');
    // O Comitê confirma o FII na tela e aprova a grade.
    r = await chamar('PUT', 'decisoes', { versao: d.versao, classes: [{ classe: 'Fundos Imobiliários', score: 50, confirmar: true }], tese: 'Carrego e inflação.', confirmarGrade: true, grades: d.carta.grades.map((g) => ({ ...g, confirmada: true })) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    d = (await chamar('GET', 'carta')).body;
    assert.equal(d.carta.grade.confirmada, true);
    assert.equal(d.carta.alocacao.politica, '2026-12');
    assert.equal(d.carta.alocacao.pesos.Conservador['Fundos Imobiliários'], 2.19);
    assert.equal(d.carta.alocacao.anteriores.Conservador['RF Pós-fixada'], 63.61, 'variação contra novembro republicado');
    assert.ok(d.carta.grades[0].pesos, 'o motor calcula a grade aprovada');
    assert.deepEqual(Object.keys(d.definicoes), CLASSES_11, 'a tela recebe as definições das 11 classes');
    for (const grupo of ['abertura', 'posicionamento', 'internacional', 'domestico', 'economia', 'politica']) {
      r = await chamar('POST', 'redigir', { grupo });
      assert.equal(r.status, 200, `${grupo}: ${JSON.stringify(r.body)}`);
    }
    d = (await chamar('GET', 'carta')).body;
    assert.equal(d.verificacao.podePublicar, true, JSON.stringify(d.verificacao.resumo));
    r = await chamar('POST', 'publicar', { versao: d.versao });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const pub = (await lerRegistro('bw:carta:2026-12')).payload;
    assert.equal(pub.status, 'publicada');
    assert.match(pub.texto, /\| Fundos Imobiliários \|/, 'o texto publicado traz as 11 classes');
    const pack = pub.contextPack;
    assert.deepEqual(conferirContextPack(pack), [], 'Context Pack completo: JSON, 11 linhas na §2 e §2d preenchida');
    const json = JSON.parse(pack.match(/```json\n([\s\S]*?)\n```/)[1]);
    assert.equal(Object.keys(json.scores).length, 11);
    assert.deepEqual(json.grades.map((g) => [g.nome, g.status, g.scores]), [['Alternância', 'pendente', { 'RF Pré': 50 }]]);
    assert.match(pack, /\| Fundos Imobiliários \| Preferência por Papel High Grade, depois Tijolo; no Conservador, só Papel High Grade\. \|/);
    // O documento em PDF sai com as 11 linhas, a tabela de definições e o quadro da grade.
    const { documentoDaCarta } = await import('../app/js/bw-documento.js').catch(() => ({}));
    if (documentoDaCarta) {
      const html = documentoDaCarta({ ...pub, definicoes: d.definicoes }, (await chamar('GET', 'carta')).body.grupos, ['abertura', 'posicionamento', 'internacional', 'domestico', 'economia', 'politica']);
      assert.match(html, /O que entra em cada classe/);
      assert.match(html, /Grade condicionada · Alternância/);
      assert.match(html, /Renda variável total \(RV Brasil \+ FII \+ RV Exterior\)/);
      assert.match(html, /Conservador: banda 0 · 0 · 5, só Papel High Grade/);
    }
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL; delete process.env.ANTHROPIC_API_KEY;
    fs.rmSync(dir, { recursive: true });
  }
});

test('campo vazio não vira score zero confirmado, e a grade respeita o teto de score da classe', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-bw-'));
  process.env.PRISMA_BW_ARQUIVO = path.join(dir, 'bw.json');
  process.env.PRISMA_BW_PAINEL = PAINEL_3010;
  try {
    const chamar = (method, acao, body = {}) => executarBwCarta({ method, query: { acao, mes: '2026-12' }, body });
    let r = await chamar('POST', 'criar', { mes: '2026-12', comite: '2026-11-26' });
    // A tela manda '' no campo de score vazio (e na confirmação da classe nova, se marcada sem número).
    r = await chamar('PUT', 'decisoes', { versao: r.body.versao, classes: [{ classe: 'Fundos Imobiliários', score: '', anterior: null, confirmar: true }, { classe: 'RF Pré', score: 30 }],
      grades: [{ nome: 'Larga', evento: 'x', data: '2027-01-15', scores: { Multimercados: 50, 'RF Pré': 120 }, confirmada: false }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = (await chamar('GET', 'carta')).body.carta;
    const fii = c.grade.classes.find((l) => l.classe === 'Fundos Imobiliários');
    assert.deepEqual([fii.score, fii.confirmadoPor], [null, undefined], 'vazio fica sem score e sem confirmação (Number("") é 0)');
    assert.equal(c.grade.classes.find((l) => l.classe === 'RF Pré').score, 30);
    assert.deepEqual(c.grades[0].scores, { Multimercados: 10, 'RF Pré': 100 }, 'mesmo teto da grade principal (scoreMaximo)');
  } finally {
    delete process.env.PRISMA_BW_ARQUIVO; delete process.env.PRISMA_BW_PAINEL;
    fs.rmSync(dir, { recursive: true });
  }
});
