#!/usr/bin/env node
// Aplica numa Carta Macro já redigida as correções da revisão, sem chamar o modelo e pelo mesmo caminho do "Salvar" da
// tela (regras em scripts/_bw-corrigir.mjs). O padrão só confere: mostra cada troca, a conferência dos números antes e
// depois, os parágrafos longos, os gráficos da pauta e a varredura de nomes e assuntos internos. Grava só com --gravar,
// depois de uma cópia de todos os registros da edição, e cada registro só se ninguém o mudou desde a leitura.
//
//   node scripts/bw-corrigir.mjs --mes=AAAA-MM --arquivo=dados/bw-privado/correcoes-AAAA-MM.json          confere
//   node scripts/bw-corrigir.mjs --mes=AAAA-MM --arquivo=<correções> [--arquivo=<mais>] --gravar          grava
//   node scripts/bw-corrigir.mjs --mes=AAAA-MM --restaurar=<cópia> [--gravar]                              desfaz
//
// Mais de um --arquivo: aplicados em sequência. --copias=<pasta> troca a pasta das cópias (padrão:
// dados/bw-privado/backups da pasta principal, fora do git). Depois de gravar, refaça o PDF com
// node scripts/bw-auto.mjs --pdf --mes=AAAA-MM.
//
// Saída: 0 pronto; 3 recusado (a correção cria bloqueio na conferência, tira a carta do ponto de publicar ou põe nome
// ou assunto interno no texto); 1 erro. Testes em tests/bw-corrigir.test.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { raizPrincipal, carregarAmbiente } from './bw-auto.mjs';
import { participantesDaTranscricao, termosDeSigilo, lerListaPrivada, varrerSigilo } from './_bw-auto.mjs';
import { aplicarCorrecoes, conferirPauta, camposVisiveis, textosDaCarta, paragrafosLongos, recorte, ErroDeCorrecao } from './_bw-corrigir.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTA_PRIVADA = path.join('dados', 'bw-privado', 'termos-sigilo.txt');

const AJUDA = `Correções numa Carta Macro já redigida, pelo caminho do "Salvar" da tela.

  node scripts/bw-corrigir.mjs --mes=AAAA-MM --arquivo=<correções>            confere (não grava nada)
  node scripts/bw-corrigir.mjs --mes=AAAA-MM --arquivo=<correções> --gravar   grava, depois de uma cópia
  node scripts/bw-corrigir.mjs --mes=AAAA-MM --restaurar=<cópia> [--gravar]   volta à cópia

  --arquivo=<json>   repetível: aplicados em sequência
  --copias=<pasta>   onde ficam as cópias (padrão: dados/bw-privado/backups)`;

export class ErroDeUso extends Error {}
const falha = (msg) => new ErroDeCorrecao(msg);

export function lerArgs(argv) {
  const o = { arquivos: [], gravar: false, conferir: false, ajuda: false };
  for (const a of argv) {
    if (a === '--ajuda' || a === '--help' || a === '-h') o.ajuda = true;
    else if (a === '--gravar') o.gravar = true;
    else if (a === '--conferir') o.conferir = true;
    else if (a.startsWith('--mes=')) o.mes = a.slice(6);
    else if (a.startsWith('--arquivo=')) o.arquivos.push(a.slice(10));
    else if (a.startsWith('--restaurar=')) o.restaurar = a.slice(12);
    else if (a.startsWith('--copias=')) o.copias = a.slice(9);
    else throw new ErroDeUso(`Opção desconhecida: ${a}\n\n${AJUDA}`);
  }
  if (o.ajuda) return o;
  if (!/^\d{4}-\d{2}$/.test(o.mes || '')) throw new ErroDeUso(`Falta --mes=AAAA-MM.\n\n${AJUDA}`);
  if (o.gravar && o.conferir) throw new ErroDeUso('--gravar e --conferir juntos: escolha um.');
  if (o.restaurar && o.arquivos.length) throw new ErroDeUso('--restaurar não se mistura com --arquivo.');
  if (!o.restaurar && !o.arquivos.length) throw new ErroDeUso(`Falta --arquivo=<correções> ou --restaurar=<cópia>.\n\n${AJUDA}`);
  return o;
}

