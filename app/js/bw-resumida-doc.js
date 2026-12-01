// Carta Macro dos clientes em PDF: sete folhas no mesmo padrão gráfico da carta técnica (bw-documento.js).
//
// Capa escura, resumo, cenário internacional, Brasil, posicionamento por classe, riscos e fechamento escuro.
// A técnica tem peso por perfil e score; esta diz a direção de cada classe em palavras, numa escala de cinco
// passos, e o que mudou desde a carta anterior. O texto vem pronto (e conferido por api/_bw-resumida.js); a
// escala, as mudanças, os gráficos e o disclaimer saem do dado e da técnica, nunca do texto.

import { esc } from './ui.js';
import {
  logo, rico, dt, ddmm, cap, nomeMes, MESES, edicao, graficoLinhas, par, disclaimerInstitucional, paginaNomeada, PAGINA_ESCURA, semNotaDaCarta,
} from './bw-documento.js';
import { serieDoPainel, recortar } from './bw-series.js';
import { linhasDaGrade, resumoDasMudancas, ESCALA } from './bw-resumida-regras.js';

const mesAno = (c) => `${cap(nomeMes(c.mes))} ${c.mes.slice(0, 4)}`;
const mesAnterior = (c) => { const [a, m] = c.mes.split('-').map(Number); return m === 1 ? `dezembro de ${a - 1}` : `${MESES[m - 2]} de ${a}`; };
const proxima = (c) => { const [a, m] = c.mes.split('-').map(Number); return m === 12 ? `Janeiro de ${a + 1}` : `${cap(MESES[m])} de ${a}`; };

// Sobretítulo de cada folha (caixa de margem do @page). O Safari não tem caixa de margem: lá ele vai no HTML.
const KICKERS = {
  res: () => 'Em resumo',
  ext: () => 'Cenário internacional',
  bra: () => 'Cenário Brasil',
  pos: () => 'Posicionamento por classe',
  ris: () => 'Riscos e boas práticas',
};

