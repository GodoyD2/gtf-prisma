// SEC para os BDRs: leitores sem rede do scripts/sec-bdr.mjs (tests/sec-bdr.test.mjs). Ideia do provedor sec do OpenBB
// (github.com/OpenBB-finance/OpenBB, Apache License 2.0), sem código copiado.
const n = (x) => { const v = x === null || x === undefined || String(x).trim() === '' ? NaN : Number(x); return Number.isFinite(v) ? v : null; };
const ent = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
const tag = (x, t) => { const m = new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(x); return m ? m[1] : null; };
const val = (x, t) => { const b = tag(x, t); if (b === null) return null; const v = tag(b, 'value'); return ent(v === null ? b : v); };
const sim = (v) => v === '1' || /^true$/i.test(v || '');

/* ------------------------------------------------------------ Formulário 4 */
/** Cargo em palavras: o que o próprio formulário marca. O nome do cargo (officerTitle) fica como a companhia escreve. */
function papel(dono) {
  const r = tag(dono, 'reportingOwnerRelationship') || '';
  const p = []; if (sim(val(r, 'isOfficer'))) p.push(val(r, 'officerTitle') || 'diretoria'); if (sim(val(r, 'isDirector'))) p.push('conselho'); if (sim(val(r, 'isTenPercentOwner'))) p.push('mais de 10% do capital');
  return p.join(', ') || val(r, 'otherText') || 'outro';
}
/**
 * Compras (P) e vendas (S) de ações em mercado num Formulário 4. Exercício de opção, imposto retido, doação e prêmio em
 * ações (M, F, G, A...) não são compra nem venda e ficam de fora, e derivativo também. Endereço não é lido. Vários negócios
 * do mesmo lado no mesmo dia viram uma linha, com o preço médio. null quando não é um Formulário 4 desta companhia.
 */
