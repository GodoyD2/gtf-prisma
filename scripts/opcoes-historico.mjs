// Reconstitui o arquivo diário das opções (dados/opcoes/<data>.json) nos pregões que a B3 ainda serve (cerca
// de um mês para trás), com o em aberto de cada papel e a divisão pelo lado de quem vendeu: coberto, travado e
// descoberto. Pedido do dono, 18/11/2026: o gráfico do em aberto e do descoberto na seção Opções do site, como o
// do aluguel. Daqui em diante o próprio scripts/opcoes.mjs grava o dia com essas colunas; este script só
// preenche o passado, uma vez (ou de novo com --refazer).
//
//   node scripts/opcoes-historico.mjs             dias que faltam (ou que só têm o formato antigo)
//   node scripts/opcoes-historico.mjs --refazer   refaz todos os dias reconstituídos da janela
//   OPCOES_HIST_SAIDA=<pasta>                     grava em outra pasta (ensaio)
//
// A tabela de posições em aberto do BDI (OpenPositionsEquities) traz só a RAIZ do ativo (Asst = "PETR"), e não a
// classe. A classe vem do cadastro de hoje (cache/opcoes.json: toda série com negócio ou posição no último pregão).
// Série que já venceu não está nele: ela vai para a classe dominante da raiz (a de maior em aberto hoje). Isso só
// muda alguma coisa nas nove raízes com mais de uma classe, e a outra classe é pequena (18/11/2026: PETR3 2,3%
// do em aberto da raiz PETR, ITUB3 0,4%, BBDC3 8,5%). O dia sai marcado com `origem: 'reconstituido'` e quantas
// séries foram pela raiz (`pelaRaiz`). O dia gravado pelo opcoes.mjs usa o cadastro do próprio dia e é exato:
// este script nunca passa por cima dele.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tabelaDoDia } from './_bdi.mjs';
import { COLUNAS, COLUNAS_DIA } from './opcoes.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA = process.env.OPCOES_HIST_SAIDA ? path.resolve(process.env.OPCOES_HIST_SAIDA) : path.join(RAIZ, 'dados', 'opcoes');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Série -> papel-objeto, e raiz -> classe dominante, a partir do cache do último pregão. */
export function mapasDoCadastro(cache) {
  const I = Object.fromEntries((cache?.colunas || COLUNAS).map((k, i) => [k, i]));
  const serie = {};
  const porRaiz = {};
  for (const [objeto, p] of Object.entries(cache?.papeis || {})) {
    for (const v of p.venc || []) for (const x of v.series) {
      const s = String(x[I.serie] || '').toUpperCase();
      if (!s) continue;
      serie[s] = objeto;
      const r = (porRaiz[s.slice(0, 4)] ||= {});
      r[objeto] = (r[objeto] || 0) + (x[I.emAberto] || 0) + 1;
    }
  }
  const raiz = Object.fromEntries(Object.entries(porRaiz).map(([k, m]) => [k, Object.entries(m).sort((a, b) => b[1] - a[1])[0][0]]));
  return { serie, raiz };
}

/** Totais de um dia, por papel: { C: [emAberto, series, coberto, travado, descoberto], P: [...] }. */
export function totaisDoDia(linhas, mapas) {
  const papeis = {};
  let pelaRaiz = 0; let semObjeto = 0;
  for (const l of linhas) {
    const tipo = l.SgmtNm === 'EQUITY CALL' ? 'C' : l.SgmtNm === 'EQUITY PUT' ? 'P' : null;
    const total = Number(l.TtlPos);
    if (!tipo || !(total > 0)) continue;
    const s = String(l.TckrSymb || '').trim().toUpperCase();
    let objeto = mapas.serie[s];
    if (!objeto) { objeto = mapas.raiz[String(l.Asst || s.slice(0, 4)).trim().toUpperCase()]; if (objeto) pelaRaiz++; }
    if (!objeto) { semObjeto++; continue; }
    const t = (papeis[objeto] ||= { C: [0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0] })[tipo];
    t[0] += total; t[1]++;
    t[2] += Number(l.CvrdQty) || 0; t[3] += Number(l.TtlBlckdPos) || 0; t[4] += Number(l.UcvrdQty) || 0;
  }
  return { papeis, pelaRaiz, semObjeto };
}

async function principal() {
  const refazer = process.argv.includes('--refazer');
  const cache = JSON.parse(fs.readFileSync(path.join(CACHE, 'opcoes.json'), 'utf8'));
  const mapas = mapasDoCadastro(cache);
  const calendario = JSON.parse(fs.readFileSync(path.join(CACHE, 'simulador-precos.json'), 'utf8')).datas || [];
  // Do pregão mais novo da base de preço para trás. O mais novo pode ainda não ter posições na B3 (saem por volta
  // da 1h do dia seguinte): dia vazio antes do primeiro achado é pulado; depois dele, três vazios seguidos são o
  // fim da janela da B3.
  const ultimo = [cache.dPosicoes, cache.d, ...calendario].filter(Boolean).sort().pop();
  const dias = [...new Set(calendario)].filter((d) => d <= ultimo).sort().reverse().slice(0, 30);
  fs.mkdirSync(PASTA, { recursive: true });
  console.log(`\n  Opções, histórico do em aberto: ${Object.keys(mapas.serie).length} séries no cadastro de ${cache.dCadastro || cache.d}, janela de até ${dias.length} pregões a partir de ${ultimo}`);
  let vazios = 0; let gravados = 0; let achou = false;
  for (const d of dias) {
    const arq = path.join(PASTA, `${d}.json`);
    const atual = fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : null;
    const completo = atual?.colunas?.includes('descoberto');
    if (completo && (!refazer || atual.origem !== 'reconstituido')) { console.log(`  ${d}: já tem (${atual.origem || 'do dia'})`); achou = true; continue; }
    const linhas = await tabelaDoDia('OpenPositionsEquities', d, { filtro: (l) => /^EQUITY (CALL|PUT)$/.test(String(l.SgmtNm || '')) });
    if (!linhas.length) {
      console.log(`  ${d}: sem posições na B3 (${achou ? 'fora da janela' : 'ainda não publicadas'})`);
      if (achou && ++vazios >= 3) break;
      continue;
    }
    vazios = 0; achou = true;
    const { papeis, pelaRaiz, semObjeto } = totaisDoDia(linhas, mapas);
    fs.writeFileSync(arq, JSON.stringify({ data: d, colunas: COLUNAS_DIA, origem: 'reconstituido', pelaRaiz, semObjeto, papeis }));
    gravados++;
    console.log(`  ${d}: ${linhas.length} séries, ${Object.keys(papeis).length} papéis${pelaRaiz ? `, ${pelaRaiz} pela raiz` : ''}${semObjeto ? `, ${semObjeto} sem papel` : ''}`);
    await dormir(1500);
  }
  console.log(`  ${gravados} dias gravados em ${path.relative(RAIZ, PASTA)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