const pagina = (c, chave, conteudo) => `<section class="bwd-pag bwr-pag" style="page: bwr-${chave}"><header class="bwd-cab">${logo()}<span>${esc(KICKERS[chave](c))}</span></header>${conteudo}</section>`;
const sobretitulo = (t) => `<p class="bwd-sobre">${esc(t)}</p>`;
const paragrafos = (t) => String(t || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${rico(p)}</p>`).join('');

function capa(c, t) {
  const kpis = (t.capa?.kpis || []).slice(0, 4);
  return `<section class="bwd-escura bwd-capa bwr-capa">
    <div class="bwd-topo">${logo(true)}<span>Comitê de Investimentos · Carta aos clientes</span></div>
    <div class="bwd-capa-meio">
      <p class="bwd-selo"><b>Edição ${edicao(c.mes)}</b><span>${esc(cap(nomeMes(c.mes)))} de ${c.mes.slice(0, 4)}${c.comite ? ` · Comitê de ${ddmm(c.comite)}` : ''}</span></p>
      <h1>Carta Macro<br><span class="ouro">Brazil Wealth</span><br>${esc(mesAno(c))}.</h1>
      <p class="bwr-capa-titulo">${rico(t.capa?.titulo)}</p>
      <p class="bwd-capa-texto">${rico(t.capa?.subtitulo)}</p>
    </div>
    <div class="bwd-kpis n${kpis.length}">${kpis.map((k) => `<div><span>${esc(k.rotulo)}</span><b>${esc(k.valor)}</b><small>${esc(k.nota)}</small></div>`).join('')}</div>
  </section>`;
}

/** Faixa "O que mudou": as classes da grade agrupadas pela mudança de preferência contra a carta anterior. */
function oQueMudou(c) {
  const m = resumoDasMudancas(c.grade);
  const colunas = [
    ['sobe', 'Preferência maior', m.sobe],
    ['desce', 'Preferência menor', m.desce],
    ['nova', 'Entrou na carta', m.nova],
    ['igual', 'Sem mudança', m.igual],
  ].filter(([, , l]) => l.length);
  if (!colunas.length) return '';
  return `<div class="bwr-mudou">
    <p class="bwr-mudou-rot">O que mudou em relação à carta de ${esc(mesAnterior(c))}</p>
    <div class="bwr-mudou-cols n${colunas.length}">${colunas.map(([tipo, rot, l]) => `<div class="${tipo}"><span>${esc(rot)}</span><ul>${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>
  </div>`;
}

function resumo(c, t) {
  const r = t.resumo || {};
  return pagina(c, 'res', `${sobretitulo('Em resumo')}<h2>${rico(r.titulo)}</h2>
    <div class="bwd-tese"><span>A tese do Comitê · ${esc(nomeMes(c.mes))}/${c.mes.slice(0, 4)}</span><p>${rico(r.tese)}</p></div>
    <div class="bwd-fatos bwr-fatos">${(r.destaques || []).map((d, i) => `<div><b class="n">${String(i + 1).padStart(2, '0')}</b><div><p class="t">${esc(d.titulo)}</p>${paragrafos(d.texto)}</div></div>`).join('')}</div>
    ${oQueMudou(c)}`);
}

const blocos = (lista) => `<div class="bwr-blocos">${(lista || []).map((b) => `<div class="bwr-bloco"><p class="t">${esc(b.titulo)}</p><div>${paragrafos(b.texto)}</div></div>`).join('')}</div>`;

/** Série do painel nos últimos seis meses, no traço da carta. Sem série, sem gráfico. */
function grafico(painel, id, { rotulo, tit, cor, fonteTxt }) {
  const s = serieDoPainel(painel, id);
  if (!s) return '';
  return graficoLinhas({
    numero: 1, rotulo: `${rotulo} · ${s.unidade}`, tit: esc(tit), series: [{ nome: s.rotulo, cor, pontos: recortar(s.pontos, '6m') }],
    sufixo: '', casas: s.casas, fonteTxt: fonteTxt || semNotaDaCarta(s.fonte || ''), meia: true, ultimoLivre: true,
  });
}

function exterior(c, t) {
  const e = t.exterior || {};
  const m = c.painel;
  return pagina(c, 'ext', `${sobretitulo('Cenário internacional')}<h2>${rico(e.titulo)}</h2>
    ${e.intro ? `<p class="bwd-lead">${rico(e.intro)}</p>` : ''}
    ${blocos(e.blocos)}
    ${par(
      grafico(m, 'sp500', { rotulo: 'S&P 500', tit: 'Principal índice da bolsa americana, nos últimos seis meses.', cor: '#13285a', fonteTxt: 'FRED · S&P Dow Jones Indices' }),
      grafico(m, 'brent', { rotulo: 'Brent', tit: 'Petróleo, contrato futuro mais próximo, nos últimos seis meses.', cor: '#8B2C2C', fonteTxt: 'Yahoo Finance · Brent futuro (NYMEX)' }),
    )}`);
}

function brasil(c, t) {
  const b = t.brasil || {};
  const m = c.painel;
  return pagina(c, 'bra', `${sobretitulo('Cenário Brasil')}<h2>${rico(b.titulo)}</h2>
    ${b.intro ? `<p class="bwd-lead">${rico(b.intro)}</p>` : ''}
    ${blocos(b.blocos)}
    ${par(
      grafico(m, 'ibov', { rotulo: 'Ibovespa', tit: 'Principal índice da bolsa brasileira, nos últimos seis meses.', cor: '#13285a', fonteTxt: m?.bolsa?.fonte || 'B3' }),
      grafico(m, 'dolar', { rotulo: 'Dólar', tit: 'Cotação oficial do Banco Central (PTAX), nos últimos seis meses.', cor: '#8B2C2C', fonteTxt: m?.cambio?.fonte || 'Banco Central do Brasil (PTAX)' }),
    )}`);
}

/** A escala da leitura, em cinco passos: o trilho de cada classe acende o passo dela. */
const legenda = (c) => `<div class="bwr-escala">${ESCALA.map((f) => `<div><i style="background:${f.cor}"></i><span>${esc(f.nome)}</span></div>`).join('')}<p class="bwr-escala-nota">↑ ↓ mudança em relação à carta de ${esc(mesAnterior(c))}</p></div>`;

function trilho(leitura) {
  return `<div class="bwr-trilho">${ESCALA.map((f) => `<i${leitura?.passo === f.passo ? ` class="ativo" style="background:${f.cor}"` : ''}></i>`).join('')}</div>`;
}

function posicionamento(c, t) {
  const p = t.posicionamento || {};
  const textos = p.classes || {};
  const grupos = linhasDaGrade(c.grade);
  const linha = (l) => `<div class="bwr-linha">
      <div class="bwr-classe"><b>${esc(l.nome)}</b><small>${esc(l.oque)}</small></div>
      <div class="bwr-texto">${paragrafos(textos[l.classe])}</div>
      <div class="bwr-leitura">${trilho(l.leitura)}<b style="color:${l.leitura?.cor || '#6b6b6b'}">${esc(l.leitura?.nome || '')}</b>${l.mudanca ? `<span class="bwr-mud ${l.mudanca.tipo}">${esc(l.mudanca.simbolo)} ${esc(l.mudanca.texto)}</span>` : ''}</div>
    </div>`;
  return pagina(c, 'pos', `${sobretitulo('Posicionamento por classe')}<h2>${rico(p.titulo)}</h2>
    <p class="bwd-lead">${rico(p.intro)}</p>
    ${legenda(c)}
    <div class="bwr-cab"><span>Classe</span><span>Leitura do Comitê</span><span>Preferência</span></div>
    ${grupos.map((g) => `<div class="bwr-grupo"><p class="bwr-grupo-nome">${esc(g.nome)}</p>${g.linhas.map(linha).join('')}</div>`).join('')}
    <p class="bwr-nota">Multimercados e previdência ficam fora da escala: a leitura de cada uma está na própria linha.</p>`);
}

function riscos(c, t) {
  const r = t.riscos || {};
  const pr = t.praticas || {};
  return pagina(c, 'ris', `${sobretitulo('Riscos a acompanhar')}<h2>${rico(r.titulo)}</h2>
    <p class="bwd-lead">${rico(r.intro)}</p>
    <div class="bwd-riscos">${(r.itens || []).map((x, i) => `<div><b class="n">${String(i + 1).padStart(2, '0')}</b><div><p class="t">${esc(x.titulo)}</p>${paragrafos(x.texto)}</div></div>`).join('')}</div>
    <div class="bwd-caixa escura bwr-praticas"><span>${esc(pr.titulo || 'Boas práticas')}</span><ul class="bwd-lista">${(pr.itens || []).map((x) => `<li>${rico(x)}</li>`).join('')}</ul></div>`);
}

function fechamento(c, t) {
  const f = t.fechamento || {};
  const fecha = dt(c.painel?.referencia) || '';
  return `<section class="bwd-escura bwd-fim bwr-fim">
    <div class="bwd-topo">${logo(true)}<span>Calendário · Notas finais · Disclaimer</span></div>
    ${(f.calendario || []).length ? `<p class="bwd-ouro-rot">Calendário da próxima janela</p><div class="bwd-cal">${f.calendario.map((x) => `<div><b>${esc(x.quando)}</b><span>${esc(x.o)}</span></div>`).join('')}</div>` : ''}
    <h2 class="bwd-fim-tese">${rico(f.frase)}</h2>
    <div class="bwd-fim-cols">
      <div><p class="bwd-ouro-rot">Sobre esta carta</p><p>Esta é a versão para clientes da Carta Macro do Comitê de Investimentos da Brazil Wealth${c.comite ? `, reunido em ${dt(c.comite)}` : ''}. Ela resume o cenário e a direção de cada classe de ativo. A alocação de cada carteira depende do perfil de risco e dos objetivos de cada investidor.</p></div>
      <div><p class="bwd-ouro-rot">Converse com o seu consultor</p><p>Para saber como esta leitura se aplica à sua carteira, e quais fundos e títulos usar em cada classe, fale com o seu consultor da Brazil Wealth.</p></div>
    </div>
    <p class="bwd-ouro-rot linha">Disclaimer institucional</p>
    <p class="bwd-disclaimer">${disclaimerInstitucional(fecha)}</p>
    <div class="bwd-fim-pe"><div><p>Brazil Wealth · Comitê de Investimentos</p><small>Consultoria de investimentos independente · CVM</small></div><div class="prox"><b>Próxima edição</b><span>${esc(proxima(c))}</span></div></div>
  </section>`;
}

/** HTML do documento inteiro. `texto` é o JSON conferido; `carta` é a técnica do mesmo mês (grade, painel, comitê). */
export function documentoResumido(carta, texto, { semCaixasDeMargem = false } = {}) {
  const t = texto || {};
  const html = `<div class="bwd bwr${semCaixasDeMargem ? ' sem-caixas' : ''}">
    ${capa(carta, t)}
    ${resumo(carta, t)}
    ${exterior(carta, t)}
    ${brasil(carta, t)}
    ${posicionamento(carta, t)}
    ${riscos(carta, t)}
    ${fechamento(carta, t)}
  </div>`;
  let n = 0;
  return html.replace(/(<p class="bwd-graf-rot">Gráfico )\d+/g, (_, a) => `${a}${++n}`);
}

/** Rodapé das folhas claras. Sem "confidencial": esta é a versão que vai aos clientes. */
export function rodapeResumida(c) {
  const mes = `${nomeMes(c.mes).toUpperCase()} ${c.mes.slice(0, 4)}`;
  return `@bottom-left { content: "CARTA MACRO · ${mes} · BRAZIL WEALTH"; font: 500 6.5pt Archivo, sans-serif; letter-spacing: 0.18em; color: #6b6b6b; }
    @bottom-right { content: "BRAZILWEALTH.COM.BR   " counter(page, decimal-leading-zero); font: 600 6.5pt Archivo, sans-serif; letter-spacing: 0.18em; color: #13285a; }`;
}

/** Uma página nomeada por folha clara, e a escura sem margem (capa e fechamento). */
export function paginasResumida(c) {
  return `${Object.entries(KICKERS).map(([chave, k]) => paginaNomeada(`bwr-${chave}`, k(c))).join('\n')}\n${PAGINA_ESCURA}`;
}
