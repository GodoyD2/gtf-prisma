import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaDoDia, hojeEmBrasilia } from '../api/_agenda.js';
import { semanaDoArquivo, lerAgenda } from '../scripts/agenda.mjs';

test('semana pelo nome do arquivo', () => {
  assert.equal(semanaDoArquivo('Agenda_Semanal_GTF_09-13Nov_2026.pdf'), '2026-11-09');
  assert.equal(semanaDoArquivo('Agenda_Semanal_GTF_28Set-02Out_2026 (1).pdf'), '2026-09-28');
  assert.equal(semanaDoArquivo('outro.pdf'), null);
});

test('layout de colunas: dia pela coluna, banco central marcado, balanços com país e horário', () => {
  const l = (p, x, y, t) => ({ p, x, y, w: 50, h: 10, t });
  const xs = [81, 252, 423, 594, 765];
  const cab = (p) => [l(p, 81, 159, 'SEG'), ...xs.map((x) => l(p, x, 154, 'NOV'))];
  const linhas = [
    l(3, 68, 40, 'BRASIL:'), ...cab(3),
    l(3, 252, 222, '8H · BCB'), l(3, 252, 238, 'Ata do Copom'),
    l(3, 594, 222, '9H · IBGE'), l(3, 594, 238, 'IPCA de outubro: o dado'), l(3, 594, 253, 'mais importante da'), l(3, 594, 268, 'semana'),
    l(3, 86, 396, 'CONTEXTO'),
    l(6, 68, 40, 'BALANÇOS:'), ...cab(6),
    l(6, 592, 218, 'APÓS O FECHAMENTO'), l(6, 599, 236, 'B3'), l(6, 592, 389, 'EUA'), l(6, 599, 407, 'Cisco'),
  ];
  const ev = lerAgenda(linhas, '2026-11-09');
  assert.deepEqual(ev.find((e) => e.titulo === 'Ata do Copom'), { data: '2026-11-10', hora: '08:00', pais: 'BR', tipo: 'banco-central', titulo: 'Ata do Copom', fonte: 'BCB' });
  const ipca = ev.find((e) => e.titulo === 'IPCA de outubro');
  assert.equal(ipca.data, '2026-11-12'); assert.equal(ipca.destaque, true); assert.equal(ipca.tipo, 'macro');
  assert.equal(ev.find((e) => e.titulo === 'Cisco').pais, 'US');
  assert.equal(ev.find((e) => e.titulo === 'B3').hora, 'após o fechamento');
});

test('agenda do dia: hoje, senão o próximo dia com evento; banco central primeiro', () => {
  const semana = { '2026-11-09': [
    { data: '2026-11-11', hora: 'após o fechamento', tipo: 'balanco', titulo: 'BB' },
    { data: '2026-11-11', hora: '09:00', tipo: 'macro', titulo: 'PMS' },
    { data: '2026-11-11', hora: '14:00', tipo: 'banco-central', titulo: 'Copom' },
    { data: '2026-11-13', hora: '09:00', tipo: 'macro', titulo: 'PMC' },
  ] };
  const h = agendaDoDia(semana, '2026-11-11');
  assert.equal(h.hoje, true);
  assert.deepEqual(h.itens.map((e) => e.titulo), ['Copom', 'PMS', 'BB']);
  const p = agendaDoDia(semana, '2026-11-12');
  assert.equal(p.hoje, false); assert.equal(p.dia, '2026-11-13');
  assert.equal(agendaDoDia(semana, '2026-11-14').dia, null);
});

test('data de Brasília vira depois da meia-noite local, não do UTC', () => {
  assert.equal(hojeEmBrasilia(new Date('2026-11-12T01:30:00Z')), '2026-11-11');
});

// ---------------------------------------------------------------- fontes oficiais (11/11/2026)
// Trechos salvos das respostas reais em tests/fixtures/agenda/ (buscadas em 11/11/2026).

