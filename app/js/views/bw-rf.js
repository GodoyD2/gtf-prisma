// Brazil Wealth · Renda fixa (#/bw-rf): o preço justo, o prêmio e o risco do crédito privado.
//
// Os dados chegam prontos de /api/data?acao=bw-rf (scripts/bw-rf.mjs, toda noite): a ANBIMA (debêntures, títulos
// públicos e curva zero, guardados desde 26/10/2026) e, com a pasta do Drive sincronizada, os runs dos distribuidores.
// A tela não recalcula nada: filtra, ordena e escreve. E não dá veredito: mostra o fato (taxa, prêmio, mudança,
// balanço do grupo); quem recomenda é a equipe. Pedido do dono em 23/11/2026.

import * as fmt from '../fmt.js';
import { esc, estadoVazio } from '../ui.js';
import { cabecalho } from '../auth.js';
import { graficoTempo } from '../charts.js';

const fin = Number.isFinite;
const dt = (iso) => (iso ? fmt.data(iso) : '–');
const pp = (v, c = 2) => (fin(v) ? `${fmt.numero(v, c)}` : '–');
const taxa = (v) => (fin(v) ? `${fmt.numero(v, 2)}%` : '–');
const bps = (v) => (fin(v) ? `${v > 0 ? '+' : ''}${fmt.numero(v * 100, 0)} bps` : '–');
const preco = (v) => (fin(v) ? `${v > 0 ? '+' : ''}${fmt.numero(v, 1)}%` : '–');
// Prêmio que sobe é o mercado cobrando mais: o preço cai. A cor diz a direção do preço, não julga o papel.
const classeDoPremio = (v) => (fin(v) && Math.abs(v) >= 0.005 ? (v > 0 ? 'rf-cai' : 'rf-sobe') : '');
const NOME_DO_INDICE = { IPCA: 'IPCA+', DI: 'DI+', '%DI': '% do DI', PRE: 'Prefixado' };
const indiceDe = (p) => `${NOME_DO_INDICE[p.indice] || p.indice || '–'}${fin(p.cupom) ? ` <small>${fmt.numero(p.cupom, 2)}%</small>` : ''}`;

const ABAS = [
  ['prateleira', 'Prateleira'],
  ['termometro', 'Termômetro'],
  ['radar', 'Radar'],
  ['debentures', 'Debêntures'],
  ['emissoras', 'Emissoras'],
];
const ui = { aba: null, janela: 'semana', busca: '', indice: '', ordem: 'premio', limite: 60 };

const secao = (titulo, sub, corpo, nota = '') => `<section class="cartao bw-secao">
  <div class="cartao-cabeca"><div><h3>${esc(titulo)}</h3>${sub ? `<span class="rotulo">${esc(sub)}</span>` : ''}</div></div>
  <div class="cartao-corpo">${corpo}${nota ? `<p class="bw-fonte">${nota}</p>` : ''}</div></section>`;

const cartao = (rotulo, valor, nota) => `<div class="bw-cartao"><span class="bw-rot">${esc(rotulo)}</span><b>${valor}</b>${nota ? `<small>${nota}</small>` : ''}</div>`;

const grupoCurto = (g) => (g?.ticker ? `<span class="rf-grupo" title="${g.relacao === 'grupo' ? 'Balanço do grupo, não da emissora' : 'A própria companhia listada'}">${esc(g.ticker)}${g.relacao === 'grupo' ? ' · grupo' : ''}</span>` : '');

// ------------------------------------------------------------- Prateleira (runs dos distribuidores)

function prateleira(base) {
  const p = base.prateleira;
  if (!p) {
    return secao('Prateleira do dia', 'os runs da Safra, da Ágora e do BTG',
      `<div class="rf-espera">
        <p><b>Ainda sem os runs.</b> A pasta "Runs de Crédito" do Drive precisa estar sincronizada neste Mac: no Drive, clique com o botão direito na pasta e escolha <b>Organizar → Adicionar atalho</b> para o Meu Drive. A partir da rodada seguinte, cada oferta aparece aqui ao lado da taxa da ANBIMA do mesmo papel, do prêmio sobre o Tesouro e do balanço do emissor.</p>
        <p>Enquanto isso, as outras abas já mostram o mercado inteiro pela ANBIMA.</p>
      </div>`);
  }
  return '';
}

