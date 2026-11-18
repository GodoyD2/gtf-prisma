/* Tesouro Direto e renda fixa da posição da B3 → aplicações da Minha Carteira (pedido do dono, 17/11/2026:
 * "faz a importação do Tesouro e renda fixa da B3").
 *
 * A posição da B3 é uma fotografia: diz o que há hoje, não quando nem por quanto entrou. Cada regra diz de
 * onde sai o que falta, e nada entra sem aviso:
 * - Tesouro: o título é casado com o preço do Tesouro (historico/tesouro.json) pelo tipo EXATO ("Prefixado"
 *   não é "Prefixado com Juros Semestrais") e pelo vencimento, que vale o do título casado. O preço médio é o
 *   Valor Aplicado da B3 dividido pela quantidade. A data da compra, que a posição não traz, é estimada: o
 *   último pregão em que o preço de compra do título passou pelo preço médio (a regra da posição de ação sem
 *   data), marcada `est`. O valor do dia pelo preço do Tesouro é conferido contra o da B3: mais de 5% de
 *   diferença é título casado errado, e a linha fica de fora até a pessoa confirmar.
 * - Bancários (CDB, LCI, LCA, LC, RDB, LF, LIG, LCD) com a taxa contratada digitada: a data da aplicação é a
 *   data de emissão da B3 (suposta: o banco emite na aplicação; a tela pede para conferir) e o valor aplicado
 *   sai da curva de trás para a frente, a partir do valor na curva da B3 na data da posição. O valor de hoje
 *   bate com a B3 por construção; aplicado, rendimento e faixa do IR dependem da taxa e da data estarem
 *   certas, e a próxima importação confere a curva daqui contra o valor novo da B3.
 * - Sem a taxa, e sempre em debênture, CRI e CRA (pagam juros e amortizam no caminho, o que a curva acumulada
 *   não acompanha, e costumam ser comprados no secundário depois da emissão): entra pelo valor de hoje da B3,
 *   sem indexador (pelaCota, em research/carteira-rf.js), e anda pelas atualizações. Tipo que a carteira não
 *   conhece entra como "Outro", do mesmo jeito.
 * - Importar de novo: a aplicação guarda o código da B3 (o ISIN no Tesouro), a instituição e a quantidade da
 *   B3 (`qb3`). Tesouro com outra quantidade vira compra ou resgate da diferença na data da posição; pelo
 *   valor de hoje, o valor é atualizado e a quantidade menor é resgate (não perda); pela taxa, a quantidade
 *   menor é resgate da fração. O que foi importado e sumiu da posição pode ser resgatado. Aplicação lançada à
 *   mão que parece a mesma fica a da pessoa, para não contar duas vezes.
 * - A movimentação da B3 não monta nada aqui: nenhuma linha de Tesouro ou renda fixa dela foi vista para
 *   conferir o formato. As linhas aparecem na conferência, ao lado da aplicação, para a pessoa ver as datas.
 * Módulo puro, testado em tests/importar-rf.test.mjs com arquivos fictícios.
 */

import { TIPOS_RF, curva, valorEm, motorDaAplicacao } from './carteira-rf.js';
import { norm, lerNum, lerDataCelula } from './importar.js';
import { lerTaxa } from '../app/js/taxa.js';

const fin = Number.isFinite;
const r2 = (x) => Math.round(x * 100) / 100;
const q6 = (x) => +x.toFixed(6);

/** Prefixo do produto da B3 ("CDB - ...") → tipo da carteira. O que não está aqui entra como OUTRO. */
export const TIPO_DO_PREFIXO = {
  CDB: 'CDB', LCI: 'LCI', LCA: 'LCA', LC: 'LC', RDB: 'RDB', LF: 'LF', LFS: 'LF', LFSC: 'LF', LFSN: 'LF', LFV: 'LF',
  CRI: 'CRI', CRA: 'CRA', DEB: 'DEB', DEBENTURE: 'DEB', DEBENTURES: 'DEB', LIG: 'LIG', LCD: 'LCD',
};
/** Os que entram pela taxa (com a data de emissão como aplicação). Debênture, CRI e CRA entram pelo valor de hoje. */
export const BANCARIOS = new Set(['CDB', 'LCI', 'LCA', 'LC', 'RDB', 'LF', 'LIG', 'LCD']);