import fs from 'node:fs';
import * as F from '../scripts/agenda-fontes.mjs';
import { segundaDe, semanasDaJanela, precisaBuscar, porSemana } from '../scripts/agenda.mjs';
import { agendaDaSemana } from '../api/_agenda.js';

const fixture = (n) => fs.readFileSync(new URL(`./fixtures/agenda/${n}`, import.meta.url), 'utf8');

test('IBGE: horário em UTC vira Brasília, só as pesquisas da lista, mês de referência no título', () => {
  const ev = F.lerIbge(JSON.parse(fixture('ibge-calendario.json')));
  const ipca = ev.find((e) => e.titulo === 'IPCA de outubro');
  assert.deepEqual(ipca, { data: '2026-11-12', hora: '09:00', pais: 'BR', tipo: 'macro', titulo: 'IPCA de outubro', fonte: 'IBGE', destaque: true });
  assert.ok(ev.some((e) => e.titulo === 'IPCA-15 de novembro' && e.data === '2026-11-26'));
  assert.ok(ev.some((e) => e.titulo === 'PIB do 3º trimestre' && e.data === '2026-12-02'));
  assert.ok(ev.some((e) => e.titulo === 'Volume de serviços (PMS) de setembro' && e.data === '2026-11-11'));
  assert.ok(ev.some((e) => e.titulo === 'INPC de outubro'));
  // Munic, Estadic, SINAPI e o regional da PIM não entram.
  assert.ok(!ev.some((e) => /Munic|Estadic|constru/i.test(e.titulo)));
  assert.equal(ev.filter((e) => /Produção industrial/.test(e.titulo)).length, 0);
});

test('BCB: decisão do Copom no 2º dia às 18h30, ata às 8h, Focus pelo .ics', () => {
  const dec = F.lerCopomReunioes(fixture('bcb-copom-reunioes.ics'));
  assert.deepEqual(dec.map((e) => e.data), ['2026-11-04', '2026-12-09']);
  assert.equal(dec[0].hora, '18:30'); assert.equal(dec[0].tipo, 'banco-central');
  const atas = F.lerCopomAtas(fixture('bcb-copom-atas.ics'));
  assert.deepEqual(atas.map((e) => `${e.data} ${e.hora} ${e.titulo}`).sort(), ['2026-11-10 08:00 Ata do Copom', '2026-12-15 08:00 Ata do Copom']);
  const focus = F.lerFocus(fixture('bcb-focus.ics'));
  // 02/11 é feriado (Finados): o Focus sai na terça, e a regra de toda segunda erraria.
  assert.deepEqual(focus.map((e) => e.data).sort(), ['2026-11-03', '2026-11-09']);
  assert.ok(F.focusPelaRegra('2026-11-02', '2026-11-15').every((e) => e.estimado && e.hora === '08:25'));
});

test('Fed: decisão às 14h ET em Brasília (16h no inverno de lá), ata publicada ou estimada em 3 semanas', () => {
  const ev = F.lerFomc(fixture('fed-fomc-2026.html'));
  const dec = ev.filter((e) => e.titulo === 'Decisão do FOMC').map((e) => `${e.data} ${e.hora}`);
  assert.equal(dec.length, 8);
  assert.ok(dec.includes('2026-10-28 15:00'));   // EDT, -4
  assert.ok(dec.includes('2026-12-09 16:00'));   // EST, -5
  assert.ok(ev.some((e) => e.titulo === 'Ata do FOMC' && e.data === '2026-02-18' && !e.estimado));
  assert.ok(ev.some((e) => e.titulo === 'Ata do FOMC' && e.data === '2026-11-18' && e.estimado));
});

test('BLS pelo calendário do FRED: horário central vira Brasília, mês anterior no título', () => {
  const ev = F.lerFredCalendario(fixture('fred-cpi.html'));
  assert.deepEqual(ev.find((e) => e.data === '2026-11-10'), { data: '2026-11-10', hora: '10:30', pais: 'US', tipo: 'macro', titulo: 'CPI de outubro', fonte: 'BLS', destaque: true });
});

