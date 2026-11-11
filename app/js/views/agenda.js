// Agenda da semana (#/agenda): o cartão "Agenda de hoje" da Início aberto em cinco dias.
//
// Dados de /api/data?acao=agenda&semana=AAAA-MM-DD (api/_agenda.js), montados por
// scripts/agenda.mjs a partir dos calendários oficiais (IBGE, BCB, Fed, BLS, BEA e CVM) com o PDF
// do Research como complemento. O pacote cobre seis semanas até a corrente e quatro à frente; as
// setas andam só entre semanas que existem nele. Mesma régua do cartão: banco central em negrito
// com o filete índigo, balanços juntos por país e horário. Mesmo acesso da Início.

import { esc } from '../ui.js';
import * as auth from '../auth.js';
import { vestirTema, cabecalhoDaTela, ligarTema } from './bento.js';

if (typeof document !== 'undefined' && !document.querySelector('link[data-agenda-css]')) {
  const folha = document.createElement('link');
  folha.rel = 'stylesheet';
  folha.href = '/app/css/agenda.css';
  folha.dataset.agendaCss = '1';
  document.head.appendChild(folha);
}

const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const HORA_CURTA = { 'após o fechamento': 'após fech.', 'antes da abertura': 'antes abert.', 'horário a confirmar': 'a confirmar', 'durante o pregão': 'no pregão' };
const somar = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaMes = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const hora = (e) => (e.titulo?.startsWith('Feriado') ? 'feriado' : HORA_CURTA[e.hora] || e.hora || 'a confirmar');
const pais = (p) => `<span class="bn-pais" data-pais="${esc(p)}">${p === 'US' ? 'EUA' : 'BR'}</span>`;

async function pegarSemana(semana) {
  const r = await fetch(`/api/data?acao=agenda&semana=${encodeURIComponent(semana)}`, { headers: await auth.cabecalho() });
  if (!r.ok) throw new Error(r.status === 401 ? 'Faça login.' : `HTTP ${r.status}`);
  return r.json();
}

/** Eventos de um dia em linhas: macro e banco central um por linha, balanços agrupados por país e horário. */
export function linhasDoDia(eventos) {
  const linhas = [];
  const grupos = new Map();
  for (const e of eventos) {
    if (e.tipo !== 'balanco') { linhas.push(e); continue; }
    const k = `${e.pais}|${e.hora || ''}`;
    if (!grupos.has(k)) { const g = { tipo: 'balanco', pais: e.pais, hora: e.hora, empresas: [] }; grupos.set(k, g); linhas.push(g); }
    grupos.get(k).empresas.push(e);
  }
  return linhas;
}

function linha(e) {
  if (e.tipo === 'balanco') {
    const nomes = e.empresas.map((x) => `<span${x.ticker ? ` title="${esc(x.ticker)}${x.periodo ? ` · ${esc(x.periodo)}` : ''}"` : ''}>${esc(x.titulo)}</span>`).join(', ');
    return `<li class="ag-i ag-bal"><div class="ag-meta"><time>${esc(hora(e))}</time>${pais(e.pais)}<span class="ag-tag">${e.empresas.length === 1 ? 'Balanço' : `${e.empresas.length} balanços`}</span></div><p class="ag-emp">${nomes}</p></li>`;
  }
  const cls = `ag-i${e.tipo === 'banco-central' ? ' bc' : ''}${e.destaque ? ' forte' : ''}`;
  const titulo = esc(e.titulo.replace(/^Feriado:\s*/, ''));
  const nota = [e.fonte, e.estimado ? 'data estimada' : ''].filter(Boolean).join(' · ');
  return `<li class="${cls}"><div class="ag-meta"><time>${esc(hora(e))}</time>${pais(e.pais)}</div><p class="ag-txt">${titulo}${nota ? ` <small>${esc(nota)}</small>` : ''}</p></li>`;
}