/** Indexador da B3 ("DI", "IPCA", "PREFIXADO") → o da curva. SELIC, IGP-M e o resto: sem curva aqui. */
export function ixDoIndexador(txt) {
  const t = norm(txt).replace(/[^a-z+]/g, '');
  if (!t) return null;
  if (/^(di|cdi)/.test(t)) return 'cdi';
  if (/^ipca/.test(t)) return 'ipca+';
  if (/^pre/.test(t)) return 'pre';
  return null;
}
const IX_DA_TAXA = { 'CDI%': 'cdi', 'CDI+': 'cdi+', 'IPCA+': 'ipca+', Pré: 'pre' };
/** Coluna de taxa, se a planilha trouxer ("110% CDI", "IPCA + 6,5%"): { ix, taxa } ou null. IGP-M não entra. */
function taxaDaColuna(txt, ix) {
  if (!txt || /IGP/i.test(txt)) return null;
  const conhecido = { cdi: 'CDI%', 'ipca+': 'IPCA+', pre: 'Pré' }[ix] || null;
  const p = lerTaxa(txt, conhecido);
  const ixT = p && IX_DA_TAXA[p.indexador];
  return ixT && fin(p.taxa) ? { ix: ixT, taxa: p.taxa } : null;
}

/* ------------------------------------------------------------ Tesouro */

// Nomes antigos dos títulos, que extrato de corretora ainda usa.
const NOMES_ANTIGOS = [
  [/^ltn\b/, 'tesouro prefixado'], [/^ntn-?f\b/, 'tesouro prefixado com juros semestrais'], [/^lft\b/, 'tesouro selic'],
  [/^ntn-?b princ/, 'tesouro ipca+'], [/^ntn-?b\b/, 'tesouro ipca+ com juros semestrais'], [/^ntn-?c\b/, 'tesouro igpm+ com juros semestrais'],
];
// O ano do nome do Educa+ e do Renda+ é o do começo dos pagamentos, não o do vencimento.
const ANOS_ATE_VENCER = { 'tesouro educa+': 4, 'tesouro renda+ aposentadoria extra': 19 };

/** Chave do título em historico/tesouro.json ("Tipo|vencimento") pelo produto e pelo vencimento da B3, ou null. */
export function tituloDoTesouro(produto, venc, tesouro) {
  if (!tesouro?.titulos) return null;
  let nome = norm(produto).replace(/\s*\d{4}\s*$/, '').trim();
  const ano = Number(/(\d{4})\s*$/.exec(norm(produto))?.[1]) || null;
  for (const [re, x] of NOMES_ANTIGOS) if (re.test(nome)) { nome = x; break; }
  const doTipo = Object.entries(tesouro.titulos).filter(([, x]) => norm(x.tipo) === nome);
  if (venc) {
    const exato = doTipo.filter(([, x]) => x.venc === venc);
    if (exato.length === 1) return exato[0][0];
  }
  if (ano) {
    const vencAno = ano + (ANOS_ATE_VENCER[nome] || 0);
    const peloAno = doTipo.filter(([, x]) => Number(x.venc.slice(0, 4)) === vencAno);
    if (peloAno.length === 1 && (!venc || venc.slice(0, 4) === peloAno[0][1].venc.slice(0, 4))) return peloAno[0][0];
  }
  return null;
}

/** PU do título na data (o último até ela): `campo` 'v' (venda, o de resgate) ou 'c' (compra). */
export function puEm(titulo, datas, dt, campo = 'v') {
  const arr = titulo[campo] || titulo.v;
  for (let k = arr.length - 1; k >= 0; k--) {
    const d = datas[titulo.i + k];
    if (d && d <= dt && fin(arr[k]) && arr[k] > 0) return arr[k];
  }
  return null;
}

/**
 * Data estimada da compra pelo preço médio: o último pregão até `ate` em que o PU de compra (o de venda, quando
 * o título não estava à venda) cruzou o preço médio, ou fechou nele; sem cruzamento, o pregão de preço mais
 * perto (`cruzou: false`: título comprado antes do começo da série, que fica no primeiro dia dela).
 */
