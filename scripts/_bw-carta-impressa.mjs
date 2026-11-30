// Leitura da Carta Macro como saiu IMPRESSA (o markdown do PDF que circulou).
//
// Serve para regravar no Prisma uma edição publicada cujo registro não é o que foi aos clientes. Em
// novembro/2026 o registro tinha os scores do rascunho e a régua antiga (2026), e a carta impressa saiu com
// outros scores e a Revisão 1 da SAA (2026-11-04). A carta seguinte parte do registro (scores de partida,
// pesos para a variação, projeções e texto anterior), então ele tem de ser o impresso.
//
// Puro: recebe o texto e devolve o que leu, com os avisos. Quem grava confere tudo contra o motor
// (scripts/bw-regravar-carta.mjs) e não grava se um número não bater.

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dataIso = (d, m, a) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * Número como a carta imprime: "63,61%", "(−4,46)", "R$ 5,45", "167.922", "+22,59". Vírgula decimal, ponto
 * de milhar, sinal de menos tipográfico. "n.d." e traço sozinho são ausência, não zero.
 */
export function numeroImpresso(txt) {
  if (txt == null) return null;
  let s = String(txt).replace(/[()]/g, '').replace(/R\$|US\$|%|p\.p\.|\bpp\b|\bbps\b/gi, '').replace(/[−–—]/g, '-').replace(/[\s\u00a0]+/g, '');
  if (!s || s === '-' || /^n\.?d\.?$/i.test(s)) return null;
  s = s.replace(/\./g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** Tabelas em barra vertical: cabeçalho, linha de traços e as linhas até a primeira que não começa por "|". */
export function tabelas(md) {
  const L = String(md || '').split('\n');
  const celulas = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const out = [];
  for (let i = 0; i < L.length - 1; i++) {
    if (!/^\s*\|/.test(L[i]) || !/^\s*\|\s*:?-{3,}/.test(L[i + 1])) continue;
    const linhas = [];
    let j = i + 2;
    for (; j < L.length && /^\s*\|/.test(L[j]); j++) linhas.push(celulas(L[j]));
    out.push({ linha: i + 1, cabecalho: celulas(L[i]), linhas });
    i = j - 1;
  }
  return out;
}

// Célula de peso: "63,61% (+22,59)" é peso e variação; "0,00%" é peso sem variação impressa.
function pesoEVariacao(cel) {
  const m = String(cel || '').match(/^([^()]*)(?:\(([^)]*)\))?\s*$/);
  if (!m) return { peso: null, variacao: null };
  return { peso: numeroImpresso(m[1]), variacao: m[2] == null ? null : numeroImpresso(m[2]) };
}

// "▲ 90 → 100 (+10)", "▼ 75 → 30 (−45)", "= mantido": de onde a classe veio.
function movimento(cel, score) {
  const t = String(cel || '');
  if (/mantid/i.test(t)) return { anterior: score, ok: true };
  const m = t.match(/(\d+)\s*(?:→|->)\s*(\d+)(?:\s*\(([^)]*)\))?/);
  if (!m) return { anterior: null, ok: false };
  const de = Number(m[1]); const para = Number(m[2]); const dif = m[3] == null ? para - de : numeroImpresso(m[3]);
  return { anterior: de, ok: para === score && dif === para - de };
}

/**
 * Lê a carta impressa. `classes` é a lista da versão SAA da edição (10 ou 11), na ordem dela: tabela que não
 * tiver todas vira aviso. Devolve só o que leu; o que faltar fica nulo e entra em `avisos`.
 */