export function lerForm4(xml, cik) {
  if (!/<ownershipDocument>/.test(xml || '') || !/^4(\/A)?$/.test(val(xml, 'documentType') || '')) return null;
  if (cik && Number(val(tag(xml, 'issuer') || '', 'issuerCik')) !== Number(cik)) return null;
  const donos = xml.match(/<reportingOwner>[\s\S]*?<\/reportingOwner>/g) || [];
  if (!donos.length) return null;
  const plano = sim(val(xml, 'aff10b5One')); const m = new Map();
  for (const t of (tag(xml, 'nonDerivativeTable') || '').match(/<nonDerivativeTransaction>[\s\S]*?<\/nonDerivativeTransaction>/g) || []) {
    const c = val(tag(t, 'transactionCoding') || '', 'transactionCode'); if (c !== 'P' && c !== 'S') continue;
    const q = n(val(t, 'transactionShares')); const p = n(val(t, 'transactionPricePerShare')); const d = (val(t, 'transactionDate') || '').slice(0, 10);
    if (!(q > 0) || !(p > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const k = `${d}${c}`; const x = m.get(k) || { d, l: c, q: 0, v: 0 }; x.q += q; x.v += q * p; m.set(k, x);
  }
  return { nome: val(donos[0], 'rptOwnerName'), papel: papel(donos[0]), plano, linhas: [...m.values()].map((x) => ({ ...x, q: Math.round(x.q), v: Math.round(x.v) })) };
}
const EMPRESA = /\b(LLC|L\.?P\.?|LTD|INC|CORP|TRUST|FUND|PARTNERS|HOLDINGS?|GROUP|CAPITAL|CO|COMPANY|N\.?V\.?|S\.?A\.?|PLC|FOUNDATION)\b\.?/i;
/** "Teter Timothy S." -> "Timothy S. Teter" (a SEC escreve o sobrenome primeiro); razão social fica como está. */
export function nomeNatural(s) {
  const bruto = String(s || '').trim();
  const t = bruto === bruto.toUpperCase() && !EMPRESA.test(bruto) ? bruto.toLowerCase().replace(/(^|[\s.'-])([a-zà-ÿ])/g, (m, p, c) => p + c.toUpperCase()) : bruto;
  if (EMPRESA.test(t)) return t;
  const p = t.split(/\s+/); if (p.length < 2) return t;
  const suf = /^(jr|sr|ii|iii|iv)\.?$/i; const sob = [p.shift()]; while (p.length > 1 && /^(de|da|van|von|der|la|del)$/i.test(sob.at(-1))) sob.push(p.shift());
  const s2 = p.filter((x) => suf.test(x)); return [...p.filter((x) => !suf.test(x)), ...sob, ...s2].join(' ');
}

/* ------------------------------------------------------------ receita por segmento (XBRL) */
const RECEITAS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'Revenue', 'RevenueFromContractsWithCustomers', 'RevenuesNetOfInterestExpense'];
const EIXOS = { segmento: 'StatementBusinessSegmentsAxis', produto: 'ProductOrServiceAxis', regiao: 'StatementGeographicalAxis' };
const IGNORAR = new Set(['ConsolidationItemsAxis']);

/** Contextos do documento: id -> { de, ate, dims: { eixo: membro } }. */
export function contextos(xml) {
  const m = new Map();
  for (const c of xml.match(/<(?:xbrli:)?context\s[\s\S]*?<\/(?:xbrli:)?context>/g) || []) {
    const de = /startDate>([\d-]{10})/.exec(c)?.[1]; const ate = /endDate>([\d-]{10})/.exec(c)?.[1]; const id = /id="([^"]+)"/.exec(c)?.[1];
    if (!de || !ate || !id) continue;
    const dims = {}; let tipado = /typedMember/.test(c);
    for (const d of c.matchAll(/explicitMember[^>]*dimension="(?:[\w-]+:)?(\w+)"[^>]*>\s*([\w-]+:[\w.-]+)\s*</g)) dims[d[1]] = d[2];
    if (!tipado) m.set(id, { de, ate, dims });
  }
  return m;
}
/**
 * O subconjunto de itens cuja soma é o total, com o MAIOR número de itens: as companhias publicam no mesmo eixo os
 * produtos e os grupos deles, e somar tudo contaria duas vezes. A folga é só a do arredondamento
 * (as contas vêm em milhões): com 0,5% a Oracle fechava por coincidência com o grupo Software E as duas partes dele, sem a
 * nuvem. Pelo mesmo motivo sai o conjunto em que um item é a soma de outros dois ou três. Nulo se não fecha, ou acima de 18.
 */
export function quebraQueFecha(itens, total) {
  const xs = itens.filter((x) => x.v !== 0).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  if (xs.length < 2 || xs.length > 18 || !(total > 0)) return null;
  // A lista inteira soma o total a 0,5%: não há grupo no meio, e a diferença é hedge ou eliminação (Alphabet, Intel).
  const inteira = xs.reduce((a, x) => a + x.v, 0); if (Math.abs(inteira - total) <= total * 0.005) return xs;
  let melhor = null; const tol = total >= 1e9 ? 4e6 : total * 0.002;
  // Quem publica em milhares tem listas em que a + b ≈ c por acaso: a folga do grupo é a da unidade do documento.
  const tg = xs.every((x) => x.v % 1e6 === 0) ? 2e6 : Math.min(3e3, total * 1e-6);
  const temGrupo = (c) => c.some((g) => { const o = c.filter((x) => x !== g && x.v > 0); for (let i = 0; i < o.length; i++) for (let k = i + 1; k < o.length; k++) { if (Math.abs(o[i].v + o[k].v - g.v) <= tg) return true; for (let m = k + 1; m < o.length; m++) if (Math.abs(o[i].v + o[k].v + o[m].v - g.v) <= tg) return true; } return false; });
  const ir = (i, soma, usados) => {
    if (Math.abs(soma - total) <= tol && usados.length >= 2 && (!melhor || usados.length > melhor.length) && !temGrupo(usados)) melhor = [...usados];
    if (i >= xs.length || (melhor && usados.length + xs.length - i <= melhor.length)) return;
    usados.push(xs[i]); ir(i + 1, soma + xs[i].v, usados); usados.pop(); ir(i + 1, soma, usados);
  };
  ir(0, 0, []);
  return melhor;
}
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
/** As quebras da receita do exercício: { fim, moeda, total, segmento, produto, regiao }, cada uma só se as partes fecham. */
export function receitaPorSegmento(xml) {
  const ctx = contextos(xml); const fatos = [];
  for (const f of xml.matchAll(/<(?:us-gaap|ifrs-full):(\w+)\s+([^>]*)>\s*(-?[\d.]+)\s*</g)) {
    if (!RECEITAS.includes(f[1])) continue;
    const c = ctx.get(/contextRef="([^"]+)"/.exec(f[2])?.[1]); if (c && dias(c.de, c.ate) > 340 && dias(c.de, c.ate) < 380) fatos.push({ k: f[1], c, v: Number(f[3]), u: /unitRef="([^"]+)"/.exec(f[2])?.[1] || '' });
  }
  const totais = fatos.filter((f) => !Object.keys(f.c.dims).length); if (!totais.length) return null;
  const fim = totais.map((f) => f.c.ate).sort().at(-1);
  // O total é o maior conceito de receita do exercício (a de contratos pode ser menor que a receita inteira).
  const totaisFim = totais.filter((f) => f.c.ate === fim); const total = Math.max(...totaisFim.map((f) => f.v)); const u = totaisFim.find((f) => f.v === total).u;
  const fimAntes = totais.map((f) => f.c.ate).filter((d) => d < fim && dias(d, fim) > 340 && dias(d, fim) < 390).sort().at(-1);
  const out = { fim, moeda: (/([a-z]{3})$/i.exec(u)?.[1] || 'usd').toUpperCase(), total };
  for (const [nome, eixo] of Object.entries(EIXOS)) {
    let melhor = null;
    for (const k of RECEITAS) {
      const doEixo = (ate) => { const m = new Map(); for (const f of fatos) { if (f.k !== k || f.c.ate !== ate || f.u !== u) continue; const d = Object.keys(f.c.dims).filter((x) => !(IGNORAR.has(x) && /OperatingSegmentsMember$/.test(f.c.dims[x]))); if (d.length === 1 && d[0] === eixo && !m.has(f.c.dims[eixo])) m.set(f.c.dims[eixo], f.v); } return m; };
      const agora = doEixo(fim); const alvos = [...new Set([total, ...totaisFim.filter((f) => f.k === k).map((f) => f.v)])];
      for (const alvo of alvos) {
        if (alvo < total * 0.9) continue;
        const q = quebraQueFecha([...agora].map(([m, v]) => ({ m, v })), alvo);
        if (q && (!melhor || q.length > melhor.itens.length)) { const antes = fimAntes ? doEixo(fimAntes) : new Map(); melhor = { alvo, itens: q.map((x) => ({ m: x.m, v: x.v, antes: antes.get(x.m) ?? null })) }; }
      }
    }
    if (melhor) out[nome] = melhor.itens.sort((a, b) => b.v - a.v);
  }
  return out.segmento || out.produto || out.regiao ? out : null;
}
/** Rótulos curtos do linkbase (_lab.xml): "nvda_DataCenterMember" -> "Data Center". */
export function rotulos(lab) {
  const loc = new Map(); for (const l of lab.matchAll(/<(?:link:)?loc\s[^>]*>/g)) { const h = /href="[^"#]*#([^"]+)"/.exec(l[0])?.[1]; const k = /xlink:label="([^"]+)"/.exec(l[0])?.[1]; if (h && k) loc.set(k, h); }
  const arco = new Map(); for (const a of lab.matchAll(/<(?:link:)?labelArc\s[^>]*>/g)) { const f = /xlink:from="([^"]+)"/.exec(a[0])?.[1]; const t = /xlink:to="([^"]+)"/.exec(a[0])?.[1]; if (f && t) arco.set(t, f); }
  const out = new Map();
  for (const l of lab.matchAll(/<(?:link:)?label\s+([^>]*)>([\s\S]*?)<\/(?:link:)?label>/g)) {
    const k = /xlink:label="([^"]+)"/.exec(l[1])?.[1]; const papelDe = /role="([^"]+)"/.exec(l[1])?.[1] || ''; const id = loc.get(arco.get(k)); if (!id || /documentation/i.test(papelDe)) continue;
    const t = ent(l[2]).replace(/\s*\[(Member|Domain)\]\s*$/i, ''); if (!out.has(id) || /terseLabel/.test(papelDe)) out.set(id, t.replace(/\s+Segment$/i, ''));
  }
  return out;
}
const PAISES = { US: 'Estados Unidos', CN: 'China', TW: 'Taiwan', SG: 'Singapura', JP: 'Japão', KR: 'Coreia do Sul', DE: 'Alemanha', GB: 'Reino Unido', IE: 'Irlanda', CA: 'Canadá', MX: 'México', BR: 'Brasil', FR: 'França', IN: 'Índia', NL: 'Holanda', CH: 'Suíça', AR: 'Argentina', HK: 'Hong Kong', IL: 'Israel', AU: 'Austrália', IT: 'Itália', ES: 'Espanha', MY: 'Malásia', CL: 'Chile', CO: 'Colômbia', PE: 'Peru' };
const REGIOES = { EuropeMember: 'Europa', AsiaPacificMember: 'Ásia-Pacífico', NonUsMember: 'Fora dos Estados Unidos', AmericasMember: 'Américas', NorthAmericaMember: 'América do Norte', LatinAmericaMember: 'América Latina', EMEAMember: 'Europa, Oriente Médio e África', AsiaMember: 'Ásia' };
export function rotuloDoMembro(m, lab) {
  const [pre, id] = m.split(':'); if (pre === 'country') return PAISES[id] || id; if (pre === 'srt' && REGIOES[id]) return REGIOES[id];
  return lab?.get(`${pre}_${id}`) || id.replace(/(Segment)?Member$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
}

/* ------------------------------------------------------------ 13F */
/**
 * De cada gestor e período vale um conjunto de relatórios: o último inteiro (original ou RESTATEMENT) e os NEW HOLDINGS
 * entregues depois dele. Devolve Map(accession -> { cik, nome }), só do período pedido.
 */
export function relatoriosQueValem(subs, capas, periodo) {
  const por = new Map();
  for (const s of subs) if (/^13F-HR/.test(s.SUBMISSIONTYPE) && s.PERIODOFREPORT === periodo) (por.get(s.CIK) || por.set(s.CIK, []).get(s.CIK)).push(s);
  const out = new Map();
  for (const [cik, xs] of por) {
    xs.sort((a, b) => a.data.localeCompare(b.data) || a.ACCESSION_NUMBER.localeCompare(b.ACCESSION_NUMBER));
    const tipo = (s) => capas.get(s.ACCESSION_NUMBER)?.AMENDMENTTYPE || ''; let i0 = 0;
    xs.forEach((s, i) => { if (!/NEW HOLDINGS/i.test(tipo(s))) i0 = i; });
    for (const s of xs.slice(i0)) out.set(s.ACCESSION_NUMBER, { cik, nome: capas.get(s.ACCESSION_NUMBER)?.FILINGMANAGER_NAME || '' });
  }
  return out;
}
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(INC|CORP|CORPORATION|CO|COMPANY|LTD|PLC|NV|SA|AG|THE|HLDGS?|HOLDINGS?|GROUP|COM|NEW|DEL|CL|CLASS|A|B|C|ADR|ADS|SPONSORED|LP|LLC|N|V|S)\b/g, ' ').replace(/\s+/g, ' ').trim();
/**
 * O nome do emissor no 13F (cortado, abreviado e às vezes invertido: "DISNEY WALT CO") bate com o da companhia: a primeira
 * palavra de um aparece no outro, inteira ou como começo dela.
 */
export function nomeParecido(a, b) {
  const x = norm(a).split(' ').filter(Boolean); const y = norm(b).split(' ').filter(Boolean); if (!x.length || !y.length) return false;
  const bate = (p, q) => p.length > 1 && (p === q || (p.length > 3 && q.startsWith(p)) || (q.length > 3 && p.startsWith(q)));
  return bate(x[0], y[0]) || (x[0].length > 3 && y.includes(x[0])) || (y[0].length > 3 && x.includes(y[0]));
}
/**
 * O CUSIP de um papel, sem tabela paga: entre os de nome parecido, o que tem o preço implícito (valor sobre quantidade,
 * mediana) igual ao fechamento do fim do trimestre (1%) e, entre esses, mais ações. `cusips`: [{ cusip, nome, preco, acoes }].
 */
export function acharCusip(nome, fechamento, cusips) {
  const c = cusips.filter((x) => nomeParecido(x.nome, nome) && Math.abs(x.preco / fechamento - 1) <= 0.01).sort((a, b) => b.acoes - a.acoes);
  return c[0]?.cusip || null;
}
/** "30-JUN-2026" -> "2026-06-30". */
export function dataSec(s) { const m = /^(\d{2})-([A-Z]{3})-(\d{4})$/.exec(String(s || '').toUpperCase()); const k = m ? ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].indexOf(m[2]) : -1; return k >= 0 ? `${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1]}` : null; }
export const mediana = (v) => { const a = [...v].sort((x, y) => x - y); return a.length ? a[a.length >> 1] : null; };