// Igualdade de conteúdo sem depender da ordem das chaves: o Supabase devolve o jsonb na ordem dele.
function iguais(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => iguais(x, b[i]));
  const ka = Object.keys(a).filter((k) => a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && iguais(a[k], b[k]));
}

const idDaCarta = (mes) => `bw:carta:${mes}`;
const idDoGrupo = (mes, g) => `bw:carta:${mes}:${g}`;
const linha = (s = '') => console.log(s);
const curto = (t, n = 160) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

async function lerCarta(mes, { lerRegistro, GRUPOS }) {
  const r = await lerRegistro(idDaCarta(mes));
  if (!r) throw falha(`Não há carta de ${mes}.`);
  const principal = r.payload;
  if (principal.status === 'publicada') throw falha(`A carta de ${mes} está publicada: carta publicada não se altera.`);
  if (principal.importada) throw falha(`A carta de ${mes} foi importada de um PDF: não tem texto por grupo para corrigir.`);
  const grupos = {};
  const versoes = { principal: r.atualizado_em };
  for (const g of Object.keys(GRUPOS)) {
    if (GRUPOS[g].opcional && !principal.pauta?.especial) continue;
    const x = await lerRegistro(idDoGrupo(mes, g));
    if (!x) continue;
    grupos[g] = x.payload;
    versoes[g] = x.atualizado_em;
  }
  return { principal, grupos, versoes };
}

function termos(principal) {
  const participantes = participantesDaTranscricao(principal.transcricao?.texto || '');
  const extras = [...new Set([RAIZ, raizPrincipal()])].flatMap((r) => {
    const arq = path.join(r, LISTA_PRIVADA);
    return fs.existsSync(arq) ? lerListaPrivada(fs.readFileSync(arq, 'utf8')) : [];
  });
  return termosDeSigilo({ participantes, extras });
}

const chaveItem = (i) => `${i.secao}|${i.onde}|${i.trecho}|${i.status}|${i.motivo || ''}`;

/** O relatório da conferência, antes e depois. Devolve o motivo da recusa, se houver. */
function relatarConferencia({ antes, depois, verificar, LIMITE_PARAGRAFO, declaradas, extrairNumeros }) {
  const v0 = verificar(antes.principal, antes.grupos);
  const v1 = verificar(depois.principal, depois.grupos);
  const motivos = [];
  linha(`\nConferência dos números e da voz`);
  linha(`  antes:  ${v0.resumo.ok} ok, ${v0.resumo.revisar} para revisar, ${v0.resumo.bloqueado} bloqueado(s); publicável: ${v0.podePublicar ? 'sim' : 'não'}`);
  linha(`  depois: ${v1.resumo.ok} ok, ${v1.resumo.revisar} para revisar, ${v1.resumo.bloqueado} bloqueado(s); publicável: ${v1.podePublicar ? 'sim' : 'não'}`);
  if (v1.gruposFaltando?.length) linha(`  grupos faltando: ${v1.gruposFaltando.join(', ')}`);
  const vistos = new Set(v0.itens.filter((i) => i.status === 'bloqueado').map(chaveItem));
  const bloqueados = v1.itens.filter((i) => i.status === 'bloqueado');
  for (const i of bloqueados) linha(`  BLOQUEADO${vistos.has(chaveItem(i)) ? ' (já estava)' : ''} · ${i.secao} · ${i.onde} · ${i.trecho} · ${curto(i.motivo, 140)}`);
  for (const i of v1.itens.filter((x) => x.status === 'revisar')) linha(`  revisar · ${i.secao} · ${i.onde} · ${curto(i.trecho, 40)} · ${curto(i.motivo, 140)}`);
  if (v1.resumo.bloqueado > v0.resumo.bloqueado) motivos.push(`a conferência passa de ${v0.resumo.bloqueado} para ${v1.resumo.bloqueado} bloqueado(s)`);
  else if (bloqueados.some((i) => !vistos.has(chaveItem(i)))) motivos.push('há bloqueio novo na conferência');
  if (v0.podePublicar && !v1.podePublicar) motivos.push('a carta deixaria de estar pronta para publicar');

  // Os números que ganharam origem explícita: o status de cada um no texto, depois da correção.
  if (declaradas.length) {
    linha('\nNúmeros com origem declarada no arquivo');
    for (const d of declaradas) {
      const chave = extrairNumeros(d.trecho)[0]?.chave;
      const itens = v1.itens.filter((i) => i.origem !== 'voz' && extrairNumeros(i.trecho || '')[0]?.chave === chave);
      if (!itens.length) linha(`  ${d.id} · ${d.trecho}: não aparece no texto (a declaração fica sem uso)`);
      for (const i of itens) linha(`  ${d.id} · ${d.trecho} · ${i.secao} · ${i.onde}: ${i.status} (${curto(i.motivo, 110)})`);
    }
  }

  const longos = paragrafosLongos(depois.grupos, LIMITE_PARAGRAFO);
  linha(`\nParágrafos acima de ${LIMITE_PARAGRAFO} caracteres: ${longos.length ? longos.map((l) => `${l.secao} ${l.onde} (${l.tamanho})`).join('; ') : 'nenhum'}`);
  return { v0, v1, motivos };
}