test('BEA: PIB com a leitura e PCE pelo .ics', () => {
  const ev = F.lerBea(fixture('bea.ics'));
  assert.ok(ev.some((e) => e.data === '2026-10-29' && e.hora === '09:30' && e.titulo === 'PIB dos EUA do 3º trimestre (1ª prévia)' && e.destaque));
  assert.ok(ev.some((e) => e.data === '2026-11-25' && e.hora === '10:30' && e.titulo === 'PIB dos EUA do 3º trimestre (2ª prévia)'));
  assert.ok(ev.some((e) => e.data === '2026-11-25' && e.titulo === 'PCE e renda pessoal de outubro'));
  assert.ok(!ev.some((e) => /county|trade/i.test(e.titulo)));
});

test('CVM: última versão do calendário por empresa e ano; datas do formulário, mesmo com a palavra partida', () => {
  const csv = [
    'CNPJ_Companhia;Nome_Companhia;Codigo_CVM;Data_Referencia;Categoria;Tipo;Especie;Assunto;Data_Entrega;Tipo_Apresentacao;Protocolo_Entrega;Versao;Link_Download',
    '02.387.241/0001-60;RUMO S.A.;17450;2026-12-31;Calendário de Eventos Corporativos;;;;2026-03-01;AP;P1;3;http://x/1',
    '02.387.241/0001-60;RUMO S.A.;17450;2026-12-31;Calendário de Eventos Corporativos;;;;2026-10-19;AP;P1;4;http://x/2',
    '02.387.241/0001-60;RUMO S.A.;17450;2027-12-31;Calendário de Eventos Corporativos;;;;2026-12-20;AP;P9;1;http://x/9',
    '33.000.167/0001-01;PETROBRAS;9512;2026-12-31;Fato Relevante;;;;2026-10-19;AP;P2;1;http://x/3',
  ].join('\n');
  const docs = F.calendariosDoIpe(csv, new Set(['02387241000160']));
  assert.deepEqual(docs.map((d) => `${d.ano} v${d.versao}`).sort(), ['2026 v4', '2027 v1']);
  // Linhas como o PDFKit devolve o formulário do Empresas.NET (contato do RI fora do teste).
  const l = (y, t, x = 38) => ({ p: 2, x, y, t });
  const linhas = [
    l(177, 'Dem onstrações Financeiras Anuais C om pletas e Dem onstrações Financeiras Padronizadas – DFP relativas ao exercício social findo em'),
    l(183, '31/12/2025 04/03/2026'),
    l(220, 'Form ulário de R eferência, relativo ao exercício social em curso'), l(220, '29/05/2026', 512),
    l(285, 'Inform ações T rim estrais – IT R'),
    l(303, 'R eferentes ao 1º trim estre'), l(321, 'R eferentes ao 2º trim estre'), l(339, 'R eferentes ao 3º trim estre'),
    l(303, '07/05/2026', 512), l(321, '12/08/2026', 512), l(339, '12/11/2026', 512),
    l(372, 'Assem bleia G eral O rdinária'), l(390, 'Envio da Proposta da Adm inistração'), l(390, '27/03/2026', 512),
    l(458, 'Apresentação Pública sobre Divulgação de R esultados'), l(530, 'R eferentes ao 3º trim estre'), l(530, '13/11/2026', 512),
  ];
  const datas = F.lerCalendarioCvm(linhas);
  assert.deepEqual(datas, { itr: { 1: '2026-05-07', 2: '2026-08-12', 3: '2026-11-12' }, dfp: '2026-03-04' });
  const ev = F.eventosDoCalendario(datas, { ano: '2026', nome: 'Rumo', ticker: 'RAIL3' });
  assert.deepEqual(ev.find((e) => e.periodo === '3T26'), { data: '2026-11-12', hora: null, pais: 'BR', tipo: 'balanco', titulo: 'Rumo', ticker: 'RAIL3', periodo: '3T26', fonte: 'CVM' });
  assert.equal(ev.find((e) => e.periodo === '4T25').data, '2026-03-04');
});