export function estimarCompraTd(titulo, datas, pm, ate) {
  const d = []; const p = [];
  for (let k = 0; k < titulo.v.length; k++) {
    const dt = datas[titulo.i + k];
    if (!dt || (ate && dt > ate)) continue;
    const x = titulo.c?.[k] > 0 ? titulo.c[k] : titulo.v[k];
    if (fin(x) && x > 0) { d.push(dt); p.push(x); }
  }
  if (!d.length || !(pm > 0)) return null;
  for (let k = d.length - 1; k >= 0; k--) {
    const b = p[k] - pm;
    if (b === 0) return { dt: d[k], cruzou: true };
    if (k > 0) { const a = p[k - 1] - pm; if (a !== 0 && (a < 0) !== (b < 0)) return { dt: d[k], cruzou: true }; }
  }
  let melhor = 0;
  for (let k = 1; k < d.length; k++) if (Math.abs(p[k] - pm) < Math.abs(p[melhor] - pm)) melhor = k;
  return { dt: d[melhor], cruzou: false };
}

/* ------------------------------------------------------------ curva */

/** Valor aplicado que, pela taxa, chega a `valorHoje` na `data`: valorHoje dividido pelo fator da curva. */
export function aplicadoPelaTaxa({ dt, ix, taxa, venc }, valorHoje, data, fontes) {
  const s = curva({ dt, ix, taxa, venc }, { cdi: fontes.cdi, ipca: fontes.ipca, ate: data });
  const u = valorEm(s, data);
  return u > 0 ? valorHoje / u : null;
}

/** Quantidade (títulos, unidades da curva ou cotas) e valor de uma aplicação da carteira na data. */
export function valorDoItemEm(it, data, fontes) {
  const m = motorDaAplicacao(it, { cdi: fontes.cdi, ipca: fontes.ipca, tesouro: fontes.tesouro, ate: data });
  if (m.erro) return null;
  const qtd = m.custo.filter((x) => x.dt <= data).reduce((s, x) => s + (x.tipo === 'venda' ? -x.qtd : x.qtd), 0);
  const u = valorEm(m.serie, data);
  return { qtd, valor: fin(u) ? qtd * u : null };
}
const ultimoEvento = (it) => [it.dt, ...(it.mov || []).map((m) => m.dt)].sort().pop();

/* ------------------------------------------------------------ instituição */

const COMUNS = new Set(['banco', 'corretora', 'de', 'do', 'da', 'dos', 'das', 'e', 'sa', 's', 'a', 'cctvm', 'dtvm', 'ctvm', 'ltda', 'investimentos', 'valores', 'titulos', 'mobiliarios', 'cambio', 'distribuidora', 'financeira', 'instituicao']);
const palavras = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !COMUNS.has(w));
/** Mesma instituição? `estrito`: o mesmo texto (o que a B3 escreveu); senão, uma palavra em comum, ou uma das duas sem nome. */
function mesmaInst(a, b, estrito = false) {
  if (estrito) return norm(a) === norm(b);
  const x = palavras(a); const y = palavras(b);
  return !x.length || !y.length || x.some((w) => y.includes(w));
}

/* ------------------------------------------------------------ plano */

const ehProdutoRf = (p) => /^(tesouro|ltn|lft|ntn)\b/.test(norm(p)) || !!TIPO_DO_PREFIXO[norm(String(p || '').split(' - ')[0]).toUpperCase().replace(/[^A-Z]/g, '')];

/**
 * Plano do Tesouro e da renda fixa, linha a linha da posição.
 *
 * @param o.carteira    a carteira de hoje ({ rf })
 * @param o.extraidos   saídas de `extrair` (research/importar.js): `rf`, `movimentos` e `dataPosicao` de cada arquivo
 * @param o.fontes      { cdi, ipca, tesouro }, os mesmos da conta da carteira
 * @param o.hoje        data de hoje (ISO)
 * @param o.dataPadrao  data da posição quando o nome do arquivo não traz (a tela pergunta)
 * @param o.posicaoDe   (id) → { qtd, custo } da aplicação na carteira hoje, para o preço da compra a mais
 * @param o.brl, o.dataBr, o.qtdTxt  formatação das observações
 * @returns { linhas, semData, temTd, temRf }
 */
