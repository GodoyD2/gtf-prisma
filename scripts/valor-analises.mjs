// Leitura dos relatórios de cada empresa para o sistema de valor (#/valor).
//
//   npm run valor:analises                 lê quem tem relatório novo desde a última leitura
//   npm run valor:analises -- --previa     mostra quem seria lido e o custo estimado, sem chamar a API
//   npm run valor:analises -- --empresas=CURY,RENT --forcar
//
// Para cada ação líquida com research, junta os relatórios mais recentes do acervo (a última palavra
// de até quatro casas, dos últimos 150 dias, lidos do texto sincronizado do Drive em
// cache/sellside-sync/SellSide-Texto) com os números do Prisma (múltiplos contra a história,
// consenso, revisões, trimestre da CVM, reação a juros e dólar) e pede ao Claude a leitura no
// formato do estudo de 12/11/2026: por que está barata, o que o trimestre mostrou, o que as casas
// dizem, riscos, sinais de armadilha, gatilhos e o veredito (compra, cenário A, armadilha, neutro).
//
// TODO NÚMERO DO TEXTO É CONFERIDO contra os relatórios lidos e o bloco de dados: frase com número
// que não aparece em nenhum dos dois sai do texto e fica registrada em `conferencia.removidas`. O
// trecho citado como fonte tem de estar no relatório, letra por letra (sem acento e pontuação).
//
// Custo (decisão do dono, 13/11/2026): até US$ 20 na primeira rodada e US$ 5 por semana depois.
// Cada chamada grava o custo medido pela própria API; o teto é conferido ANTES de cada chamada, com
// a previsão de uma chamada. Só relê quem tem relatório novo, trimestre novo na CVM ou leitura com
// mais de 45 dias. Grava em cache/valor-analises.json; o universo (npm run universo) junta à linha.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chamarClaude, MODELO, temChave } from '../api/_claude.js';
import { blocoDeDados, trechoDoRelatorio, conferir, dataBr, br } from '../api/_valor-leitura.js';
import { listaDaEmpresa } from '../api/_sellside.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'valor-analises.json');
const TEXTOS = path.join(RAIZ, 'cache', 'sellside-sync', 'SellSide-Texto');

const args = process.argv.slice(2);
const opcao = (nome) => { const a = args.find((x) => x.startsWith(`--${nome}=`)); return a ? a.slice(nome.length + 3) : null; };
const PREVIA = args.includes('--previa');
// A primeira rodada tem teto próprio (US$ 20) e não conta no teto da semana.
const PRIMEIRA = args.includes('--primeira');
const FORCAR = args.includes('--forcar');
const SO = (opcao('empresas') || '').split(',').map((x) => x.trim().toUpperCase().replace(/\d+$/, '')).filter(Boolean);
const MAXIMO = Number(opcao('max')) || Infinity;
const PARALELO = Number(opcao('paralelo')) || 6;

const TETO_PRIMEIRA = 20;
const TETO_SEMANAL = 5;
const PREVISAO_POR_CHAMADA = 0.12;
const DIAS_DOS_RELATORIOS = 150;
const CASAS_POR_EMPRESA = 4;
const CARACTERES_POR_RELATORIO = 11000;
const DIAS_PARA_RELER = 45;
const LIQUIDEZ_MINIMA = 1_000_000;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

function carregarEnv() {
  const arq = path.join(RAIZ, '.env.local');
  if (!fs.existsSync(arq)) return;
  for (const linha of fs.readFileSync(arq, 'utf8').split('\n')) {
    const l = linha.trim();
    const i = l.indexOf('=');
    if (!l || l.startsWith('#') || i < 1) continue;
    const k = l.slice(0, i).trim();
    if (process.env[k] === undefined) process.env[k] = l.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
}

const ler = (arq, vazio) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return vazio; } };
function gravar(dados) {
  fs.writeFileSync(`${SAIDA}.tmp`, JSON.stringify(dados));
  fs.renameSync(`${SAIDA}.tmp`, SAIDA);
}