test('junção com o PDF: macro não repete, balanço do PDF vence na semana e ganha o ticker', () => {
  const oficiais = [
    { data: '2026-11-12', hora: '09:00', pais: 'BR', tipo: 'macro', titulo: 'IPCA de outubro', fonte: 'IBGE' },
    { data: '2026-11-12', hora: null, pais: 'BR', tipo: 'balanco', titulo: 'Rumo', ticker: 'RAIL3', periodo: '3T26', fonte: 'CVM' },
    { data: '2026-11-11', hora: null, pais: 'BR', tipo: 'balanco', titulo: 'Banco do Brasil', ticker: 'BBAS3', fonte: 'CVM' },
  ];
  const pdf = [
    { data: '2026-11-12', hora: '09:00', pais: 'BR', tipo: 'macro', titulo: 'IPCA de outubro', fonte: 'IBGE', destaque: true },
    { data: '2026-11-11', hora: 'após o fechamento', pais: 'BR', tipo: 'balanco', titulo: 'Rumo' },
    { data: '2026-11-12', hora: 'após o fechamento', pais: 'BR', tipo: 'balanco', titulo: 'Banco Pan' },
    { data: '2026-11-12', hora: '12:00', pais: 'US', tipo: 'macro', titulo: 'Vendas de imóveis usados' },
  ];
  const empresas = [{ ticker: 'RAIL3', prefixo: 'RAIL', nome: 'Rumo', razao: 'RUMO S.A.' }, { ticker: 'BBAS3', prefixo: 'BBAS', nome: 'Banco do Brasil', razao: 'BCO BRASIL S.A.' }];
  const s = F.juntarSemana(oficiais, pdf, empresas);
  assert.equal(s.filter((e) => /IPCA/.test(e.titulo)).length, 1);
  assert.equal(s.find((e) => /IPCA/.test(e.titulo)).destaque, true);
  const rumo = s.filter((e) => e.titulo === 'Rumo');
  assert.equal(rumo.length, 1); assert.equal(rumo[0].data, '2026-11-11'); assert.equal(rumo[0].ticker, 'RAIL3'); assert.equal(rumo[0].hora, 'após o fechamento');
  // "Banco Pan" não é o Banco do Brasil.
  assert.ok(s.some((e) => e.titulo === 'Banco do Brasil') && s.some((e) => e.titulo === 'Banco Pan'));
  assert.ok(s.some((e) => /imóveis/.test(e.titulo)));
});

test('janela de semanas, busca semanal e a semana da tela', () => {
  assert.equal(segundaDe('2026-11-11'), '2026-11-09');
  assert.equal(segundaDe('2026-11-15'), '2026-11-09');
  const j = semanasDaJanela('2026-11-11');
  assert.equal(j.length, 10); assert.equal(j[0], '2026-10-05'); assert.equal(j.at(-1), '2026-12-07');
  assert.equal(precisaBuscar(null, '2026-11-11'), true);
  assert.equal(precisaBuscar('2026-11-10T03:00:00Z', '2026-11-12'), false);
  assert.equal(precisaBuscar('2026-11-03T03:00:00Z', '2026-11-10'), true);
  assert.equal(precisaBuscar('2026-11-11T03:00:00Z', '2026-11-16'), true);    // segunda
  assert.equal(precisaBuscar('2026-11-16T03:00:00Z', '2026-11-16'), false);
  const sem = porSemana([{ data: '2026-11-13', titulo: 'a' }, { data: '2026-11-16', titulo: 'b' }, { data: '2027-01-04', titulo: 'c' }], ['2026-11-09', '2026-11-16']);
  assert.deepEqual(Object.fromEntries(Object.entries(sem).map(([k, v]) => [k, v.map((e) => e.titulo)])), { '2026-11-09': ['a'], '2026-11-16': ['b'] });
  const pacote = { '2026-11-02': [], '2026-11-09': [
    { data: '2026-11-10', hora: '10:30', tipo: 'macro', titulo: 'CPI' }, { data: '2026-11-10', hora: '08:00', tipo: 'banco-central', titulo: 'Ata' },
    { data: '2026-11-09', hora: null, tipo: 'balanco', titulo: 'X' }] };
  const d = agendaDaSemana(pacote, '2026-11-12', '2026-11-11');
  assert.equal(d.semana, '2026-11-09'); assert.equal(d.anterior, '2026-11-02'); assert.equal(d.proxima, null);
  assert.deepEqual(d.eventos.map((e) => e.titulo), ['X', 'Ata', 'CPI']);
});

