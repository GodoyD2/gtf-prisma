#!/usr/bin/env node
/*
 * Relatório automático por empresa do site público (historico/relatorios/<PREFIXO>.json, seção "Relatório" da página
 * da ação), desde 26/11/2026. Regras do texto e da conferência em scripts/_relatorio-empresa.mjs.
 *
 * Quem é reescrito, nesta ordem, até acabar o orçamento:
 *   1. empresa sem relatório, da mais negociada para a menos;
 *   2. empresa cuja chave mudou (trimestre ou exercício novo na CVM, fato relevante novo), o evento mais novo primeiro;
 *   3. relatório com mais de 45 dias (o preço e os múltiplos envelhecem; o texto carimba a data deles).
 * Fato relevante novo de quem foi reescrito há menos de 7 dias espera: há empresa que solta três numa semana.
 *
 * Custo (decisão do dono, 26/11/2026): US$ 12 na primeira rodada, até US$ 4 por noite enquanto ela durar (a primeira
 * rodada é a das empresas que nunca tiveram relatório), e depois US$ 5 por semana. Além disso, a rodada para antes de o
 * gasto do mês de IA do Prisma chegar a US$ 12 do teto mensal (api/_ia-limite.js), que é de todos (Carlos, Carta,
 * textos do site): o relatório nunca tira a abertura do ar. Cada chamada é conferida antes contra o que sobra.
 *
 * Ensaios:
 *   RELATORIOS_PREVIA=1            monta os pacotes em cache/relatorios-pacotes/ e mostra a fila e o custo, sem API
 *   RELATORIOS_SO=WEGE,PETR        só essas empresas (ignora a fila, respeita o orçamento)
 *   RELATORIOS_SAIDA=<pasta>       grava os relatórios lá, sem tocar em historico/relatorios
 *   PRISMA_RAIZ_DADOS=<pasta>      lê historico/ e research/dados.js de outra cópia
 *   RELATORIOS_SO_PDF=1            só refaz os PDFs que faltam ou ficaram velhos, sem chamar a API
 *
 * O PDF (historico/relatorios/<PREFIXO>.pdf, desde 26/11/2026, pedido do dono: "um PDF e não um texto enorme, com
 * micro, macro e nossa marca") é desenhado por _relatorio-pdf.mjs e impresso pelo Chrome sem tela. Não custa API: toda
 * rodada imprime o de quem não tem PDF, tem PDF de versão de desenho mais velha ou teve o texto reescrito. O relatório
 * de texto da versão 1 (sem setor e cenário) entra na fila logo depois das empresas sem relatório; até ser reescrito,
 * o PDF dele sai com o texto antigo e os quadros de setor e cenário montados com os dados do dia.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { chamarClaude, MODELO, temChave } from '../api/_claude.js';
import { resumoDoUso, limitesVigentes } from '../api/_ia-limite.js';
import { execFileSync } from 'node:child_process';
import { montarPacote, chaveDe, conferirRelatorio, limpar, SISTEMA, ESQUEMA, SECOES, VERSAO_TEXTO } from './_relatorio-empresa.mjs';
import { montarDados, textoDoContexto, carimboDoPreco } from './_relatorio-dados.mjs';
import { htmlDoRelatorio, VERSAO_PDF } from './_relatorio-pdf.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.RELATORIOS_SAIDA ? path.resolve(process.env.RELATORIOS_SAIDA) : path.join(RAIZ, 'historico', 'relatorios');
const CUSTOS = path.join(RAIZ, 'cache', 'relatorios-custos.json');
const lerJson = (arq, vazio = null) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return vazio; } };
const gravarJson = (arq, obj) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(`${arq}.parcial`, JSON.stringify(obj)); fs.renameSync(`${arq}.parcial`, arq); };

export const TETO_PRIMEIRA = 12;
// RELATORIOS_TETO_NOITE sobe o teto de uma noite da primeira rodada, só a pedido do Arthur (26/11/2026: reescrever os 117 no mesmo dia).
export const TETO_NOITE_PRIMEIRA = Number(process.env.RELATORIOS_TETO_NOITE) > 0 ? Number(process.env.RELATORIOS_TETO_NOITE) : 4;
export const TETO_SEMANAL = 5;
export const FOLGA_DO_MES = 12;
const PREVISAO = 0.07; // por empresa, com folga para a segunda tentativa
const VELHO_DIAS = 45;
const ESPERA_FR_DIAS = 7;

const semanaDe = (iso) => { const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
const hojeSp = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** A fila, pura: quem escrever e em que ordem. `existentes` por prefixo: { chave, em }. */
export function montarFila(linhas, existentes, agora = new Date().toISOString()) {
  const novos = []; const antigos = []; const mudaram = []; const velhos = [];
  for (const l of linhas) {
    const x = existentes[l.prefixo];
    if (!x) { novos.push(l); continue; }
    if ((x.versao || 1) < VERSAO_TEXTO) { antigos.push(l); continue; }
    if (x.chave !== l.chave) {
      const [tri, anual] = l.chave.split('|'); const [triA, anualA] = String(x.chave).split('|');
      const soFr = tri === triA && anual === anualA;
      if (!soFr || dias(x.em, agora) >= ESPERA_FR_DIAS) { mudaram.push(l); continue; }
    }
    if (dias(x.em, agora) >= VELHO_DIAS) velhos.push({ ...l, em: x.em });
  }
  const ultimoEvento = (l) => l.chave.split('|').sort().pop();
  novos.sort((a, b) => (b.liq || 0) - (a.liq || 0));
  antigos.sort((a, b) => (b.liq || 0) - (a.liq || 0));
  mudaram.sort((a, b) => ultimoEvento(b).localeCompare(ultimoEvento(a)) || (b.liq || 0) - (a.liq || 0));
  velhos.sort((a, b) => a.em.localeCompare(b.em));
  return { novos, antigos, mudaram, velhos, fila: [...novos, ...antigos, ...mudaram, ...velhos] };
}

