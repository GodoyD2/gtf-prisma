// Aluguel e opções de cada papel do site, num arquivo por papel (historico/derivados/<TICKER>.json),
// que a página da ação baixa só quando abre.
//
//   npm run derivados              refaz a pasta a partir de cache/aluguel.json e cache/opcoes.json
//   DERIVADOS_SAIDA=<pasta>        grava em outra pasta (ensaio)
//
// Papéis: os do pacote do site (a regra `doSite` de scripts/_site-regras.mjs: ação, unit e BDR com
// liquidez de R$ 200 mil por dia). A pasta sobe no deploy pela GERADOS_PASTAS (historico/), e é
// gravada ao lado e trocada no fim, como a do histórico de preço: rodada que falha deixa a anterior.
//
// Dias para cobrir = saldo alugado x preço / liquidez média diária do universo (R$): quantos pregões
// de volume médio seriam precisos para devolver tudo o que está alugado.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { doSite } from './_site-regras.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA = process.env.DERIVADOS_SAIDA ? path.resolve(process.env.DERIVADOS_SAIDA) : path.join(RAIZ, 'historico', 'derivados');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const ler = (nome) => { try { return JSON.parse(fs.readFileSync(path.join(CACHE, nome), 'utf8')); } catch { return null; } };

/** A mesma regra do site-dados: só tem página quem entra no pacote do site. */
export { doSite };

/**
 * Em aberto e descoberto de cada papel, dia a dia, do arquivo dados/opcoes/<data>.json (pedido do dono,
 * 18/11/2026: o gráfico da seção Opções, com a troca entre compra e venda). Uma linha por pregão:
 * [data, em aberto da compra, descoberto da compra, em aberto da venda, descoberto da venda]. O dia que só tem
 * o formato antigo (sem o descoberto) entra com o descoberto vazio, e o gráfico quebra a linha nele.
 */
export const COLUNAS_HIST_OPCOES = ['d', 'emAbertoC', 'descobertoC', 'emAbertoP', 'descobertoP'];
export function historicoDasOpcoes(dias) {
  const por = {};
  for (const dia of [...dias].sort((a, b) => String(a.data).localeCompare(String(b.data)))) {
    const I = Object.fromEntries((dia.colunas || []).map((k, i) => [k, i]));
    if (I.emAberto === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(String(dia.data))) continue;
    for (const [objeto, t] of Object.entries(dia.papeis || {})) {
      const de = (tipo, k) => (I[k] === undefined || !Array.isArray(t[tipo]) || !fin(t[tipo][I[k]]) ? null : t[tipo][I[k]]);
      (por[objeto] ||= []).push([dia.data, de('C', 'emAberto'), de('C', 'descoberto'), de('P', 'emAberto'), de('P', 'descoberto')]);
    }
  }
  return por;
}

/** O arquivo de um papel, ou null quando não há nem aluguel nem opções. */
export function arquivoDoPapel(l, aluguel, opcoes, histOpcoes = null) {
  const al = aluguel?.papeis?.[l.ticker] || null;
  const op = opcoes?.papeis?.[l.ticker] || null;
  if (!al && !op) return null;
  const dias = al && fin(al.saldo) && fin(l.preco) && fin(l.liquidez) && l.liquidez > 0 ? Math.round((al.saldo * l.preco / l.liquidez) * 10) / 10 : null;
  return {
    t: l.ticker,
    aluguel: al ? {
      d: al.d, saldo: al.saldo, valor: al.valor, taxa: al.taxa, contratosDia: al.contratosDia, novosDia: al.novosDia,
      float: al.float, pctFloat: fin(al.pctFloat) ? Math.round(al.pctFloat * 1e5) / 1e5 : null, diasParaCobrir: dias, serie: al.serie,
    } : null,
    opcoes: op ? {
      d: opcoes.d, dPosicoes: opcoes.dPosicoes, dCadastro: opcoes.dCadastro, preco: op.preco, resumo: op.resumo, colunas: opcoes.colunas, venc: op.venc,
      ...(histOpcoes?.[l.ticker]?.length ? { hist: { colunas: COLUNAS_HIST_OPCOES, linhas: histOpcoes[l.ticker] } } : {}),
    } : null,
  };
}