test('fuso: hora de Nova York e de Chicago viram Brasília com o horário de verão de lá', () => {
  assert.deepEqual(F.emBrasilia(F.instanteDe('2026-07-29', '14:00', 'America/New_York')), { data: '2026-07-29', hora: '15:00' });
  assert.deepEqual(F.emBrasilia(F.instanteDe('2026-12-10', '07:30', 'America/Chicago')), { data: '2026-12-10', hora: '10:30' });
});

test('balanços lá fora pela Nasdaq: só as companhias com BDR na cobertura, com o BDR, a hora de Nova York e o trimestre de lá', () => {
  // Resposta no formato do calendário de resultados da Nasdaq, com companhias e números FICTÍCIOS.
  const json = { data: { asOf: 'Wed, Nov 25, 2026', rows: [
    { time: 'time-pre-market', symbol: 'FICT', name: 'Ficticia Corp.', fiscalQuarterEnding: 'Oct/2026', epsForecast: '$1.10' },
    { time: 'time-after-hours', symbol: 'EXMP', name: 'Exemplo Inc.', fiscalQuarterEnding: 'Sep/2026', epsForecast: '$0.40' },
    { time: 'time-not-supplied', symbol: 'BRK.B', name: 'Holding Ficticia', fiscalQuarterEnding: 'n/a' },
    { time: 'time-pre-market', symbol: 'NADA', name: 'Sem BDR Ltd.', fiscalQuarterEnding: 'Oct/2026' },
    { time: 'time-after-hours', symbol: 'FICT', name: 'Ficticia Corp. (repetida)', fiscalQuarterEnding: 'Oct/2026' },
  ] } };
  const cobertura = new Map([['FICT', { ticker: 'FICT34', nome: 'Fictícia' }], ['EXMP', { ticker: 'EXMP34', nome: 'Exemplo' }], ['BRK-B', { ticker: 'HOLD34', nome: 'Holding' }]]);
  const r = F.lerNasdaqBalancos(json, '2026-11-25', cobertura);
  assert.deepEqual(r.map((e) => [e.ticker, e.us, e.hora, e.periodo || null]), [
    ['FICT34', 'FICT', 'antes da abertura', 'trimestre até out/26'],
    ['EXMP34', 'EXMP', 'após o fechamento', 'trimestre até set/26'],
    ['HOLD34', 'BRK.B', null, null],
  ]);
  assert.ok(r.every((e) => e.pais === 'US' && e.tipo === 'balanco' && e.data === '2026-11-25' && e.fonte === 'Nasdaq'));
  assert.equal(r[0].titulo, 'Fictícia', 'o nome do site, não o da Nasdaq');
  assert.deepEqual(F.lerNasdaqBalancos({ data: { rows: null } }, '2026-11-26', cobertura), [], 'dia sem linhas');
  assert.deepEqual(F.lerNasdaqBalancos(null, '2026-11-26', cobertura), []);
});