/** Orçamento da rodada, puro. `custos`: [{em, usd, primeira}]. */
export function orcamento({ custos, faltamNovos, gastoMes, tetoMes, hoje }) {
  const gastoPrimeira = custos.filter((c) => c.primeira).reduce((s, c) => s + c.usd, 0);
  const gastoHoje = custos.filter((c) => c.primeira && c.em.slice(0, 10) === hoje).reduce((s, c) => s + c.usd, 0);
  const semana = semanaDe(hoje);
  const gastoSemana = custos.filter((c) => !c.primeira && semanaDe(c.em) === semana).reduce((s, c) => s + c.usd, 0);
  const primeira = faltamNovos > 0 && gastoPrimeira < TETO_PRIMEIRA;
  let teto = primeira ? Math.min(TETO_PRIMEIRA - gastoPrimeira, TETO_NOITE_PRIMEIRA - gastoHoje) : TETO_SEMANAL - gastoSemana;
  if (Number.isFinite(gastoMes) && Number.isFinite(tetoMes)) teto = Math.min(teto, tetoMes - FOLGA_DO_MES - gastoMes);
  return { primeira, teto: Math.max(0, teto), gastoPrimeira, gastoSemana };
}

async function redigir(pac, nome) {
  let custo = 0; let erros = [];
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const extra = erros.length ? `\n\nA versão anterior foi recusada pela conferência automática. Corrija exatamente isto, sem mudar o resto do que estava certo:\n${erros.map((e) => `- ${e}`).join('\n')}` : '';
    let r;
    try {
      r = await chamarClaude({ rotulo: { origem: 'site-relatorios' }, sistema: SISTEMA, insumos: pac.texto, tarefa: `Escreva o relatório de ${nome} a partir do pacote acima. Responda no formato pedido.${extra}`, esquema: ESQUEMA, esforco: 'low', maxTokens: 12000, modelo: MODELO, tempoMs: 240000 });
    } catch (e) {
      if (e.status === 429 || tentativa === 2) return { ok: false, erros: [String(e.message).split('\n')[0]], custo, parar: e.status === 429 };
      await new Promise((ok) => setTimeout(ok, 8000));
      continue;
    }
    custo += r.custo || 0;
    const t = limpar(r.json || {});
    erros = conferirRelatorio(t, pac);
    if (!erros.length) return { ok: true, texto: t, custo, tentativas: tentativa, modelo: r.modelo || MODELO };
  }
  return { ok: false, erros, custo };
}