export function planejarRf({
  carteira, extraidos, fontes = {}, hoje, dataPadrao, posicaoDe = () => null,
  brl = (v) => `R$ ${v.toFixed(2)}`, dataBr = (d) => d.split('-').reverse().join('/'), qtdTxt = (q) => String(+q.toFixed(4)),
}) {
  // A linha mais nova de cada aplicação (chave: código e instituição), somada dentro do mesmo arquivo.
  const porChave = new Map();
  let semData = false;
  const datasTd = []; const datasRf = [];
  extraidos.forEach((x, ordem) => {
    for (const c of x.abasRf || []) (c === 'TD' ? datasTd : datasRf).push(x.dataPosicao || dataPadrao || hoje);
    for (const r of x.rf || []) {
      if (!x.dataPosicao) semData = true;
      const D = x.dataPosicao || dataPadrao || hoje;
      const k = `${r.classe}|${r.cod || norm(r.produto)}|${norm(r.inst)}`;
      const atual = porChave.get(k);
      if (atual && atual.ordem === ordem && atual.D === D) {
        atual.qtd += r.qtd; atual.valor += r.valor;
        if (r.aplicado) atual.aplicado = (atual.aplicado || 0) + r.aplicado;
        continue;
      }
      if (!atual || D > atual.D || (D === atual.D && ordem > atual.ordem)) porChave.set(k, { ...r, D, ordem, k });
      if (!x.abasRf) (r.classe === 'TD' ? datasTd : datasRf).push(D);
    }
  });
  const movsRf = extraidos.flatMap((x) => x.movimentos || []).filter((m) => ehProdutoRf(m.produto));
  const movsDe = (r) => {
    const alvo = norm(r.produto); const cod = r.cod ? norm(r.cod) : null;
    return movsRf.filter((m) => { const p = norm(m.produto); return (p === alvo || (cod && p.includes(cod))) && mesmaInst(m.inst, r.inst); })
      .slice(0, 8).map((m) => ({ dt: m.dt, mov: m.mov, sentido: m.sentido, qtd: m.qtd, preco: m.preco, valor: m.valor }));
  };

  const lista = carteira?.rf || [];
  const usados = new Set();
  const linhas = [];
  const tesouro = fontes.tesouro;

  function linhaTd(r) {
    const base = { k: r.k, classe: 'TD', tipo: 'TD', nome: r.produto, produto: r.produto, inst: r.inst, cod: r.cod, venc: r.venc, qtd: r.qtd, valorB3: r.valor, aplicado: r.aplicado, D: r.D, movs: movsDe(r) };
    const chave = tituloDoTesouro(r.produto, r.venc, tesouro);
    if (!chave) return { ...base, acoes: ['pular'], acao: 'pular', alerta: true, motivo: tesouro ? 'título que não achei no preço do Tesouro pelo nome e pelo vencimento' : 'sem os preços do Tesouro: recarregue a página e importe de novo' };
    const t = tesouro.titulos[chave];
    const pm = r.aplicado > 0 ? r.aplicado / r.qtd : null;
    const pu = puEm(t, tesouro.datas, r.D, 'v');
    const nossa = pu ? pu * r.qtd : null;
    Object.assign(base, { td: chave, venc: t.venc, pm, estimada: pm ? estimarCompraTd(t, tesouro.datas, pm, r.D) : null, conferencia: nossa ? { nossa, b3: r.valor } : null });
    const longe = nossa && Math.abs(nossa / r.valor - 1) > 0.05;
    const avisoLonge = longe ? `pelo preço do Tesouro, ${qtdTxt(r.qtd)} ${r.qtd === 1 ? 'título vale' : 'títulos valem'} ${brl(nossa)} em ${dataBr(r.D)} e a B3 mostra ${brl(r.valor)}: confira se é este título` : null;

    const ex = lista.find((it) => !usados.has(it.id) && it.tipo === 'TD' && it.orig === 'b3' && (it.cod && r.cod ? it.cod === r.cod : it.td === chave) && mesmaInst(it.inst, r.inst, true))
      || lista.find((it) => !usados.has(it.id) && it.tipo === 'TD' && it.orig !== 'b3' && it.td === chave && mesmaInst(it.inst, r.inst));
    if (ex) {
      usados.add(ex.id);
      const comum = { ...base, existente: ex.id, alerta: !!longe };
      if (ex.orig !== 'b3') return { ...comum, acoes: ['manter', 'substituir', 'acrescentar'], acao: 'manter', motivo: avisoLonge || 'parece ser o título lançado à mão: fica o seu, para não contar duas vezes' };
      const atual = valorDoItemEm(ex, r.D, { tesouro });
      const q1 = atual?.qtd;
      if (!fin(q1) || Math.abs(q1 - r.qtd) <= 0.0005) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: avisoLonge || 'já está na carteira' };
      if (r.D <= ultimoEvento(ex)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `a carteira tem ${qtdTxt(q1)} títulos e movimento depois de ${dataBr(r.D)}, a data desta posição` };
      const dq = r.qtd - q1;
      let mov;
      if (dq > 0) {
        const puC = puEm(t, tesouro.datas, r.D, 'c') || pu;
        const custo1 = posicaoDe(ex.id)?.custo;
        let preco = r.aplicado > 0 && fin(custo1) ? (r.aplicado - custo1) / dq : null;
        if (!(preco > 0) || (puC && Math.abs(preco / puC - 1) > 0.3)) preco = puC;
        mov = { dt: r.D, tipo: 'aporte', qtd: q6(dq), valor: r2(dq * preco) };
      } else mov = { dt: r.D, tipo: 'resgate', qtd: q6(-dq), valor: r2(-dq * (pu || 0)) };
      return { ...comum, movsNovos: [mov], acoes: ['ajustar', 'substituir', 'manter'], acao: 'ajustar', motivo: `a B3 tem ${qtdTxt(r.qtd)} e a carteira ${qtdTxt(q1)}: ${dq > 0 ? 'compra' : 'resgate'} de ${qtdTxt(Math.abs(dq))} na data da posição` };
    }
    if (longe) return { ...base, acoes: ['pular', 'importar'], acao: 'pular', alerta: true, motivo: avisoLonge };
    return { ...base, acoes: ['importar', 'pular'], acao: 'importar', precisaPm: !pm, motivo: pm ? null : 'a posição veio sem o valor aplicado: informe o preço médio' };
  }

  function linhaRf(r) {
    const pre = norm(r.prefixo).toUpperCase().replace(/[^A-Z]/g, '');
    const tipo = TIPO_DO_PREFIXO[pre] || 'OUTRO';
    const ix = ixDoIndexador(r.indexador);
    const podeTaxa = BANCARIOS.has(tipo) && !!ix;
    const daColuna = podeTaxa ? taxaDaColuna(r.taxaTxt, ix) : null;
    const nome = tipo === 'OUTRO' ? r.produto : [TIPOS_RF[tipo].nome, r.emissor].filter(Boolean).join(' ');
    const base = {
      k: r.k, classe: 'RF', tipo, nome, produto: r.produto, inst: r.inst, cod: r.cod, emissor: r.emissor, venc: r.venc, emissao: r.emissao,
      qtd: r.qtd, valorB3: r.valor, D: r.D, ix: daColuna?.ix || ix, taxa: daColuna?.taxa ?? null, dtAplicacao: r.aplicacao || r.emissao || null, podeTaxa, movs: movsDe(r),
    };
    if (r.venc && r.venc <= r.D) return { ...base, acoes: ['pular'], acao: 'pular', motivo: `venceu em ${dataBr(r.venc)}` };
    const porValor = !podeTaxa ? (['DEB', 'CRI', 'CRA'].includes(tipo) ? 'debênture, CRI e CRA entram pelo valor de hoje da B3: pagam juros e amortizam no caminho, o que a curva daqui não acompanha'
      : tipo === 'OUTRO' ? `tipo que a carteira não acompanha (${r.prefixo || 'sem prefixo'}): entra pelo valor de hoje, como outro investimento`
        : `indexador ${r.indexador || 'não informado'}: entra pelo valor de hoje da B3`) : null;

    const ex = lista.find((it) => !usados.has(it.id) && it.tipo !== 'TD' && it.orig === 'b3' && (it.cod && r.cod ? it.cod === r.cod : it.tipo === tipo && norm(it.emissor) === norm(r.emissor) && it.venc === r.venc) && mesmaInst(it.inst, r.inst, true))
      || lista.find((it) => !usados.has(it.id) && it.orig !== 'b3' && it.tipo === tipo && it.emissor && norm(it.emissor) === norm(r.emissor) && (!r.venc || !it.venc || it.venc === r.venc) && mesmaInst(it.inst, r.inst));
    if (!ex) return { ...base, acoes: ['importar', 'pular'], acao: 'importar', motivo: porValor };
    usados.add(ex.id);
    const comum = { ...base, existente: ex.id };
    if (ex.orig !== 'b3') return { ...comum, acoes: ['manter', 'substituir', 'acrescentar'], acao: 'manter', motivo: 'parece ser a aplicação lançada à mão: fica a sua, para não contar duas vezes' };
    if (r.D <= ultimoEvento(ex)) return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `já está na carteira, com movimento em ${dataBr(ultimoEvento(ex))} ou depois` };
    const atual = valorDoItemEm(ex, r.D, fontes);
    if (ex.ix) {
      // Pela taxa: quantidade menor é resgate da fração; a curva daqui é conferida contra o valor novo da B3.
      if (ex.qb3 > 0 && Math.abs(ex.qb3 - r.qtd) > 1e-6 && atual?.valor > 0) {
        const mov = r.qtd < ex.qb3 ? { dt: r.D, tipo: 'resgate', valor: r2(atual.valor * (1 - r.qtd / ex.qb3)) } : { dt: r.D, tipo: 'aporte', valor: r2(r.valor * (r.qtd - ex.qb3) / r.qtd) };
        return { ...comum, movsNovos: [mov], qb3Novo: r.qtd, acoes: ['ajustar', 'substituir', 'manter'], acao: 'ajustar', motivo: `a quantidade na B3 passou de ${qtdTxt(ex.qb3)} para ${qtdTxt(r.qtd)}: ${mov.tipo === 'resgate' ? 'resgate' : 'aplicação'} de ${brl(mov.valor)} na data da posição` };
      }
      const deriva = atual?.valor > 0 ? atual.valor / r.valor - 1 : null;
      if (fin(deriva) && Math.abs(deriva) > 0.01) return { ...comum, alerta: true, acoes: ['manter', 'substituir'], acao: 'manter', motivo: `pela taxa daqui vale ${brl(atual.valor)} e a B3 mostra ${brl(r.valor)} em ${dataBr(r.D)}: confira a taxa e a data da aplicação (no ✎ do cartão)` };
      return { ...comum, acoes: ['manter', 'substituir'], acao: 'manter', motivo: 'já está na carteira, e a curva daqui bate com a B3' };
    }
    // Pelo valor de hoje: o valor das cotas que havia vai para o da B3; a diferença de quantidade é resgate ou aplicação.
    const q1 = ex.qb3 > 0 ? ex.qb3 : r.qtd;
    const unit = r.valor / r.qtd;
    const movs = [{ dt: r.D, tipo: 'valor', valor: r2(q1 * unit) }];
    if (r.qtd < q1 - 1e-9) movs.push({ dt: r.D, tipo: 'resgate', valor: r2((q1 - r.qtd) * unit) });
    else if (r.qtd > q1 + 1e-9) movs.push({ dt: r.D, tipo: 'aporte', valor: r2((r.qtd - q1) * unit) });
    const extra = movs[1] ? `, com ${movs[1].tipo === 'resgate' ? 'resgate' : 'aplicação'} de ${brl(movs[1].valor)} (a quantidade foi de ${qtdTxt(q1)} para ${qtdTxt(r.qtd)})` : '';
    return { ...comum, movsNovos: movs, qb3Novo: r.qtd, acoes: ['atualizar', 'substituir', 'manter'], acao: 'atualizar', motivo: `pelo valor de hoje: vai para ${brl(r.valor)}, o da B3 de ${dataBr(r.D)}${extra}` };
  }

  for (const r of porChave.values()) linhas.push(r.classe === 'TD' ? linhaTd(r) : linhaRf(r));

  // Importado antes e ausente da posição nova (só quando a posição traz a aba daquela classe).
  const ultima = (ds) => (ds.length ? ds.sort().pop() : null);
  const fimTd = ultima([...datasTd]); const fimRf = ultima([...datasRf]);
  for (const it of lista) {
    if (usados.has(it.id) || it.orig !== 'b3') continue;
    const D = it.tipo === 'TD' ? fimTd : fimRf;
    if (!D || (it.venc && it.venc <= D) || ultimoEvento(it) >= D) continue;
    const atual = valorDoItemEm(it, D, fontes);
    if (!atual || !(atual.qtd > 1e-9) || !(atual.valor > 0)) continue;
    const nome = it.nome || (it.tipo === 'TD' ? (tesouro?.titulos?.[it.td]?.nome || it.td) : [TIPOS_RF[it.tipo]?.nome, it.emissor].filter(Boolean).join(' '));
    const resgate = it.tipo === 'TD' ? { dt: D, tipo: 'resgate', qtd: q6(atual.qtd), valor: r2(atual.valor) } : { dt: D, tipo: 'resgate', valor: r2(atual.valor) };
    linhas.push({ k: `fora|${it.id}`, classe: it.tipo === 'TD' ? 'TD' : 'RF', tipo: it.tipo, nome, inst: it.inst, fora: true, existente: it.id, D, valorB3: null, movs: [], movsNovos: [resgate], acoes: ['manter', 'resgatar'], acao: 'manter', motivo: `está na carteira e não aparece na posição da B3 de ${dataBr(D)}: se foi resgatada, escolha resgatar (sai por ${brl(atual.valor)})` });
  }
  linhas.sort((a, b) => Number(a.classe !== 'TD') - Number(b.classe !== 'TD') || Number(!!a.fora) - Number(!!b.fora) || Number(!!a.alerta) - Number(!!b.alerta) || a.nome.localeCompare(b.nome));
  return { linhas, semData, temTd: datasTd.length > 0, temRf: datasRf.length > 0 };
}

