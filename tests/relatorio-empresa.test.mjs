// Relatório automático por empresa (scripts/_relatorio-empresa.mjs, scripts/site-relatorios.mjs e
// research/relatorio-empresa.js). Dados fictícios, sem rede e sem a API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarPacote, chaveDe, conferirRelatorio, limpar, reais, rotuloTri } from '../scripts/_relatorio-empresa.mjs';
import { montarFila, orcamento, precisaDePdf, TETO_PRIMEIRA, TETO_SEMANAL, FOLGA_DO_MES } from '../scripts/site-relatorios.mjs';
import { montarDados, textoDoContexto, paresDe, commodityDoSetor, precoContraIbov } from '../scripts/_relatorio-dados.mjs';
import { htmlDoRelatorio, VERSAO_PDF } from '../scripts/_relatorio-pdf.mjs';
import '../research/relatorio-empresa.js';

const tri = (fim, receita, lucro, extra = {}) => ({ fim, mesesDoFluxo: 3, receita, lucroControladores: lucro, margemLiquida: lucro / receita, ...extra });
const BAL = {
  financeira: false,
  anual: [
    { fim: '2024-12-31', receita: 40e9, lucroControladores: 4e9 },
    { fim: '2025-12-31', receita: 44e9, lucroControladores: 5e9 },
  ],
  trimestral: [
    tri('2025-03-31', 10e9, 1.1e9), tri('2025-06-30', 10.5e9, 1.2e9), tri('2025-09-30', 11e9, 1.25e9), tri('2025-12-31', 12.5e9, 1.45e9),
    tri('2026-03-31', 11.5e9, 1.3e9), tri('2026-06-30', 12e9, 1.35e9), tri('2026-09-30', 13.2e9, 1.6e9, { patrimonioLiquido: 30e9, dividaLiquida: 6e9 }),
  ],
};
const E = { t: 'FICT3', p: 'FICT', n: 'Fictícia', razao: 'FICTICIA S.A.', tipo: 'acao', s: 'Bens Industriais', preco: 21.5, vm: 25e9, ind: { pl: 12.3, roe: 0.18, dy: 0.04 }, ret: { m1: 0.02, a1: 0.15 } };
const EV = { f: [['2026-10-20', 'Aquisição de controlada', 'https://www.rad.cvm.gov.br/x'], ['2026-10-21', '', 'https://www.rad.cvm.gov.br/y']] };
const pacote = () => montarPacote({ e: E, balancos: BAL, perfil: { atividade: 'Fabricação de motores.' }, eventos: EV, dataPreco: '2026-11-25', hoje: '2026-11-26' });

test('formatos', () => {
  assert.equal(reais(10.86e9), 'R$ 10,86 bi');
  assert.equal(reais(352.4e6), 'R$ 352,4 mi');
  assert.equal(rotuloTri('2026-09-30'), '3T26');
});