async function main() {
  carregarEnv();
  const previa = process.env.RELATORIOS_PREVIA === '1';
  const so = (process.env.RELATORIOS_SO || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(DADOS, 'research', 'dados.js'), 'utf8'), sandbox);
  const P = sandbox.window.PRISMA;
  if (!P?.empresas) throw new Error('sem research/dados.js');
  // Uma por empresa: a classe principal (a que não aponta para outra), senão a mais negociada. BDR fica de fora: não
  // entrega à CVM.
  const porPrefixo = new Map();
  for (const e of Object.values(P.empresas)) {
    if (e.tipo === 'bdr' || !e.p) continue;
    const atual = porPrefixo.get(e.p);
    if (!atual || (atual.principal && !e.principal) || (!!atual.principal === !!e.principal && (e.liq || 0) > (atual.liq || 0))) porPrefixo.set(e.p, e);
  }
  const linhas = [];
  for (const [prefixo, e] of porPrefixo) {
    const balancos = lerJson(path.join(DADOS, 'historico', 'balancos', `${prefixo}.json`));
    if (!balancos?.trimestral?.length) continue;
    const eventos = lerJson(path.join(DADOS, 'historico', 'eventos', `${prefixo}.json`));
    linhas.push({ prefixo, e, balancos, eventos, liq: e.liq, chave: chaveDe({ balancos, eventos }) });
  }
  const macro = lerJson(path.join(RAIZ, 'cache', 'bw-macro.json'));
  const hoje = hojeSp();
  const dadosDe = (l) => montarDados({ e: l.e, P, balancos: l.balancos, perfil: lerJson(path.join(DADOS, 'historico', 'empresas', `${l.prefixo}.json`)), eventos: l.eventos, macro, hoje });
  const pacoteDe = (l, dados) => montarPacote({ e: l.e, balancos: l.balancos, perfil: lerJson(path.join(DADOS, 'historico', 'empresas', `${l.prefixo}.json`)), eventos: l.eventos, dataPreco: P.dataPreco, hoje, contexto: textoDoContexto(dados), carimbo: carimboDoPreco(P) });
  const indiceArq = path.join(SAIDA, 'indice.json');
  const indice = lerJson(indiceArq, { empresas: {} });
  const existentes = Object.fromEntries(Object.entries(indice.empresas || {}).filter(([p]) => fs.existsSync(path.join(SAIDA, `${p}.json`))));
  const { novos, antigos, mudaram, velhos, fila: filaToda } = montarFila(linhas, existentes);
  const fila = so.length ? linhas.filter((l) => so.includes(l.prefixo)) : filaToda;

  const base = lerJson(CUSTOS, { custos: [] });
  let gastoMes = NaN; let tetoMes = NaN;
  try { const [u, l] = await Promise.all([resumoDoUso(), limitesVigentes()]); gastoMes = u.gastoMes; tetoMes = l.tetoMesUsd; } catch (e) { console.log(`  uso do mês sem leitura (${e.message}); segue só com o teto próprio`); }
  const orc = orcamento({ custos: base.custos, faltamNovos: novos.length + antigos.length, gastoMes, tetoMes, hoje });
  console.log(`relatórios: ${linhas.length} empresas · ${novos.length} sem relatório, ${antigos.length} sem setor e cenário, ${mudaram.length} com balanço ou fato novo, ${velhos.length} velhos · teto desta rodada US$ ${orc.teto.toFixed(2)} (${orc.primeira ? `primeira rodada, US$ ${orc.gastoPrimeira.toFixed(2)} de ${TETO_PRIMEIRA}` : `semana, US$ ${orc.gastoSemana.toFixed(2)} de ${TETO_SEMANAL}`}${Number.isFinite(gastoMes) ? `; IA no mês US$ ${gastoMes.toFixed(2)} de ${tetoMes}` : ''})`);

  if (previa) {
    const pasta = path.join(RAIZ, 'cache', 'relatorios-pacotes'); fs.mkdirSync(pasta, { recursive: true });
    for (const l of fila.slice(0, so.length ? 99 : 5)) {
      const pac = pacoteDe(l, dadosDe(l));
      fs.writeFileSync(path.join(pasta, `${l.prefixo}.txt`), pac.texto);
    }
    console.log(`  prévia: fila de ${fila.length}, cabem ~${Math.floor(orc.teto / PREVISAO)} nesta rodada; pacotes em cache/relatorios-pacotes/`);
    return;
  }
  const soPdf = process.env.RELATORIOS_SO_PDF === '1';
  if (!soPdf && !temChave()) console.log('  sem ANTHROPIC_API_KEY: só os PDFs');

  let gasto = 0; let feitos = 0; let recusados = 0;
  for (const l of soPdf || !temChave() ? [] : fila) {
    if (gasto + PREVISAO > orc.teto) break;
    const dados = dadosDe(l);
    const pac = pacoteDe(l, dados);
    const r = await redigir(pac, `${l.e.n} (${l.e.t})`);
    gasto += r.custo;
    if (r.custo) base.custos.push({ em: new Date().toISOString(), usd: Number(r.custo.toFixed(4)), primeira: orc.primeira, p: l.prefixo });
    gravarJson(CUSTOS, { custos: base.custos.slice(-3000) });
    if (!r.ok) {
      recusados++;
      console.log(`  ${l.prefixo}: recusado (${r.erros.slice(0, 3).join('; ')})`);
      if (r.parar) break;
      continue;
    }
    const usadas = r.texto.fontes.map((id) => ({ id, ...pac.fontes.get(id) })).filter((f) => f.url);
    const arquivo = {
      geradoEm: new Date().toISOString(), versao: VERSAO_TEXTO, prefixo: l.prefixo, ticker: l.e.t, nome: l.e.n, chave: l.chave,
      dataPreco: P.dataPreco, trimestre: pac.trimestre, modelo: r.modelo,
      titulo: r.texto.titulo, linhaFina: r.texto.linhaFina, destaques: r.texto.destaques,
      secoes: SECOES.map(([k, titulo]) => ({ k, titulo, paragrafos: r.texto.secoes[k] })).filter((s) => s.paragrafos.length),
      fontes: usadas, dados,
    };
    gravarJson(path.join(SAIDA, `${l.prefixo}.json`), arquivo);
    indice.empresas = { ...(indice.empresas || {}), [l.prefixo]: { chave: l.chave, em: arquivo.geradoEm, t: l.e.t, versao: VERSAO_TEXTO } };
    indice.geradoEm = arquivo.geradoEm;
    gravarJson(indiceArq, indice);
    feitos++;
    console.log(`  ${l.prefixo}: ok, US$ ${r.custo.toFixed(3)}${r.tentativas > 1 ? ' (2ª tentativa)' : ''}`);
  }
  console.log(`relatórios: ${feitos} escritos, ${recusados} recusados, US$ ${gasto.toFixed(2)} nesta rodada; ${Object.keys(indice.empresas || {}).length} empresas com relatório`);
  imprimirPdfs({ indice, indiceArq, porLinha: new Map(linhas.map((l) => [l.prefixo, l])), dadosDe });
}