const semanaDe = (iso) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const menosDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

/*
 * O texto mora no Drive em modo streaming, e arquivo que ainda não desceu responde EAGAIN ("Unknown
 * system error -11") na leitura. Na rodada da noite de 16/11/2026 um texto assim derrubou a rodada
 * inteira antes da primeira chamada, e nenhuma das 92 empresas com relatório ou trimestre novo foi
 * lida. A leitura tenta três vezes, com 2 s entre elas; sem sucesso, a EMPRESA fica para a rodada
 * seguinte, com aviso, e as outras seguem. Ler sem aquela casa mudaria a chave dos documentos e a
 * empresa seria lida (e paga) de novo assim que o texto descesse.
 */
function lerTexto(arq) {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try { return fs.readFileSync(arq, 'utf8'); } catch (e) {
      if (tentativa === 3) { console.log(`  aviso: texto indisponível no Drive (${e.code || e.message}): ${path.relative(TEXTOS, arq)}`); return null; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    }
  }
  return null;
}

function relatoriosDe(lista, hoje) {
  const limite = menosDias(hoje, DIAS_DOS_RELATORIOS);
  const porCasa = new Map();
  for (const i of lista) {
    if (i.dt < limite || porCasa.has(i.casa)) continue;
    const arq = path.join(TEXTOS, i.chave || '');
    if (!i.chave || !fs.existsSync(arq)) continue;
    porCasa.set(i.casa, i);
  }
  const docs = [];
  for (const i of [...porCasa.values()].sort((a, b) => (a.dt < b.dt ? 1 : -1)).slice(0, CASAS_POR_EMPRESA)) {
    const texto = lerTexto(path.join(TEXTOS, i.chave));
    // null: algum texto não desceu do Drive, e a empresa espera a próxima rodada inteira, sem gastar
    // mais 4 s em cada uma das outras casas (com o Drive fora, seriam até 16 s por empresa).
    if (texto == null) return null;
    docs.push({ casa: i.casa, dt: i.dt, chave: i.chave, titulo: i.alvo || '', rating: i.rating || null, alvo: i.precoAlvo ?? null, trecho: trechoDoRelatorio(texto, CARACTERES_POR_RELATORIO) });
  }
  return docs;
}

// ------------------------------------------------------------------ prompt

const sistema = (m) => `Você é analista de ações da GTF Research (The Link). Lê os relatórios das casas (sell-side) sobre UMA empresa brasileira e os números do Prisma, e escreve a leitura dela para o sistema de valor da casa.

O método é o do estudo "As ações mais baratas contra a própria história" (GTF, 12/11/2026):
- "Armadilha é lucro": a ação está barata porque o lucro vai cair ou já está caindo (revisões das casas para baixo, trimestre fraco, problema estrutural, rebaixamento). O desconto está certo.
- "Cenário A é juro": a ação está barata, o lucro se sustenta, mas a reprecificação depende de a curva de juros devolver (DI longo voltar a cerca de 14,4%). Empresa alavancada, de crédito ao consumidor, de imóveis de média e alta renda, de duration longa: precisa do cenário A.
- "Compra": barata, lucro confirmado ou subindo, e não depende do cenário A (caixa líquido, funding fora da curva como o FGTS no MCMV, receita em dólar, crescimento próprio). Funciona no cenário base.
- "Neutro": sem desconto claro, ou os relatórios não sustentam nenhuma das três leituras.
Mercado hoje (${m.data}): Selic em ${m.selic}, DI janeiro/2031 em ${m.di}, dólar a ${m.usd}. Cenário A: DI janeiro/2031 a 14,44% ou menos. Estresse (cenário C): dólar acima de R$ 6 e DI acima de 17%.
Os relatórios do acervo vão até ${m.acervo}. Quando o trimestre da CVM no bloco DADOS for mais novo que os relatórios, diga o que ele mostrou e que as casas ainda não o comentaram.

Regras do texto:
- Português do Brasil, direto, frases curtas, tom de analista. Sem travessão (—), sem emoji, sem "acreditamos", sem adjetivo de marketing.
- Só use informação dos relatórios e do bloco DADOS. Não invente nada, não use conhecimento próprio sobre a empresa.
- NÚMEROS: só escreva número que apareça escrito nos relatórios ou no bloco DADOS, com o mesmo valor (pode trocar o ponto decimal inglês pela vírgula: "43.6%" vira "43,6%"; "R$9,528 mn" vira "R$ 9.528 mi"). Não arredonde, não converta unidade (milhão em bilhão), não faça conta. Todo número será conferido; frase com número que não está nas fontes é apagada.
- Datas no formato DD/MM. Trimestre como 3T26.
- Cada campo de texto tem de 1 a 3 frases. Riscos e sinais de armadilha: até 4 itens curtos cada; lista vazia quando não houver.
- Fontes: de 1 a 4 trechos LITERAIS (copiados letra por letra, até 30 palavras, no idioma original) dos relatórios que sustentam o veredito, com a casa e a data do relatório (DD/MM/AAAA).
- O veredito é seu, pela leitura dos relatórios e dos números. Confiança alta só quando relatórios e números apontam para o mesmo lado.`;