// ------------------------------------------------------------- Termômetro

function termometro(m) {
  const t = m.termometro;
  const ult = t.serie[t.serie.length - 1];
  const mud = t.mudancas;
  const nota = (g) => {
    const s = mud[g]?.semana, i = mud[g]?.inicio;
    return [s ? `na semana: <b class="${classeDoPremio(s.mediana)}">${bps(s.mediana)}</b>` : '', i ? `desde ${dt(i.de)}: <b class="${classeDoPremio(i.mediana)}">${bps(i.mediana)}</b>` : ''].filter(Boolean).join(' · ');
  };
  const cartoes = `<div class="bw-destaques">
    ${cartao('Prêmio mediano · IPCA+', `${pp(ult.IPCA.mediana)} pp`, `sobre a NTN-B de referência, ${fmt.numero(ult.IPCA.n, 0)} debêntures<br>${nota('IPCA')}`)}
    ${cartao('Prêmio mediano · DI+', `${pp(ult.DI.mediana)} pp`, `sobre o DI, ${fmt.numero(ult.DI.n, 0)} debêntures<br>${nota('DI')}`)}
    ${cartao('Metade do meio · IPCA+', `${pp(ult.IPCA.p25)} a ${pp(ult.IPCA.p75)}`, 'um quarto das debêntures paga menos que o primeiro número, e um quarto mais que o segundo')}
    ${cartao('Metade do meio · DI+', `${pp(ult.DI.p25)} a ${pp(ult.DI.p75)}`, 'idem, sobre o DI')}
  </div>`;
  const grafico = `<div class="rf-grafico-caixa"><div class="bw-legenda"><span><i style="background:var(--brand-vivo)"></i>IPCA+ sobre a NTN-B</span><span><i style="background:var(--ouro)"></i>DI+ sobre o DI</span></div><div class="rf-grafico" id="rf-termo"></div></div>`;
  return secao('Termômetro do crédito', `prêmio que o mercado cobra das empresas, ANBIMA de ${dt(m.ultimoDia)}`, cartoes + grafico,
    'Mediana do prêmio de todas as debêntures com taxa indicativa no dia. A variação compara as MESMAS debêntures nos dois dias, para que papel que entra ou sai do arquivo não mexa no número. Em vermelho, prêmio que subiu (o mercado cobrando mais, preço caindo); em verde, o contrário. Em dia de movimento forte da NTN-B, a taxa das debêntures costuma andar menos, e o prêmio se mexe ao contrário por um ou dois dias (em 06/11/2026 a NTN-B caiu 10 bps, as debêntures ficaram paradas e o prêmio subiu 10). O arquivo começa em 26/10/2026, e isso é pouco para dizer se o crédito está caro ou barato.');
}

function montarTermometro(raiz, m) {
  const el = raiz.querySelector('#rf-termo');
  if (!el) return () => {};
  const s = m.termometro.serie;
  return graficoTempo(el, {
    datas: s.map((x) => x.data),
    series: [
      { id: 'ipca', nome: 'IPCA+ sobre a NTN-B', cor: 'var(--brand-vivo)', valores: s.map((x) => x.IPCA.mediana), largura: 2 },
      { id: 'di', nome: 'DI+ sobre o DI', cor: 'var(--ouro)', valores: s.map((x) => x.DI.mediana), largura: 2 },
    ],
    altura: 240,
    formatar: (v) => `${fmt.numero(v, 2)} pp`,
    formatarEixo: (v) => fmt.numero(v, 2),
    formatarData: (iso) => fmt.dataCurta(iso),
  });
}

// ------------------------------------------------------------- Radar

function linhaRadar(x) {
  return `<tr>
    <td class="txt"><b>${esc(x.codigo)}</b><br><small>${esc(x.emissor)}</small></td>
    <td class="txt">${NOME_DO_INDICE[x.indice] || x.indice}</td>
    <td>${pp(x.spreadAntes)} → ${pp(x.spread)}</td>
    <td class="${classeDoPremio(x.deltaSpread)}">${bps(x.deltaSpread)}</td>
    <td class="${fin(x.precoPeloPremio) ? (x.precoPeloPremio < 0 ? 'rf-cai' : 'rf-sobe') : ''}">${preco(x.precoPeloPremio)}</td>
    <td>${pp(x.duracaoAnos, 1)}</td>
    <td>${pp(x.desvio)}</td>
  </tr>`;
}

