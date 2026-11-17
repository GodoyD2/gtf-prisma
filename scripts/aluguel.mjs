// Aluguel de ações (empréstimo de ativos da B3): quanto de cada papel está alugado e a que taxa.
//
//   npm run aluguel                 busca os pregões que faltam na janela da B3 e refaz cache/aluguel.json
//   ALUGUEL_SAIDA=arquivo.json      grava o resumo em outro lugar (ensaio: o cache de verdade sobe no deploy)
//
// Por que existe: saldo alugado contra o free float diz quanto do papel está vendido a descoberto ou
// emprestado para outra operação, e a taxa diz quanto custa tomar. É fato de mercado, não sinal: a
// tela mostra o número e de onde ele veio, sem dizer o que fazer com ele.
//
// Fonte: Boletim Diário (BDI) da B3, capítulo "Empréstimos de ativos" (arquivos.b3.com.br/bdi), que
// desde 15/12/2025 concentra os dados públicos que ficavam em outras páginas da B3:
//   BTBLendingOpenPosition  posições em aberto do dia: saldo em quantidade, por papel e mercado
//   BTBLoanBalance          empréstimos registrados no dia: contratos, quantidade e taxas
// Pedido: POST /bdi/table/<tabela>/<data>/<data>/<página>/1000, corpo {} (GET devolve a página do
// site; página acima de 1000 linhas é recusada com 400).
//
// Cuidados, todos conferidos em 17/11/2026:
//   - A B3 só serve cerca de um mês para trás (16/10 ainda vinha, 30/09 não). O histórico é o
//     arquivo diário em dados/aluguel/<data>.json: cada rodada repesca os pregões que faltam na
//     janela, e rodada que falha não apaga nada.
//   - As posições trazem uma linha "Total" por papel além das de cada mercado: somar tudo contaria
//     em dobro. Vale a "Total"; sem ela, a soma dos mercados.
//   - A taxa vem em fração ao ano (MGLU3 0,0615 = 6,15% a.a.; PETR4 0,0008 = 0,08% a.a.) e é a
//     mesma nas linhas de todos os mercados do papel. Doador e tomador vieram iguais.
//   - O denominador é o free float POR CLASSE, das ações em circulação que a empresa declara no
//     Formulário de Referência (CVM): PETR3 e PETR4 têm floats muito diferentes. Bate exato com a
//     carteira teórica do Ibovespa em PETR4 e BBAS3; na PETR3 a B3 exclui mais (2,44 bi contra
//     3,48 bi no FRE). Unit entra em ações equivalentes (acoesPorUnit). BDR e ETF não têm float:
//     ficam com saldo e taxa.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_DIAS = path.join(RAIZ, 'dados', 'aluguel');
const SAIDA = process.env.ALUGUEL_SAIDA ? path.resolve(process.env.ALUGUEL_SAIDA) : path.join(RAIZ, 'cache', 'aluguel.json');
const BDI = 'https://arquivos.b3.com.br/bdi/table';
const POR_PAGINA = 1000;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
/** CNPJ só com dígitos e com os 14: o universo guarda o do Banco do Brasil como "191". */
export const cnpj14 = (x) => String(x ?? '').replace(/\D/g, '').padStart(14, '0');

/** Linhas da tabela do BDI como objetos, pelo nome técnico da coluna (TckrSymb, Market...). */
export function linhasDaTabela(tabela) {
  const nomes = (tabela?.columns || []).map((c) => c.name);
  return (tabela?.values || []).map((v) => Object.fromEntries(nomes.map((n, i) => [n, v[i]])));
}

/** Saldo em aberto por papel: a linha "Total" quando existe, senão a soma dos mercados. */
export function lerPosicoes(linhas) {
  const por = {};
  for (const l of linhas) {
    const t = String(l.TckrSymb || '').trim().toUpperCase();
    if (!t || !fin(l.StockBalance)) continue;
    const p = (por[t] ||= { total: null, soma: 0, valorTotal: null, valorSoma: 0 });
    if (String(l.Market).trim() === 'Total') { p.total = l.StockBalance; p.valorTotal = fin(l.Balance) ? l.Balance : null; } else { p.soma += l.StockBalance; p.valorSoma += fin(l.Balance) ? l.Balance : 0; }
  }
  return Object.fromEntries(Object.entries(por).map(([t, p]) => [t, { qtd: p.total ?? p.soma, valor: Math.round((p.valorTotal ?? p.valorSoma) * 100) / 100 }]));
}

/** Empréstimos registrados no dia por papel: soma dos mercados e a taxa do papel (fração ao ano). */
export function lerRegistrados(linhas) {
  const por = {};
  for (const l of linhas) {
    const t = String(l.TckrSymb || '').trim().toUpperCase();
    if (!t) continue;
    const r = (por[t] ||= { contratos: 0, qtd: 0, valor: 0, taxa: null });
    r.contratos += fin(l.QtyCtrctsDay) ? l.QtyCtrctsDay : 0;
    r.qtd += fin(l.ValCtrctsDay) ? l.ValCtrctsDay : 0;
    r.valor += fin(l.BRLValue) ? l.BRLValue : 0;
    if (!r.taxa && fin(l.DnrAvrgRate)) r.taxa = { min: l.DnrMinRate, media: l.DnrAvrgRate, max: l.DnrMaxRate };
  }
  for (const r of Object.values(por)) r.valor = Math.round(r.valor * 100) / 100;
  return por;
}