function relatarPautaESigilo(antes, depois) {
  const motivos = [];
  const p0 = new Set(conferirPauta(antes.principal, antes.grupos).map((a) => `${a.secao}|${a.subsecao}`));
  const p1 = conferirPauta(depois.principal, depois.grupos);
  linha(`\nGráficos da pauta sem a subseção que os pediu: ${p1.length ? '' : 'nenhum'}`);
  for (const a of p1) linha(`  ${p0.has(`${a.secao}|${a.subsecao}`) ? '(já estava) ' : 'NOVO '}${a.secao} · "${a.subsecao}" · ${a.graficos.join(' / ')}: ${a.motivo}`);

  const lista = termos(depois.principal);
  const contagem = (achados) => new Map(achados.map((a) => [`${a.severidade}|${a.termo}`, a]));
  const s0 = contagem(varrerSigilo(textosDaCarta(antes.principal, antes.grupos), lista));
  const s1 = varrerSigilo(textosDaCarta(depois.principal, depois.grupos), lista);
  const campos = camposVisiveis(depois.principal, depois.grupos);
  linha(`\nNomes e assuntos internos no texto (${lista.length} termos): ${s1.length ? '' : 'nenhum'}`);
  for (const a of s1) {
    const antesN = s0.get(`${a.severidade}|${a.termo}`)?.ocorrencias || 0;
    // Nome de quem falou e termo da lista privada não se imprimem, nem dentro do trecho: vai o lugar. Termo da casa
    // é público e vai com o trecho.
    const pessoal = a.origem === 'quem falou na reunião' || a.origem === 'lista privada';
    const termo = lista.find((t) => t.termo === a.termo);
    const onde = pessoal
      ? campos.filter((c) => termo && varrerSigilo(c.texto, [termo]).length).map((c) => c.local).slice(0, 4).join('; ')
      : curto(a.trechos[0], 120);
    linha(`  ${a.severidade} · ${a.origem} · ${antesN} → ${a.ocorrencias} · ${onde}`);
    if (a.severidade === 'alta' && a.ocorrencias > antesN) motivos.push(`a correção põe no texto um termo da lista de sigilo (${a.origem})`);
  }
  return motivos;
}

function caminhoDasCopias(o) {
  const pasta = o.copias ? path.resolve(o.copias) : path.join(raizPrincipal(), 'dados', 'bw-privado', 'backups');
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  return pasta;
}

function guardarCopia(o, mes, { principal, grupos, versoes }, rotulo) {
  const pasta = caminhoDasCopias(o);
  const em = new Date().toISOString();
  const arq = path.join(pasta, `${mes}-${em.replace(/[:.]/g, '-')}-${rotulo}.json`);
  const conteudo = { mes, em, origem: 'bw-corrigir', principal: { payload: principal, versao: versoes.principal }, grupos: Object.fromEntries(Object.entries(grupos).map(([g, p]) => [g, { payload: p, versao: versoes[g] }])) };
  fs.writeFileSync(arq, JSON.stringify(conteudo), { mode: 0o600, flag: 'wx' });
  return arq;
}

