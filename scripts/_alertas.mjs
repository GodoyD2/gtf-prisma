// Motor de alertas da Minha Carteira (funil de assinatura, 24/11/2026). PURO: recebe os papéis de uma
// carteira e o pacote do dia, devolve os alertas. Não envia nada: o projeto não tem provedor de e-mail, e
// escolher um é decisão do dono. Quem roda é scripts/alertas.mjs, em modo de conferência.
//
// Alertas do dia, por papel em carteira:
//   recomendacao   a equipe iniciou, mudou ou retirou a recomendação (Guia anterior contra o atual)
//   alvo           o preço-alvo da equipe mudou (mais de LIMIAR_DO_ALVO), entrou ou saiu
//   alvo-atingido  o preço cruzou o alvo hoje (ontem estava do outro lado)
//   fato-relevante a companhia entregou fato relevante à CVM no dia
//   data-com       hoje (ou o próximo pregão) é o último dia com direito a um provento
//
// Recomendação e alvo são da equipe (Guia); o resto é fato oficial (B3 e CVM). O motor não conhece o plano
// de ninguém: quem envia decide o que cada plano recebe (recomendação e alvo são do Investidor e do Pro).

export const LIMIAR_DO_ALVO = 0.005;
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const REC = { compra: 'compra', neutro: 'neutro', venda: 'venda' };
const TICKER = /^[A-Z0-9]{4,8}$/;

/** Os papéis com posição hoje numa carteira guardada (lançamentos inicial, compra e venda). Sem renda fixa. */
export function papeisDaCarteira(dados) {
  const saldo = new Map();
  for (const l of Array.isArray(dados?.lancamentos) ? dados.lancamentos : []) {
    const t = String(l?.t || '').trim().toUpperCase();
    const q = Number(l?.qtd);
    if (!TICKER.test(t) || !(q > 0)) continue;
    saldo.set(t, (saldo.get(t) || 0) + (l.tipo === 'venda' ? -q : q));
  }
  // A quantidade vendida e a comprada podem estar em escalas diferentes (desdobramento no meio): sobra pequena
  // ainda é posição, e saldo zerado ou negativo não é.
  return [...saldo.entries()].filter(([, q]) => q > 1e-9).map(([t]) => t).sort();
}

/** O que mudou entre dois Guias ({ TICKER: { rec, alvo } }). Só recomendação e alvo. */
export function mudancasDoGuia(antes = {}, agora = {}) {
  const out = [];
  for (const t of new Set([...Object.keys(antes || {}), ...Object.keys(agora || {})])) {
    const a = antes?.[t] || {}; const b = agora?.[t] || {};
    const ra = REC[a.rec] || null; const rb = REC[b.rec] || null;
    if (ra !== rb) out.push({ t, tipo: 'recomendacao', de: ra, para: rb });
    const aa = fin(a.alvo) ? a.alvo : null; const ab = fin(b.alvo) ? b.alvo : null;
    if (aa === null && ab === null) continue;
    if (aa === null || ab === null || Math.abs(ab / aa - 1) > LIMIAR_DO_ALVO) out.push({ t, tipo: 'alvo', de: aa, para: ab });
  }
  return out.sort((x, y) => x.t.localeCompare(y.t) || x.tipo.localeCompare(y.tipo));
}

const brl = (x) => `R$ ${x.toFixed(2).replace('.', ',')}`;
const NOME_REC = { compra: 'Compra', neutro: 'Neutro', venda: 'Venda' };

/**
 * Os alertas de uma carteira no dia.
 *   papeis       os códigos em carteira
 *   guiaAntes    { T: { rec, alvo } } da conferência anterior (null na primeira: sem alerta de mudança)
 *   guiaAgora    o de hoje
 *   empresas     P.empresas do pacote (preço, ret.d1, cvm)
 *   proventos    P.proventos do pacote (data com e pagamento à frente)
 *   dia          o pregão do pacote (AAAA-MM-DD); proximoPregao, o seguinte
 */