/** CSV latin1 com ";" de dentro de um zip da CVM, como lista de objetos. */
function csvDoZip(zip, nome) {
  let bruto;
  try { bruto = execFileSync('unzip', ['-p', zip, nome], { maxBuffer: 200 * 1024 * 1024 }).toString('latin1'); } catch { return []; }
  const [cab, ...linhas] = bruto.split(/\r?\n/).filter(Boolean);
  const nomes = cab.split(';');
  return linhas.map((l) => { const c = l.split(';'); return Object.fromEntries(nomes.map((n, i) => [n, c[i]])); });
}

/**
 * Ações em circulação por classe, da última versão do FRE de cada empresa (CNPJ só com dígitos):
 * { on, pn, pna, pnb, ..., data (recebimento da versão) }. Lê o ano corrente e o anterior, e fica o
 * documento mais recente: empresa que ainda não entregou o FRE do ano usa o do ano passado.
 */
export function floatsDoFre(raiz = RAIZ) {
  const por = {};
  const ano = new Date().getFullYear();
  for (const a of [ano - 1, ano]) {
    const zip = path.join(raiz, 'cache', `cvm_fre_${a}.zip`);
    if (!fs.existsSync(zip)) continue;
    const docs = csvDoZip(zip, `fre_cia_aberta_${a}.csv`);
    const recebido = new Map(docs.map((d) => [d.ID_DOC, d.DT_RECEB]));
    const classes = csvDoZip(zip, `fre_cia_aberta_distribuicao_capital_classe_acao_${a}.csv`);
    for (const l of csvDoZip(zip, `fre_cia_aberta_distribuicao_capital_${a}.csv`)) {
      const cnpj = cnpj14(l.CNPJ_Companhia);
      const id = String(l.ID_Documento);
      const data = recebido.get(id) || null;
      const atual = por[cnpj];
      // Documento mais recente vence: recebimento, e no empate a versão.
      if (atual && (atual.data > data || (atual.data === data && Number(atual.versao) >= Number(l.Versao)))) continue;
      const q = (x) => (Number(x) > 0 ? Number(x) : null);
      const f = { on: q(l.Quantidade_Acoes_Ordinarias_Circulacao), pn: q(l.Quantidade_Acoes_Preferenciais_Circulacao), data, versao: l.Versao, ano: a };
      for (const c of classes.filter((x) => String(x.ID_Documento) === id)) {
        const sigla = String(c.Sigla_Classe_Acoes_Preferenciais || '').trim().toLowerCase();
        if (sigla) f[sigla] = q(c.Quantidade_Acoes_Preferenciais_Circulacao);
      }
      por[cnpj] = f;
    }
  }
  return por;
}

/** Classe do papel pelo final do ticker: 3 ON, 4 PN, 5 PNA, 6 PNB, 7 PNC, 8 PND, 11 unit. */
const CLASSE = { 3: 'on', 4: 'pn', 5: 'pna', 6: 'pnb', 7: 'pnc', 8: 'pnd', 11: 'unit' };

/** Free float do papel em ações (unit em ações equivalentes), ou null quando não se aplica. */
export function floatDoPapel(ticker, f, acoes) {
  const classe = CLASSE[Number(String(ticker).match(/(\d+)$/)?.[1])];
  if (!f || !classe) return null;
  if (classe === 'unit') {
    const total = (f.on || 0) + (f.pn || 0);
    return acoes?.acoesPorUnit > 0 && total > 0 ? { qtd: Math.round(total / acoes.acoesPorUnit), equivalente: true } : null;
  }
  // PN sem classes declaradas vale para PNA/PNB que a empresa não separou no formulário.
  const qtd = f[classe] ?? (classe.startsWith('pn') ? f.pn : null);
  return qtd > 0 ? { qtd } : null;
}