const ESQUEMA = {
  type: 'object', additionalProperties: false,
  required: ['veredito', 'confianca', 'tese', 'porQueEstaBarata', 'oQueOTrimestreMostrou', 'oQueAsCasasDizem', 'jurosEDolar', 'riscos', 'sinaisDeArmadilha', 'gatilhoDeEntrada', 'gatilhoDeSaida', 'fontes'],
  properties: {
    veredito: { type: 'string', enum: ['compra', 'cenarioA', 'armadilha', 'neutro'] },
    confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    tese: { type: 'string', description: 'Uma frase: o veredito e o motivo principal.' },
    porQueEstaBarata: { type: 'string', description: 'Por que o preço está onde está (ou por que não está barata).' },
    oQueOTrimestreMostrou: { type: 'string', description: 'O último resultado ou prévia, pelos relatórios e pelo trimestre da CVM.' },
    oQueAsCasasDizem: { type: 'string', description: 'Recomendações, alvos e o que mudou nas casas.' },
    jurosEDolar: { type: 'string', description: 'Como a empresa reage a juros e dólar: dívida, funding, receita em dólar, sensibilidade medida.' },
    riscos: { type: 'array', items: { type: 'string' } },
    sinaisDeArmadilha: { type: 'array', items: { type: 'string' } },
    gatilhoDeEntrada: { type: 'string', description: 'O que faria a ação virar compra (ou mantê-la compra).' },
    gatilhoDeSaida: { type: 'string', description: 'O que tiraria a ação da compra, ou confirmaria a armadilha.' },
    fontes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['casa', 'data', 'trecho'],
        properties: { casa: { type: 'string' }, data: { type: 'string' }, trecho: { type: 'string' } },
      },
    },
  },
};

function tarefa(l, relatorios, ano) {
  const docs = relatorios.map((r, k) => `=== RELATÓRIO ${k + 1}: ${r.casa}, ${dataBr(r.dt)} · "${r.titulo}"${r.rating ? ` · recomendação extraída: ${r.rating}` : ''}${fin(r.alvo) ? ` · alvo extraído: R$ ${br(r.alvo, 2)}` : ''}\n${r.trecho}`).join('\n\n');
  return `DADOS DO PRISMA (calculados; podem ser citados)\n${blocoDeDados(l, ano)}\n\n${docs}\n\nEscreva a leitura de ${l.ticker} no esquema pedido.`;
}

// ------------------------------------------------------------------ rodada