function radar(m) {
  const r = ui.janela === 'dia' ? m.radar.dia : m.radar.semana;
  const cab = '<thead><tr><th class="txt">Papel</th><th class="txt">Índice</th><th>Prêmio (pp)</th><th>Mudança</th><th>Preço, pelo prêmio</th><th>Duration (anos)</th><th>Desvio ANBIMA</th></tr></thead>';
  const tabela = (lista) => (lista.length ? `<div class="tabela-envolve"><table class="tabela rf-tabela">${cab}<tbody>${lista.map(linhaRadar).join('')}</tbody></table></div>` : '<p class="bw-sub">Nada neste lado.</p>');
  const seletor = `<div class="segmento rf-seg">${[['semana', '5 dias úteis'], ['dia', '1 dia útil']].map(([k, n]) => `<button class="${ui.janela === k ? 'ativo' : ''}" data-rf-janela="${k}">${n}</button>`).join('')}</div>`;
  return secao('Radar', r.de ? `de ${dt(r.de)} a ${dt(r.ate)} · ${fmt.numero(r.comparados || 0, 0)} debêntures comparadas` : 'sem dias suficientes',
    `${seletor}<h4 class="rf-sub">Onde o mercado passou a cobrar mais</h4>${tabela(r.piora)}<h4 class="rf-sub">Onde passou a cobrar menos</h4>${tabela(r.melhora)}`,
    'É a mudança do PRÊMIO, não da taxa: num dia em que a NTN-B sobe, toda debênture IPCA+ sobe junto, e isso não diz nada sobre a empresa. O preço é a estimativa pela duration, só da parte do prêmio. Desvio alto quer dizer que as casas que informam a ANBIMA discordaram muito do preço: o número merece menos confiança.');
}

// ------------------------------------------------------------- Debêntures (tabela de mercado)

function filtrarPapeis(m) {
  const q = ui.busca.trim().toUpperCase();
  let xs = m.papeis.filter((p) => (!ui.indice || p.indice === ui.indice) && (!q || p.codigo.includes(q) || p.emissor.toUpperCase().includes(q) || (p.grupo || '').includes(q)));
  const chave = { premio: (p) => (fin(p.premio) ? -p.premio : Infinity), mudanca: (p) => (fin(p.premio5d) ? -p.premio5d : Infinity), vencimento: (p) => p.vencimento || '9999', codigo: (p) => p.codigo }[ui.ordem];
  xs = xs.slice().sort((a, b) => { const x = chave(a), y = chave(b); return x < y ? -1 : x > y ? 1 : 0; });
  return xs;
}

