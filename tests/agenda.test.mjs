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