test('o pacote traz o trimestre contra um ano antes e os doze meses', () => {
  const p = pacote();
  assert.equal(p.trimestre, '3T26');
  assert.match(p.texto, /Último trimestre: 3T26 \(trimestre encerrado em 30\/09\/2026/);
  assert.match(p.texto, /R\$ 13,20 bi no 3T26; R\$ 11,00 bi no 3T25 \(variação em um ano de \+20,0%\)/);
  assert.match(p.texto, /Doze meses até 30\/09\/2026/);
  assert.match(p.texto, /Fabricação de motores/);
});

test('comunicado sem assunto não vira fonte, só a contagem', () => {
  const p = pacote();
  assert.equal(p.fontes.size, 1);
  assert.equal(p.fontes.get('C1').url, 'https://www.rad.cvm.gov.br/x');
  assert.match(p.texto, /Mais 1 comunicado no período sem assunto/);
});

test('a chave muda com trimestre, exercício ou fato relevante novos', () => {
  const k = chaveDe({ balancos: BAL, eventos: EV });
  assert.equal(k, '2026-09-30|2025-12-31|2026-10-21');
  const outro = chaveDe({ balancos: { ...BAL, trimestral: [...BAL.trimestral, tri('2026-12-31', 1, 1)] }, eventos: EV });
  assert.notEqual(k, outro);
});

const textoBom = () => limpar({
  titulo: 'Fictícia lucra R$ 1,60 bi no 3T26',
  linhaFina: 'A receita do trimestre foi de R$ 13,20 bi, alta de 20,0% em um ano.',
  destaques: ['Receita de R$ 13,20 bi no 3T26', 'Lucro de R$ 1,60 bi', 'P/L de 12,3x'],
  secoes: { empresa: ['A Fictícia fabrica motores.'], resultado: ['O lucro foi de R$ 1,60 bi no 3T26.'], balanco: [], bolsa: ['A ação fechou a R$ 21,50.'], comunicados: ['A empresa comunicou uma aquisição [C1].'] },
  fontes: ['C1'],
});

test('a conferência aceita o texto com números do pacote', () => {
  assert.deepEqual(conferirRelatorio(textoBom(), pacote()), []);
});

test('a conferência recusa número inventado, recomendação, fonte que não existe e travessão vira vírgula', () => {
  const t = textoBom();
  t.secoes.resultado.push('O lucro deve subir para R$ 9,99 bi.');
  t.fontes.push('C9');
  const erros = conferirRelatorio(t, pacote()).join(' | ');
  assert.match(erros, /9,99/);
  assert.match(erros, /deve subir/i);
  assert.match(erros, /C9/);
  assert.equal(limpar({ ...textoBom(), titulo: 'Lucro — alta' }).titulo, 'Lucro, alta');
  assert.equal(limpar({ ...textoBom(), titulo: 'Receita (−1,6%)' }).titulo, 'Receita (-1,6%)');
});

test('fila: novos pela liquidez, depois quem mudou, depois os velhos; fato relevante sozinho espera 7 dias', () => {
  const agora = '2026-11-26T03:00:00Z';
  const linhas = [
    { prefixo: 'A', liq: 1, chave: 't1|a1|f1' },
    { prefixo: 'B', liq: 9, chave: 't1|a1|f1' },
    { prefixo: 'C', liq: 5, chave: 't2|a1|f1' },
    { prefixo: 'D', liq: 5, chave: 't1|a1|f2' },
    { prefixo: 'E', liq: 5, chave: 't1|a1|f1' },
  ];
  const existentes = {
    C: { chave: 't1|a1|f1', em: '2026-11-20T03:00:00Z', versao: 2 },
    D: { chave: 't1|a1|f1', em: '2026-11-24T03:00:00Z', versao: 2 },
    E: { chave: 't1|a1|f1', em: '2026-09-01T03:00:00Z', versao: 2 },
  };
  const { fila, mudaram } = montarFila(linhas, existentes, agora);
  assert.deepEqual(fila.map((l) => l.prefixo), ['B', 'A', 'C', 'E']);
  assert.ok(!mudaram.some((l) => l.prefixo === 'D'));
});

test('orçamento: primeira rodada por noite e no total, depois a semana, sempre com folga no teto do mês', () => {
  const hoje = '2026-11-26';
  const a = orcamento({ custos: [], faltamNovos: 200, gastoMes: 10, tetoMes: 60, hoje });
  assert.ok(a.primeira); assert.equal(a.teto, 4);
  const quase = [{ em: '2026-11-24T03:00:00Z', usd: 11.5, primeira: true }];
  assert.equal(orcamento({ custos: quase, faltamNovos: 50, gastoMes: 10, tetoMes: 60, hoje }).teto, 0.5);
  const fim = [{ em: '2026-11-24T03:00:00Z', usd: TETO_PRIMEIRA, primeira: true }, { em: '2026-11-25T03:00:00Z', usd: 2, primeira: false }];
  const b = orcamento({ custos: fim, faltamNovos: 50, gastoMes: 10, tetoMes: 60, hoje });
  assert.ok(!b.primeira); assert.equal(b.teto, TETO_SEMANAL - 2);
  assert.equal(orcamento({ custos: [], faltamNovos: 0, gastoMes: 60 - FOLGA_DO_MES - 1, tetoMes: 60, hoje }).teto, 1);
  assert.equal(orcamento({ custos: [], faltamNovos: 0, gastoMes: 59, tetoMes: 60, hoje }).teto, 0);
});

test('na página: citação vira número com link, e link que não é da web não entra', () => {
  const R = globalThis.PrismaRelatorio;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fontes = [{ id: 'C1', titulo: 'Fato', url: 'https://www.rad.cvm.gov.br/x' }, { id: 'C2', titulo: 'Mau', url: 'javascript:alert(1)' }];
  const html = R.paragrafo('Comunicou <b> [C1] e [C2].', fontes, esc);
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /<sup class="re-ref"><a href="https:\/\/www.rad.cvm.gov.br\/x"[^>]*>1<\/a><\/sup>/);
  assert.doesNotMatch(html, /javascript/);
  const d = { titulo: 'T', secoes: [{ k: 'empresa', titulo: 'A empresa', paragrafos: ['x'] }, { k: 'resultado', titulo: 'R', paragrafos: ['y'] }, { k: 'bolsa', titulo: 'B', paragrafos: ['z'] }], fontes, geradoEm: '2026-11-26T03:00:00Z' };
  const b = R.bloco(d, { esc, dataBr: (iso) => iso.split('-').reverse().join('/') });
  assert.match(b, /id="s-relatorio"/);
  assert.match(b, /data-re-mais hidden/);
  assert.match(b, /não é recomendação/);
});