/** O Chrome da máquina, o mesmo do relatorio-pdf.mjs. */
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Chromium.app/Contents/MacOS/Chromium', process.env.PRISMA_CHROME].filter(Boolean).find((x) => fs.existsSync(x));

/** Quem precisa de PDF novo, puro: sem PDF, PDF de desenho mais velho ou texto reescrito depois do PDF. */
export function precisaDePdf(x, pdfExiste) {
  if (!pdfExiste || !x?.pdf) return true;
  if ((x.pdf.versao || 0) < VERSAO_PDF) return true;
  return String(x.pdf.em || '') < String(x.em || '');
}

function imprimirPdfs({ indice, indiceArq, porLinha, dadosDe }) {
  if (!CHROME) { console.log('  PDF: sem Chrome nesta máquina'); return; }
  const marca = {
    negativo: fs.readFileSync(path.join(RAIZ, 'research', 'marca', 'the-link-research_assinatura_negativo.svg'), 'utf8'),
    cor: fs.readFileSync(path.join(RAIZ, 'research', 'marca', 'the-link-research_assinatura_cor.svg'), 'utf8'),
  };
  const tmp = path.join(RAIZ, 'cache', 'relatorios-html'); fs.mkdirSync(tmp, { recursive: true });
  let feitos = 0; let falhas = 0;
  for (const [prefixo, x] of Object.entries(indice.empresas || {})) {
    const json = path.join(SAIDA, `${prefixo}.json`); const pdf = path.join(SAIDA, `${prefixo}.pdf`);
    if (!fs.existsSync(json) || !precisaDePdf(x, fs.existsSync(pdf))) continue;
    const rel = lerJson(json); if (!rel?.titulo) continue;
    // Relatório da versão 1 não tem a foto dos números: ela é montada com os dados de hoje e guardada junto, para o
    // PDF sair igual se for impresso de novo.
    // A foto sem `carimbo` é de antes de 26/11/2026 e pode ter o preço do pregão em andamento com a data do
    // fechamento anterior: num texto da versão 1, que ainda vai ser reescrito, ela é refeita.
    if (!rel.dados || (!rel.dados.bolsa?.carimbo && (rel.versao || 1) < VERSAO_TEXTO)) {
      const l = porLinha.get(prefixo); if (!l) continue;
      rel.dados = dadosDe(l); gravarJson(json, rel);
    }
    const html = path.join(tmp, `${prefixo}.html`);
    fs.writeFileSync(html, htmlDoRelatorio(rel, marca));
    try { fs.rmSync(`${pdf}.parcial.pdf`, { force: true }); } catch {}
    try {
      execFileSync(CHROME, ['--headless', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=8000', `--print-to-pdf=${pdf}.parcial.pdf`, `file://${html}`], { stdio: 'ignore', timeout: 90000 });
      const t = fs.statSync(`${pdf}.parcial.pdf`).size;
      if (t < 10000) throw new Error(`PDF de ${t} bytes`);
      fs.renameSync(`${pdf}.parcial.pdf`, pdf);
      const em = new Date().toISOString();
      rel.pdf = { versao: VERSAO_PDF, em, kb: Math.round(t / 1024) }; gravarJson(json, rel);
      indice.empresas[prefixo] = { ...x, pdf: { versao: VERSAO_PDF, em, kb: Math.round(t / 1024) } };
      indice.geradoEm = em;
      gravarJson(indiceArq, indice);
      feitos++;
    } catch (e) {
      falhas++;
      console.log(`  ${prefixo}: PDF falhou (${String(e.message).split('\n')[0]})`);
    }
  }
  console.log(`relatórios: ${feitos} PDFs impressos${falhas ? `, ${falhas} falharam` : ''}; ${Object.values(indice.empresas || {}).filter((x) => x.pdf).length} empresas com PDF`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`site-relatorios: ${e.message}`); process.exit(1); });
}