/* ------------------------------------------------------------ aplicar */

const IX_VALIDOS = new Set(['cdi', 'cdi+', 'ipca+', 'pre']);
/** Aplicação nova a partir da linha e do que a pessoa digitou ({ pm } no Tesouro; { ix, taxa, dt } na renda fixa). */
function montarItem(L, ent, fontes) {
  const comuns = { ...(L.inst ? { inst: L.inst.slice(0, 80) } : {}), ...(L.cod ? { cod: L.cod } : {}), orig: 'b3' };
  if (L.classe === 'TD') {
    const digitado = ent.pm != null && String(ent.pm).trim() !== '' ? lerNum(String(ent.pm).replace(/R\$/g, '')) : NaN;
    const pm = digitado > 0 ? digitado : L.pm;
    if (!(pm > 0)) return { erro: 'informe o preço médio (o valor pago por título)' };
    const t = fontes.tesouro?.titulos?.[L.td];
    if (!t) return { erro: 'sem o preço do Tesouro para este título' };
    const est = pm === L.pm && L.estimada ? L.estimada : estimarCompraTd(t, fontes.tesouro.datas, pm, L.D);
    if (!est) return { erro: 'sem preço do título para estimar a data da compra' };
    return { item: { tipo: 'TD', td: L.td, dt: est.dt, qtd: L.qtd, preco: q6(pm), venc: t.venc, nome: L.produto.slice(0, 60), est: 1, ...comuns } };
  }
  const extra = { ...(L.emissor ? { emissor: L.emissor.slice(0, 60) } : {}), ...(L.venc ? { venc: L.venc } : {}), qb3: L.qtd, ...comuns };
  const taxaTxt = ent.taxa != null ? String(ent.taxa).trim() : L.taxa != null ? String(L.taxa) : '';
  if (L.podeTaxa && taxaTxt) {
    const taxa = lerNum(taxaTxt.replace(/%/g, ''));
    const ix = IX_VALIDOS.has(ent.ix) ? ent.ix : L.ix;
    if (!IX_VALIDOS.has(ix)) return { erro: 'escolha o rendimento (% do CDI, CDI +, IPCA + ou prefixado)' };
    if (!fin(taxa) || taxa < 0 || taxa > 1000) return { erro: 'a taxa é um número, como 110 (110% do CDI) ou 6,5 (IPCA + 6,5%)' };
    if (ix === 'cdi' && taxa < 10) return { erro: 'em % do CDI a taxa é o percentual (110 para 110% do CDI); para CDI + taxa, escolha "CDI +"' };
    const dt = ent.dt ? lerDataCelula(ent.dt) : L.dtAplicacao;
    if (!dt) return { erro: 'informe a data da aplicação' };
    if (dt >= L.D) return { erro: `a data da aplicação tem de ser antes da posição (${L.D.split('-').reverse().join('/')})` };
    if (L.venc && dt >= L.venc) return { erro: 'a data da aplicação tem de ser antes do vencimento' };
    if (!fontes.cdi?.datas?.length) return { erro: 'sem a série do CDI: recarregue a página' };
    if (ix === 'ipca+' && !fontes.ipca?.length) return { erro: 'sem a série do IPCA: recarregue a página' };
    const aplicado = aplicadoPelaTaxa({ dt, ix, taxa, venc: L.venc }, L.valorB3, L.D, fontes);
    if (!(aplicado > 0)) return { erro: 'não deu para fazer a conta da curva' };
    return { item: { tipo: L.tipo, dt, ix, taxa, valor: r2(aplicado), ...extra } };
  }
  return { item: { tipo: L.tipo, dt: L.D, valor: r2(L.valorB3), ...(L.tipo === 'OUTRO' ? { nome: L.produto.slice(0, 60) } : {}), ...extra } };
}