/** Grava o que mudou, cada registro condicionado à versão lida, e lê de volta para conferir. */
async function gravar(mes, planos, { lerRegistro, gravarRegistro }) {
  for (const p of planos) {
    const atual = await lerRegistro(p.id);
    if ((atual?.atualizado_em || null) !== (p.versao || null)) throw falha(`${p.id} mudou desde a leitura (outra sessão gravou). Nada foi gravado; rode de novo.`);
  }
  const gravados = [];
  try {
    for (const p of planos) {
      const salvo = await gravarRegistro(p.id, p.payload, p.versao);
      gravados.push({ id: p.id, versao: salvo.atualizado_em });
      const lido = await lerRegistro(p.id);
      if (!lido || !iguais(lido.payload, p.payload)) throw falha(`${p.id} foi gravado, mas a leitura de volta não confere.`);
    }
  } catch (e) {
    if (gravados.length) linha(`\nGravados antes da falha: ${gravados.map((g) => `${g.id} (${g.versao})`).join(', ')}`);
    throw e;
  }
  return gravados;
}

async function corrigir(o, mods) {
  const lida = await lerCarta(o.mes, mods);
  let atual = { principal: lida.principal, grupos: lida.grupos };
  const relatorio = [];
  const declaradas = [];
  const mudados = new Set();
  let principalMudou = false;
  for (const arq of o.arquivos) {
    const correcoes = JSON.parse(fs.readFileSync(arq, 'utf8'));
    if (correcoes.mes && correcoes.mes !== o.mes) throw falha(`${arq} é da carta de ${correcoes.mes}, não de ${o.mes}.`);
    const r = aplicarCorrecoes(atual, correcoes, { arquivo: path.basename(arq) });
    atual = { principal: r.principal, grupos: r.grupos };
    relatorio.push(...r.relatorio);
    declaradas.push(...(correcoes.declaracoes || []));
    r.mudados.forEach((g) => mudados.add(g));
    principalMudou ||= r.principalMudou;
  }

  linha(`Carta de ${o.mes} · ${relatorio.length} correção(ões) em ${o.arquivos.map((a) => path.basename(a)).join(', ')}`);
  for (const r of relatorio) {
    const { antes, depois } = r.op === 'troca' || r.op === 'pauta' ? recorte(r.antes, r.depois) : { antes: r.antes, depois: r.depois };
    linha(`\n${r.id} · ${r.op} · ${[r.grupo, r.secao, r.onde].filter(Boolean).join(' · ')}`);
    if (antes) linha(`  antes:  ${curto(antes, 400)}`);
    linha(`  depois: ${curto(depois, 600)}`);
  }

  const { v1, motivos } = relatarConferencia({ antes: lida, depois: atual, declaradas, ...mods });
  motivos.push(...relatarPautaESigilo(lida, atual));
  if (motivos.length) {
    linha(`\nRECUSADO: ${motivos.join('; ')}. Nada foi gravado.`);
    return 3;
  }
  const planos = [
    ...[...mudados].map((g) => ({ id: idDoGrupo(o.mes, g), payload: atual.grupos[g], versao: lida.versoes[g] })),
    ...(principalMudou ? [{ id: idDaCarta(o.mes), payload: atual.principal, versao: lida.versoes.principal }] : []),
  ];
  if (!o.gravar) {
    linha(`\nSó conferência: ${planos.length} registro(s) mudariam (${planos.map((p) => p.id.split(':').slice(3).join(':') || 'edição').join(', ')}). Para gravar, repita com --gravar.`);
    return 0;
  }
  if (!planos.length) { linha('\nNada mudou: nada a gravar.'); return 0; }
  const copia = guardarCopia(o, o.mes, lida, 'antes-da-correcao');
  linha(`\nCópia de tudo como estava: ${copia}`);
  const gravados = await gravar(o.mes, planos, mods);
  linha(`Gravado: ${gravados.map((g) => `${g.id} (${g.versao})`).join(', ')}`);
  linha(`Para desfazer: node scripts/bw-corrigir.mjs --mes=${o.mes} --restaurar=${copia} --gravar`);
  linha(`Publicável: ${v1.podePublicar ? 'sim' : 'não'}. Refaça o PDF: node scripts/bw-auto.mjs --pdf --mes=${o.mes}`);
  return 0;
}