export function lerCartaImpressa(md, { classes } = {}) {
  const texto = String(md || '');
  const avisos = [];
  const lista = Array.isArray(classes) && classes.length ? classes : null;
  const ehClasse = (c) => (lista ? lista.includes(c) : true);
  const T = tabelas(texto);
  const com = (...nomes) => T.find((t) => nomes.every((n) => t.cabecalho.some((c) => semAcento(c).startsWith(semAcento(n)))));

  const titulo = (texto.match(/^# (.+)$/m) || [])[1]?.trim() || null;
  // "Carta Macro Brazil Wealth Novembro 2026." e "EDIÇÃO 07 · NOVEMBRO DE 2026 · COMITÊ DE 28/10".
  let mes = null; let edicao = null; let numero = null;
  const ed = texto.match(/EDI[ÇC][ÃA]O\s+(\d+)\s*·\s*([A-ZÇÃÉÍÓÚÂÊÔ]+)\s+DE\s+(\d{4})/i);
  const pt = ed ? [ed[2], ed[3]] : (titulo?.match(/(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+(\d{4})/i) || []).slice(1);
  if (pt?.length === 2) {
    const k = MESES.findIndex((n) => semAcento(n) === semAcento(pt[0]));
    if (k >= 0) { mes = `${pt[1]}-${String(k + 1).padStart(2, '0')}`; edicao = `${MESES[k][0].toUpperCase()}${MESES[k].slice(1)} ${pt[1]}`; }
  }
  if (ed) numero = Number(ed[1]);
  if (!mes) avisos.push('mês da edição não encontrado no título nem na linha da edição');

  // Datas do rodapé da capa: "Comitê de 28/10/2026 · Dados de mercado até 30/10/2026".
  const dc = texto.match(/Comit[êe] de (\d{2})\/(\d{2})\/(\d{4})/);
  const comite = dc ? dataIso(dc[1], dc[2], dc[3]) : null;
  if (!comite) avisos.push('data do comitê não encontrada ("Comitê de DD/MM/AAAA")');
  const dd = texto.match(/Dados de mercado at[ée] (\d{2})\/(\d{2})\/(\d{4})/i);
  const dataDados = dd ? dataIso(dd[1], dd[2], dd[3]) : null;
  if (!dataDados) avisos.push('data dos dados de mercado não encontrada ("Dados de mercado até DD/MM/AAAA")');

  // Tese: o parágrafo "**Tese central · <mês>.** <texto>"; o título dela é o primeiro ### depois de "## Sumário".
  const tm = texto.match(/\*\*Tese central[^*]*\*\*\s*([^\n]+)/i);
  const tese = tm ? tm[1].trim() : null;
  if (!tese) avisos.push('tese central não encontrada ("**Tese central ...**")');
  const sumario = texto.search(/^## Sum[áa]rio/m);
  const teseTitulo = sumario >= 0 ? ((texto.slice(sumario).match(/^### (.+)$/m) || [])[1] || '').trim().replace(/\.$/, '') || null : null;

  // Scores: a tabela com Classe, Score e Movimento.
  const scores = [];
  const ts = com('Classe', 'Score', 'Movimento');
  if (!ts) avisos.push('tabela de scores não encontrada (Classe, Score, Movimento)');
  else {
    const ic = ts.cabecalho.findIndex((c) => semAcento(c) === 'classe');
    const is = ts.cabecalho.findIndex((c) => semAcento(c) === 'score');
    const im = ts.cabecalho.findIndex((c) => semAcento(c).startsWith('movimento'));
    for (const l of ts.linhas) {
      const classe = String(l[ic] || '').replace(/\*\*/g, '').trim(); const score = numeroImpresso(l[is]);
      if (!ehClasse(classe)) { avisos.push(`tabela de scores: classe desconhecida "${classe}"`); continue; }
      if (!Number.isInteger(score)) { avisos.push(`tabela de scores: score ilegível em ${classe} ("${l[is]}")`); continue; }
      const mv = movimento(l[im], score);
      if (!mv.ok) avisos.push(`tabela de scores: movimento de ${classe} não fecha com o score ("${l[im]}")`);
      scores.push({ classe, score, anterior: mv.anterior });
    }
  }

  // Pesos por perfil: a tabela Classe × Conservador, Moderado, Arrojado, Agressivo. As linhas que não são
  // classe são o total e os agregados ("Exterior (RF + RV)", "RV Brasil (Cons. + Agr.)").
  const pesos = Object.fromEntries(PERFIS.map((p) => [p, {}]));
  const variacoes = Object.fromEntries(PERFIS.map((p) => [p, {}]));
  const agregados = {};
  let totais = null;
  const tp = com('Classe', ...PERFIS);
  if (!tp) avisos.push('tabela de pesos por perfil não encontrada');
  else {
    const idx = PERFIS.map((p) => tp.cabecalho.indexOf(p));
    for (const l of tp.linhas) {
      // Linha de total e de agregado pode vir em negrito ("**Exterior (RF + RV)**").
      const nome = String(l[0] || '').replace(/\*\*/g, '').trim();
      const cel = idx.map((i) => pesoEVariacao(String(l[i] || '').replace(/\*\*/g, '')));
      if (semAcento(nome) === 'total') { totais = Object.fromEntries(PERFIS.map((p, k) => [p, cel[k].peso])); continue; }
      if (lista && !lista.includes(nome)) { agregados[nome] = Object.fromEntries(PERFIS.map((p, k) => [p, cel[k]])); continue; }
      PERFIS.forEach((p, k) => {
        if (cel[k].peso == null) avisos.push(`peso ilegível: ${nome} no ${p} ("${l[idx[k]]}")`);
        pesos[p][nome] = cel[k].peso; variacoes[p][nome] = cel[k].variacao;
      });
    }
  }

  // Composição por perfil (RF, RV, Alt., Exterior): conferida contra a soma das classes por quem grava.
  let composicao = null;
  const tc = com('Perfil', 'RF', 'RV');
  if (tc) {
    composicao = {};
    for (const l of tc.linhas) {
      if (!PERFIS.includes(l[0])) continue;
      composicao[l[0]] = Object.fromEntries(tc.cabecalho.slice(1).map((c, k) => [c, pesoEVariacao(String(l[k + 1]).replace(/\s*pp\)/, ')'))]));
    }
  }

  // Projeções BW: a tabela "Projeção | BW 2026 | Focus 2026 | BW 2027 | Focus 2027". Só as colunas BW.
  const projecoes = [];
  const tj = T.find((t) => semAcento(t.cabecalho[0]).startsWith('projecao') && t.cabecalho.some((c) => /^BW \d{4}$/.test(c)));
  if (!tj) avisos.push('tabela de projeções BW não encontrada');
  else {
    const anos = tj.cabecalho.map((c, i) => [i, (c.match(/^BW (\d{4})$/) || [])[1]]).filter(([, a]) => a);
    for (const l of tj.linhas) {
      for (const [i, ano] of anos) {
        const valor = numeroImpresso(l[i]);
        if (valor == null) { avisos.push(`projeção sem número: ${l[0]} ${ano} ("${l[i]}")`); continue; }
        projecoes.push({ indicador: l[0], ano, valor, citacao: '' });
      }
    }
  }

  // Visão por classe: leitura do mês e diretriz de implementação, texto da carta sem edição.
  const diretrizes = {}; const leituras = {};
  const tv = com('Classe', 'Score', 'Leitura') || com('Classe', 'Diretriz');
  if (!tv) avisos.push('tabela da visão por classe não encontrada (Classe, Leitura, Diretriz)');
  else {
    const id = tv.cabecalho.findIndex((c) => semAcento(c).startsWith('diretriz'));
    const il = tv.cabecalho.findIndex((c) => semAcento(c).startsWith('leitura'));
    for (const l of tv.linhas) {
      if (!ehClasse(l[0])) { avisos.push(`visão por classe: classe desconhecida "${l[0]}"`); continue; }
      if (id >= 0 && l[id]) diretrizes[l[0]] = l[id];
      if (il >= 0 && l[il]) leituras[l[0]] = l[il];
    }
  }

  if (lista) {
    const faltam = (obj, rotulo) => { const f = lista.filter((c) => !(c in obj)); if (f.length) avisos.push(`${rotulo} sem ${f.join(', ')}`); };
    faltam(Object.fromEntries(scores.map((s) => [s.classe, 1])), 'tabela de scores');
    faltam(pesos.Conservador, 'tabela de pesos');
    faltam(diretrizes, 'diretrizes');
  }
  return { titulo, edicao, numero, mes, comite, dataDados, tese, teseTitulo, scores, pesos, variacoes, agregados, totais, composicao, projecoes, diretrizes, leituras, avisos };
}

const PERTO = 0.0051;
const perto = (a, b, tol = PERTO) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
const br2 = (x) => (Number.isFinite(x) ? x.toFixed(2).replace('.', ',') : 'nada');
const r2 = (x) => Math.round(x * 100) / 100;
// Colunas da composição por perfil. RF leva RF Exterior e RV leva RV Exterior e FII; Exterior é RF Exterior mais
// RV Exterior (a mesma linha do agregado). Multimercados e Previdência não entram em RF, RV nem Alt.
function classesDaColuna(col, lista) {
  const k = semAcento(col).replace(/[^a-z]/g, '');
  if (k === 'rf') return lista.filter((c) => c.startsWith('RF '));
  if (k === 'rv') return lista.filter((c) => c.startsWith('RV ') || c === 'Fundos Imobiliários');
  if (k === 'alt' || k === 'alternativos') return lista.filter((c) => c === 'Alternativos');
  if (k === 'exterior') return lista.filter((c) => c === 'RF Exterior' || c === 'RV Exterior');
  return null;
}

/**
 * Confere a carta impressa contra o motor. `aloc` é o `alocacaoDosScores` dos scores impressos, na versão SAA da
 * edição e com os pesos impressos da edição anterior como base da variação. Confere, ao centésimo como a carta
 * imprime: os pesos de cada classe em cada perfil, as variações, os agregados (peso e variação), os totais, a
 * composição por perfil, o score de partida de cada classe (`scoresAnteriores`, os da edição anterior) e as
 * projeções (`indicadores`, o vocabulário da carta). Devolve as divergências: vazia é tudo batendo.
 */
export function conferirImpressa(impressa, aloc, { scoresAnteriores = null, indicadores = null } = {}) {
  const erros = (impressa?.avisos || []).map((a) => `leitura: ${a}`);
  if (!aloc?.pesos) return [...erros, 'o motor não calculou os pesos: falta score ou há score que não é inteiro'];
  const lista = aloc.classes;
  const semVariacao = (vm) => vm == null || Math.abs(vm) < 0.005;
  for (const p of PERFIS) {
    let soma = 0;
    for (const c of lista) {
      const motor = aloc.pesos[p]?.[c]; const imp = impressa.pesos?.[p]?.[c];
      soma += Number.isFinite(motor) ? motor : 0;
      if (!perto(motor, imp)) erros.push(`peso ${p} · ${c}: impresso ${br2(imp)}, motor ${br2(motor)}`);
      const vm = aloc.variacoes?.[p]?.[c]; const vi = impressa.variacoes?.[p]?.[c];
      if (vi == null ? !semVariacao(vm) : !perto(vm, vi)) erros.push(`variação ${p} · ${c}: impressa ${vi == null ? 'nenhuma' : br2(vi)}, motor ${br2(vm)}`);
    }
    if (!perto(soma, 100, 0.011)) erros.push(`os pesos do motor no ${p} somam ${br2(soma)}`);
    if (!perto(impressa.totais?.[p], 100, 0.011)) erros.push(`total impresso no ${p}: ${br2(impressa.totais?.[p])}`);
  }
  for (const [nome, porPerfil] of Object.entries(impressa.agregados || {})) {
    if (!PERFIS.every((p) => Number.isFinite(aloc.agregados?.[p]?.[nome]))) { erros.push(`agregado impresso que o motor não tem: "${nome}"`); continue; }
    for (const p of PERFIS) {
      const m = aloc.agregados[p][nome]; const { peso, variacao } = porPerfil?.[p] || {};
      if (!perto(m, peso)) erros.push(`agregado ${nome} no ${p}: impresso ${br2(peso)}, motor ${br2(m)}`);
      const antes = aloc.agregadosAntes?.[p]?.[nome];
      const vm = Number.isFinite(antes) ? r2(m - antes) : null;
      if (variacao == null ? !semVariacao(vm) : !perto(vm, variacao)) erros.push(`variação do agregado ${nome} no ${p}: impressa ${variacao == null ? 'nenhuma' : br2(variacao)}, motor ${br2(vm)}`);
    }
  }
  for (const [p, linha] of Object.entries(impressa.composicao || {})) {
    for (const [col, { peso, variacao }] of Object.entries(linha || {})) {
      const cls = classesDaColuna(col, lista);
      if (!cls) { erros.push(`composição: coluna desconhecida "${col}"`); continue; }
      const m = r2(cls.reduce((a, c) => a + (aloc.pesos[p]?.[c] || 0), 0));
      if (!perto(m, peso, 0.011)) erros.push(`composição ${p} · ${col}: impressa ${br2(peso)}, motor ${br2(m)}`);
      if (variacao != null) {
        const a = aloc.anteriores ? r2(cls.reduce((s, c) => s + (aloc.anteriores[p]?.[c] || 0), 0)) : null;
        if (!perto(a == null ? null : r2(m - a), variacao, 0.011)) erros.push(`variação da composição ${p} · ${col}: impressa ${br2(variacao)}, motor ${a == null ? 'nada' : br2(r2(m - a))}`);
      }
    }
  }
  if (scoresAnteriores) {
    for (const s of impressa.scores || []) {
      const antes = scoresAnteriores[s.classe];
      if (antes == null) continue; // classe que a edição anterior não tinha
      if (s.anterior !== antes) erros.push(`score de partida de ${s.classe}: impresso ${s.anterior}, edição anterior ${antes}`);
    }
  }
  const vistas = new Set();
  for (const pj of impressa.projecoes || []) {
    if (indicadores && !indicadores.includes(pj.indicador)) erros.push(`projeção fora do vocabulário da carta: "${pj.indicador}"`);
    if (!/^\d{4}$/.test(String(pj.ano)) || !Number.isFinite(pj.valor)) erros.push(`projeção ilegível: ${pj.indicador} ${pj.ano}`);
    const k = `${pj.indicador}|${pj.ano}`;
    if (vistas.has(k)) erros.push(`projeção repetida: ${pj.indicador} ${pj.ano}`);
    vistas.add(k);
  }
  return erros;
}