test('fila: relatório sem setor e cenário (versão 1) vem logo depois dos novos', () => {
  const linhas = [{ prefixo: 'A', liq: 1, chave: 'k' }, { prefixo: 'B', liq: 9, chave: 'k' }, { prefixo: 'C', liq: 5, chave: 'k2' }];
  const existentes = { B: { chave: 'k', em: '2026-11-26T01:00:00Z' }, C: { chave: 'k', em: '2026-11-25T01:00:00Z', versao: 2 } };
  const r = montarFila(linhas, existentes, '2026-11-26T03:00:00Z');
  assert.deepEqual(r.fila.map((l) => l.prefixo), ['A', 'B', 'C']);
  assert.deepEqual(r.antigos.map((l) => l.prefixo), ['B']);
});

test('PDF: refeito sem arquivo, com desenho mais velho ou texto reescrito depois dele', () => {
  assert.equal(precisaDePdf({ em: 'b' }, false), true);
  assert.equal(precisaDePdf({ em: 'b', pdf: { versao: VERSAO_PDF, em: 'c' } }, true), false);
  assert.equal(precisaDePdf({ em: 'd', pdf: { versao: VERSAO_PDF, em: 'c' } }, true), true);
  assert.equal(precisaDePdf({ em: 'b', pdf: { versao: VERSAO_PDF - 1, em: 'c' } }, true), true);
});

// Um pacote do site fictício: a empresa, dois pares no segmento e um no subsetor, a série e o mercado.
const datas = Array.from({ length: 300 }, (_, i) => new Date(Date.UTC(2025, 10, 1) + i * 864e5 * 1.25).toISOString().slice(0, 10));
const serie = (k) => datas.map((_, i) => 10 * (1 + k * i / 300));
const par = (t, p, vm, extra = {}) => ({ t, p, n: p, s: 'Bens Industriais', ss: 'Máquinas', sg: 'Motores', vm, ind: { pl: 10, pvp: 2, roe: 0.15, mLiq: 0.1, dy: 0.03 }, ret: { a1: 0.1 }, ...extra });
const PF = {
  dataPreco: datas[datas.length - 1], datas, series: { FICT3: serie(0.3) }, benchmarks: { BOVA11: { c: serie(0.1) } },
  empresas: { FICT3: par('FICT3', 'FICT', 25e9, { ...E, ss: 'Máquinas', sg: 'Motores', ind: { ...E.ind, pvp: 3 } }), PAR13: par('PAR13', 'PAR1', 30e9), PAR23: par('PAR23', 'PAR2', 5e9, { ind: { pl: -3, pvp: 1, roe: -0.1, mLiq: -0.05, dy: 0 } }), BDR34: par('BDR34', 'BDR', 1e12, { tipo: 'bdr' }) },
  mercado: { selic: 15, ipca12: 4.68, ipcaMesRef: '2026-10-01', setores: [{ setor: 'Bens Industriais', n: 20, a1: 0.05, m1: 0.01 }] },
};
const MACRO = { focus: { datas: { hoje: '2026-11-20', sem4: '2026-10-23' }, tabela: [{ indicador: 'IPCA', ano: '2026', hoje: 4.5, sem4: 4.6 }, { indicador: 'Selic', ano: '2027', hoje: 12.5, sem4: 12.75 }] }, juros: { curvaAtual: { data: '2026-11-20', vertices: [{ anos: 1, pre: 14.1 }, { anos: 5, pre: 13.5, ipca: 7.7 }] } } };
const dadosF = () => montarDados({ e: PF.empresas.FICT3, P: PF, balancos: BAL, perfil: { fundacao: '1961', acionistas: [{ nome: 'Controladora', total: 51, controlador: true }] }, eventos: EV, macro: MACRO, hoje: '2026-11-26' });

test('dados: pares do mesmo segmento sem BDR, com a mediana e prejuízo sem P/L', () => {
  const p = paresDe(PF.empresas.FICT3, PF.empresas);
  assert.equal(p.recorte, 'segmento');
  assert.deepEqual(p.linhas.map((x) => x.t), ['PAR13', 'FICT3', 'PAR23']);
  assert.equal(p.linhas.find((x) => x.t === 'PAR23').pl, null);
  assert.equal(p.linhas.find((x) => x.t === 'FICT3').eu, true);
});