/** Mesmo dia do mês anterior, no último dia dele quando não existe (31/03 vira 28/02). */
export const umMesAntes = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  const ano = m === 1 ? a - 1 : a;
  const mes = m === 1 ? 12 : m - 1;
  const fim = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${ano}-${String(mes).padStart(2, '0')}-${String(Math.min(d, fim)).padStart(2, '0')}`;
};

/**
 * Ranking das mais alugadas (historico/derivados/ranking-aluguel.json, página #/alugadas do site, desde
 * 18/11/2026, pedido do dono). Ação e unit do site com free float declarado, uma linha por empresa (o papel
 * principal do universo: a PETR4 não soma a PETR3), com os MESMOS números da seção Aluguel da página da
 * ação, porque sai de `arquivoDoPapel`.
 * - Papel com desdobramento, grupamento ou bonificação depois da data do free float fica de fora: o float
 *   estaria em outra escala, e no ranking o erro sobe para o topo da lista.
 * - A variação de um mês é em PONTOS do free float (saldo de hoje menos o de um mês antes, sobre o float de
 *   hoje), não em % do saldo, que explode em base pequena (0,01% para 0,5% daria +4.900%). A referência é o
 *   último pregão do arquivo até um mês antes; sem ele, o primeiro pregão do arquivo (`ref` diz qual). Evento
 *   societário entre a referência e hoje deixa a variação em branco.
 */
export function rankingDoAluguel(universo, aluguel, eventos = {}) {
  const d = aluguel?.ultimo;
  if (!d) return null;
  const dias = aluguel.dias || [];
  const alvo = umMesAntes(d);
  const ref = [...dias].reverse().find((x) => x <= alvo) || dias[0] || null;
  const linhas = [];
  let foraPorEvento = 0;
  for (const l of Object.values(universo?.empresas || {})) {
    if (!doSite(l) || !l.ticker || l.tipo === 'bdr') continue;
    const al = aluguel.papeis?.[l.ticker];
    if (!al || al.d !== d || !fin(al.pctFloat) || !(al.float?.qtd > 0)) continue;
    const evs = eventos[l.ticker] || [];
    if (evs.some((e) => e.dt > (al.float.data || '') && e.dt <= d)) { foraPorEvento++; continue; }
    const a = arquivoDoPapel(l, aluguel, null).aluguel;
    const base = ref && ref < d ? (al.serie || []).find((x) => x[0] === ref) : null;
    const semEvento = !evs.some((e) => e.dt > ref && e.dt <= d);
    const var1m = base && fin(base[1]) && fin(al.saldo) && semEvento ? Math.round(((al.saldo - base[1]) / al.float.qtd) * 1e5) / 1e5 : null;
    linhas.push({ t: l.ticker, pct: a.pctFloat, taxa: fin(a.taxa?.media) ? Math.round(a.taxa.media * 1e5) / 1e5 : null, saldo: a.saldo, valor: fin(a.valor) ? Math.round(a.valor) : null, dias: a.diasParaCobrir, var1m });
  }
  linhas.sort((x, y) => y.pct - x.pct);
  return { d, ref: ref && ref < d ? ref : null, foraPorEvento, linhas };
}

function principal() {
  const universo = ler('universo.json');
  if (!universo?.empresas) throw new Error('sem cache/universo.json');
  const aluguel = ler('aluguel.json');
  const opcoes = ler('opcoes.json');
  const eventos = ler('simulador-eventos.json')?.series || {};
  if (!aluguel && !opcoes) throw new Error('sem cache/aluguel.json nem cache/opcoes.json (rode npm run aluguel e npm run opcoes)');
  const pastaDias = path.join(RAIZ, 'dados', 'opcoes');
  const dias = fs.existsSync(pastaDias) ? fs.readdirSync(pastaDias).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .map((n) => { try { return JSON.parse(fs.readFileSync(path.join(pastaDias, n), 'utf8')); } catch { return null; } }).filter(Boolean) : [];
  const histOpcoes = historicoDasOpcoes(dias);
  const nova = `${PASTA}.parcial`;
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  let n = 0; let comAluguel = 0; let comOpcoes = 0; let bytes = 0;
  // As segundas classes (PETR3 ao lado da PETR4, cache/universo-classes.json) também têm página desde 24/11/2026.
  const classes = Object.values(ler('universo-classes.json')?.classes || {});
  for (const l of [...Object.values(universo.empresas), ...classes]) {
    if (!doSite(l) || !l.ticker) continue;
    const arq = arquivoDoPapel(l, aluguel, opcoes, histOpcoes);
    if (!arq) continue;
    const texto = JSON.stringify({ ...arq, geradoEm: new Date().toISOString() });
    fs.writeFileSync(path.join(nova, `${l.ticker}.json`), texto);
    n++; bytes += texto.length; if (arq.aluguel) comAluguel++; if (arq.opcoes) comOpcoes++;
  }
  // O ranking entra na pasta nova, antes da troca: escrito depois, sumiria na rodada seguinte.
  const ranking = aluguel ? rankingDoAluguel(universo, aluguel, eventos) : null;
  if (ranking) fs.writeFileSync(path.join(nova, 'ranking-aluguel.json'), JSON.stringify({ ...ranking, geradoEm: new Date().toISOString() }));
  const velha = `${PASTA}.velha`;
  fs.rmSync(velha, { recursive: true, force: true });
  if (fs.existsSync(PASTA)) fs.renameSync(PASTA, velha);
  fs.renameSync(nova, PASTA);
  fs.rmSync(velha, { recursive: true, force: true });
  console.log(`\n  Derivados do site: ${n} papéis (${comAluguel} com aluguel de ${aluguel?.ultimo || '—'}, ${comOpcoes} com opções de ${opcoes?.d || '—'}), ${(bytes / 1e6).toFixed(1)} MB em ${path.relative(RAIZ, PASTA)}`);
  console.log(`  Ranking das mais alugadas: ${ranking ? `${ranking.linhas.length} empresas, variação contra ${ranking.ref || '—'}${ranking.foraPorEvento ? `, ${ranking.foraPorEvento} fora por evento depois do free float` : ''}` : 'sem cache/aluguel.json'}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { principal(); } catch (erro) { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); }
}
