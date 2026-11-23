// Velas do gráfico avançado do site (research/#/acao/<PAPEL>, botão "Gráfico avançado"): abertura, máxima,
// mínima, fechamento e volume de cada pregão desde 2000, um arquivo por papel em historico/velas/.
//
//   node scripts/historico-velas.mjs          (npm run historico:velas; roda na tarefa da noite, depois do historico:precos)
//
// O AJUSTE NÃO É REFEITO AQUI. O fator de cada dia é o fechamento ajustado dividido pelo bruto da série longa
// do site (cache/historico-precos.json, de scripts/historico-precos.mjs, com eventos, sucessões e fator de
// cotação): abertura, máxima e mínima levam o mesmo fator, e o volume em ações leva o inverso. Assim as velas
// e a linha do gráfico de cotação nunca divergem, e um evento corrigido lá corrige aqui na noite seguinte.
//
// A linha do dia vem do COTAHIST (mercado à vista, código exato): a do código de hoje e, para quem trocou de
// código, a do antecessor da tabela de sucessões (ITAU4 virou ITUB4, ELET3 virou AXIA3), escolhida pelo
// fechamento que bate com o bruto do site (0,5%), com a relação de troca quando ela existe (1 AMBV4 = 5 ABEV3).
// Papel com mais de 1% dos pregões sem linha que bata fica sem arquivo, e o site cai no gráfico só de
// fechamento: vela errada não sai. Conferido em 23/11/2026 nos 18 papéis do protótipo: nenhum dia divergente.
//
// Formato, o mesmo de historico/precos/: { t, i, o, h, l, c, v }, com `i` o índice do primeiro pregão em
// historico/precos/datas.json e null no dia sem negócio. Preço de 1 real para cima com duas casas, abaixo
// com quatro (preço ajustado de 2000 chega a centavos); volume em ações, na escala de hoje.
//
// Só LÊ cache/. Grava historico/velas/ (pasta pública do deploy, GERADOS_PASTAS) e o relatório em
// cache/historico-velas-relatorio.json.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SUCESSOES, SUCESSOES_LONGAS } from './_sucessoes.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = process.env.VELAS_SAIDA || path.join(RAIZ, 'historico', 'velas');
const DESDE = '2000-01-01';
const TOLERANCIA = 0.005;   // fechamento lido contra o bruto do site
const MAX_FORA = 0.01;      // papel com mais que isso de pregões sem linha que bata fica sem arquivo

/** Arredonda sem perder o centavo do preço ajustado antigo. */
export const arredondar = (x) => (Math.abs(x) >= 1 ? Math.round(x * 100) / 100 : Math.round(x * 1e4) / 1e4);

/** Lê uma linha do COTAHIST: preço POR AÇÃO (divide pelo fator de cotação) e volume financeiro. */
export function lerLinha(l) {
  const num = (a, b) => Number(l.slice(a, b));
  const fat = num(210, 217) || 1;
  const preco = (a, b) => num(a, b) / 100 / fat;
  return {
    data: `${l.slice(2, 6)}-${l.slice(6, 8)}-${l.slice(8, 10)}`, cod: l.slice(12, 24).trim(), mercado: l.slice(24, 27),
    o: preco(56, 69), h: preco(69, 82), l: preco(82, 95), m: preco(95, 108), c: preco(108, 121), vf: num(170, 188) / 100,
  };
}

/**
 * A vela de um dia a partir das linhas candidatas (código de hoje e antecessores) e do par bruto/ajustado do
 * site. Devolve null quando nenhuma linha bate com o bruto.
 */
export function velaDoDia(cands, site) {
  const ordem = [...cands].sort((a, b) => Number(b.atual) - Number(a.atual) || b.vf - a.vf);
  for (const x of ordem) {
    for (const m of [...new Set([1, x.mult || 1])]) {
      if (!(x.c > 0) || Math.abs((x.c * m) / site.b - 1) > TOLERANCIA) continue;
      const f = site.c / site.b;
      const c = x.c * m;
      let o = x.o > 0 ? x.o * m : c; let h = x.h > 0 ? x.h * m : c; let lo = x.l > 0 ? x.l * m : c;
      lo = Math.min(lo, o, c); h = Math.max(h, o, c);
      const medio = x.m > 0 ? x.m * m : c;
      return {
        o: arredondar(o * f), h: arredondar(h * f), l: arredondar(lo * f), c: arredondar(c * f),
        v: Math.round(x.vf / medio / f), antecessor: !x.atual,
      };
    }
  }
  return null;
}

/**
 * As linhas de cotação do mercado à vista de um ano. O grep fica com uma expressão só e o código é filtrado
 * aqui: com `grep -F -f` e as centenas de códigos, o grep do macOS levava minutos POR ANO (medido em
 * 23/11/2026: 2019 sozinho passou de 3 minutos a 100% de CPU), e a rodada inteira, de meia hora.
 */
function linhasDoAno(zip) {
  return new Promise((ok, falha) => {
    const p = spawn('/bin/sh', ['-c', 'unzip -p "$1" | LC_ALL=C grep -E "^01.{22}010"', 'sh', zip]);
    const pedacos = [];
    p.stdout.on('data', (c) => pedacos.push(c));
    p.on('error', falha);
    p.on('close', (codigo) => (codigo > 1 ? falha(new Error(`${path.basename(zip)}: unzip/grep saiu com ${codigo}`)) : ok(Buffer.concat(pedacos).toString('latin1').split('\n').filter(Boolean))));
  });
}

