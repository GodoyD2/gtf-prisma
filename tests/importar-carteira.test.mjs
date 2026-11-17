// Importação da Minha Carteira (research/importar.js): leitura dos arquivos, plano por papel e aplicação.
// Tudo com arquivos FICTÍCIOS montados aqui: extrato de cliente não entra no repositório.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lerNum, lerDataCelula, lerCsv, abasDoXlsx, lerArquivo, extrair, planejar, aplicarPlano, resolverCodigo, CODIGO_DE_HOJE, tipoDaAba, norm,
} from '../research/importar.js';
import { SUCESSOES } from '../scripts/_sucessoes.mjs';

/* ------------------------------------------------------------ um .xlsx mínimo, montado aqui */
const enc = new TextEncoder();
async function deflate(bytes) {
  const fluxo = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}
async function zip(arquivos) {
  const partes = []; const central = []; let pos = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const cru = enc.encode(texto); const comp = await deflate(cru); const nb = enc.encode(nome);
    const local = new Uint8Array(30 + nb.length); const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(8, 8, true); dv.setUint32(18, comp.length, true); dv.setUint32(22, cru.length, true); dv.setUint16(26, nb.length, true); local.set(nb, 30);
    const cd = new Uint8Array(46 + nb.length); const dc = new DataView(cd.buffer);
    dc.setUint32(0, 0x02014b50, true); dc.setUint16(10, 8, true); dc.setUint32(20, comp.length, true); dc.setUint32(24, cru.length, true); dc.setUint16(28, nb.length, true); dc.setUint32(42, pos, true); cd.set(nb, 46);
    partes.push(local, comp); central.push(cd); pos += local.length + comp.length;
  }
  const tamCd = central.reduce((s, x) => s + x.length, 0);
  const fim = new Uint8Array(22); const df = new DataView(fim.buffer);
  df.setUint32(0, 0x06054b50, true); df.setUint16(8, central.length, true); df.setUint16(10, central.length, true); df.setUint32(12, tamCd, true); df.setUint32(16, pos, true);
  const tudo = new Uint8Array(pos + tamCd + 22); let o = 0;
  for (const x of [...partes, ...central, fim]) { tudo.set(x, o); o += x.length; }
  return tudo;
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
/** abas: { nome: [[célula]] }; número vira célula numérica, texto vira string compartilhada. */
async function xlsx(abas) {
  const comum = []; const idx = new Map();
  const si = (t) => { if (!idx.has(t)) { idx.set(t, comum.length); comum.push(t); } return idx.get(t); };
  const arquivos = {};
  const nomes = Object.keys(abas);
  nomes.forEach((nome, k) => {
    const linhas = abas[nome].map((l, r) => `<row r="${r + 1}">${l.map((c, i) => (c === '' || c == null ? '' : typeof c === 'number' ? `<c r="${col(i)}${r + 1}"><v>${c}</v></c>` : `<c r="${col(i)}${r + 1}" t="s"><v>${si(String(c))}</v></c>`)).join('')}</row>`).join('');
    arquivos[`xl/worksheets/sheet${k + 1}.xml`] = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${linhas}</sheetData></worksheet>`;
  });
  arquivos['xl/workbook.xml'] = `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes.map((n, k) => `<sheet name="${esc(n)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets></workbook>`;
  arquivos['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0"?><Relationships>${nomes.map((n, k) => `<Relationship Id="rId${k + 1}" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}</Relationships>`;
  arquivos['xl/sharedStrings.xml'] = `<?xml version="1.0"?><sst>${comum.map((t) => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`;
  return zip(arquivos);
}

/* ------------------------------------------------------------ o mundo fictício */
// Papéis que "o site acompanha" e seus eventos, no formato do pacote: [data-limite, fator]. Até a
// data-limite, preço vezes o fator está na escala de hoje e a quantidade é dividida por ele.
const CONHECIDOS = new Set(['PETR4', 'ITSA4', 'BHIA3', 'HGLG11', 'WEGE3', 'TAEE11']);
const EVENTOS = { BHIA3: [['2024-06-05', 25]], ITSA4: [['2024-12-20', 1 / 1.1]] }; // grupamento 25:1; bonificação de 10%
const fatorAte = (t, dt) => (EVENTOS[t] || []).filter(([ate]) => dt <= ate).reduce((f, [, x]) => f * x, 1);
const conhecido = (t) => CONHECIDOS.has(t);
const PRIMEIRO = '2023-10-30';
const base = { conhecido, primeiroDia: PRIMEIRO, fatorAte, hoje: '2026-11-17' };

const CAB_NEG = ['Data do Negócio', 'Tipo de Movimentação', 'Mercado', 'Prazo/Vencimento', 'Instituição', 'Código de Negociação', 'Quantidade', 'Preço', 'Valor'];
const neg = (d, tipo, mercado, cod, q, p, inst = 'CORRETORA FICTICIA S.A.') => [d, tipo, mercado, '-', inst, cod, q, p, +(q * p).toFixed(2)];

test('números e datas no formato da B3 e das planilhas', () => {
  assert.equal(lerNum('R$ 1.234,56'), 1234.56);
  assert.equal(lerNum('26,09'), 26.09);
  assert.equal(lerNum('1.000'), 1000);
  assert.equal(lerNum('(12,30)'), -12.3);
  assert.equal(lerNum(26.09), 26.09);
  assert.equal(lerNum('26.09'), 26.09);
  assert.ok(Number.isNaN(lerNum('-')));
  assert.equal(lerDataCelula('05/03/2024'), '2024-03-05');
  assert.equal(lerDataCelula('2024-03-05T00:00:00'), '2024-03-05');
  assert.equal(lerDataCelula(45356), '2024-03-05'); // série do Excel
  assert.equal(lerDataCelula('31/02/2024'), null); // data que não existe
  assert.equal(lerDataCelula('xx'), null);
});

test('CSV com ponto e vírgula, aspas e decimal com vírgula', () => {
  const [aba] = lerCsv('Data;Ativo;Tipo;Quantidade;Preço;Taxas\n"01/02/2024";PETR4;C;100;"35,10";"4,90"\n');
  assert.deepEqual(aba.linhas[1], ['01/02/2024', 'PETR4', 'C', '100', '35,10', '4,90']);
  const [tsv] = lerCsv('Data\tTicker\tOperação\tQtd\tPreço\n02/02/2024\tWEGE3\tVenda\t10\t40,00');
  assert.equal(tsv.linhas[1][2], 'Venda');
});

test('xlsx sem biblioteca: string compartilhada, número e várias abas', async () => {
  const bytes = await xlsx({ Um: [['Produto', 'Quantidade'], ['PETR4 - PETROBRAS', 110]], Dois: [['A'], ['B']] });
  const abas = await abasDoXlsx(bytes);
  assert.equal(abas.length, 2);
  assert.deepEqual(abas[0].linhas[1], ['PETR4 - PETROBRAS', 110]);
  assert.equal(abas[1].nome, 'Dois');
  const lido = await lerArquivo('teste.xlsx', bytes);
  assert.equal(lido.length, 2);
  await assert.rejects(() => lerArquivo('nota.pdf', enc.encode('%PDF-1.4')), /PDF/);
});

test('identifica cada extrato da B3 pelo cabeçalho', () => {
  assert.equal(tipoDaAba(CAB_NEG.map(norm)), 'b3-negociacao');
  assert.equal(tipoDaAba(['Entrada/Saída', 'Data', 'Movimentação', 'Produto', 'Instituição', 'Quantidade', 'Preço unitário', 'Valor da Operação'].map(norm)), 'b3-movimentacao');
  assert.equal(tipoDaAba(['Produto', 'Instituição', 'Conta', 'Código de Negociação', 'CNPJ da Empresa', 'Quantidade', 'Preço de Fechamento', 'Valor Atualizado'].map(norm)), 'b3-posicao');
  assert.equal(tipoDaAba(['Data operação', 'Categoria', 'Código Ativo', 'Operação C/V', 'Quantidade', 'Preço unitário', 'Corretora', 'Corretagem', 'Taxas', 'Impostos', 'IRRF'].map(norm)), 'planilha');
});

test('códigos: fracionário, troca de nome, opção, direito e Tesouro', () => {
  const r = (c) => resolverCodigo(c, { conhecido, fora: { XPTO11: 'sem histórico de preço' } });
  assert.deepEqual(r('PETR4F'), { t: 'PETR4' });
  assert.deepEqual(r('VIIA3'), { t: 'BHIA3', de: 'VIIA3' });
  assert.equal(r('PETRK300').motivo, 'opção');
  assert.equal(r('ITSA1').motivo, 'direito ou recibo de subscrição');
  assert.equal(r('XPTO11').motivo, 'sem histórico de preço');
  assert.equal(r('Tesouro Selic 2029').motivo, 'Tesouro Direto e renda fixa');
});

test('a tabela de códigos antigos é a SUCESSOES invertida', () => {
  const invertida = Object.fromEntries(Object.entries(SUCESSOES).map(([novo, velho]) => [velho, novo]));
  assert.deepEqual(CODIGO_DE_HOJE, invertida);
});

async function extratoCompleto() {
  const negociacao = await xlsx({
    Negociação: [CAB_NEG,
      neg('10/03/2022', 'Compra', 'Mercado à Vista', 'PETR4', 100, 30),
      neg('15/03/2022', 'Compra', 'Mercado Fracionário', 'PETR4F', 10, 31),
      neg('20/04/2022', 'Compra', 'Opção de Compra', 'PETRK300', 1000, 0.5),
      neg('02/05/2023', 'Compra', 'Mercado à Vista', 'VIIA3', 1000, 2),
      neg('05/02/2024', 'Compra', 'Mercado à Vista', 'WEGE3', 50, 36),
      neg('06/02/2024', 'Venda', 'Mercado à Vista', 'ITSA4', 10, 9),
      neg('07/03/2024', 'Compra', 'Mercado à Vista', 'WEGE3', 50, 36),
      neg('07/03/2024', 'Compra', 'Mercado à Vista', 'WEGE3', 50, 36), // dois negócios iguais no mesmo dia: os dois valem
    ],
  });
  const posicao = await xlsx({
    Acoes: [['Produto', 'Instituição', 'Conta', 'Código de Negociação', 'CNPJ da Empresa', 'Código ISIN / Distribuição', 'Tipo', 'Escriturador', 'Quantidade', 'Quantidade Disponível', 'Quantidade Indisponível', 'Motivo', 'Preço de Fechamento', 'Valor Atualizado'],
      ['PETR4 - PETROLEO BRASILEIRO S.A.', 'CORRETORA FICTICIA S.A.', '1', 'PETR4', '00.000.000/0001-00', 'BRPETRACNPR6', 'PN', 'BANCO', 110, 110, 0, '', 35, 3850],
      ['BHIA3 - GRUPO CASAS BAHIA S.A.', 'CORRETORA FICTICIA S.A.', '1', 'BHIA3', '', '', 'ON', '', 40, 40, 0, '', 4, 160],
      ['WEGE3 - WEG S.A.', 'OUTRA CORRETORA', '2', 'WEGE3', '', '', 'ON', '', 150, 150, 0, '', 40, 6000],
      ['TAEE11 - TAESA', 'CORRETORA FICTICIA S.A.', '1', 'TAEE11', '', '', 'UNT', '', 30, 30, 0, '', 36, 1080],
      ['Total', '', '', '', '', '', '', '', '', '', '', '', '', 11090]],
    'Tesouro Direto': [['Produto', 'Instituição', 'Código ISIN', 'Indexador', 'Vencimento', 'Quantidade', 'Valor Aplicado', 'Valor Atualizado'], ['Tesouro Selic 2029', 'CORRETORA FICTICIA S.A.', 'BRSTNCLF1RU6', 'SELIC', '01/03/2029', 0.5, 7000, 8000]],
  });
  return [
    extrair('negociacao-2026-11-16.xlsx', await abasDoXlsx(negociacao)),
    extrair('posicao-2026-11-16-10-00-00.xlsx', await abasDoXlsx(posicao)),
  ];
}

test('plano: histórico antes do site vira posição inicial, troca de nome, quarentena e posição sem negócio', async () => {
  const extraidos = await extratoCompleto();
  assert.equal(extraidos[1].dataPosicao, '2026-11-16');
  const plano = planejar({ ...base, carteira: { lancamentos: [] }, extraidos });
  const p = Object.fromEntries(plano.papeis.map((x) => [x.t, x]));
  // PETR4: dois negócios de 2022 viram uma posição inicial no primeiro pregão do site, custo médio.
  assert.equal(p.PETR4.novos.length, 1);
  assert.deepEqual({ ...p.PETR4.novos[0], juntou: undefined }, { dt: PRIMEIRO, tipo: 'inicial', t: 'PETR4', qtd: 110, preco: +((100 * 30 + 10 * 31) / 110).toFixed(6), orig: 'b3', juntou: undefined });
  assert.equal(p.PETR4.acao, 'importar');
  assert.equal(p.PETR4.divergencia, null);
  // VIIA3 de 2023 (antes do site) vira BHIA3; o grupamento 25:1 de 2024 leva 1000 a 40, que bate com a B3.
  assert.equal(p.BHIA3.novos[0].tipo, 'inicial');
  assert.equal(p.BHIA3.novos[0].qtd, 1000);
  assert.deepEqual(p.BHIA3.de, ['VIIA3']);
  assert.equal(p.BHIA3.divergencia, null);
  // WEGE3: os dois negócios iguais do mesmo dia contam os dois (50 + 50 + 50 = 150, a da B3).
  assert.equal(p.WEGE3.novos.length, 3);
  assert.equal(p.WEGE3.divergencia, null);
  // ITSA4: venda sem compra antes fica em quarentena, e não pode ser importada assim.
  assert.match(p.ITSA4.quarentena, /passa da quantidade/);
  assert.equal(p.ITSA4.acao, 'pular');
  assert.ok(!p.ITSA4.acoes.includes('importar'));
  // TAEE11 só na posição: pede o preço médio.
  assert.equal(p.TAEE11.soPosicao, true);
  assert.equal(p.TAEE11.qtdPosicao, 30);
  assert.equal(p.TAEE11.acao, 'posicao');
  // O que ficou de fora: a opção e o Tesouro, com o motivo.
  const motivos = Object.fromEntries(plano.ignorados.map((g) => [g.motivo, g]));
  assert.ok(motivos['opção'].codigos.includes('PETRK300'));
  assert.ok(motivos['Tesouro Direto e renda fixa']);
  // Custódia por corretora, para a alocação.
  assert.ok(plano.custodia.itens.some((x) => x.t === 'WEGE3' && x.inst === 'OUTRA CORRETORA' && x.qtd === 150));
});

test('fração de bonificação (menos de uma ação a mais que a B3) entra, com aviso', async () => {
  const negociacao = await xlsx({ N: [CAB_NEG, neg('10/01/2024', 'Compra', 'Mercado à Vista', 'ITSA4', 1000, 8.5)] });
  const posicao = await xlsx({ Acoes: [['Produto', 'Instituição', 'Código de Negociação', 'Quantidade'], ['ITSA4 - ITAUSA', 'CORRETORA FICTICIA S.A.', 'ITSA4', 1100]] });
  const ex = [extrair('negociacao.xlsx', await abasDoXlsx(negociacao)), extrair('posicao-2026-11-16.xlsx', await abasDoXlsx(posicao))];
  // A bonificação de 10% em 20/12/2024 leva 1000 a 1100 exatas: sem fração.
  let p = planejar({ ...base, carteira: { lancamentos: [] }, extraidos: ex }).papeis[0];
  assert.equal(p.fracao, null); assert.equal(p.divergencia, null);
  // Com 1005 ações, a conta dá 1105,5 e a B3 mostra 1105: meia ação foi a leilão.
  const neg2 = await xlsx({ N: [CAB_NEG, neg('10/01/2024', 'Compra', 'Mercado à Vista', 'ITSA4', 1005, 8.5)] });
  const pos2 = await xlsx({ Acoes: [['Produto', 'Instituição', 'Código de Negociação', 'Quantidade'], ['ITSA4 - ITAUSA', 'CORRETORA FICTICIA S.A.', 'ITSA4', 1105]] });
  p = planejar({ ...base, carteira: { lancamentos: [] }, extraidos: [extrair('n.xlsx', await abasDoXlsx(neg2)), extrair('posicao-2026-11-16.xlsx', await abasDoXlsx(pos2))] }).papeis[0];
  assert.equal(p.fracao, 0.5);
  assert.equal(p.acao, 'importar');
  assert.match(p.motivo, /leilão/);
});

test('aplicar e importar de novo: nada duplica; dois arquivos que se sobrepõem contam uma vez', async () => {
  const extraidos = await extratoCompleto();
  const plano = planejar({ ...base, carteira: { lancamentos: [] }, extraidos });
  const { lancamentos, resumo } = aplicarPlano({ lancamentos: [] }, plano, {}, { TAEE11: { dt: '2025-01-10', preco: 33.2, est: 1 } });
  assert.equal(resumo.papeis, 4); // PETR4, BHIA3, WEGE3, TAEE11 (ITSA4 em quarentena)
  assert.ok(lancamentos.some((l) => l.t === 'TAEE11' && l.tipo === 'inicial' && l.qtd === 30 && l.preco === 33.2 && l.est === 1));
  assert.ok(lancamentos.every((l) => !('juntou' in l) && !('de' in l)));
  // De novo, com a carteira já importada: tudo "manter".
  const novamente = planejar({ ...base, carteira: { lancamentos }, extraidos });
  for (const p of novamente.papeis.filter((x) => !x.quarentena && !x.soPosicao)) assert.equal(p.acao, 'manter', p.t);
  // O mesmo extrato duas vezes no mesmo envio: cada negócio conta uma vez.
  const dobrado = planejar({ ...base, carteira: { lancamentos: [] }, extraidos: [extraidos[0], extraidos[0], extraidos[1]] });
  assert.equal(dobrado.papeis.find((x) => x.t === 'WEGE3').novos.length, 3);
});

test('carteira com lançamento digitado: com a posição da B3 batendo, o padrão é substituir', async () => {
  const extraidos = await extratoCompleto();
  const carteira = { lancamentos: [{ n: 1, dt: '2025-03-01', tipo: 'inicial', t: 'WEGE3', qtd: 150, preco: 38, est: 1 }] };
  const plano = planejar({ ...base, carteira, extraidos });
  const w = plano.papeis.find((x) => x.t === 'WEGE3');
  assert.equal(w.acao, 'substituir');
  const { lancamentos } = aplicarPlano(carteira, plano);
  assert.equal(lancamentos.filter((l) => l.t === 'WEGE3').length, 3);
  // Sem a posição, o padrão é manter o que a pessoa digitou.
  const soNeg = planejar({ ...base, carteira, extraidos: [extraidos[0]] });
  assert.equal(soNeg.papeis.find((x) => x.t === 'WEGE3').acao, 'manter');
});

test('planilha de outro consolidador (Status Invest): taxas somadas, IRRF fora do custo', () => {
  const [aba] = lerCsv('Data operação;Categoria;Código Ativo;Operação C/V;Quantidade;Preço unitário;Corretora;Corretagem;Taxas;Impostos;IRRF\n05/02/2024;Ações;WEGE3;C;50;36,00;Fictícia;4,90;0,10;0,00;0,00\n10/06/2025;Ações;WEGE3;V;20;45,00;Fictícia;4,90;0,12;0,00;0,05\n');
  const x = extrair('statusinvest.csv', [aba]);
  assert.deepEqual(x.fontes, ['planilha']);
  assert.equal(x.negocios.length, 2);
  assert.equal(x.negocios[0].taxas, 5);
  assert.equal(x.negocios[1].taxas, 5.02);
  assert.equal(x.negocios[1].tipo, 'venda');
  const plano = planejar({ ...base, carteira: { lancamentos: [] }, extraidos: [x] });
  assert.equal(plano.papeis[0].novos[0].orig, 'planilha');
});

test('falta de coluna essencial é dita pelo nome', () => {
  const [aba] = lerCsv('Data;Tipo;Quantidade;Preço\n01/02/2024;C;10;5,00');
  // Sem a coluna do código, nem é reconhecida como planilha de negócios.
  assert.deepEqual(extrair('x.csv', [aba]).fontes, []);
});

test('posição consolidada da XP: renda variável com preço médio; o resto fica de fora', () => {
  const abas = [{ nome: 'Posição', linhas: [
    ['XP', 'Conta: 000000 | 14/11/2026'],
    ['Este é o seu patrimônio'],
    ['R$ 10.000,00'],
    ['60,0%|Ações', '', '', 'R$ 6.000,00'],
    ['60,00%|Ações', 'Posição', '% Alocação', 'Preço médio', 'Qtd.', 'Último preço'],
    ['WEGE3', 'R$ 6.000,00', '60,00%', 'R$ 36,50', '150', 'R$ 40,00'],
    ['40,0%|Renda Fixa', '', '', 'R$ 4.000,00'],
    ['40,00%|Pós-Fixada', 'Posição a mercado', 'Valor aplicado', 'Taxa', 'Vencimento'],
    ['CDB BANCO FICTICIO - NOV/2028', 'R$ 4.000,00', 'R$ 3.800,00', '102% CDI', '10/11/2028'],
  ] }];
  const x = extrair('PosicaoConsolidada.xlsx', abas);
  assert.deepEqual(x.fontes, ['xp-posicao']);
  assert.equal(x.dataPosicao, '2026-11-14');
  assert.deepEqual(x.posicoes.map((p) => [p.codigo, p.qtd, p.pm]), [['WEGE3', 150, 36.5]]);
  assert.ok(x.ignorados.some((i) => /renda fixa/.test(i.motivo)));
  const plano = planejar({ ...base, carteira: { lancamentos: [] }, extraidos: [x] });
  assert.equal(plano.papeis[0].pmCorretora, 36.5);
  assert.equal(plano.papeis[0].acao, 'posicao');
});
