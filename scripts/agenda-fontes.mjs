// Fontes OFICIAIS da agenda da semana (cartão "Agenda de hoje" e a tela #/agenda). Desde 11/11/2026
// substituem o PDF do Research como fonte principal; o PDF virou complemento opcional (scripts/agenda.mjs).
//
//   IBGE   API do calendário de divulgações (servicodados.ibge.gov.br/api/v3/calendario). Horário em
//          UTC: o IPCA das 9h de Brasília vem como "12:00:00".
//   BCB    calendários .ics oficiais (bcb.gov.br/acessoinformacao/calendariobc_ics): reuniões do
//          Copom (dois dias; a decisão sai no segundo, depois das 18h30), atas, Focus e IBC-Br.
//   Fed    federalreserve.gov/monetarypolicy/fomccalendars.htm (HTML). Ata: a data publicada na página;
//          sem ela, a regra do Fed de três semanas depois da decisão, marcada como estimada.
//   BLS    CPI, PPI e payroll. O bls.gov recusa robô (403 "bot activity", mesmo com User-Agent
//          descritivo) e a regra aqui é não fingir navegador; as datas vêm do calendário de divulgações
//          do FRED (Fed de St. Louis), que replica o do BLS. Horário do FRED é o central (7:30 am = 8h30 ET).
//   BEA    PIB e PCE pelo .ics oficial (bea.gov/news/schedule), em UTC.
//   CVM    balanços: o "Calendário de Eventos Corporativos" que cada companhia entrega à CVM (dataset
//          aberto IPE em dados.cvm.gov.br, um PDF por companhia no formulário padrão do Empresas.NET,
//          com a data programada de cada ITR e da DFP). Só companhias da cobertura do Prisma.
//   Regra  Focus toda segunda às 8h25, só se o .ics do BCB não responder.
//
// Investing.com não entra (403 e termos de uso). Tudo com fetch simples e User-Agent descritivo.
// Os parsers são funções puras (testadas em tests/agenda.test.mjs com trechos salvos das fontes).

export const UA = 'Prisma-GTF agenda/1.0 (calendario economico interno)';

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n) => String(n).padStart(2, '0');
const mesPt = (m) => MESES_PT[(Number(m) + 11) % 12];

// ------------------------------------------------------------------ fusos

/** Instante UTC → { data, hora } em Brasília. */
export function emBrasilia(instante) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(instante).map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

/** Hora de parede num fuso (America/New_York, America/Chicago...) → instante UTC, com horário de verão. */
export function instanteDe(data, hora, fuso) {
  const alvo = Date.parse(`${data}T${hora}:00Z`);
  let t = alvo;
  for (let i = 0; i < 3; i++) {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const visto = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    t += alvo - visto;
  }
  return new Date(t);
}