async function principal() {
  const t0 = Date.now();
  const hp = JSON.parse(fs.readFileSync(path.join(CACHE, 'historico-precos.json'), 'utf8'));
  const DATAS = hp.datas;
  const ATE = DATAS[DATAS.length - 1];
  const indiceDaData = new Map(DATAS.map((d, i) => [d, i]));
  const papeis = Object.keys(hp.series).sort();

  // Código negociado -> papéis que o usam (o de hoje ou como antecessor).
  const codigos = new Map();
  const anotar = (cod, t, mult, atual) => { if (!codigos.has(cod)) codigos.set(cod, []); codigos.get(cod).push({ t, mult, atual }); };
  for (const t of papeis) {
    anotar(t, t, 1, true);
    if (SUCESSOES_LONGAS[t]) anotar(SUCESSOES_LONGAS[t].velho, t, SUCESSOES_LONGAS[t].fator || 1, false);
    if (SUCESSOES[t]) anotar(SUCESSOES[t], t, 1, false);
  }
  const brutos = new Map(papeis.map((t) => [t, new Map()]));
  const anos = [];
  for (let a = Number(DESDE.slice(0, 4)); a <= Number(ATE.slice(0, 4)); a++) anos.push(a);
  for (let k = 0; k < anos.length; k += 4) {
    const lotes = await Promise.all(anos.slice(k, k + 4).map((a) => {
      const zip = path.join(CACHE, `COTAHIST_A${a}.ZIP`);
      if (!fs.existsSync(zip)) throw new Error(`falta ${path.basename(zip)} em cache/ (npm run cotahist baixa)`);
      return linhasDoAno(zip);
    }));
    for (const linhas of lotes) {
      for (const l of linhas) {
        const quem = codigos.get(l.slice(12, 24).trim());
        if (!quem) continue;
        const x = lerLinha(l);
        if (x.mercado !== '010' || x.data < DESDE || x.data > ATE) continue;
        for (const { t, mult, atual } of quem) {
          const dia = brutos.get(t);
          if (!dia.has(x.data)) dia.set(x.data, []);
          dia.get(x.data).push({ ...x, mult, atual });
        }
      }
    }
  }

  fs.mkdirSync(SAIDA, { recursive: true });
  const relatorio = { geradoEm: new Date().toISOString(), ate: ATE, desde: DESDE, gerados: 0, fora: [], semLinha: [] };
  let bytes = 0;
  for (const t of papeis) {
    const s = hp.series[t];
    const linhas = brutos.get(t);
    const out = { t, i: null, o: [], h: [], l: [], c: [], v: [] };
    let divergentes = 0; let comVela = 0;
    for (let k = 0; k < s.b.length; k++) {
      const d = DATAS[s.i + k];
      if (d < DESDE) continue;
      const site = s.b[k] > 0 && s.c[k] > 0 ? { b: s.b[k], c: s.c[k] } : null;
      const cands = linhas.get(d);
      let vela = null;
      if (site && cands) { vela = velaDoDia(cands, site); if (!vela) divergentes++; }
      if (out.i == null) { if (!vela) continue; out.i = indiceDaData.get(d); }
      for (const campo of ['o', 'h', 'l', 'c', 'v']) out[campo].push(vela ? vela[campo] : null);
      if (vela) comVela++;
    }
    // Sem nenhuma linha desde 2000 (papel que só existiu antes, ou que o COTAHIST não tem): sem arquivo.
    if (!comVela) { relatorio.semLinha.push(t); continue; }
    // O fim do arquivo é o último pregão com vela, como a série do site (null no fim não ajuda ninguém).
    while (out.c.length && out.c[out.c.length - 1] == null) for (const campo of ['o', 'h', 'l', 'c', 'v']) out[campo].pop();
    if (divergentes / (comVela + divergentes) > MAX_FORA) {
      relatorio.fora.push({ t, divergentes, pregoes: comVela + divergentes });
      fs.rmSync(path.join(SAIDA, `${t}.json`), { force: true }); // vela errada não fica de rodadas anteriores
      continue;
    }
    const txt = JSON.stringify(out);
    const destino = path.join(SAIDA, `${t}.json`);
    fs.writeFileSync(`${destino}.tmp`, txt);
    fs.renameSync(`${destino}.tmp`, destino);
    relatorio.gerados++; bytes += txt.length;
  }
  fs.writeFileSync(path.join(CACHE, 'historico-velas-relatorio.json'), JSON.stringify(relatorio, null, 1));
  console.log(`velas: ${relatorio.gerados} papéis até ${ATE} (${(bytes / 1e6).toFixed(1)} MB) em ${Math.round((Date.now() - t0) / 1000)} s; ` +
    `${relatorio.fora.length} fora por divergência${relatorio.fora.length ? ` (${relatorio.fora.slice(0, 8).map((x) => `${x.t} ${x.divergentes}/${x.pregoes}`).join(', ')}${relatorio.fora.length > 8 ? '…' : ''})` : ''}; ` +
    `${relatorio.semLinha.length} sem linha desde 2000.`);
  // Quase nada gerado é sinal de COTAHIST quebrado ou série do site vazia: sai com erro para a rodada avisar.
  if (relatorio.gerados < papeis.length * 0.5) { console.error(`só ${relatorio.gerados} de ${papeis.length} papéis com velas: conferir COTAHIST e cache/historico-precos.json`); process.exit(1); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error(`ERRO: ${e.message}`); process.exit(1); });
}