export function alertasDoDia({ papeis = [], guiaAntes = null, guiaAgora = {}, empresas = {}, proventos = [], dia, proximoPregao = null } = {}) {
  const meus = new Set(papeis);
  const out = [];
  if (guiaAntes) {
    for (const m of mudancasDoGuia(guiaAntes, guiaAgora)) {
      if (!meus.has(m.t)) continue;
      if (m.tipo === 'recomendacao') {
        const texto = !m.de ? `A equipe iniciou a recomendação de ${m.t}: ${NOME_REC[m.para]}.` : !m.para ? `A equipe retirou a recomendação de ${m.t} (era ${NOME_REC[m.de]}).` : `A equipe mudou a recomendação de ${m.t}: de ${NOME_REC[m.de]} para ${NOME_REC[m.para]}.`;
        out.push({ t: m.t, tipo: 'recomendacao', de: m.de, para: m.para, texto, pago: true });
      } else {
        const texto = m.de === null ? `A equipe publicou preço-alvo para ${m.t}: ${brl(m.para)}.` : m.para === null ? `A equipe retirou o preço-alvo de ${m.t} (era ${brl(m.de)}).` : `A equipe ${m.para > m.de ? 'elevou' : 'reduziu'} o preço-alvo de ${m.t}: de ${brl(m.de)} para ${brl(m.para)}.`;
        out.push({ t: m.t, tipo: 'alvo', de: m.de, para: m.para, texto, pago: true });
      }
    }
  }
  for (const t of meus) {
    const e = empresas?.[t];
    const g = guiaAgora?.[t];
    // Alvo atingido: o preço de hoje do outro lado do alvo em relação ao fechamento anterior.
    if (e && g && fin(g.alvo) && fin(e.preco) && fin(e.ret?.d1) && e.ret.d1 > -1) {
      const ontem = e.preco / (1 + e.ret.d1);
      if (ontem < g.alvo && e.preco >= g.alvo) out.push({ t, tipo: 'alvo-atingido', alvo: g.alvo, preco: e.preco, texto: `${t} fechou a ${brl(e.preco)} e alcançou o preço-alvo da equipe, de ${brl(g.alvo)}.`, pago: true });
    }
    for (const c of e?.cvm || []) {
      if (c.dt === dia && /fato relevante/i.test(c.cat || '')) out.push({ t, tipo: 'fato-relevante', hora: c.h || null, assunto: c.assunto || '', link: c.link || null, texto: `${t} entregou fato relevante à CVM${c.assunto ? `: ${c.assunto}` : ''}.`, pago: false });
    }
  }
  for (const p of proventos || []) {
    if (!meus.has(p.t) || !fin(p.valor)) continue;
    if (p.dataCom !== dia && p.dataCom !== proximoPregao) continue;
    const quando = p.dataCom === dia ? 'Hoje' : 'O próximo pregão';
    out.push({ t: p.t, tipo: 'data-com', dataCom: p.dataCom, valor: p.valor, pagamento: p.pagamento || null, texto: `${quando} é o último dia para ter ${p.t} com direito a ${brl(p.valor)} por ação em ${/jcp|juros/i.test(p.tipo || '') ? 'JCP' : 'dividendo'}${p.pagamento ? `, pago em ${p.pagamento.slice(8, 10)}/${p.pagamento.slice(5, 7)}` : ''}.`, pago: false });
  }
  const ORDEM = ['recomendacao', 'alvo', 'alvo-atingido', 'fato-relevante', 'data-com'];
  return out.sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo) || a.t.localeCompare(b.t));
}

/** O Guia reduzido ao que o alerta compara, para guardar entre uma conferência e a seguinte. */
export const fotoDoGuia = (guia = {}) => Object.fromEntries(Object.entries(guia).filter(([, g]) => g && (g.rec || fin(g.alvo))).map(([t, g]) => [t, { rec: g.rec || null, alvo: fin(g.alvo) ? g.alvo : null }]));