function htmlDaSemana(d) {
  const porDia = new Map();
  for (const e of d.eventos) { if (!porDia.has(e.data)) porDia.set(e.data, []); porDia.get(e.data).push(e); }
  const fimDeSemana = [5, 6].some((i) => porDia.has(somar(d.semana, i)));
  const dias = Array.from({ length: fimDeSemana ? 7 : 5 }, (_, i) => somar(d.semana, i)).filter((dia, i) => i < 5 || porDia.has(dia));
  const colunas = dias.map((dia) => {
    const i = Math.round((Date.parse(`${dia}T12:00:00Z`) - Date.parse(`${d.semana}T12:00:00Z`)) / 86400000);
    const doDia = porDia.get(dia) || [];
    const ehHoje = dia === d.hoje;
    return `<section class="ag-dia${ehHoje ? ' hoje' : ''}${dia < d.hoje ? ' passou' : ''}" aria-label="${esc(DIAS[i])}, ${diaMes(dia)}">
      <header class="ag-dia-cab"><b>${DIAS[i]}</b><span>${diaMes(dia)}</span>${ehHoje ? '<i>hoje</i>' : ''}</header>
      ${doDia.length ? `<ul>${linhasDoDia(doDia).map(linha).join('')}</ul>` : '<p class="ag-vazio">Sem evento.</p>'}
    </section>`;
  }).join('');
  return `<div class="ag-grade" style="--ag-dias:${dias.length}">${colunas}</div>`;
}

function rotuloDaSemana(semana) {
  const sexta = somar(semana, 4);
  return `Semana de ${diaMes(semana)} a ${diaMes(sexta)}`;
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Agenda</h1>',
  acoes: () => '',

  async montar(raiz) {
    vestirTema();
    let pedida = 'atual';
    let vivo = true;
    const desenhar = async () => {
      raiz.innerHTML = `<div class="bn bn-calma ag">${cabecalhoDaTela({ sobre: 'Agenda', titulo: 'Semana' })}<div class="ag-espera" aria-busy="true"></div></div>`;
      ligarTema(raiz);
      let d;
      try { d = await pegarSemana(pedida); } catch (e) {
        if (vivo) raiz.querySelector('.ag-espera').outerHTML = `<p class="ag-vazio">Agenda indisponível (${esc(e.message)}).</p>`;
        return;
      }
      if (!vivo) return;
      const atual = d.semana === (d.hoje && segundaDe(d.hoje));
      raiz.innerHTML = `<div class="bn bn-calma ag">
        ${cabecalhoDaTela({ sobre: atual ? 'Agenda · esta semana' : 'Agenda', titulo: rotuloDaSemana(d.semana) })}
        <nav class="ag-nav" aria-label="Trocar de semana">
          <button type="button" class="bn-pilula" data-ag-ir="${esc(d.anterior || '')}"${d.anterior ? '' : ' disabled'} aria-label="Semana anterior">← anterior</button>
          ${atual ? '' : '<button type="button" class="bn-pilula" data-ag-ir="atual">esta semana</button>'}
          <button type="button" class="bn-pilula" data-ag-ir="${esc(d.proxima || '')}"${d.proxima ? '' : ' disabled'} aria-label="Próxima semana">próxima →</button>
          <span class="bn-cresce"></span>
          <span class="bn-rot ag-legenda"><i class="ag-bc-amostra"></i>banco central · horários de Brasília</span>
        </nav>
        ${d.eventos.length ? htmlDaSemana(d) : '<p class="ag-vazio">Nenhum evento gravado para esta semana.</p>'}
        <p class="bn-rot ag-fonte">Fontes: IBGE, Banco Central, Fed, BLS (pelo calendário do FRED), BEA e o Calendário de Eventos Corporativos entregue à CVM, mais a agenda semanal do Research quando há. Balanço pela CVM é a data programada pela companhia; o horário vem do Research.</p>
      </div>`;
      ligarTema(raiz);
      raiz.querySelectorAll('[data-ag-ir]').forEach((b) => b.addEventListener('click', () => {
        if (!b.dataset.agIr) return;
        pedida = b.dataset.agIr;
        desenhar();
      }));
    };
    await desenhar();
    return () => { vivo = false; };
  },
};

function segundaDe(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
