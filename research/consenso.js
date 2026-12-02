/* Consenso das casas na página da ação brasileira (desde 01/12/2026), o que os bancos lá fora (research/bancos-fora.js)
 * são para as stocks. Pedidos do dono no mesmo dia: "em cada ação, seria legal adicionar o consenso das casas, como tem
 * nas stocks. Sem o relatório das casas" e, depois, "Coloque as casas que temos no Prisma Interno.. Qual casa recomendou
 * qual coisa? Compra, venda, neutro? preço alvo".
 *
 * - Casa a casa: do /api/consenso (api/_casas.mjs, scripts/casas.mjs: a última palavra de cada casa pelo módulo do
 *   acervo do Prisma interno). Só casa, recomendação, alvo e data, nada do relatório. O resumo sai das mesmas linhas, como nos
 *   bancos lá fora, e a tabela fica com os assinantes. Vale no papel que as casas cobrem; na outra classe da empresa, o
 *   resumo de mercado do papel e o caminho para a classe coberta (o alvo de uma classe não vale para a outra).
 * - Sem casa no acervo: o resumo de mercado do mesmo /api/consenso (Yahoo Finance), sem nome de casa.
 *
 * A seção fica fora de "Nossa visão", sem o selo de recomendação da equipe, e diz que não é a recomendação da The Link
 * Research. Cores (dono, 01/12/2026: "coloque verdinho, branco ou vermelho... sem deixar virar um arco íris"): verde
 * para compra, neutro claro e vermelho para venda, na barra e nos selos; o potencial em verde ou vermelho; o resto em
 * cinza. Papel sem 3 casas não tem o resumo.
 *
 * Sem export: script comum, tudo em PrismaConsenso (o app.js chama `baixar` e `bloco`). CSS em plataforma.css (pf-cs-).
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (c) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
  const brl = (v) => `R$ ${nf(2).format(v)}`;
  const variacao = (v) => { const r = Math.round(v * 100); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${nf(0).format(Math.abs(r))}%`; };
  const casasTxt = (n) => `${n} ${n === 1 ? 'casa' : 'casas'}`;

  const baixados = new Map();
  /** O que a página do papel mostra: as casas (no papel coberto) ou o resumo de mercado e o papel coberto (na outra classe). */
  function baixar(t) {
    if (!/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(t || '')) return Promise.resolve(null);
    if (!baixados.has(t)) {
      baixados.set(t, fetch(`/api/consenso?t=${t}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d) => {
          if (!d || d.t !== t) return null;
          if (d.casas?.length) return { t, casas: d.casas, em: d.em };
          const yahoo = d.rec || d.alvo ? d : null;
          return yahoo || d.principal ? { t, yahoo, principal: d.principal || null } : null;
        })
        .catch(() => { baixados.delete(t); return null; }));
    }
    return baixados.get(t);
  }

  /** "11 de 13", "recomendam compra" e a cor: o grupo maior; empate é divisão, sem lado. */
  function manchete(r) {
    const maior = Math.max(r.compra, r.neutro, r.venda);
    if ([r.compra, r.neutro, r.venda].filter((x) => x === maior).length > 1) return ['Divididas', `${r.compra} compra, ${r.neutro} neutro e ${r.venda} venda`, ''];
    const [txt, cor] = maior === r.compra ? ['recomendam compra', 'c'] : maior === r.neutro ? ['estão neutras', 'n'] : ['recomendam venda', 'v'];
    return [`${maior} de ${r.casas}`, txt, cor];
  }
  const corDe = (v) => (!fin(v) ? '' : Math.round(v * 100) > 0 ? 'alta' : Math.round(v * 100) < 0 ? 'baixa' : '');

  function recHTML(r) {
    const [num, txt, cor] = manchete(r);
    const partes = [['c', 'Compra', r.compra], ['n', 'Neutro', r.neutro], ['v', 'Venda', r.venda]];
    return `<div class="pf-cs-bl"><div class="pf-cs-rot"><span>Recomendação</span><span class="chip">${casasTxt(r.casas)}</span></div>
      <div class="pf-cs-num"><b>${num}</b><span class="pf-cs-tom ${cor}">${txt}</span></div>
      <div class="pf-cs-barra" role="img" aria-label="${r.compra} compra, ${r.neutro} neutro, ${r.venda} venda">${partes.filter(([, , n]) => n).map(([k, , n]) => `<i class="${k}" style="flex:${n}"></i>`).join('')}</div>
      <div class="pf-cs-leg">${partes.map(([k, rot, n]) => `<span><i class="${k}"></i>${rot} <b>${n}</b></span>`).join('')}</div></div>`;
  }

  function alvoHTML(a, preco) {
    const temPreco = fin(preco) && preco > 0;
    const pontas = [a.menor, a.maior, ...(temPreco ? [preco] : [])];
    const ini = Math.min(...pontas); const fim = Math.max(...pontas);
    const folga = (fim - ini || fim || 1) * 0.04;
    const pos = (v) => ((v - ini + folga) / (fim - ini + 2 * folga)) * 100;
    const p = temPreco ? pos(preco) : null;
    const lado = p == null ? '' : p < 14 ? ' esq' : p > 86 ? ' dir' : '';
    return `<div class="pf-cs-bl"><div class="pf-cs-rot"><span>Preço-alvo mediano</span><span class="chip">${a.casas} com alvo</span></div>
      <div class="pf-cs-num"><b>${brl(a.mediana)}</b>${temPreco ? `<span><b class="${corDe(a.mediana / preco - 1)}">${variacao(a.mediana / preco - 1)}</b> sobre ${brl(preco)}</span>` : ''}</div>
      <div class="pf-cs-regua" aria-hidden="true">${p == null ? '' : `<span class="pf-cs-hoje${lado}" style="left:${p.toFixed(2)}%">Hoje</span><i class="pt" style="left:${p.toFixed(2)}%"></i>`}<i class="tr"></i><i class="fx" style="left:${pos(a.menor).toFixed(2)}%;width:${(pos(a.maior) - pos(a.menor)).toFixed(2)}%"></i><i class="md ${temPreco ? corDe(a.mediana / preco - 1) : ''}" style="left:${pos(a.mediana).toFixed(2)}%"></i></div>
      <div class="pf-cs-leg pf-cs-pontas"><span>Menor <b>${brl(a.menor)}</b></span><span>Maior <b>${brl(a.maior)}</b></span></div></div>`;
  }

  const NOME_REC = { c: 'Compra', n: 'Neutro', v: 'Venda' };
  const diaSP = (iso) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso)) : '');
  const mediana = (v) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  /** O resumo das linhas da tabela: a mesma conta do consenso do Prisma interno (contagem e mediana dos alvos em real). */
  function resumoDasCasas(linhas) {
    const r = { compra: 0, neutro: 0, venda: 0 };
    for (const [, rec] of linhas) if (rec) r[{ c: 'compra', n: 'neutro', v: 'venda' }[rec]]++;
    r.casas = r.compra + r.neutro + r.venda;
    const alvos = linhas.map((l) => l[2]).filter(fin);
    return { rec: r.casas ? r : null, alvo: alvos.length >= 3 ? { casas: alvos.length, mediana: mediana(alvos), menor: Math.min(...alvos), maior: Math.max(...alvos) } : null };
  }

  function tabelaDasCasas(linhas, preco, dataBr) {
    const pot = (a) => (fin(a) && fin(preco) && preco > 0 ? `<span class="${corDe(a / preco - 1)}">${variacao(a / preco - 1)}</span>` : '');
    const ano = new Date().getFullYear();
    const data = (d) => { const s = dataBr(d); return d.slice(0, 4) === String(ano) ? s.slice(0, 5) : s; };
    return `<div class="tabela-envolve"><table class="tabela pf-cs-tabela"><thead><tr><th>Casa</th><th>Recomendação</th><th class="num">Preço-alvo</th><th class="num">Sobre o preço de hoje</th><th class="num">Data</th></tr></thead><tbody>
      ${linhas.map(([casa, rec, alvo, dt]) => `<tr><td><b>${casa}</b></td><td>${rec ? `<span class="pf-cs-selo ${rec}">${NOME_REC[rec]}</span>` : '<span class="mudo">—</span>'}</td><td class="num">${fin(alvo) ? brl(alvo) : '<span class="mudo">sem alvo</span>'}</td><td class="num">${pot(alvo)}</td><td class="num mudo">${data(dt)}</td></tr>`).join('')}
    </tbody></table></div>`;
  }

  /** A seção inteira (id s-consenso), ou '' sem nada. x: { e (a empresa), esc, dataBr, pro, linkAcao }. */
  function bloco(d, x) {
    const { e, esc, dataBr } = x;
    if (!d) return '';
    const preco = e?.preco;
    const cab = `<div class="secao-cab"><div><p class="sobre">Consenso</p><h2 class="titulo-secao">O que as casas dizem de ${esc(e?.n || d.t)}</h2></div></div>`;
    const aviso = 'Não é a recomendação da The Link Research, que está em Nossa visão.';
    const grade = (s) => `<div class="pf-cs-grade${s.rec && s.alvo ? '' : ' um'}">${s.rec ? recHTML(s.rec) : ''}${s.alvo ? alvoHTML(s.alvo, preco) : ''}</div>`;
    if (d.casas) {
      const s = resumoDasCasas(d.casas);
      const dia = diaSP(d.em);
      const tabela = tabelaDasCasas(d.casas, preco, dataBr);
      const travada = x.pro ? x.pro(tabela, 'Casa a casa', 'A recomendação e o preço-alvo de cada casa ficam com os assinantes.') : tabela;
      return `<section id="s-consenso" class="secao" style="margin-top:36px">${cab}
        <div class="card pf-cs">${s.rec || s.alvo ? grade(s) : ''}<h3 class="pf-cs-h3">Casa a casa</h3>${travada}
          <p class="pf-cs-pe">A última recomendação e o último preço-alvo de cada casa em até 12 meses, com a data; sem alvo é quando a última palavra da casa não trouxe um.${dia ? ` Atualizado em ${dataBr(dia)}.` : ''} ${aviso}</p></div>
      </section>`;
    }
    const y = d.yahoo;
    const ir = d.principal ? `<p class="pf-cs-ir">Casa a casa, as casas cobrem a <a href="${x.linkAcao ? x.linkAcao(d.principal) : `#/acao/${d.principal}`}">${esc(d.principal)}</a>: o alvo de uma classe não vale para a outra.</p>` : '';
    if (!y && !ir) return '';
    const dia = diaSP(y?.em);
    return `<section id="s-consenso" class="secao" style="margin-top:36px">${cab}
      <div class="card pf-cs">${y ? grade(y) : ''}${ir}
        ${y ? `<p class="pf-cs-pe">Fonte: Yahoo Finance${dia ? `, lido em ${dataBr(dia)}` : ''}. ${aviso}</p>` : ''}</div>
    </section>`;
  }

  raiz.PrismaConsenso = { baixar, bloco, manchete, resumoDasCasas };
})(typeof window !== 'undefined' ? window : globalThis);
