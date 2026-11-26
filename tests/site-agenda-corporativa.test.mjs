// Agenda corporativa: proventos da mesma empresa no mesmo dia viram uma linha, e a IPE vira assembleia e oferta.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/agenda-corporativa.js';
import { eventosDaIpe } from '../scripts/site-agenda-corporativa.mjs';

test('eventos: dividendo e JCP no mesmo dia juntos, fora da janela sai, ordem por data e tipo', () => {
  const ev = globalThis.PrismaAgendaCorp.montarEventos({
    hoje: '2026-11-24',
    proventos: [{ t: 'PETR4', dataCom: '2026-11-30', pagamento: '2026-12-20', valor: 0.4, tipo: 'DIVIDENDO' }, { t: 'PETR4', dataCom: '2026-11-30', pagamento: '2026-12-20', valor: 0.2, tipo: 'JCP' }, { t: 'VALE3', dataCom: '2026-11-01', pagamento: '2027-03-01', valor: 1, tipo: 'DIVIDENDO' }],
    agenda: [{ tipo: 'balanco', data: '2026-11-30', ticker: 'WEGE3', titulo: 'WEG' }, { tipo: 'macro', data: '2026-11-25', titulo: 'IPCA' }],
    corp: { assembleias: [{ t: 'ITUB4', data: '2026-11-26', tipo: 'AGE', assunto: ['x'] }] },
  });
  assert.deepEqual(ev.map((x) => `${x.data} ${x.tipo} ${x.t}`), ['2026-11-26 ass ITUB4', '2026-11-30 bal WEGE3', '2026-11-30 com PETR4', '2026-12-20 pag PETR4']);
  assert.ok(Math.abs(ev[2].valor - 0.6) < 1e-12);
  assert.deepEqual(ev[2].tipos, ['dividendo', 'JCP']);
});

test('IPE: edital de convocação da companhia do site, na janela, a versão mais nova; oferta recente', () => {
  const cnpjs = new Map([['60872504000123', 'ITUB4']]);
  const base = { CNPJ_Companhia: '60.872.504/0001-23', Categoria: 'Assembleia', Especie: 'Edital de Convocação', Tipo: 'AGE', Assunto: 'Juros||Capital', Link_Download: 'l' };
  const r = eventosDaIpe([
    { ...base, Data_Referencia: '2026-12-10', Data_Entrega: '2026-11-10', Versao: '1' },
    { ...base, Data_Referencia: '2026-12-10', Data_Entrega: '2026-11-12', Versao: '2', Assunto: 'Juros' },
    { ...base, Data_Referencia: '3026-12-10', Data_Entrega: '2026-11-10', Versao: '1' },
    { ...base, CNPJ_Companhia: '11.111.111/0001-11', Data_Referencia: '2026-12-10', Data_Entrega: '2026-11-10', Versao: '1' },
    { CNPJ_Companhia: '60872504000123', Categoria: 'Documentos de Oferta de Distribuição Pública', Tipo: 'Anúncio de Início de Distribuição Pública', Assunto: 'Debêntures', Data_Entrega: '2026-11-20' },
  ], { hoje: '2026-11-24', cnpjs });
  assert.equal(r.assembleias.length, 1);
  assert.deepEqual(r.assembleias[0].assunto, ['Juros']);
  assert.equal(r.ofertas.length, 1);
});
