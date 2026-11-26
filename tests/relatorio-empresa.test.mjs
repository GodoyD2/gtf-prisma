// Relatório automático por empresa (scripts/_relatorio-empresa.mjs, scripts/site-relatorios.mjs e
// research/relatorio-empresa.js). Dados fictícios, sem rede e sem a API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarPacote, chaveDe, conferirRelatorio, limpar, reais, rotuloTri } from '../scripts/_relatorio-empresa.mjs';
import { montarFila, orcamento, TETO_PRIMEIRA, TETO_SEMANAL, FOLGA_DO_MES } from '../scripts/site-relatorios.mjs';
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
    C: { chave: 't1|a1|f1', em: '2026-11-20T03:00:00Z' },
    D: { chave: 't1|a1|f1', em: '2026-11-24T03:00:00Z' },
    E: { chave: 't1|a1|f1', em: '2026-09-01T03:00:00Z' },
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
