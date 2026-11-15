// Histórico longo de preço (desde 1995) das ações da base, com a conferência junto.
//
//   node scripts/historico-precos.mjs              1995 até o ano corrente (baixa o ano que faltar)
//   node scripts/historico-precos.mjs --desde=2000
//
// Grava cache/historico-precos.json (por papel: preço por ação bruto e ajustado por evento, no
// calendário de pregões da B3), cache/historico-precos-relatorio.json (o que a conferência achou)
// e os arquivos públicos das telas, historico/precos/<TICKER>.json mais datas.json, IBOV.json e
// CDI.json, que o site e o Prisma carregam quando alguém escolhe 5 anos, 10 anos ou o máximo (o
// deploy leva a pasta pela lista GERADOS_PASTAS do cotacoes-diarias.sh). Não mexe na base do
// simulador; o relatório lista onde ela e esta série discordam (divergenciasComABase).
//
// Fonte: COTAHIST anual da B3 (desde 1986; em real desde julho de 1994, por isso 1995). Quatro
// coisas que a série de 2020 em diante não mostrava e que viram erro no passado:
//
//   1. Fator de cotação (FATCOT, posições 211-217). Em 1995, 50 mil das 57 mil cotações à vista
//      eram por LOTE DE MIL ações, e a PETR4 aparece dos dois jeitos no mesmo ano de 2000. Preço
//      por ação = PREULT / 100 / FATCOT. Os coletores de 2020 em diante ignoram o fator.
//   2. Código de negociação mudou de formato: a Petrobras PN era "PET 4" até 1998 e a Vale ON
//      "VAL 3". O que liga as duas pontas é o ISIN (BRPETRACNPR6, BRVALEACNOR0): a série de cada
//      papel segue o ISIN dele, e no dia em que dois códigos negociam o mesmo ISIN vale o de
//      maior volume. Até 1997 parte das linhas traz o código antigo da B3 no lugar do ISIN
//      ("PETRACPN"); esse vira o ISIN que o mesmo código usou no mesmo ano.
//   3. Troca de empresa ou de ISIN (ELET3 para AXIA3, ITAU4 para ITUB4) não tem chave no
//      arquivo: vale a tabela de sucessões escrita à mão (scripts/_sucessoes.mjs), e o relatório
//      lista os papéis cuja série começa depois de 1995 com o candidato a antecessor e a razão de
//      preço na emenda, para a tabela crescer só com caso conferido.
//   4. Evento societário: o mesmo ajuste do app (aplicarAjustes), com a lista de eventos da B3
//      (cache/simulador-eventos.json) conferida contra o preço e completada pelo preço, com os
//      comunicados das empresas à CVM (base IPE, desde 2003) como prova para fator pequeno. As regras
//      estão em reconciliar(); cada decisão vai para o relatório.
//
// O relatório também confere a sobreposição com a base do simulador (2020 em diante): preço por
// preço, os dois têm de ser iguais onde o fator de cotação é 1.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ajustesDoPapel, aplicarAjustes } from '../api/_ativo-servico.js';
import { SUCESSOES, SUCESSOES_LONGAS } from './_sucessoes.mjs';
import { NAO_SAO_EVENTOS, FRE_DESCARTADOS } from './_eventos-conferidos.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = path.join(CACHE, 'historico-precos.json');
// Arquivos públicos, um por papel, que as telas carregam só quando alguém pede 5 anos, 10 anos ou o
// máximo (fora do git, na lista GERADOS_PASTAS do deploy). Preço de bolsa e índice oficial, nada
// privado.
const PUBLICO = path.join(RAIZ, 'historico', 'precos');
const RELATORIO = path.join(CACHE, 'historico-precos-relatorio.json');
const ANO_ATUAL = new Date().getFullYear();
const DESDE = Number((process.argv.find((a) => a.startsWith('--desde=')) || '').split('=')[1]) || 1995;
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

