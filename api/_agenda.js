// Agenda para a Início (cartão "Agenda de hoje") e a tela #/agenda: eventos macro do Brasil e dos
// EUA, banco central e balanços, montados por scripts/agenda.mjs a partir dos calendários oficiais
// (IBGE, BCB, Fed, BLS, BEA, CVM) com o PDF semanal do Research como complemento.
//
//   GET ?acao=agenda                       o dia (hoje ou o próximo com evento)
//   GET ?acao=agenda&semana=AAAA-MM-DD     a semana daquela segunda-feira (ou de qualquer dia
//                                          dela); `semana=atual` é a de hoje
//
// Local lê dados/agenda/ (o que o script acabou de gravar); na Vercel, onde dados/ não sobe, lê o
// pacote api/_agenda-dados.js, gerado pelo mesmo script. Dia sem evento (fim de semana, feriado,
// semana sem agenda lida) mostra o PRÓXIMO dia que tem, com a data escrita: a tela nunca mostra
// a agenda de ontem como se fosse de hoje.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { AGENDA } from './_agenda-dados.js';

const PASTA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dados', 'agenda');

/** Data de Brasília: depois das 21h em UTC já é amanhã. */
export function hojeEmBrasilia(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

function semanas() {
  try {
    const arquivos = fs.readdirSync(PASTA).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n));
    if (arquivos.length) return Object.fromEntries(arquivos.map((n) => [n.slice(0, 10), JSON.parse(fs.readFileSync(path.join(PASTA, n), 'utf8'))]));
  } catch { /* sem a pasta: Vercel */ }
  return AGENDA;
}

const ORDEM_TIPO = { 'banco-central': 0, macro: 1, balanco: 2 };

/**
 * Os eventos do primeiro dia, a partir de `hoje`, que tem algum. `hoje: true` quando é o próprio
 * dia. Dentro do dia: banco central, macro e balanço, cada grupo por hora.
 */
export function agendaDoDia(porSemana, hoje) {
  const todos = Object.values(porSemana || {}).flat().filter((e) => e && e.data >= hoje);
  if (!todos.length) return { dia: null, hoje: false, itens: [] };
  const dia = todos.reduce((m, e) => (e.data < m ? e.data : m), todos[0].data);
  const itens = todos.filter((e) => e.data === dia)
    .sort((a, b) => (ORDEM_TIPO[a.tipo] ?? 9) - (ORDEM_TIPO[b.tipo] ?? 9) || String(a.hora || '99').localeCompare(String(b.hora || '99')));
  return { dia, hoje: dia === hoje, itens };
}

/** Segunda-feira da semana de uma data ISO. */
export function segundaDe(dataIso) {
  const d = new Date(`${dataIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Uma semana inteira, em ordem de dia e hora, com as vizinhas que existem. */
export function agendaDaSemana(porSemana, pedida, hoje) {
  const segundas = Object.keys(porSemana || {}).sort();
  const semana = segundaDe(pedida && /^\d{4}-\d{2}-\d{2}$/.test(pedida) ? pedida : hoje);
  const hora = (e) => (/^\d/.test(e.hora || '') ? e.hora : '99');
  const eventos = [...(porSemana?.[semana] || [])]
    .sort((a, b) => a.data.localeCompare(b.data) || (ORDEM_TIPO[a.tipo] ?? 9) - (ORDEM_TIPO[b.tipo] ?? 9) || hora(a).localeCompare(hora(b)) || String(a.titulo).localeCompare(String(b.titulo), 'pt-BR'));
  const i = segundas.indexOf(semana);
  const antes = segundas.filter((s) => s < semana).at(-1) || null;
  const depois = segundas.find((s) => s > semana) || null;
  return { semana, hoje, eventos, anterior: antes, proxima: depois, existe: i >= 0, semanas: segundas };
}

export async function executarAgenda({ token = null, agora = new Date(), query = {} } = {}) {
  if (autenticacaoConfigurada()) {
    let usuario;
    try { usuario = await usuarioDoToken(token); } catch (e) { return { status: 502, body: { erro: e.message } }; }
    if (!usuario) return { status: 401, body: { erro: 'Faça login.', precisaLogin: true } };
  }
  const porSemana = semanas();
  const hoje = hojeEmBrasilia(agora);
  if (query.semana) return { status: 200, body: agendaDaSemana(porSemana, query.semana === 'atual' ? hoje : String(query.semana), hoje) };
  const corpo = agendaDoDia(porSemana, hoje);
  corpo.semanas = Object.keys(porSemana).sort();
  return { status: 200, body: corpo };
}