function debentures(m) {
  const xs = filtrarPapeis(m);
  const filtros = `<div class="rf-filtros">
    <input class="entrada rf-busca" id="rf-busca" type="search" placeholder="Código, emissora ou ticker do grupo" value="${esc(ui.busca)}">
    <div class="segmento rf-seg">${[['', 'Todos'], ['IPCA', 'IPCA+'], ['DI', 'DI+'], ['PRE', 'Prefixado'], ['%DI', '% do DI']].map(([k, n]) => `<button class="${ui.indice === k ? 'ativo' : ''}" data-rf-indice="${k}">${n}</button>`).join('')}</div>
    <select class="entrada rf-ordem" id="rf-ordem">${[['premio', 'Maior prêmio'], ['mudanca', 'Maior alta do prêmio em 5 dias'], ['vencimento', 'Vencimento'], ['codigo', 'Código']].map(([k, n]) => `<option value="${k}"${ui.ordem === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
  </div>`;
  const linhas = xs.slice(0, ui.limite).map((p) => `<tr>
    <td class="txt"><b>${esc(p.codigo)}</b> ${grupoCurto(p.grupo ? { ticker: p.grupo } : null)}<br><small>${esc(p.emissor)}</small></td>
    <td class="txt">${indiceDe(p)}</td>
    <td>${dt(p.vencimento)}</td>
    <td>${taxa(p.taxa)}</td>
    <td title="${esc(p.referenciaPor || '')}">${pp(p.premio)}</td>
    <td class="${classeDoPremio(p.premio5d)}">${bps(p.premio5d)}</td>
    <td>${pp(p.duracaoAnos, 1)}</td>
    <td>${fin(p.puPar) ? `${fmt.numero(p.puPar, 1)}%` : '–'}</td>
  </tr>`).join('');
  const mais = xs.length > ui.limite ? `<button class="btn rf-mais" data-rf-mais>Mostrar mais (${fmt.numero(xs.length - ui.limite, 0)})</button>` : '';
  return secao('Debêntures', `${fmt.numero(xs.length, 0)} de ${fmt.numero(m.papeis.length, 0)} · ANBIMA de ${dt(m.ultimoDia)}`,
    `${filtros}<div class="tabela-envolve"><table class="tabela rf-tabela"><thead><tr><th class="txt">Papel</th><th class="txt">Índice e cupom</th><th>Vencimento</th><th>Taxa ANBIMA</th><th>Prêmio (pp)</th><th>Prêmio em 5 dias</th><th>Duration (anos)</th><th>Preço, % do par</th></tr></thead><tbody>${linhas || '<tr><td colspan="8">Nada com esse filtro.</td></tr>'}</tbody></table></div>${mais}`,
    'Taxa ANBIMA é a taxa indicativa, a referência da marcação a mercado. Prêmio: IPCA+ sobre a NTN-B que a própria ANBIMA indica para o papel; DI+ sobre o DI; prefixado sobre a curva pré na duration. "% do par" é o preço contra o valor do papel na curva de emissão. O ticker ao lado do código é o do grupo na bolsa, conferido à mão.');
}

// ------------------------------------------------------------- Emissoras

function emissoras(m) {
  const q = ui.busca.trim().toUpperCase();
  const xs = m.emissoras.filter((e) => !q || e.emissor.toUpperCase().includes(q) || (e.grupo?.ticker || '').includes(q));
  const ind = (e, k) => e.porIndice?.[k];
  const linhas = xs.slice(0, ui.limite).map((e) => {
    const g = e.grupo;
    const balanco = g?.ticker ? `${fin(g.divLiqEbitda) ? `${fmt.numero(g.divLiqEbitda, 1)}x` : '–'}${g.balanco ? ` <small>${fmt.mesAno(g.balanco)}</small>` : ''}` : '–';
    const i = ind(e, 'IPCA'), d = ind(e, 'DI');
    return `<tr>
      <td class="txt"><b>${esc(e.emissor)}</b>${g?.ticker ? `<br>${grupoCurto(g)}` : ''}</td>
      <td>${fmt.numero(e.series, 0)}</td>
      <td>${i ? `${pp(i.premio)} <small>${fmt.numero(i.series, 0)}</small>` : '–'}</td>
      <td class="${classeDoPremio(i?.desdeInicio)}">${i ? bps(i.desdeInicio) : '–'}</td>
      <td>${d ? `${pp(d.premio)} <small>${fmt.numero(d.series, 0)}</small>` : '–'}</td>
      <td class="${classeDoPremio(d?.desdeInicio)}">${d ? bps(d.desdeInicio) : '–'}</td>
      <td title="${g?.financeira ? 'Financeira: dívida/EBITDA não se aplica' : ''}">${g?.financeira ? 'financeira' : balanco}</td>
    </tr>`;
  }).join('');
  const mais = xs.length > ui.limite ? `<button class="btn rf-mais" data-rf-mais>Mostrar mais (${fmt.numero(xs.length - ui.limite, 0)})</button>` : '';
  const inicio = m.datas[0];
  return secao('Emissoras', `${fmt.numero(xs.length, 0)} de ${fmt.numero(m.emissoras.length, 0)} · ANBIMA de ${dt(m.ultimoDia)}`,
    `<div class="rf-filtros"><input class="entrada rf-busca" id="rf-busca" type="search" placeholder="Emissora ou ticker do grupo" value="${esc(ui.busca)}"></div>
    <div class="tabela-envolve"><table class="tabela rf-tabela"><thead><tr><th class="txt">Emissora</th><th>Séries</th><th>Prêmio IPCA+ (pp)</th><th>Desde ${dt(inicio)}</th><th>Prêmio DI+ (pp)</th><th>Desde ${dt(inicio)}</th><th>Dív. líq./EBITDA</th></tr></thead><tbody>${linhas}</tbody></table></div>${mais}`,
    'Fatos por emissora: quantas séries a ANBIMA marca, o prêmio mediano delas e quanto ele mudou nas mesmas séries desde o início do arquivo. Não há nível de risco aqui: os cortes de um guia de emissoras ficam com o Research. O balanço é o do grupo listado quando a emissora é subsidiária (marcado "grupo"), e emissora sem grupo na bolsa fica com traço.');
}

// ------------------------------------------------------------- tela

function corpo(base) {
  const m = base.mercado;
  const conteudo = { prateleira: () => prateleira(base), termometro: () => termometro(m), radar: () => radar(m), debentures: () => debentures(m), emissoras: () => emissoras(m) }[ui.aba]();
  const pr = base.prateleira;
  return `<p class="bw-topo">Mercado: ANBIMA de <b>${dt(m.ultimoDia)}</b>, ${fmt.numero(m.datas.length, 0)} dias guardados desde ${dt(m.datas[0])}. ${pr ? '' : 'Prateleira: aguardando os runs.'} Montado em ${fmt.data(base.geradoEm.slice(0, 10))}.</p>
    <div class="segmento rf-abas">${ABAS.map(([k, n]) => `<button class="${ui.aba === k ? 'ativo' : ''}" data-rf-aba="${k}">${n}</button>`).join('')}</div>
    ${conteudo}`;
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Renda fixa</h1><span class="rotulo">Brazil Wealth · preço justo, prêmio e risco do crédito privado</span>',

  async montar(raiz) {
    raiz.innerHTML = '<div class="cartao esqueleto" style="height:320px"></div>';
    let base;
    try {
      const r = await fetch('/api/data?acao=bw-rf', { headers: await cabecalho() });
      base = await r.json();
      if (!r.ok) throw new Error(base?.erro || `HTTP ${r.status}`);
    } catch (e) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Renda fixa indisponível', texto: esc(e.message) })}</div>`;
      return () => {};
    }
    if (!ui.aba) ui.aba = base.prateleira ? 'prateleira' : 'termometro';
    let limpar = () => {};
    const desenhar = () => {
      limpar();
      raiz.innerHTML = `<div class="bw rf">${corpo(base)}</div>`;
      limpar = ui.aba === 'termometro' ? montarTermometro(raiz, base.mercado) : () => {};
    };
    const aoClicar = (ev) => {
      const b = ev.target.closest('[data-rf-aba],[data-rf-janela],[data-rf-indice],[data-rf-mais]');
      if (!b) return;
      if (b.dataset.rfAba) { ui.aba = b.dataset.rfAba; ui.limite = 60; ui.busca = ''; }
      else if (b.dataset.rfJanela) ui.janela = b.dataset.rfJanela;
      else if (b.dataset.rfIndice !== undefined) { ui.indice = b.dataset.rfIndice; ui.limite = 60; }
      else if (b.hasAttribute('data-rf-mais')) ui.limite += 120;
      desenhar();
    };
    let espera = null;
    const aoDigitar = (ev) => {
      if (ev.target.id !== 'rf-busca') return;
      clearTimeout(espera);
      espera = setTimeout(() => {
        ui.busca = ev.target.value; ui.limite = 60;
        const pos = ev.target.selectionStart;
        desenhar();
        const novo = raiz.querySelector('#rf-busca');
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch { /* campo search sem seleção */ } }
      }, 220);
    };
    const aoMudar = (ev) => { if (ev.target.id === 'rf-ordem') { ui.ordem = ev.target.value; ui.limite = 60; desenhar(); } };
    raiz.addEventListener('click', aoClicar);
    raiz.addEventListener('input', aoDigitar);
    raiz.addEventListener('change', aoMudar);
    desenhar();
    return () => { limpar(); clearTimeout(espera); raiz.removeEventListener('click', aoClicar); raiz.removeEventListener('input', aoDigitar); raiz.removeEventListener('change', aoMudar); };
  },
};