const somarDias = (dataIso, n) => { const d = new Date(`${dataIso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ------------------------------------------------------------------ iCalendar

/** VEVENTs de um .ics: { inicio: {data, hora} em Brasília, resumo }. Desdobra linhas continuadas. */
export function lerIcs(texto) {
  const linhas = String(texto).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const eventos = [];
  let atual = null;
  for (const l of linhas) {
    if (l === 'BEGIN:VEVENT') { atual = {}; continue; }
    if (l === 'END:VEVENT') { if (atual?.inicio) eventos.push(atual); atual = null; continue; }
    if (!atual) continue;
    const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/.exec(l);
    if (!m) continue;
    const [, nome, params, valor] = m;
    if (nome === 'SUMMARY') atual.resumo = valor.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ').trim();
    if (nome === 'DTSTART') {
      const d = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/.exec(valor);
      if (!d) continue;
      const data = `${d[1]}-${d[2]}-${d[3]}`;
      if (!d[4]) { atual.inicio = { data, hora: null }; continue; }
      const hora = `${d[4]}:${d[5]}`;
      const fuso = /TZID=([^;:]+)/.exec(params)?.[1];
      if (d[7]) atual.inicio = emBrasilia(new Date(`${data}T${hora}:00Z`));
      else if (fuso && fuso !== 'America/Sao_Paulo') atual.inicio = emBrasilia(instanteDe(data, hora, fuso));
      else atual.inicio = { data, hora };
    }
  }
  return eventos;
}

// ------------------------------------------------------------------ IBGE

/** Pesquisas do IBGE que entram na agenda, pelo alias do produto na API. */
const IBGE = [
  { alias: 'indice-nacional-de-precos-ao-consumidor-amplo-15', titulo: (m) => `IPCA-15 de ${m}` },
  { alias: 'indice-nacional-de-precos-ao-consumidor-amplo', titulo: (m) => `IPCA de ${m}`, destaque: true },
  { alias: 'indice-nacional-de-precos-ao-consumidor', titulo: (m) => `INPC de ${m}` },
  { alias: 'contas-nacionais-trimestrais', titulo: (m, i) => `PIB do ${Math.ceil(Number(i.mes_referencia_fim || i.mes_referencia_inicio) / 3)}º trimestre`, destaque: true },
  { alias: 'pesquisa-mensal-de-servicos', titulo: (m) => `Volume de serviços (PMS) de ${m}` },
  { alias: 'pesquisa-mensal-de-comercio', titulo: (m) => `Vendas no varejo (PMC) de ${m}` },
  { alias: 'pesquisa-industrial-mensal-producao-fisica-brasil', titulo: (m) => `Produção industrial (PIM) de ${m}` },
  { alias: 'pesquisa-nacional-por-amostra-de-domicilios-continua-mensal', titulo: (m) => `Desemprego (PNAD Contínua), trimestre até ${m}` },
];

/** Resposta da API do calendário → eventos macro do Brasil (só as pesquisas da lista). */
export function lerIbge(resposta) {
  const eventos = [];
  for (const i of resposta?.items || []) {
    const regra = IBGE.find((r) => r.alias === i.alias_produto);
    if (!regra) continue;
    const d = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/.exec(i.data_divulgacao || '');
    if (!d) continue;
    const { data, hora } = emBrasilia(new Date(`${d[3]}-${d[2]}-${d[1]}T${d[4]}:${d[5]}:00Z`));
    const mes = Number(i.mes_referencia_fim) || Number(i.mes_referencia_inicio);
    const e = { data, hora, pais: 'BR', tipo: 'macro', titulo: regra.titulo(mes ? mesPt(mes) : '', i), fonte: 'IBGE' };
    if (regra.destaque) e.destaque = true;
    eventos.push(e);
  }
  return eventos;
}

// ------------------------------------------------------------------ BCB

/** .ics "Reuniões do Copom": dois dias por reunião; a decisão é no segundo, depois das 18h30. */
export function lerCopomReunioes(ics) {
  const dias = [...new Set(lerIcs(ics).filter((e) => /copom/i.test(e.resumo || '')).map((e) => e.inicio.data))].sort();
  const eventos = [];
  for (let i = 0; i < dias.length; i++) {
    const dia2 = dias[i + 1] && somarDias(dias[i], 1) === dias[i + 1] ? dias[++i] : dias[i];
    eventos.push({ data: dia2, hora: '18:30', pais: 'BR', tipo: 'banco-central', titulo: 'Decisão do Copom', fonte: 'BCB', destaque: true });
  }
  return eventos;
}

/** .ics "Atas e Comunicados do Copom": só a ata (o comunicado é a própria decisão). */
export function lerCopomAtas(ics) {
  return lerIcs(ics).filter((e) => /^ata/i.test(e.resumo || ''))
    .map((e) => ({ data: e.inicio.data, hora: e.inicio.hora || '08:00', pais: 'BR', tipo: 'banco-central', titulo: 'Ata do Copom', fonte: 'BCB' }));
}

export function lerFocus(ics) {
  return lerIcs(ics).filter((e) => /focus/i.test(e.resumo || ''))
    .map((e) => ({ data: e.inicio.data, hora: e.inicio.hora || '08:25', pais: 'BR', tipo: 'macro', titulo: 'Boletim Focus', fonte: 'BCB' }));
}

/** IBC-Br sai dois meses depois do mês de referência (16/11 traz setembro). */
export function lerIbcBr(ics) {
  return lerIcs(ics).filter((e) => /IBC-Br/i.test(e.resumo || '') && !/regional/i.test(e.resumo || ''))
    .map((e) => ({ data: e.inicio.data, hora: e.inicio.hora || '09:00', pais: 'BR', tipo: 'macro', titulo: `IBC-Br de ${mesPt(Number(e.inicio.data.slice(5, 7)) - 2)}`, fonte: 'BCB' }));
}

/** Regra de reserva do Focus, só se o .ics do BCB não responder: toda segunda às 8h25. */
export function focusPelaRegra(de, ate) {
  const eventos = [];
  for (let d = de; d <= ate; d = somarDias(d, 1)) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() === 1) eventos.push({ data: d, hora: '08:25', pais: 'BR', tipo: 'macro', titulo: 'Boletim Focus', fonte: 'BCB', estimado: true });
  }
  return eventos;
}

/**
 * Reserva do Copom quando o .ics do BCB não responde: as datas do calendário oficial de 2026 e 2027
 * (Resolução BCB divulgada em junho de 2025 e junho de 2026; conferidas no .ics "Reuniões do Copom"
 * em 11/11/2026). Dia da decisão (segundo dia da reunião) e dia da ata.
 */
export const COPOM_RESERVA = {
  decisoes: ['2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-08-05', '2026-09-16', '2026-11-04', '2026-12-09',
    '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-16', '2027-08-04', '2027-09-22', '2027-10-27', '2027-12-08'],
  atas: ['2026-02-03', '2026-03-24', '2026-05-05', '2026-06-23', '2026-08-11', '2026-09-22', '2026-11-10', '2026-12-15',
    '2027-02-02', '2027-03-23'],
};

export function copomPelaReserva() {
  return [
    ...COPOM_RESERVA.decisoes.map((data) => ({ data, hora: '18:30', pais: 'BR', tipo: 'banco-central', titulo: 'Decisão do Copom', fonte: 'BCB', destaque: true })),
    ...COPOM_RESERVA.atas.map((data) => ({ data, hora: '08:00', pais: 'BR', tipo: 'banco-central', titulo: 'Ata do Copom', fonte: 'BCB' })),
  ];
}

// ------------------------------------------------------------------ Fed

/** Página de calendários do FOMC → decisões (14h ET) e atas (publicada às 14h ET). */
export function lerFomc(html) {
  const eventos = [];
  const blocos = String(html).split(/<h4><a id="\d+">(\d{4}) FOMC Meetings<\/a><\/h4>/);
  for (let b = 1; b < blocos.length; b += 2) {
    const ano = Number(blocos[b]);
    const re = /fomc-meeting__month[^>]*><strong>([^<]+)<\/strong>[\s\S]*?fomc-meeting__date[^>]*>([^<]+)<\/div>([\s\S]*?)(?=fomc-meeting__month|$)/g;
    for (const m of blocos[b + 1].matchAll(re)) {
      const meses = m[1].toLowerCase().split('/').map((x) => MESES_EN.findIndex((n) => n.startsWith(x.trim().slice(0, 3))) + 1);
      const dias = m[2].replace(/[^\d-]/g, '').split('-').map(Number).filter(Boolean);
      if (!meses[0] || !dias.length) continue;
      if (/notation vote|unscheduled/i.test(m[3]) && !/statement/i.test(m[3])) continue;
      const mes = meses.at(-1);
      const decisao = `${ano}-${pad(mes)}-${pad(dias.at(-1))}`;
      const quando = emBrasilia(instanteDe(decisao, '14:00', 'America/New_York'));
      eventos.push({ data: quando.data, hora: quando.hora, pais: 'US', tipo: 'banco-central', titulo: 'Decisão do FOMC', fonte: 'Fed', destaque: true });
      const solta = /Released ([A-Za-z]+) (\d{1,2}), (\d{4})/.exec(m[3]);
      let ata; let estimado = false;
      if (solta) ata = `${solta[3]}-${pad(MESES_EN.indexOf(solta[1].toLowerCase()) + 1)}-${pad(solta[2])}`;
      else { ata = somarDias(decisao, 21); estimado = true; }
      const qa = emBrasilia(instanteDe(ata, '14:00', 'America/New_York'));
      const e = { data: qa.data, hora: qa.hora, pais: 'US', tipo: 'banco-central', titulo: 'Ata do FOMC', fonte: 'Fed' };
      if (estimado) e.estimado = true;
      eventos.push(e);
    }
  }
  return eventos;
}

/** Reserva do FOMC (página do Fed conferida em 11/11/2026): segundo dia de cada reunião. */
export const FOMC_RESERVA = ['2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09',
  '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-10-27', '2027-12-08'];

export function fomcPelaReserva() {
  return FOMC_RESERVA.flatMap((d) => {
    const q = emBrasilia(instanteDe(d, '14:00', 'America/New_York'));
    const a = emBrasilia(instanteDe(somarDias(d, 21), '14:00', 'America/New_York'));
    return [
      { data: q.data, hora: q.hora, pais: 'US', tipo: 'banco-central', titulo: 'Decisão do FOMC', fonte: 'Fed', destaque: true },
      { data: a.data, hora: a.hora, pais: 'US', tipo: 'banco-central', titulo: 'Ata do FOMC', fonte: 'Fed', estimado: true },
    ];
  });
}

/**
 * Simpósio de Jackson Hole (Fed de Kansas City): fixo, a página do KC Fed não tem calendário legível.
 * 2026: 27 a 29/08, conforme kansascityfed.org/research/jackson-hole-economic-symposium (11/11/2026).
 * 2027 ainda não anunciado; quando sair, entra aqui.
 */
export const JACKSON_HOLE = [{ de: '2026-08-27', ate: '2026-08-29' }];

export function jacksonHole() {
  return JACKSON_HOLE.map(({ de }) => ({ data: de, hora: null, pais: 'US', tipo: 'banco-central', titulo: 'Simpósio de Jackson Hole (Fed de Kansas City)', fonte: 'KC Fed' }));
}

// ------------------------------------------------------------------ BLS (via FRED) e BEA

/** Divulgações do BLS no calendário do FRED, pelo id da divulgação (rid). */
export const FRED_RELEASES = {
  10: { titulo: (m) => `CPI de ${m}`, destaque: true },
  46: { titulo: (m) => `PPI de ${m}` },
  50: { titulo: (m) => `Payroll (relatório de emprego) de ${m}`, destaque: true },
};

/** HTML do calendário do FRED → eventos dos EUA. Horário do FRED é o central (America/Chicago). */
export function lerFredCalendario(html) {
  const s = String(html);
  const ini = s.indexOf('id="release-dates-pager"');
  const corpo = ini >= 0 ? s.slice(ini) : s;
  const eventos = [];
  let dia = null;
  const re = /font-weight: bold;">[A-Z][a-z]+day ([A-Za-z]+) (\d{2}), (\d{4})<\/span>|<td nowrap[^>]*>\s*([^<]*?)\s*<\/td>\s*<td[^>]*>\s*<a href="\/release\?rid=(\d+)">/g;
  for (const m of corpo.matchAll(re)) {
    if (m[1]) { dia = `${m[3]}-${pad(MESES_EN.indexOf(m[1].toLowerCase()) + 1)}-${m[2]}`; continue; }
    const regra = FRED_RELEASES[m[5]];
    if (!regra || !dia) continue;
    const h = /(\d{1,2}):(\d{2})\s*(am|pm)/i.exec(m[4] || '');
    let quando = { data: dia, hora: null };
    if (h) {
      let hh = Number(h[1]) % 12; if (/pm/i.test(h[3])) hh += 12;
      quando = emBrasilia(instanteDe(dia, `${pad(hh)}:${h[2]}`, 'America/Chicago'));
    }
    const ref = mesPt(Number(dia.slice(5, 7)) - 1);
    const e = { data: quando.data, hora: quando.hora, pais: 'US', tipo: 'macro', titulo: regra.titulo(ref), fonte: 'BLS' };
    if (regra.destaque) e.destaque = true;
    eventos.push(e);
  }
  const vistos = new Set();
  return eventos.filter((e) => { const k = `${e.data}|${e.titulo}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
}

const ESTIMATIVA_BEA = { advance: '1ª prévia', second: '2ª prévia', third: '3ª leitura' };

/** .ics do BEA → PIB e PCE (Personal Income and Outlays). */
export function lerBea(ics) {
  const eventos = [];
  for (const e of lerIcs(ics)) {
    const r = e.resumo || '';
    let titulo = null; let destaque = false;
    const gdp = /^(?:GDP|Gross Domestic Product)\b.*?\(?(Advance|Second|Third) Estimate\)?.*?(\d)(?:st|nd|rd|th) Quarter/i.exec(r)
      || /^(?:GDP|Gross Domestic Product)\b.*?(\d)(?:st|nd|rd|th) Quarter.*?\((Advance|Second|Third) Estimate/i.exec(r);
    if (gdp) {
      const [est, tri] = /^\d$/.test(gdp[1]) ? [gdp[2], gdp[1]] : [gdp[1], gdp[2]];
      titulo = `PIB dos EUA do ${tri}º trimestre (${ESTIMATIVA_BEA[est.toLowerCase()]})`;
      destaque = /advance/i.test(est);
    } else {
      const pce = /^Personal Income and Outlays,\s*([A-Za-z]+)/i.exec(r);
      if (pce) titulo = `PCE e renda pessoal de ${mesPt(MESES_EN.indexOf(pce[1].toLowerCase()) + 1)}`;
    }
    if (!titulo) continue;
    const ev = { data: e.inicio.data, hora: e.inicio.hora, pais: 'US', tipo: 'macro', titulo, fonte: 'BEA' };
    if (destaque) ev.destaque = true;
    eventos.push(ev);
  }
  return eventos;
}

// ------------------------------------------------------------------ CVM

/**
 * CSV do IPE (latin1 já decodificado) → a última versão do Calendário de Eventos de cada CNPJ e ANO
 * de referência. O calendário de um ano costuma ser entregue em dezembro do ano anterior (Itaú,
 * Ambev, B3): por isso o chamador lê o zip do ano anterior também.
 */
export function calendariosDoIpe(csv, cnpjs) {
  const linhas = String(csv).split(/\r?\n/);
  const cab = linhas[0].split(';');
  const ix = Object.fromEntries(cab.map((c, i) => [c.trim(), i]));
  const porCnpj = new Map();
  for (const l of linhas.slice(1)) {
    const c = l.split(';');
    if (c[ix.Categoria] !== 'Calendário de Eventos Corporativos') continue;
    const cnpj = (c[ix.CNPJ_Companhia] || '').replace(/\D/g, '');
    if (cnpjs && !cnpjs.has(cnpj)) continue;
    const doc = { cnpj, nome: c[ix.Nome_Companhia], ano: (c[ix.Data_Referencia] || '').slice(0, 4), entrega: c[ix.Data_Entrega], protocolo: c[ix.Protocolo_Entrega], versao: Number(c[ix.Versao]) || 1, link: c[ix.Link_Download] };
    const chave = `${cnpj}|${doc.ano}`;
    const ant = porCnpj.get(chave);
    if (!ant || doc.entrega > ant.entrega || (doc.entrega === ant.entrega && doc.versao > ant.versao)) porCnpj.set(chave, doc);
  }
  return [...porCnpj.values()];
}

const RE_DATA_BR = /(\d{2})\/(\d{2})\/(\d{4})/;
const isoDeBr = (t) => { const m = RE_DATA_BR.exec(t); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

/**
 * Linhas do PDF do Calendário de Eventos (scripts/agenda-pdf.swift: {p, x, y, t}) → datas programadas
 * de divulgação: { itr: {1, 2, 3}, dfp }. O formulário do Empresas.NET põe o rótulo à esquerda e a data
 * na mesma altura à direita; "findo em 31/12/AAAA" é o fim do exercício, não a data.
 */
export function lerCalendarioCvm(linhas) {
  // O PDFKit às vezes parte a palavra ("Inform ações T rim estrais", "R eferentes"): os rótulos são
  // procurados no texto sem espaço nenhum.
  const ord = [...linhas].map((l) => ({ ...l, c: String(l.t).replace(/\s+/g, '') }))
    .sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x);
  const dataNaAltura = (l, folga = 7) => {
    const cands = ord.filter((o) => o.p === l.p && Math.abs(o.y - l.y) <= folga && o !== l && /^\d{2}\/\d{2}\/\d{4}$/.test(o.c));
    if (cands.length) return isoDeBr(cands.sort((a, b) => Math.abs(a.y - l.y) - Math.abs(b.y - l.y))[0].c);
    const resto = l.c.replace(/findoem\d{2}\/\d{2}\/\d{4}/i, '').replace(/^\d{2}\/\d{2}\/\d{4}(?=\d{2}\/)/, '');
    const m = /(\d{2}\/\d{2}\/\d{4})$/.exec(resto);
    return m ? isoDeBr(m[1]) : null;
  };
  const saida = { itr: {}, dfp: null };
  const iItr = ord.findIndex((l) => /Informa[çc][õo]esTrimestrais/i.test(l.c));
  if (iItr >= 0) {
    for (let i = iItr + 1; i < ord.length; i++) {
      const l = ord[i];
      if (/Assembleia|Apresenta[çc][ãa]oP[úu]blica|Reuni[ãa]oP[úu]blica|Demonstra[çc][õo]esFinanceiras/i.test(l.c)) break;
      const m = /Referentes?ao(\d)[ºo°]/i.exec(l.c);
      if (m && !saida.itr[m[1]]) saida.itr[m[1]] = dataNaAltura(l);
    }
  }
  const iDfp = ord.findIndex((l) => /DFP|Demonstra[çc][õo]esFinanceirasAnuais/i.test(l.c));
  if (iDfp >= 0) {
    for (let i = iDfp; i < Math.min(ord.length, iDfp + 4) && !saida.dfp; i++) {
      if (i > iDfp && /Formul[áa]riodeRefer[êe]ncia|Informa[çc][õo]esTrimestrais|Assembleia/i.test(ord[i].c)) break;
      saida.dfp = dataNaAltura(ord[i]);
    }
  }
  return saida;
}

const MINUSCULAS = new Set(['de', 'do', 'da', 'dos', 'das', 'e']);
const SIGLAS = new Set(['B3', 'BTG', 'TIM', 'CPFL', 'CSN', 'JBS', 'BRF', 'SLC', 'MRV', 'CVC', 'IRB', 'JHSF', 'WEG', 'CSU', 'SBF', 'BR', 'PDG', 'EZTEC', 'TOTVS', 'GPA', 'RNI', 'BRB', 'CCR']);

/** "PETROBRAS" → "Petrobras"; siglas conhecidas ficam em maiúsculas (TIM, BTG, B3). */
export function nomeBonito(nome) {
  return String(nome || '').toLowerCase().split(/\s+/).filter(Boolean).map((p, i) => {
    if (SIGLAS.has(p.toUpperCase())) return p.toUpperCase();
    if (i > 0 && MINUSCULAS.has(p)) return p;
    return p[0].toUpperCase() + p.slice(1);
  }).join(' ');
}

/** Nome que a mesa usa, quando a razão social e o pregão da B3 não servem ("BCO BRASIL", "TELEF BRASIL"). */
const NOME_DE = {
  BBAS: 'Banco do Brasil', BBDC: 'Bradesco', ITUB: 'Itaú Unibanco', SANB: 'Santander', BPAC: 'BTG Pactual', ABCB: 'ABC Brasil',
  BRSR: 'Banrisul', BPAN: 'Banco Pan', VIVT: 'Vivo', TIMS: 'TIM', ABEV: 'Ambev', PETR: 'Petrobras', VALE: 'Vale', ELET: 'Axia',
  AXIA: 'Axia', SBSP: 'Sabesp', CMIG: 'Cemig', CPLE: 'Copel', CSMG: 'Copasa', SAPR: 'Sanepar', EGIE: 'Engie', AURE: 'Auren',
  RDOR: "Rede D'Or", HAPV: 'Hapvida', RADL: 'Raia Drogasil', B3SA: 'B3', ITSA: 'Itaúsa', GOAU: 'Metalúrgica Gerdau', GGBR: 'Gerdau',
  USIM: 'Usiminas', CSNA: 'CSN', AUAU: 'Petz Cobasi', VTRU: 'Vitru', ESPA: 'Espaçolaser', SBFG: 'Grupo SBF', MGLU: 'Magazine Luiza',
  LREN: 'Lojas Renner', ASAI: 'Assaí', PCAR: 'GPA', CRFB: 'Carrefour Brasil', MDIA: 'M. Dias Branco', SUZB: 'Suzano',
  KLBN: 'Klabin', EMBJ: 'Embraer', EMBR: 'Embraer', MBRF: 'MBRF', BRFS: 'BRF', JBSS: 'JBS', CXSE: 'Caixa Seguridade', BBSE: 'BB Seguridade',
  PSSA: 'Porto Seguro', IRBR: 'IRB(Re)', LOGG: 'LOG Commercial Properties', TFCO: 'Track & Field', CURY: 'Cury', CYRE: 'Cyrela',
  MOTV: 'Motiva', RAIL: 'Rumo', UGPA: 'Ultrapar', VBBR: 'Vibra', PRIO: 'PRIO', BRAV: 'Brava', RECV: 'PetroReconcavo', CSAN: 'Cosan',
  RAIZ: 'Raízen', NATU: 'Natura', AZZA: 'Azzas 2154', CEAB: 'C&A', GMAT: 'Grupo Mateus', BHIA: 'Casas Bahia', ENEV: 'Eneva',
  EQTL: 'Equatorial', ENGI: 'Energisa', TAEE: 'Taesa', ALUP: 'Alupar', CPFE: 'CPFL', NEOE: 'Neoenergia', COGN: 'Cogna', YDUQ: 'Yduqs',
  OBTC: 'OranjeBTC', FESA: 'Ferbasa', MATD: 'Mater Dei', OPCT: 'OceanPact', POSI: 'Positivo', SOJA: 'Boa Safra', SLCE: 'SLC Agrícola',
  VLID: 'Valid', CVCB: 'CVC', BRAP: 'Bradespar', LIGT: 'Light', UNIP: 'Unipar', SHUL: 'Schulz', PFRM: 'Profarma', PRNR: 'Priner',
  BMOB: 'Bemobi', ALLD: 'Allied', JHSF: 'JHSF', TASA: 'Taurus', VVEO: 'Viveo', VULC: 'Vulcabras', ARML: 'Armac', BLAU: 'Blau',
  DESK: 'Desktop', FRAS: 'Fras-le', KEPL: 'Kepler Weber', PINE: 'Banco Pine', CSUD: 'CSU Digital', TOTS: 'TOTVS', WEGE: 'WEG',
  HYPE: 'Hypera', DIRR: 'Direcional', SMTO: 'São Martinho', ECOR: 'Ecorodovias', HBSA: 'Hidrovias do Brasil', GUAR: 'Riachuelo', CMIN: 'CSN Mineração', LWSA: 'Locaweb', JALL: 'Jalles Machado', SMFT: 'Smart Fit', MULT: 'Multiplan', ALOS: 'Allos', IGTI: 'Iguatemi', ROXO: 'Nubank', INBR: 'Inter',
};

/** Nome de exibição: tabela da casa, senão o pregão da B3 em caixa normal. */
export function nomeDaEmpresa({ prefixo, nome, pregao }) {
  return NOME_DE[prefixo] || nomeBonito(nome || pregao || prefixo);
}

/** Datas do calendário de uma companhia → eventos de balanço (trimestre: 3T26; anual: 4T25). */
export function eventosDoCalendario(datas, { ano, nome, ticker }) {
  const eventos = [];
  const anoCurto = String(ano).slice(2);
  for (const [tri, data] of Object.entries(datas.itr || {})) {
    if (data) eventos.push({ data, hora: null, pais: 'BR', tipo: 'balanco', titulo: nome, ticker, periodo: `${tri}T${anoCurto}`, fonte: 'CVM' });
  }
  if (datas.dfp) eventos.push({ data: datas.dfp, hora: null, pais: 'BR', tipo: 'balanco', titulo: nome, ticker, periodo: `4T${String(Number(ano) - 1).slice(2)}`, fonte: 'CVM' });
  return eventos;
}

// ------------------------------------------------------------------ junção com o PDF do Research

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Chave do indicador para casar o evento oficial com o mesmo evento lido do PDF. */
export function chaveMacro(e) {
  const t = semAcento(e.titulo);
  const regras = [
    ['ipca-15', /ipca-15/], ['ipca', /\bipca\b/], ['inpc', /\binpc\b/], ['ibc-br', /ibc-br/],
    ['pib', /\bpib\b|\bgdp\b/], ['pms', /\bpms\b|servicos/], ['pmc', /\bpmc\b|varejo/], ['pim', /\bpim\b|producao industrial/],
    ['pnad', /pnad|desemprego/], ['focus', /focus/], ['ata-copom', /ata do copom/], ['copom', /copom/],
    ['ata-fomc', /ata do fomc|fomc minutes/], ['fomc', /fomc|decisao do fed/], ['cpi', /\bcpi\b/], ['ppi', /\bppi\b/],
    ['payroll', /payroll|relatorio de emprego/], ['pce', /\bpce\b/], ['jackson', /jackson hole/],
  ];
  const r = regras.find(([, re]) => re.test(t));
  return r ? `${e.pais}|${r[0]}` : null;
}

/** O PDF cita a empresa pelo nome ("Magazine Luiza"); casa com o nome/razão/pregão da cobertura. */
/*
 * Balanços lá fora (pedido do dono, 24/11/2026: "no calendário também era pra ter os balanços lá fora"): o calendário de
 * resultados da Nasdaq (`api.nasdaq.com/api/calendar/earnings?date=AAAA-MM-DD`, um dia por pedido, só datas já marcadas
 * pelas companhias: umas semanas à frente). Ficam as companhias com BDR na cobertura (`cobertura`: Map do código lá fora
 * para { ticker: o BDR, nome }), com o BDR como ticker (logo e página do site) e o código de lá em `us`. `time`:
 * pre-market é antes da abertura de Nova York, after-hours depois do fechamento; sem horário, null.
 */
const HORA_NASDAQ = { 'time-pre-market': 'antes da abertura', 'time-after-hours': 'após o fechamento' };
const MES_NASDAQ = { Jan: 'jan', Feb: 'fev', Mar: 'mar', Apr: 'abr', May: 'mai', Jun: 'jun', Jul: 'jul', Aug: 'ago', Sep: 'set', Oct: 'out', Nov: 'nov', Dec: 'dez' };
export function lerNasdaqBalancos(json, data, cobertura) {
  const linhas = json?.data?.rows;
  if (!Array.isArray(linhas)) return [];
  const saida = [];
  const vistos = new Set();
  for (const x of linhas) {
    const sim = String(x?.symbol || '').trim().toUpperCase();
    const emp = cobertura.get(sim) || cobertura.get(sim.replace(/\./g, '-'));
    if (!emp || vistos.has(emp.ticker)) continue;
    vistos.add(emp.ticker);
    // "Oct/2026": o fim do trimestre fiscal de lá (o da NVIDIA não é o do calendário), dito por extenso.
    const m = /^([A-Z][a-z]{2})\/(\d{4})$/.exec(String(x.fiscalQuarterEnding || '').trim());
    saida.push({
      data, hora: HORA_NASDAQ[x.time] || null, pais: 'US', tipo: 'balanco', titulo: emp.nome, ticker: emp.ticker, us: sim, fonte: 'Nasdaq',
      ...(m && MES_NASDAQ[m[1]] ? { periodo: `trimestre até ${MES_NASDAQ[m[1]]}/${m[2].slice(2)}` } : {}),
    });
  }
  return saida;
}

export function mesmaEmpresa(tituloPdf, empresa) {
  const p = semAcento(tituloPdf).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!p) return false;
  const nomes = [empresa.nome, empresa.razao, empresa.pregao, empresa.ticker, empresa.prefixo].filter(Boolean)
    .map((n) => ` ${semAcento(n).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()} `);
  // Palavra solta ("TIM", "Itaúsa") casa com a primeira palavra do nome; frase tem de aparecer
  // inteira, senão "Banco Pan" casaria com "Banco do Brasil".
  const umaPalavra = !p.includes(' ');
  return nomes.some((n) => n.includes(` ${p} `) || (umaPalavra && p.length >= 2 && n.trim().split(' ')[0] === p));
}

/**
 * Junta oficial e PDF de uma semana sem repetir: macro e banco central pelo indicador e dia (fica o
 * oficial, com o destaque do PDF se ele tiver); balanço pela empresa na semana (fica o do PDF, que
 * traz o horário, com o ticker da CVM). O que só o PDF tem continua.
 */
export function juntarSemana(oficiais, doPdf, empresas = []) {
  const saida = oficiais.map((e) => ({ ...e }));
  for (const p of doPdf || []) {
    if (p.tipo === 'balanco') {
      const emp = empresas.find((x) => mesmaEmpresa(p.titulo, x));
      const i = emp ? saida.findIndex((o) => o.tipo === 'balanco' && o.ticker === emp.ticker) : -1;
      if (i >= 0) { saida[i] = { ...p, ticker: emp.ticker, ...(saida[i].periodo ? { periodo: saida[i].periodo } : {}) }; continue; }
      saida.push({ ...p });
      continue;
    }
    const k = chaveMacro(p);
    const i = k ? saida.findIndex((o) => o.data === p.data && chaveMacro(o) === k) : -1;
    if (i >= 0) { if (p.destaque) saida[i].destaque = true; continue; }
    saida.push({ ...p });
  }
  return saida.sort((a, b) => (a.data + (/^\d/.test(a.hora || '') ? a.hora : '99')).localeCompare(b.data + (/^\d/.test(b.hora || '') ? b.hora : '99')) || a.titulo.localeCompare(b.titulo, 'pt-BR'));
}