async function tabelaDoDia(nome, data) {
  const linhas = [];
  for (let pagina = 1; ; pagina++) {
    let corpo = null;
    for (let tentativa = 0; tentativa < 3 && !corpo; tentativa++) {
      try {
        const r = await fetch(`${BDI}/${nome}/${data}/${data}/${pagina}/${POR_PAGINA}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1' }, body: '{}', signal: AbortSignal.timeout(60000),
        });
        if (r.ok) corpo = await r.json(); else throw new Error(`HTTP ${r.status}`);
      } catch (erro) {
        if (tentativa === 2) throw new Error(`${nome} ${data} página ${pagina}: ${erro.message}`);
        await dormir(2000 * (tentativa + 1));
      }
    }
    linhas.push(...linhasDaTabela(corpo.table));
    if (pagina >= (corpo.table?.pageCount || 0)) break;
    await dormir(150);
  }
  return linhas;
}

/** Pregões a conferir: os da base de preços nos últimos 40 dias (a B3 serve ~1 mês; o que ela já não tem volta vazio e é pulado). */
function pregoesDaJanela() {
  const precos = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'simulador-precos.json'), 'utf8'));
  const limite = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  return (precos.datas || []).filter((d) => d >= limite);
}

export function resumir(dias, { floats, empresas, acoes }) {
  const porTicker = {};
  for (const dia of dias) {
    const tickers = new Set([...Object.keys(dia.posicoes), ...Object.keys(dia.registrados)]);
    for (const t of tickers) {
      const p = dia.posicoes[t]; const r = dia.registrados[t];
      (porTicker[t] ||= []).push([dia.data, p ? p.qtd : null, r?.taxa ? r.taxa.media : null, r ? r.qtd : 0]);
    }
  }
  // Empresa do papel pelo universo (ticker → prefixo → CNPJ), para achar o float no FRE.
  const doTicker = new Map();
  for (const e of Object.values(empresas)) for (const t of e.tickers || [e.ticker]) doTicker.set(t, e);
  const ultimoDia = dias[dias.length - 1];
  const papeis = {};
  for (const [t, serie] of Object.entries(porTicker)) {
    serie.sort((a, b) => a[0].localeCompare(b[0]));
    const e = doTicker.get(t);
    const f = e?.cnpj ? floats[cnpj14(e.cnpj)] : null;
    const fl = e ? floatDoPapel(t, f, acoes[e.prefixo]) : null;
    const p = ultimoDia.posicoes[t]; const r = ultimoDia.registrados[t];
    const saldo = p ? p.qtd : null;
    papeis[t] = {
      d: ultimoDia.data,
      saldo, valor: p ? p.valor : null,
      taxa: r?.taxa || null, contratosDia: r ? r.contratos : 0, novosDia: r ? r.qtd : 0,
      float: fl ? { qtd: fl.qtd, equivalente: !!fl.equivalente, data: f.data } : null,
      pctFloat: fl && fin(saldo) ? saldo / fl.qtd : null,
      serie,
    };
  }
  return papeis;
}

async function principal() {
  fs.mkdirSync(PASTA_DIAS, { recursive: true });
  const arquivados = new Set(fs.readdirSync(PASTA_DIAS).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)));
  const primeiro = [...arquivados].sort()[0];
  // Antes do primeiro dia arquivado a B3 já não serve (a janela dela é de cerca de um mês, e o
  // arquivo começou pelo dia mais antigo que ela ainda tinha): pedir de novo toda noite não traz nada.
  const faltam = pregoesDaJanela().filter((d) => !arquivados.has(d) && (!primeiro || d > primeiro));
  console.log(`\n  Aluguel de ações (BDI da B3): ${faltam.length} pregões a buscar`);
  let novos = 0;
  for (const d of faltam) {
    try {
      const [pos, reg] = [await tabelaDoDia('BTBLendingOpenPosition', d), await tabelaDoDia('BTBLoanBalance', d)];
      // Dia sem nada nas duas é dia que a B3 ainda não publicou (ou fora da janela): não grava vazio.
      if (!pos.length && !reg.length) { console.log(`  ${d}: ainda sem dados na B3`); continue; }
      const dia = { data: d, posicoes: lerPosicoes(pos), registrados: lerRegistrados(reg) };
      fs.writeFileSync(path.join(PASTA_DIAS, `${d}.json`), JSON.stringify(dia));
      novos++;
      console.log(`  ${d}: ${Object.keys(dia.posicoes).length} papéis com saldo, ${Object.keys(dia.registrados).length} com empréstimo no dia`);
    } catch (erro) {
      console.log(`  aviso: ${d} não veio (${erro.message}); a próxima rodada tenta de novo`);
    }
  }
  const dias = fs.readdirSync(PASTA_DIAS).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort()
    .map((n) => JSON.parse(fs.readFileSync(path.join(PASTA_DIAS, n), 'utf8')));
  if (!dias.length) { console.error('  Nenhum dia de aluguel arquivado: nada a resumir.'); process.exit(1); }
  const universo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'universo.json'), 'utf8'));
  const acoes = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'acoes.json'), 'utf8')).emissores || {};
  const papeis = resumir(dias, { floats: floatsDoFre(), empresas: universo.empresas, acoes });
  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · Boletim Diário (BDI), Empréstimos de ativos: posições em aberto e empréstimos registrados; free float das ações em circulação do Formulário de Referência (CVM)',
    aviso: 'Taxa em fração ao ano (0,0615 = 6,15% a.a.), média ponderada do dia. Saldo é a posição em aberto no fim do pregão.',
    dias: dias.map((x) => x.data), ultimo: dias[dias.length - 1].data, papeis,
  }));
  const comFloat = Object.values(papeis).filter((p) => fin(p.pctFloat)).length;
  console.log(`\n  ${novos} pregões novos · ${dias.length} no arquivo (${dias[0].data} a ${dias[dias.length - 1].data}) · ${Object.keys(papeis).length} papéis, ${comFloat} com % do free float`);
  console.log(`  gravado em ${path.relative(RAIZ, SAIDA)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