/**
 * Aplica o plano: `escolhas[k]` = 'importar' | 'acrescentar' | 'substituir' | 'ajustar' | 'atualizar' | 'resgatar' |
 * 'manter' | 'pular'; `entradas[k]` = o que a pessoa digitou na linha. Devolve a lista nova de aplicações (ids
 * novos em sequência, `rf<n>`), o resumo e os erros (com erro, a tela não grava nada).
 */
export function aplicarRf(carteira, plano, escolhas = {}, entradas = {}, { fontes = {} } = {}) {
  let lista = (carteira?.rf || []).map((x) => ({ ...x, ...(x.mov ? { mov: [...x.mov] } : {}) }));
  let n = Math.max(0, ...lista.map((x) => Number(String(x.id).slice(2)) || 0));
  const resumo = { novas: 0, substituidas: 0, atualizadas: 0, resgatadas: 0 };
  const erros = [];
  for (const L of plano?.linhas || []) {
    const a = escolhas[L.k] || L.acao;
    if (!L.acoes.includes(a) || a === 'manter' || a === 'pular') continue;
    if (a === 'importar' || a === 'acrescentar' || a === 'substituir') {
      const r = montarItem(L, entradas[L.k] || {}, fontes);
      if (r.erro) { erros.push(`${L.nome}: ${r.erro}.`); continue; }
      if (a === 'substituir' && L.existente) { lista = lista.map((x) => (x.id === L.existente ? { ...r.item, id: x.id } : x)); resumo.substituidas++; } else { lista.push({ ...r.item, id: `rf${++n}` }); resumo.novas++; }
      continue;
    }
    // ajustar, atualizar, resgatar: os movimentos da linha entram na aplicação que já está na carteira.
    lista = lista.map((x) => (x.id === L.existente ? { ...x, mov: [...(x.mov || []), ...L.movsNovos], ...(L.qb3Novo ? { qb3: L.qb3Novo } : {}) } : x));
    if (a === 'resgatar') resumo.resgatadas++; else resumo.atualizadas++;
  }
  return { rf: lista, resumo, erros };
}