async function baixarAno(ano) {
  const destino = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
  // O ano corrente é do coletor da noite (scripts/simulador-cotahist.mjs): aqui só se lê.
  if (fs.existsSync(destino)) return destino;
  if (ano === ANO_ATUAL) return null;
  process.stdout.write(`  baixando ${ano}... `);
  const r = await fetch(`https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A${ano}.ZIP`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma/0.1', Accept: '*/*' }, signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  if (!r.ok) { console.log(`HTTP ${r.status}`); return null; }
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(`${destino}.parcial`));
  fs.renameSync(`${destino}.parcial`, destino);
  console.log('ok');
  return destino;
}

/** O ZIP da B3 tem uma entrada só: cabeçalho local e o resto no inflateRaw, em streaming. */
function abrirZip(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  const cab = Buffer.alloc(30);
  fs.readSync(fd, cab, 0, 30, 0);
  fs.closeSync(fd);
  if (cab.readUInt32LE(0) !== 0x04034b50) throw new Error(`${arquivo} não parece ZIP`);
  const inicio = 30 + cab.readUInt16LE(26) + cab.readUInt16LE(28);
  const bruto = fs.createReadStream(arquivo, { start: inicio });
  return cab.readUInt16LE(8) === 0 ? bruto : bruto.pipe(zlib.createInflateRaw());
}

const base = JSON.parse(fs.readFileSync(path.join(CACHE, 'simulador-precos.json'), 'utf8'));
const eventos = JSON.parse(fs.readFileSync(path.join(CACHE, 'simulador-eventos.json'), 'utf8'));
const ALVOS = Object.keys(base.series);
// Emissor (as quatro letras) de cada papel da base e dos antecessores da tabela: só as linhas
// desses emissores são guardadas inteiras; das outras fica o índice leve, para o relatório.
const EMISSORES = new Set([...ALVOS, ...Object.values(SUCESSOES), ...Object.values(SUCESSOES_LONGAS).map((s) => s.velho)].map((t) => t.slice(0, 4)));

/*
 * Evento societário conferido contra o preço, e o que falta na lista inferido do preço.
 *
 * A lista da B3 tem três defeitos que o histórico longo mostrou:
 *   - uma operação vem em duas linhas na mesma data ("desdobramento 20:1" e "grupamento 10:1" são
 *     um desdobramento de 2:1), então o que se confere é o fator do dia;
 *   - evento que o preço não mostra (ITUB4 "grupamento 100:1" em 31/10/2011, com o preço parado):
 *     aplicar cria um salto falso de 100 vezes. Procura-se o mesmo salto até 10 pregões ao redor
 *     (data trocada); não achando, fica de fora;
 *   - evento que falta: quando a B3 passou a cotar por ação (2003 a 2008), várias empresas agruparam
 *     junto (LIGT3 1000:1 em 2007, BBDC4 10.000:1 em 2004, ELET3 ~500:1 em 2007) e quase nenhuma
 *     está na lista. Infere-se só salto de 4 vezes ou mais, entre pregões seguidos (até 10 dias
 *     corridos), perto de um fator redondo (5%) e que não volta nos dias seguintes. Movimento de
 *     mercado de 4 vezes num dia não existe nesta base; a ressalva é o papel que fica meses sem
 *     negociar, e por isso a exigência de pregões seguidos.
 * Cada decisão vai para o relatório.
 */
// Fatores de grupamento e desdobramento que aparecem na B3. O 125 é o da Vale em abril de 1996 (a
// lista diz 10:1; a PN passa de R$ 0,146 a R$ 18,25, exatamente 125 vezes).
const REDONDOS = [4, 5, 6, 8, 10, 12.5, 15, 16, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300, 400, 500, 1000, 1250, 2000, 2500, 4000, 5000, 10000, 20000, 25000, 50000, 100000];
// Fatores pequenos (desdobramento 2:1 e 3:1, bonificação de 50%) se confundem com tombo de verdade:
// a ENEV3 caiu 34% no pedido de recuperação judicial (09/12/2014) e a AXIA3 subiu 49% no anúncio da
// privatização (21/08/2017), as duas perto de 1,5. Por isso, além da razão a 3% e do mercado calmo
// no dia (26/10/2026 o BOVA11 caiu 14,5%), pedem documento: comunicado da empresa à CVM (base IPE,
// desde 2003) sobre bonificação, desdobramento ou grupamento de 120 dias antes a 30 depois. Antes de
// 2003 não há base: valem só 2:1 e 3:1, e a bonificação de 50% fica sem ajuste, anotada.
const PEQUENOS = [1.5, 2, 3];
const IPE_DESDE = '2003-01-01';
const rotulo = (q) => {
  if (q >= 1) return `grupamento ${String(Number(q.toFixed(2))).replace('.', ',')}:1`;
  const n = 1 / q;
  return Math.abs(n - Math.round(n)) < 0.01 ? `desdobramento ${Math.round(n)}:1` : `bonificação de ${Math.round((n - 1) * 100)}%`;
};
const somaDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const documentoPerto = (documentos, data) => (documentos || []).find((x) => x.data >= somaDias(data, -120) && x.data <= somaDias(data, 30)) || null;
// Fator pelo preço, com três algarismos: para evento documentado de razão que não é redonda
// (Renner, maio de 2005: conversão de ações com grupamento). Absorve o movimento de um dia.
const tres = (r) => Number(r.toPrecision(3));

/**
 * Desdobramentos, grupamentos e bonificações do Formulário de Referência (CVM, dados abertos desde
 * 2010; cada formulário traz os três exercícios anteriores, então cobre desde ~2007), com a
 * quantidade de ações antes e depois por classe: o fator exato que a lista da B3 não tem para quase
 * nada antes de 2020 (o Bradesco bonificou em 2010, 2013, 2015, 2016, 2017, 2018 e 2019, e a lista
 * não traz nenhuma). O mesmo evento aparece em vários formulários: vale o último lido.
 */
function eventosDaFre() {
  const porChave = new Map();
  for (const arquivo of fs.readdirSync(CACHE).filter((f) => /^cvm_fre_\d{4}\.zip$/.test(f)).sort()) {
    const ano = arquivo.match(/\d{4}/)[0];
    let texto;
    // De 2024 em diante o formulário da CVM não traz mais a tabela de desdobramento: o ano fica de fora.
    try { texto = execFileSync('unzip', ['-p', path.join(CACHE, arquivo), `fre_cia_aberta_capital_social_desdobramento_${ano}.csv`], { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1'); } catch { continue; }
    const linhas = texto.split(/\r?\n/);
    const cab = linhas[0].split(';');
    const i = Object.fromEntries(cab.map((n, k) => [n, k]));
    for (const l of linhas.slice(1)) {
      const c = l.split(';');
      if (c.length < cab.length) continue;
      const q = (n) => Number(String(c[i[n]] || '').replace(',', '.')) || 0;
      const fator = (a, d) => (q(a) > 0 && q(d) > 0 ? q(a) / q(d) : null);
      const aprovacao = c[i.Data_Aprovacao];
      const total = fator('Quantidade_Total_Acoes_Antes_Aprovacao', 'Quantidade_Total_Acoes_Depois_Aprovacao');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(aprovacao) || !total) continue;
      const cnpj = c[i.CNPJ_Companhia].replace(/\D/g, '').padStart(14, '0');
      porChave.set(`${cnpj}|${aprovacao}|${c[i.Tipo_Evento]}`, {
        cnpj, aprovacao, tipo: c[i.Tipo_Evento], total,
        on: fator('Quantidade_Acoes_Ordinarias_Antes_Aprovacao', 'Quantidade_Acoes_Ordinarias_Depois_Aprovacao'),
        pn: fator('Quantidade_Acoes_Preferenciais_Antes_Aprovacao', 'Quantidade_Acoes_Preferenciais_Depois_Aprovacao'),
      });
    }
  }
  const porCnpj = new Map();
  for (const ev of porChave.values()) (porCnpj.get(ev.cnpj) || porCnpj.set(ev.cnpj, []).get(ev.cnpj)).push(ev);
  return porCnpj;
}
/** Classe do papel para o fator do formulário: ON, PN ou o total (unit). BDR não tem formulário. */
const classeDe = (t) => (/11$/.test(t) ? 'total' : /3$/.test(t) ? 'on' : /[4-8]$/.test(t) ? 'pn' : null);

/** Comunicados à CVM sobre bonificação, desdobramento ou grupamento, por CNPJ (só dígitos). */
function documentosDaCvm() {
  const porCnpj = new Map();
  for (const arquivo of fs.readdirSync(CACHE).filter((f) => /^cvm_ipe_\d{4}\.zip$/.test(f))) {
    let texto;
    try { texto = execFileSync('unzip', ['-p', path.join(CACHE, arquivo)], { maxBuffer: 400 * 1024 * 1024 }).toString('latin1'); } catch { continue; }
    for (const linha of texto.split(/\r?\n/)) {
      if (!/bonifica|desdobra|grupament|agrupament|split/i.test(linha)) continue;
      const c = linha.split(';');
      if (c.length < 13) continue;
      const assunto = c.slice(7, c.length - 5).join(';');
      if (!/bonifica|desdobra|grupament|agrupament|split/i.test(`${c[5]} ${c[6]} ${assunto}`)) continue;
      const cnpj = c[0].replace(/\D/g, '').padStart(14, '0');
      const data = /^\d{4}-\d{2}-\d{2}$/.test(c[3]) ? c[3] : c[c.length - 5];
      (porCnpj.get(cnpj) || porCnpj.set(cnpj, []).get(cnpj)).push({ data, assunto: assunto.replace(/\s+/g, ' ').slice(0, 140) });
    }
  }
  return porCnpj;
}
// Desde quando a lista de eventos da B3 é a da base do app (cache/simulador-eventos.json, 2020 em diante).
const LISTA_OFICIAL_DESDE = '2020-01-01';
/** O formulário de referência traz o mesmo fator da lista da B3, aprovado até 200 dias antes da data. */
const freConfirma = (fre, classe, g) => !!classe && classe !== 'total' && (fre || []).some((ev) => {
  const F = ev[classe] ?? ev.total;
  return fin(F) && Math.abs(Math.log(F / g.fator)) < 0.03 && ev.aprovacao >= somaDias(g.ate, -200) && ev.aprovacao <= somaDias(g.ate, 10);
});
const redondo = (r, lista, tol) => [...lista, ...lista.map((x) => 1 / x)].find((x) => Math.abs(Math.log(r / x)) < tol);
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
function reconciliar(ds, c, eventosDoPapel, mercado, documentos, fre, classe, { naoSao = [], freFora = [] } = {}) {
  const decisoes = [];
  const porData = new Map();
  for (const a of ajustesDoPapel(eventosDoPapel)) {
    const g = porData.get(a.ate) || { ate: a.ate, fator: 1, descricao: [] };
    g.fator *= a.fator; g.descricao.push(a.descricao);
    porData.set(a.ate, g);
  }
  const validos = [];
  const razao = (j) => c[j] / c[j - 1];
  for (const g of porData.values()) {
    const desc = g.descricao.join(' + ');
    // Linhas que se anulam dão 1 até o arredondamento; 0,01 levava junto a bonificação de 1% da Klabin.
    if (Math.abs(Math.log(g.fator)) < 0.0005) { decisoes.push({ data: g.ate, evento: desc, decisao: 'neutro (linhas se anulam)' }); continue; }
    const k = ds.findIndex((d) => d > g.ate);
    if (k <= 0) continue; // antes do começo ou depois do fim da série
    const r = razao(k);
    if (Math.abs(Math.log(r / g.fator)) < 0.2) { validos.push({ ate: g.ate, fator: g.fator, descricao: desc }); continue; }
    let melhor = null;
    for (let j = Math.max(1, k - 10); j <= Math.min(ds.length - 1, k + 10); j++) {
      const rj = razao(j);
      if (Math.abs(Math.log(rj / g.fator)) < 0.15 && Math.abs(Math.log(rj)) > 0.15 && (!melhor || Math.abs(j - k) < Math.abs(melhor - k))) melhor = j;
    }
    if (melhor) {
      validos.push({ ate: ds[melhor - 1], fator: g.fator, descricao: desc });
      decisoes.push({ data: g.ate, evento: desc, fator: Number(g.fator.toFixed(6)), decisao: `aplicado em ${ds[melhor - 1]} (data da lista sem o salto)` });
    } else if (Math.abs(Math.log(r)) < 0.2) {
      decisoes.push({ data: g.ate, evento: desc, fator: Number(g.fator.toFixed(6)), razaoBruta: Number(r.toFixed(4)), decisao: 'descartado: o preço não mostra' });
    } else if (g.ate >= LISTA_OFICIAL_DESDE || freConfirma(fre, classe, g)) {
      // De 2020 em diante a lista da B3 é a da base do app, e o fator dela é o oficial; antes, quando o
      // formulário de referência da CVM traz o mesmo fator. O preço que mexe além do fator é o mercado
      // do dia: IRB 30:1 em 24/01/2023 (o preço fez 23,7 vezes, a ação caiu 21% na estreia agrupada),
      // Panvel 30:1 em 20/03/2020, Americanas 100:1 em 26/08/2024. Corrigir pelo preço apagava a queda.
      validos.push({ ate: g.ate, fator: g.fator, descricao: desc });
      decisoes.push({ data: g.ate, evento: desc, fator: Number(g.fator.toFixed(6)), razaoBruta: Number(r.toFixed(4)),
        decisao: g.ate >= LISTA_OFICIAL_DESDE ? 'aplicado: fator oficial da B3, o preço do dia mexeu além dele' : 'aplicado: fator da B3 confirmado pelo formulário de referência, o preço do dia mexeu além dele' });
    } else {
      // O preço mexe, mas não no fator da lista: com salto grande perto de um fator redondo, vale o
      // do preço (VALE3 1996: lista 10:1, preço 125:1); senão, o da lista, marcado.
      const doc = documentoPerto(documentos, g.ate);
      const q = Math.abs(Math.log(r)) >= Math.log(4) ? redondo(r, REDONDOS, doc ? 0.12 : 0.05) : null;
      const fator = q || (doc ? tres(r) : g.fator);
      validos.push({ ate: g.ate, fator, descricao: desc });
      decisoes.push({ data: g.ate, evento: desc, fator: Number(g.fator.toFixed(6)), razaoBruta: Number(r.toFixed(4)),
        decisao: q ? `fator corrigido pelo preço: ${rotulo(q)}` : doc ? `fator pelo preço (${fator}), com documento na CVM` : 'aplicado, duvidoso: o preço mexe, mas não no fator',
        ...(doc ? { documento: `${doc.data} · ${doc.assunto}` } : {}) });
    }
  }
  // Formulário de Referência: fator exato da CVM. A data ex é o pregão até 180 dias depois da
  // aprovação em que a variação, descontado o mercado, mais se aproxima do fator (o desdobramento do
  // Itaú de 2018 foi aprovado em 27/07 e ficou ex em 19/11); sem pregão claro, fica a aprovação (os
  // pregões até a data ex saem com o fator a mais, e a janela não recebe inferência, para não ajustar
  // duas vezes). Unit fica de fora: o fator é por ação, e a composição da unit muda junto (o
  // grupamento 55:1 do Santander em 2014 não mexeu no preço da SANB11).
  const JANELA_FRE = 180;
  const janelasFre = [];
  // Como na lista da B3, uma operação pode vir em duas linhas (CPFL 2011: desdobramento 20:1 e
  // grupamento 10:1): o que se usa é o fator da data de aprovação.
  const freDoDia = new Map();
  for (const ev of (classe && classe !== 'total' ? fre || [] : [])) {
    const F = ev[classe] ?? ev.total;
    if (!fin(F)) continue;
    // Conferido à mão como evento que não é deste papel (scripts/_eventos-conferidos.mjs).
    const fora = freFora.find((x) => x.aprovacao === ev.aprovacao);
    if (fora) { decisoes.push({ data: ev.aprovacao, evento: `formulário de referência: ${ev.tipo}`, fator: tres(F), decisao: `fora: conferido (${fora.motivo})` }); continue; }
    const g = freDoDia.get(ev.aprovacao) || { aprovacao: ev.aprovacao, F: 1, tipos: [] };
    g.F *= F; g.tipos.push(ev.tipo);
    freDoDia.set(ev.aprovacao, g);
  }
  for (const g of freDoDia.values()) {
    const ev = { aprovacao: g.aprovacao, tipo: g.tipos.join(' + ') };
    const F = g.F;
    if (Math.abs(Math.log(F)) < 0.005) continue;
    const pequeno = Math.abs(Math.log(F)) < Math.log(1.7);
    const dup = validos.find((v) => v.ate >= somaDias(ev.aprovacao, -10) && v.ate <= somaDias(ev.aprovacao, JANELA_FRE) && Math.abs(Math.log(v.fator / F)) < 0.03);
    if (dup) { decisoes.push({ data: ev.aprovacao, evento: `formulário de referência: ${ev.tipo}`, fator: tres(F), decisao: `já na lista da B3 (${dup.ate})` }); continue; }
    if (ev.aprovacao < ds[0] || ev.aprovacao > ds[ds.length - 1]) continue;
    let melhor = null;
    for (let k = 1; k < ds.length; k++) {
      if (ds[k] <= ev.aprovacao) continue;
      if (ds[k] > somaDias(ev.aprovacao, JANELA_FRE)) break;
      if (dias(ds[k - 1], ds[k]) > 10) continue;
      const m = mercado.get(ds[k]);
      const erro = Math.abs(Math.log(c[k] / c[k - 1] / (fin(m) ? m : 1) / F));
      if (!melhor || erro < melhor.erro) melhor = { k, erro };
    }
    const nome = `formulário de referência: ${ev.tipo} (${rotulo(F)})`;
    if (melhor && melhor.erro < (pequeno ? 0.04 : 0.12)) {
      validos.push({ ate: ds[melhor.k - 1], fator: F, descricao: nome });
      decisoes.push({ data: ev.aprovacao, evento: nome, fator: tres(F), decisao: `aplicado, data ex ${ds[melhor.k]} pelo preço` });
    } else if (!pequeno) {
      // Desdobramento ou grupamento de verdade aparece no preço; se não aparece (aprovado antes da
      // estreia, como o da Hapvida em 2018), não é para esta série.
      decisoes.push({ data: ev.aprovacao, evento: nome, fator: tres(F), decisao: 'fora: o preço não mostra em 180 dias' });
    } else {
      validos.push({ ate: ev.aprovacao, fator: F, descricao: nome });
      janelasFre.push([ev.aprovacao, somaDias(ev.aprovacao, JANELA_FRE)]);
      decisoes.push({ data: ev.aprovacao, evento: nome, fator: tres(F), decisao: 'aplicado na data da aprovação (data ex não achada no preço)' });
    }
  }
  // Inferidos sobre a série já ajustada pelos válidos.
  const adj = aplicarAjustes({ d: ds, c }, validos).c;
  const inferidos = [];
  for (let k = 1; k < ds.length; k++) {
    const r = adj[k] / adj[k - 1];
    if (!fin(r) || Math.abs(Math.log(r)) < Math.log(1.45)) continue;
    if (janelasFre.some(([a, b]) => ds[k] > a && ds[k] <= b)) continue;
    // Salto conferido à mão como mercado (scripts/_eventos-conferidos.mjs): não vira evento.
    const mercadoDeVerdade = naoSao.find((x) => x.data === ds[k - 1]);
    if (mercadoDeVerdade) { decisoes.push({ data: ds[k - 1], evento: 'salto conferido', razaoBruta: Number(r.toFixed(4)), decisao: `não ajustado: conferido, é mercado (${mercadoDeVerdade.motivo})` }); continue; }
    const grande = Math.abs(Math.log(r)) >= Math.log(4);
    if (dias(ds[k - 1], ds[k]) > (grande ? 10 : 5)) continue;
    const m = mercado.get(ds[k]);
    const docGrande = grande ? documentoPerto(documentos, ds[k]) : null;
    const calmo = fin(m) && Math.abs(Math.log(m)) < 0.04;
    let q = grande ? redondo(fin(m) ? r / m : r, REDONDOS, docGrande ? 0.12 : 0.08) : (calmo ? redondo(r / m, PEQUENOS, 0.03) : null);
    if (!q && docGrande) q = tres(r);
    // Salto pequeno de razão que não é redonda (Cemig, 26/04/2007: bonificação com grupamento; a
    // Localiza no mesmo mês, 3:1 a 5%): vale a razão do preço se a empresa entregou documento de
    // evento à CVM até 10 dias do salto e o mercado estava calmo.
    const docColado = !grande && calmo && !q ? (documentos || []).find((x) => Math.abs(dias(x.data, ds[k])) <= 10) : null;
    let pelaRazao = false;
    if (docColado) { q = redondo(r / m, PEQUENOS, 0.06); if (!q) { q = tres(r); pelaRazao = true; } }
    if (docGrande && !redondo(fin(m) ? r / m : r, REDONDOS, 0.12)) pelaRazao = true;
    if (!q) continue;
    // Fator pequeno: documento na CVM depois de 2003; antes, só 2:1 e 3:1.
    let prova = docGrande || docColado;
    if (!grande && !docColado) {
      if (ds[k] >= IPE_DESDE) {
        prova = documentoPerto(documentos, ds[k]);
        if (!prova) { decisoes.push({ data: ds[k - 1], evento: 'salto sem documento', razaoBruta: Number(r.toFixed(4)), decisao: `não ajustado: parece ${rotulo(q)}, mas não há comunicado à CVM` }); continue; }
      } else if (Math.abs(Math.log(q)) < Math.log(1.9)) {
        decisoes.push({ data: ds[k - 1], evento: 'salto antes de 2003', razaoBruta: Number(r.toFixed(4)), decisao: `não ajustado: parece ${rotulo(q)}, sem base de comunicados para conferir` });
        continue;
      }
    }
    const depois = adj.slice(k, k + 6).filter(fin).sort((a, b) => a - b);
    const mediana = depois[Math.floor(depois.length / 2)];
    if (!(mediana / adj[k] > 0.7 && mediana / adj[k] < 1.43)) continue;
    const nome = pelaRazao ? `fator ${String(q).replace('.', ',')} pelo preço` : rotulo(q);
    inferidos.push({ ate: ds[k - 1], fator: q, descricao: `inferido do preço (${nome})` });
    decisoes.push({ data: ds[k - 1], evento: 'fora da lista da B3', fator: q, razaoBruta: Number(r.toFixed(4)), decisao: `inferido: ${nome}`, ...(prova ? { documento: `${prova.data} · ${prova.assunto}` } : {}) });
  }
  return { ajustes: [...validos, ...inferidos], decisoes };
}

/**
 * Uma passada por todos os anos. `porIsin`: linhas dos emissores de interesse, por ISIN já
 * resolvido. `indice`: todo código à vista com primeira e última data, ISIN, nome e preço por
 * ação na ponta, para achar antecessor.
 */
async function lerAnos() {
  const brutas = [];        // [data, codigo, isinBruto, preco, volume, fator] dos emissores de interesse
  const isinDoCodigo = {};  // ano -> codigo -> ISIN "BR..." visto no ano
  const indice = {};        // codigo -> { de, ate, isin, nome, primeiro, ultimo, n }
  const calendario = new Set();
  for (let ano = DESDE; ano <= ANO_ATUAL; ano++) {
    const arquivo = await baixarAno(ano);
    if (!arquivo) continue;
    process.stdout.write(`  lendo ${ano}... `);
    const doAno = (isinDoCodigo[ano] = {});
    let n = 0;
    for await (const linha of readline.createInterface({ input: abrirZip(arquivo), crlfDelay: Infinity })) {
      // TIPREG "01" e TPMERC "010" (à vista): fora opção, termo e fracionário.
      if (linha.charCodeAt(0) !== 48 || linha.charCodeAt(1) !== 49) continue;
      if (linha.charCodeAt(24) !== 48 || linha.charCodeAt(25) !== 49 || linha.charCodeAt(26) !== 48) continue;
      if (linha.slice(52, 56).trim() !== 'R$') continue;
      const codigo = linha.slice(12, 24).trim();
      const d = linha.slice(2, 10);
      const data = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
      const fator = Number(linha.slice(210, 217)) || 1;
      const preco = Number(linha.slice(108, 121)) / 100 / fator;
      if (!(preco > 0)) continue;
      const volume = Number(linha.slice(170, 188)) / 100;
      const isinBruto = linha.slice(230, 242).trim();
      calendario.add(data);
      if (isinBruto.startsWith('BR')) doAno[codigo] = isinBruto;
      const ix = (indice[codigo] ||= { de: data, ate: data, isin: null, nome: linha.slice(27, 39).trim(), primeiro: preco, ultimo: preco, n: 0 });
      if (data < ix.de) { ix.de = data; ix.primeiro = preco; }
      if (data >= ix.ate) { ix.ate = data; ix.ultimo = preco; ix.nome = linha.slice(27, 39).trim(); if (isinBruto.startsWith('BR')) ix.isin = isinBruto; }
      ix.n += 1;
      const emissor = isinBruto.startsWith('BR') ? isinBruto.slice(2, 6) : isinBruto.slice(0, 4);
      if (EMISSORES.has(emissor) || EMISSORES.has(codigo.slice(0, 4))) { brutas.push([data, codigo, isinBruto, preco, volume, fator, ano]); n += 1; }
    }
    console.log(`${n.toLocaleString('pt-BR')} linhas dos emissores da base`);
  }
  return { brutas, isinDoCodigo, indice, datas: [...calendario].sort() };
}

/** ISIN de cada linha: o dela, ou o que o mesmo código usou no ano (ou no vizinho), ou o código. */
function resolverIsin(linha, isinDoCodigo) {
  const [, codigo, isinBruto, , , , ano] = linha;
  if (isinBruto.startsWith('BR')) return isinBruto;
  return isinDoCodigo[ano]?.[codigo] || isinDoCodigo[ano + 1]?.[codigo] || isinDoCodigo[ano - 1]?.[codigo] || `COD:${codigo}`;
}

/**
 * Ibovespa diário oficial da B3 (o endpoint de estatística do índice que o painel da BW usa), ano a
 * ano. A série do Banco Central (SGS 7) para em setembro de 2019. Antes de 03/03/1997 o índice está
 * na escala velha (a B3 dividiu por 10): a emenda confere e corrige.
 */
// Anos fechados do Ibovespa já baixados: a rodada da noite só pede à B3 o ano corrente (e o anterior,
// que pode ter fechado depois da última busca), não os 30 e tantos de uma vez.
const IBOV_GUARDADO = path.join(CACHE, 'historico-ibov.json');
async function ibovespaDesde(ano) {
  const pontos = [];
  let guardado = {};
  try { guardado = JSON.parse(fs.readFileSync(IBOV_GUARDADO, 'utf8')); } catch { /* primeira vez */ }
  for (let a = ano; a <= ANO_ATUAL; a++) {
    if (a < ANO_ATUAL - 1 && guardado[a]?.length > 200) { pontos.push(...guardado[a]); continue; }
    const doAno = [];
    const pedido = Buffer.from(JSON.stringify({ index: 'IBOV', language: 'pt-br', year: String(a) })).toString('base64');
    try {
      const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/indexStatisticsProxy/IndexCall/GetDownloadPortfolioDay/${pedido}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma/0.1' }, signal: AbortSignal.timeout(30000) });
      const texto = Buffer.from((await r.text()).replace(/"/g, ''), 'base64').toString('latin1');
      for (const l of texto.split(/\r?\n/)) {
        const c = l.split(';');
        const dia = Number(c[0]);
        if (!Number.isInteger(dia) || dia < 1 || dia > 31) continue;
        for (let m = 1; m <= 12; m++) {
          const v = Number(String(c[m] || '').replace(/\./g, '').replace(',', '.'));
          if (v > 0) doAno.push([`${a}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, v]);
        }
      }
    } catch { /* ano que falhou fica de fora; a emenda abaixo acusa buraco grande */ }
    // Falhou agora e havia cópia: fica a cópia.
    if (!doAno.length && guardado[a]?.length) doAno.push(...guardado[a]);
    if (doAno.length) guardado[a] = doAno;
    pontos.push(...doAno);
    await new Promise((r) => setTimeout(r, 150));
  }
  fs.writeFileSync(IBOV_GUARDADO, JSON.stringify(guardado));
  pontos.sort((x, y) => (x[0] < y[0] ? -1 : 1));
  // Escala velha: um salto de ~10 vezes entre dois pregões seguidos antes de 1998.
  for (let k = 1; k < pontos.length; k++) {
    const r = pontos[k][1] / pontos[k - 1][1];
    if (pontos[k][0] < '1998-01-01' && r < 0.12 && r > 0.08) { for (let j = 0; j < k; j++) pontos[j][1] /= 10; break; }
  }
  return pontos;
}

/** CDI diário do Banco Central (SGS 12, % ao dia), em blocos de 10 anos (o limite da API). */
async function cdiDesde(ano) {
  const taxas = [];
  for (let a = ano; a <= ANO_ATUAL; a += 10) {
    const fim = Math.min(a + 9, ANO_ATUAL);
    try {
      const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=01/01/${a}&dataFinal=31/12/${fim}`, { signal: AbortSignal.timeout(60000) });
      for (const x of await r.json()) { const [d, m, y] = x.data.split('/'); taxas.push([`${y}-${m}-${d}`, Number(x.valor) / 100]); }
    } catch { /* bloco que falhou: o arquivo do CDI não é gravado */ return null; }
  }
  return taxas.sort((x, y) => (x[0] < y[0] ? -1 : 1));
}

/**
 * Um arquivo por papel: índice do primeiro pregão no calendário, o preço ajustado (6 algarismos) e,
 * quando houver, de que papel vem o trecho herdado. Grava numa pasta ao lado e troca no fim: carga
 * que cai no meio deixa a pasta da noite anterior inteira, não metade dos arquivos.
 */
function gravarPublico(datas, series, extras) {
  // Pastas de troca em cache/, fora de historico/: carga que cai no meio não pode ir no deploy.
  const nova = path.join(RAIZ, 'cache', '.historico-precos-nova');
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  const enxuto = (v) => (v == null ? null : Number(v.toPrecision(6)));
  fs.writeFileSync(path.join(nova, 'datas.json'), JSON.stringify({ desde: datas[0], ate: datas[datas.length - 1], datas }));
  let bytes = 0;
  for (const [t, s] of [...Object.entries(series), ...Object.entries(extras)]) {
    // Corta o fim sem preço (papel que parou de negociar continua até o último pregão dele).
    let fim = s.c.length - 1;
    while (fim >= 0 && s.c[fim] == null) fim -= 1;
    const corpo = JSON.stringify({ t, i: s.i, c: s.c.slice(0, fim + 1).map(enxuto), ...(s.h?.length ? { h: s.h } : {}) });
    fs.writeFileSync(path.join(nova, `${t}.json`), corpo);
    bytes += corpo.length;
  }
  const velha = path.join(RAIZ, 'cache', '.historico-precos-velha');
  fs.rmSync(velha, { recursive: true, force: true });
  if (fs.existsSync(PUBLICO)) fs.renameSync(PUBLICO, velha);
  fs.renameSync(nova, PUBLICO);
  fs.rmSync(velha, { recursive: true, force: true });
  return bytes;
}

async function principal() {
  console.log(`\n  Histórico de preço desde ${DESDE} · ${ALVOS.length} papéis da base\n`);
  const { brutas, isinDoCodigo, indice, datas } = await lerAnos();
  const pos = new Map(datas.map((d, i) => [d, i]));

  // Por ISIN e data, a linha de maior volume (dois códigos para o mesmo ISIN na troca de formato).
  const porIsin = new Map();
  for (const l of brutas) {
    const isin = resolverIsin(l, isinDoCodigo);
    let m = porIsin.get(isin);
    if (!m) porIsin.set(isin, (m = new Map()));
    const atual = m.get(l[0]);
    if (!atual || l[4] > atual[4]) m.set(l[0], l);
  }

  const series = {};
  const relatorio = { geradoEm: new Date().toISOString(), desde: DESDE, papeis: ALVOS.length, sobreposicao: null, fatorDeCotacao: [], codigos: [], emendas: [], eventos: [], divergenciasComABase: [], saltos: [], semPassado: [], semIsin: [] };
  const serieDoIsin = (isin) => {
    const m = porIsin.get(isin);
    if (!m) return null;
    const pontos = [...m.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return { d: pontos.map((p) => p[0]), c: pontos.map((p) => p[3]), cod: pontos.map((p) => p[1]), fat: pontos.map((p) => p[5]) };
  };

  // Mercado do dia (mediana da variação bruta entre pregões seguidos dos papéis da base): é o que
  // separa desdobramento de dia de pânico na inferência de fator pequeno.
  const porDia = new Map();
  for (const t of ALVOS) {
    const s = indice[t]?.isin && serieDoIsin(indice[t].isin);
    if (!s) continue;
    for (let k = 1; k < s.d.length; k++) {
      if (dias(s.d[k - 1], s.d[k]) > 5) continue;
      const r = s.c[k] / s.c[k - 1];
      if (fin(r) && r > 0) (porDia.get(s.d[k]) || porDia.set(s.d[k], []).get(s.d[k])).push(r);
    }
  }
  // CNPJ de cada papel (o da empresa no universo) e os comunicados de evento à CVM de cada CNPJ.
  const uni = JSON.parse(fs.readFileSync(path.join(CACHE, 'universo.json'), 'utf8'));
  const cnpjDe = {};
  for (const e of Object.values(uni.empresas)) for (const t of e.tickers || [e.ticker]) if (e.cnpj) cnpjDe[t] = String(e.cnpj).replace(/\D/g, '').padStart(14, '0');
  const documentos = documentosDaCvm();
  const fre = eventosDaFre();
  console.log(`  eventos do formulário de referência: ${[...fre.values()].reduce((s, v) => s + v.length, 0)} de ${fre.size} empresas`);
  console.log(`  comunicados de evento na CVM: ${[...documentos.values()].reduce((s, v) => s + v.length, 0)} de ${documentos.size} empresas`);
  const mercado = new Map([...porDia].filter(([, v]) => v.length >= 8).map(([d, v]) => { v.sort((a, b) => a - b); return [d, v[Math.floor(v.length / 2)]]; }));

  for (const t of ALVOS) {
    const isin = indice[t]?.isin;
    if (!isin) { relatorio.semIsin.push(t); continue; }
    const propria = serieDoIsin(isin);
    if (!propria) { relatorio.semIsin.push(t); continue; }
    // Sucessões da tabela: o antecessor (e o dele) preenchem as datas em que o papel não tem preço.
    // Preencher só o que falta, e não "antes da estreia", resolve a NATU3, que foi NATU3 até 2019,
    // NTCO3 até 2025 e NATU3 de novo.
    const mapa = new Map(propria.d.map((d, i) => [d, [propria.c[i], propria.cod[i], propria.fat[i]]]));
    const herdou = [];
    // Para as telas: de que papel vem cada trecho herdado ({t, de, ate}), para dizer embaixo do
    // gráfico que a ITUB4 de 1995 é a ITAU4.
    const antecessores = [];
    let velho = SUCESSOES[t];
    const vistos = new Set([t]);
    while (velho && !vistos.has(velho)) {
      vistos.add(velho);
      const s = indice[velho]?.isin && serieDoIsin(indice[velho].isin);
      if (s) {
        let n = 0; let de = null; let ate = null;
        s.d.forEach((d, i) => { if (!mapa.has(d)) { mapa.set(d, [s.c[i], s.cod[i], s.fat[i]]); n += 1; if (!de || d < de) de = d; if (!ate || d > ate) ate = d; } });
        if (n) { herdou.push(`${velho} (${n} pregões)`); antecessores.push({ t: velho, de, ate }); }
      }
      velho = SUCESSOES[velho];
    }
    // Sucessão antiga com data de corte: até `ate` vale o antecessor (preço vezes a relação de troca).
    const longa = SUCESSOES_LONGAS[t];
    if (longa) {
      const s = indice[longa.velho]?.isin && serieDoIsin(indice[longa.velho].isin);
      if (s) {
        const ate = longa.ate || indice[longa.velho].ate;
        for (const d of [...mapa.keys()]) if (d <= ate) mapa.delete(d);
        let n = 0;
        s.d.forEach((d, i) => { if (d <= ate) { mapa.set(d, [s.c[i] * longa.fator, s.cod[i], s.fat[i]]); n += 1; } });
        const depois = [...mapa.keys()].filter((d) => d > ate).sort()[0];
        const ultimo = s.d.filter((d) => d <= ate).pop();
        const emenda = depois && ultimo ? mapa.get(depois)[0] / mapa.get(ultimo)[0] : null;
        herdou.push(`${longa.velho} até ${ate} (${n} pregões, troca ${longa.fator}, razão na emenda ${emenda == null ? '—' : emenda.toFixed(3)})`);
        relatorio.emendas.push({ t, velho: longa.velho, ate, fator: longa.fator, pregoes: n, razaoNaEmenda: emenda == null ? null : Number(emenda.toFixed(4)) });
        if (n) antecessores.push({ t: longa.velho, de: s.d.find((d) => d <= ate), ate: ultimo });
      }
    }
    const ds = [...mapa.keys()].sort();
    const bruta = { d: ds, c: ds.map((d) => mapa.get(d)[0]) };
    const { ajustes, decisoes } = reconciliar(ds, bruta.c, eventos.series?.[t], mercado, documentos.get(cnpjDe[t]), fre.get(cnpjDe[t]), classeDe(t),
      { naoSao: NAO_SAO_EVENTOS[t] || [], freFora: FRE_DESCARTADOS[t] || [] });
    const ajustada = aplicarAjustes(bruta, ajustes);
    if (decisoes.length) relatorio.eventos.push({ t, decisoes });

    /*
     * Onde esta série e a base do app (2020 em diante: o simulador com a lista da B3 pelo mesmo
     * aplicarAjustes, o que o site e o Prisma desenham) discordam: a razão entre as duas no primeiro
     * pregão em comum. É o evento que a lista da B3 não tem e a reconciliação acrescentou (as
     * bonificações de Bradesco, Itaúsa e Cemig que só o formulário de referência traz, desdobramento
     * de BDR) ou o da lista que o preço não mostra. As telas usam este arquivo só antes do trecho que
     * já desenham com a base, emendado pela mesma razão; a lista é a pauta para completar a base.
     */
    const s0 = base.series[t];
    const final = ajustada.c;
    if (s0?.c?.length) {
      const daBase = aplicarAjustes({ d: base.datas.slice(s0.i, s0.i + s0.c.length), c: s0.c }, ajustesDoPapel(eventos.series?.[t]));
      const mb = new Map(daBase.d.map((d, k) => [d, daBase.c[k]]));
      const kJ = ds.findIndex((d, k) => d >= daBase.d[0] && fin(mb.get(d)) && fin(final[k]) && final[k] > 0);
      if (kJ >= 0) {
        const f = mb.get(ds[kJ]) / final[kJ];
        if (Math.abs(Math.log(f)) > 0.005) relatorio.divergenciasComABase.push({ t, emenda: ds[kJ], razao: Number(f.toFixed(4)) });
      }
    }

    // Fator de cotação e troca de código ao longo da série.
    const fatores = ds.map((d) => mapa.get(d)[2]);
    const lote = fatores.filter((f) => f !== 1).length;
    if (lote) relatorio.fatorDeCotacao.push({ t, pregoesPorLote: lote, ultimoPorLote: ds[fatores.lastIndexOf(fatores.find((f) => f !== 1))] });
    const codigos = [...new Set(ds.map((d) => mapa.get(d)[1]))];
    if (codigos.length > 1) relatorio.codigos.push({ t, codigos });

    // Salto de pregão para pregão que sobrou na série ajustada: 50% para cima ou 33% para baixo.
    for (let k = 1; k < ds.length; k++) {
      const r = final[k] / final[k - 1];
      if (fin(r) && Math.abs(Math.log(r)) > Math.log(1.5)) relatorio.saltos.push({ t, data: ds[k], antes: ds[k - 1], dias: dias(ds[k - 1], ds[k]), razao: Number(r.toFixed(3)), codigo: mapa.get(ds[k])[1] });
    }
    // Começa depois do início do calendário: candidato a antecessor pelo índice (parou de negociar
    // até 15 pregões antes da estreia, mesmo nome ou mesmo emissor), com a razão na emenda.
    const estreia = ds[0];
    if (pos.get(estreia) > 20) {
      const k0 = pos.get(estreia);
      const nome = indice[t]?.nome?.split(/\s+/)[0];
      const candidatos = Object.entries(indice)
        .filter(([c, x]) => c !== t && !vistos.has(c) && pos.has(x.ate) && pos.get(x.ate) < k0 && k0 - pos.get(x.ate) <= 15 && x.n > 20
          && (x.nome.split(/\s+/)[0] === nome || c.slice(0, 4) === t.slice(0, 4)))
        .map(([c, x]) => ({ codigo: c, nome: x.nome, ate: x.ate, razaoNaEmenda: Number((bruta.c[0] / x.ultimo).toFixed(4)) }));
      relatorio.semPassado.push({ t, nome: indice[t]?.nome, estreia, liquidez: base.liquidez?.[t]?.mediana12m ?? null, candidatos });
    }

    // Sobreposição com a base do simulador (bruta, sem fator de cotação) a partir de 2020.
    if (s0) {
      (relatorio.sobreposicao ||= { comparados: 0, iguais: 0, diferentes: [] });
      s0.c.forEach((v, j) => {
        const d = base.datas[s0.i + j];
        if (v == null || !mapa.has(d)) return;
        relatorio.sobreposicao.comparados += 1;
        const meu = mapa.get(d);
        // A base do simulador guarda PREULT sem o fator: compara na mesma escala.
        if (Math.abs(meu[0] * meu[2] - v) < 0.0051) relatorio.sobreposicao.iguais += 1;
        else if (relatorio.sobreposicao.diferentes.length < 40) relatorio.sobreposicao.diferentes.push({ t, data: d, base: v, aqui: Number((meu[0] * meu[2]).toFixed(4)), codigo: meu[1] });
      });
    }

    const i0 = pos.get(ds[0]);
    const denso = (arr) => { const out = new Array(pos.get(ds[ds.length - 1]) - i0 + 1).fill(null); ds.forEach((d, k) => { out[pos.get(d) - i0] = arr[k] == null ? null : Number(arr[k].toFixed(6)); }); return out; };
    series[t] = { i: i0, b: denso(bruta.c), c: denso(final), herdou, h: antecessores };
  }

  relatorio.saltos.sort((a, b) => Math.abs(Math.log(b.razao)) - Math.abs(Math.log(a.razao)));
  relatorio.semPassado.sort((a, b) => (b.liquidez || 0) - (a.liquidez || 0));
  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: relatorio.geradoEm,
    fonte: 'B3 · COTAHIST anual (preço por ação = PREULT / FATCOT), eventos societários da B3',
    aviso: 'b: preço por ação como negociado; c: ajustado por desdobramento, grupamento e bonificação (não por provento); h: de que papel vem o trecho herdado.',
    desde: DESDE, datas, series,
  }));
  fs.writeFileSync(RELATORIO, JSON.stringify(relatorio, null, 1));

  // Ibovespa e CDI no mesmo calendário, para comparar nas janelas longas (o BOVA11 só existe desde
  // 2008). O CDI vira índice (100 no primeiro pregão), composto com a taxa de cada dia.
  const extras = {};
  const ibov = await ibovespaDesde(DESDE);
  if (ibov.length > 5000) {
    const m = new Map(ibov);
    const c = datas.map((d) => m.get(d) ?? null);
    extras.IBOV = { i: 0, c };
    relatorio.ibov = { pontos: ibov.length, de: ibov[0][0], ate: ibov[ibov.length - 1][0], semPregao: datas.filter((d) => !m.has(d)).length };
  } else relatorio.ibov = { erro: `só ${ibov.length} pontos da B3` };
  const cdi = await cdiDesde(DESDE);
  if (cdi?.length > 5000) {
    const taxa = new Map(cdi);
    let nivel = 100;
    const c = datas.map((d, k) => { if (k > 0) nivel *= 1 + (taxa.get(d) ?? 0); return nivel; });
    extras.CDI = { i: 0, c };
    relatorio.cdi = { pontos: cdi.length, de: cdi[0][0], ate: cdi[cdi.length - 1][0] };
  } else relatorio.cdi = { erro: 'o Banco Central não respondeu' };
  fs.writeFileSync(RELATORIO, JSON.stringify(relatorio, null, 1));
  const bytes = gravarPublico(datas, series, extras);
  console.log(`  arquivos públicos: ${Object.keys(series).length + Object.keys(extras).length} em historico/precos (${(bytes / 1e6).toFixed(1)} MB) · Ibovespa ${relatorio.ibov.de || relatorio.ibov.erro} a ${relatorio.ibov.ate || ''} · CDI ${relatorio.cdi.de || relatorio.cdi.erro}`);

  const sp = relatorio.sobreposicao;
  const comHist = Object.values(series);
  console.log(`\n  ${comHist.length} papéis · ${datas.length} pregões (${datas[0]} a ${datas[datas.length - 1]}) · ${(fs.statSync(SAIDA).size / 1e6).toFixed(1)} MB`);
  console.log(`  desde ${DESDE}: ${comHist.filter((s) => s.i === 0).length} papéis com o calendário inteiro`);
  console.log(`  sobreposição com a base de 2020+: ${sp?.iguais} de ${sp?.comparados} preços iguais`);
  console.log(`  fator de cotação: ${relatorio.fatorDeCotacao.length} papéis com período por lote · códigos emendados pelo ISIN: ${relatorio.codigos.length}`);
  const dec = relatorio.eventos.flatMap((x) => x.decisoes.map((d) => d.decisao.split(':')[0].split(' (')[0]));
  const contar = (p) => dec.filter((d) => d.startsWith(p)).length;
  console.log(`  eventos da B3: ${contar('aplicado em')} com a data corrigida, ${contar('descartado')} descartados, ${contar('aplicado, duvidoso')} duvidosos · inferidos do preço: ${contar('inferido')}`);
  const fr = relatorio.eventos.flatMap((x) => x.decisoes).filter((d) => String(d.evento).startsWith('formulário'));
  console.log(`  formulário de referência: ${fr.filter((d) => d.decisao.startsWith('aplicado, data ex')).length} com data ex pelo preço, ${fr.filter((d) => d.decisao.startsWith('aplicado na data')).length} na data da aprovação, ${fr.filter((d) => d.decisao.startsWith('já na lista')).length} que a B3 já tinha`);
  console.log(`  base de 2020+ com evento diferente deste histórico: ${relatorio.divergenciasComABase.length} (${relatorio.divergenciasComABase.map((x) => `${x.t} ${x.razao}`).join(' · ')})`);
  console.log(`  emendas antigas: ${relatorio.emendas.map((e) => `${e.t}<-${e.velho} ${e.razaoNaEmenda}`).join(' · ')}`);
  console.log(`  saltos acima de 50% que sobraram: ${relatorio.saltos.length} (${relatorio.saltos.filter((x) => x.dias <= 10).length} entre pregões seguidos) · sem ISIN: ${relatorio.semIsin.length}`);
  console.log(`  começam depois de ${DESDE}: ${relatorio.semPassado.length} (${relatorio.semPassado.filter((x) => x.candidatos.length).length} com candidato a antecessor)`);
  console.log(`  relatório em ${path.relative(RAIZ, RELATORIO)}\n`);
}

principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