async function principal() {
  carregarEnv();
  const t0 = Date.now();
  const u = ler(path.join(RAIZ, 'cache', 'universo.json'), null);
  if (!u?.empresas) { console.error('Falta cache/universo.json: rode npm run universo.'); process.exit(1); }
  const hoje = u.dataPreco;
  const ano = Number(hoje.slice(0, 4));
  const base = ler(SAIDA, { versao: 1, empresas: {}, custos: [] });
  base.empresas ||= {};
  base.custos ||= [];

  const primeira = PRIMEIRA || !Object.keys(base.empresas).length;
  const semana = semanaDe(new Date().toISOString());
  const gastoSemana = base.custos.filter((c) => !c.primeira && semanaDe(c.em) === semana).reduce((s, c) => s + c.usd, 0);
  const gastoPrimeira = base.custos.filter((c) => c.primeira).reduce((s, c) => s + c.usd, 0);
  const teto = Number(opcao('teto')) || (primeira ? Math.max(0, TETO_PRIMEIRA - gastoPrimeira) : Math.max(0, TETO_SEMANAL - gastoSemana));

  const candidatas = Object.values(u.empresas)
    .filter((l) => !l.sucedidaPor && (l.tipo === 'acao' || l.tipo === 'unit') && l.temFundamentos && l.temResearch && (l.liquidez || 0) >= LIQUIDEZ_MINIMA)
    .filter((l) => !SO.length || SO.includes(l.prefixo))
    .sort((a, b) => (b.liquidez || 0) - (a.liquidez || 0));

  const fila = [];
  let semRelatorio = 0;
  let semTexto = 0;
  for (const l of candidatas) {
    const relatorios = relatoriosDe(await listaDaEmpresa(l.prefixo), hoje);
    if (relatorios === null) { semTexto++; console.log(`  ${l.ticker}: fica para a próxima rodada (texto indisponível no Drive)`); continue; }
    if (!relatorios.length) { semRelatorio++; continue; }
    const chave = crypto.createHash('sha1').update(JSON.stringify({ d: relatorios.map((r) => r.chave), t: l.valor?.trimestre?.fim || null, v: 3 })).digest('hex').slice(0, 16);
    const anterior = base.empresas[l.prefixo];
    const velha = anterior?.em ? (Date.now() - Date.parse(anterior.em)) / 864e5 > DIAS_PARA_RELER : true;
    if (!FORCAR && anterior?.base?.chave === chave && !velha) continue;
    fila.push({ l, relatorios, chave, motivo: !anterior ? 'primeira leitura' : anterior.base?.chave !== chave ? 'relatório ou trimestre novo' : velha ? `leitura com mais de ${DIAS_PARA_RELER} dias` : 'forçada' });
  }
  const aLer = fila.slice(0, MAXIMO);
  console.log(`Leitura dos relatórios · ${candidatas.length} empresas líquidas com research · ${semRelatorio} sem relatório em ${DIAS_DOS_RELATORIOS} dias${semTexto ? ` · ${semTexto} com texto indisponível no Drive` : ''} · ${aLer.length} para ler`);
  console.log(`  teto desta rodada US$ ${teto.toFixed(2)}${primeira ? ` (primeira rodada: US$ ${gastoPrimeira.toFixed(2)} gastos de ${TETO_PRIMEIRA})` : ` (semana: US$ ${gastoSemana.toFixed(2)} gastos de ${TETO_SEMANAL})`} · previsão US$ ${(aLer.length * PREVISAO_POR_CHAMADA * 0.6).toFixed(2)} a ${(aLer.length * PREVISAO_POR_CHAMADA).toFixed(2)}`);
  if (PREVIA) {
    for (const x of aLer.slice(0, 40)) console.log(`  ${x.l.ticker.padEnd(7)} ${x.relatorios.map((r) => `${r.casa} ${r.dt}`).join(' · ')} (${x.motivo})`);
    return;
  }
  if (!aLer.length) { console.log('  nada novo para ler'); return; }
  if (!temChave()) { console.error('  Falta ANTHROPIC_API_KEY no .env.local.'); process.exit(2); }

  let gasto = 0;
  let feitas = 0;
  let falhas = 0;
  let paradoNoTeto = false;
  const acervoAte = Object.values(u.empresas).reduce((m, l) => (l.valor?.casas?.ultimaPalavra > m ? l.valor.casas.ultimaPalavra : m), '');
  const ag = u.valorMercado?.agora || {};
  const mercadoDoDia = {
    data: dataBr(ag.diData || hoje),
    selic: fin(ag.selic) ? `${br(ag.selic, 2)}%` : 'n.d.',
    di: fin(ag.di?.DI1F31) ? `${br(ag.di.DI1F31, 2)}%` : 'n.d.',
    usd: fin(ag.usd) ? `R$ ${br(ag.usd, 2)}` : 'n.d.',
    acervo: acervoAte ? dataBr(acervoAte) : 'n.d.',
  };

  const trabalhar = async () => {
    while (aLer.length) {
      if (gasto + PREVISAO_POR_CHAMADA > teto) { paradoNoTeto = true; return; }
      const x = aLer.shift();
      const t = tarefa(x.l, x.relatorios, ano);
      try {
        const r = await chamarClaude({ rotulo: { origem: 'valor-leitura' }, sistema: sistema(mercadoDoDia), tarefa: t, esquema: ESQUEMA, esforco: 'low', maxTokens: 8000, modelo: MODELO });
        gasto += r.custo || 0;
        // O sistema também é fonte: ele traz o mercado do dia (Selic, DI, dólar) e os gatilhos dos cenários.
        const fontes = `${sistema(mercadoDoDia)}\n${blocoDeDados(x.l, ano)}\n${x.relatorios.map((d) => d.trecho).join('\n')}`;
        const { analise, conferencia } = conferir(r.json, fontes);
        base.empresas[x.l.prefixo] = {
          em: new Date().toISOString(), modelo: r.modelo || MODELO, custo: Number((r.custo || 0).toFixed(4)),
          base: { chave: x.chave, trimestre: x.l.valor?.trimestre?.fim || null, documentos: x.relatorios.map((d) => ({ casa: d.casa, dt: d.dt, chave: d.chave, titulo: d.titulo })) },
          analise, conferencia,
          // A resposta inteira, antes da conferência: refazer a conferência não exige pagar de novo.
          bruta: r.json,
        };
        feitas++;
        const tirou = conferencia.removidas.length ? ` · ${conferencia.removidas.length} frase(s) sem número conferido` : '';
        console.log(`  ${x.l.ticker.padEnd(7)} ${analise.veredito.padEnd(9)} ${analise.confianca.padEnd(5)} US$ ${(r.custo || 0).toFixed(3)} · ${conferencia.conferidos}/${conferencia.numeros} números${tirou}`);
      } catch (e) {
        falhas++;
        console.log(`  ${x.l.ticker.padEnd(7)} FALHOU: ${e.message}`);
        if (e.status === 503 || /chave/i.test(e.message)) { aLer.length = 0; }
      }
      // Grava a cada empresa: rodada interrompida não perde o que já foi pago.
      base.atualizadoEm = new Date().toISOString();
      base.acervoAte = acervoAte || base.acervoAte || null;
      gravar(base);
    }
  };
  // O custo da rodada vai para o registro da semana mesmo que a rodada caia no meio.
  const registrar = () => {
    if (gasto > 0) base.custos.push({ em: new Date().toISOString(), usd: Number(gasto.toFixed(4)), empresas: feitas, ...(primeira ? { primeira: true } : {}) });
    base.custos = base.custos.slice(-200);
    base.atualizadoEm = new Date().toISOString();
    gravar(base);
  };
  process.on('SIGINT', () => { registrar(); process.exit(130); });
  await Promise.all(Array.from({ length: Math.min(PARALELO, aLer.length) }, trabalhar));
  registrar();
  console.log(`  ${feitas} lidas, ${falhas} falhas${paradoNoTeto ? `, parou no teto (faltaram ${aLer.length})` : ''} · US$ ${gasto.toFixed(2)} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

principal().catch((e) => { console.error(e); process.exit(1); });