async function restaurar(o, mods) {
  const copia = JSON.parse(fs.readFileSync(o.restaurar, 'utf8'));
  if (copia.mes !== o.mes) throw falha(`A cópia é da carta de ${copia.mes}, não de ${o.mes}.`);
  const lida = await lerCarta(o.mes, mods);
  const alvo = { principal: copia.principal.payload, grupos: Object.fromEntries(Object.entries(copia.grupos || {}).map(([g, x]) => [g, x.payload])) };
  const planos = [];
  if (!iguais(lida.principal, alvo.principal)) planos.push({ id: idDaCarta(o.mes), payload: alvo.principal, versao: lida.versoes.principal });
  for (const [g, p] of Object.entries(alvo.grupos)) {
    if (!iguais(lida.grupos[g], p)) planos.push({ id: idDoGrupo(o.mes, g), payload: p, versao: lida.versoes[g] ?? null });
  }
  linha(`Carta de ${o.mes} · volta à cópia de ${copia.em}: ${planos.length ? planos.map((p) => p.id).join(', ') : 'já está igual à cópia'}`);
  const v = mods.verificar({ ...lida.principal, ...alvo.principal }, { ...lida.grupos, ...alvo.grupos });
  linha(`Conferência do estado restaurado: ${v.resumo.ok} ok, ${v.resumo.revisar} para revisar, ${v.resumo.bloqueado} bloqueado(s); publicável: ${v.podePublicar ? 'sim' : 'não'}`);
  if (!o.gravar || !planos.length) { if (planos.length) linha('Só conferência. Para gravar, repita com --gravar.'); return 0; }
  const antes = guardarCopia(o, o.mes, lida, 'antes-de-restaurar');
  linha(`Cópia do estado atual: ${antes}`);
  // A cópia guarda a ordem certa: grupos primeiro, a edição por último.
  planos.sort((a, b) => (a.id === idDaCarta(o.mes)) - (b.id === idDaCarta(o.mes)));
  const gravados = await gravar(o.mes, planos, mods);
  linha(`Restaurado: ${gravados.map((g) => `${g.id} (${g.versao})`).join(', ')}`);
  return 0;
}

export async function principal(argv) {
  const o = lerArgs(argv);
  if (o.ajuda) { linha(AJUDA); return 0; }
  carregarAmbiente([RAIZ, raizPrincipal()]);
  const [{ lerRegistro, gravarRegistro }, { verificar }, { GRUPOS }, { LIMITE_PARAGRAFO, extrairNumeros }] = await Promise.all([
    import('../api/_bw-registros.js'), import('../api/_bw-carta.js'), import('../api/_bw-prompts.js'), import('../api/_bw-verificar.js'),
  ]);
  const local = process.env.PRISMA_BW_ARQUIVO || !(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  linha(`Base: ${local ? `arquivo local (${process.env.PRISMA_BW_ARQUIVO ? path.basename(process.env.PRISMA_BW_ARQUIVO) : 'data/bw.json'})` : 'Supabase'}\n`);
  const mods = { lerRegistro, gravarRegistro, verificar, GRUPOS, LIMITE_PARAGRAFO, extrairNumeros };
  return o.restaurar ? restaurar(o, mods) : corrigir(o, mods);
}

const direto = (() => { try { return fs.realpathSync(process.argv[1] || '') === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (direto) {
  principal(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { console.error(e instanceof ErroDeUso || e instanceof ErroDeCorrecao || e?.status === 409 ? e.message : (e?.stack || e?.message || String(e))); process.exitCode = 1; },
  ).finally(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref(); });
}