test('dados: preço contra o índice em base 100 e commodity só onde o painel tem o preço do setor', () => {
  const pr = precoContraIbov('FICT3', PF);
  assert.equal(pr.p[0], 100); assert.equal(pr.ib[0], 100); assert.equal(pr.fonteIbov, 'BOVA11');
  assert.equal(commodityDoSetor({ s: 'Petróleo. Gás e Biocombustíveis' }).chave, 'brent');
  assert.equal(commodityDoSetor({ s: 'Bens Industriais' }), null);
});

test('dados: o contexto entra no pacote e a conferência passa a exigir setor e cenário', () => {
  const d = dadosF();
  const ctx = textoDoContexto(d);
  assert.match(ctx, /## Setor e pares/);
  assert.match(ctx, /## Cenário econômico/);
  assert.match(ctx, /Focus de 20\/11\/2026/);
  const pac = montarPacote({ e: E, balancos: BAL, perfil: null, eventos: EV, dataPreco: '2026-11-25', hoje: '2026-11-26', contexto: ctx });
  assert.equal(pac.contexto, true);
  const erros = conferirRelatorio({ titulo: 'Fictícia', linhaFina: 'x', destaques: [], secoes: { empresa: ['Texto.'], resultado: [], balanco: [], bolsa: [], setor: [], cenario: [], comunicados: [] }, fontes: [] }, pac);
  assert.ok(erros.some((e) => /setor/.test(e)));
});

test('PDF: o HTML traz capa, seções, marca e aviso, e escapa o texto', () => {
  const rel = { prefixo: 'FICT', ticker: 'FICT3', nome: 'Fictícia', geradoEm: '2026-11-26T22:00:00Z', trimestre: '3T26', titulo: 'Fictícia <b>cresce</b>', linhaFina: 'x', destaques: ['a'], secoes: [{ k: 'empresa', titulo: 'A empresa', paragrafos: ['Texto da empresa.'] }], fontes: [], dados: dadosF() };
  const h = htmlDoRelatorio(rel, { negativo: '<svg id="neg"></svg>', cor: '<svg id="cor"></svg>' });
  assert.match(h, /id="neg"/); assert.match(h, /id="cor"/);
  assert.match(h, /Fictícia &lt;b&gt;cresce/);
  for (const t of ['A empresa', 'O último resultado', 'Balanço e caixa', 'Na bolsa', 'Setor e pares', 'Cenário econômico', 'Sobre este relatório']) assert.ok(h.includes(t), t);
  assert.ok(!/—/.test(h.replace(/<style[\s\S]*?<\/style>/, '')), 'sem travessão');
  assert.ok(!/The Link Investimentos/i.test(h));
});

test('na página: com PDF, cartão com download e o texto fechado', () => {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const h = globalThis.PrismaRelatorio.bloco({ prefixo: 'FICT', ticker: 'FICT3', nome: 'Fictícia', titulo: 'T', secoes: [{ titulo: 'A empresa', paragrafos: ['p'] }], fontes: [], pdf: { kb: 600 } }, { esc, dataBr: (x) => x });
  assert.match(h, /href="\/historico\/relatorios\/FICT\.pdf" download=/);
  assert.match(h, /data-re-mais hidden/);
});

test('carimbo do preço: pregão em andamento não vira fechamento', async () => {
  const { carimboDoPreco } = await import('../scripts/_relatorio-dados.mjs');
  const { montarPacote } = await import('../scripts/_relatorio-empresa.mjs');
  const fech = carimboDoPreco({ dataPreco: '2026-11-25' });
  assert.equal(fech.texto, 'fechamento de 25/11/2026');
  const vivo = carimboDoPreco({ dataPreco: '2026-11-25', aoVivo: { modo: 'abertura', dia: '2026-11-26', em: '15:45' } });
  assert.equal(vivo.texto, 'cotação de 26/11/2026 às 15h45, com o pregão em andamento');
  assert.equal(vivo.indicadores, '2026-11-25');
  const fim = carimboDoPreco({ dataPreco: '2026-11-25', aoVivo: { modo: 'fechamento', dia: '2026-11-26', em: '18:05' } });
  assert.equal(fim.texto, 'fechamento de 26/11/2026');
  const { texto } = montarPacote({ e: { t: 'WEGE3', n: 'WEG', preco: 50.73, ind: {} }, dataPreco: '2026-11-25', hoje: '2026-11-26', carimbo: vivo });
  assert.match(texto, /Na bolsa \(preço e variações: cotação de 26\/11\/2026 às 15h45, com o pregão em andamento; múltiplos e dividend yield: fechamento de 25\/11\/2026\)/);
});
