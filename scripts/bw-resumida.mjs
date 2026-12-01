#!/usr/bin/env node
// Carta Macro dos clientes: confere o texto contra a carta técnica do mesmo mês, desenha as sete páginas e imprime o
// PDF para a revisão. Nunca publica.
//
//   node scripts/bw-resumida.mjs --mes=AAAA-MM --texto=<json>            confere e imprime, sem gravar
//   node scripts/bw-resumida.mjs --mes=AAAA-MM --texto=<json> --gravar   grava o rascunho bw:resumida:<mês> (cópia antes)
//   node scripts/bw-resumida.mjs --mes=AAAA-MM                           refaz o documento a partir do rascunho gravado
//
// O texto é um JSON com capa, resumo, exterior, brasil, posicionamento, riscos, praticas e fechamento (a forma está em
// ESTRUTURA, app/js/bw-resumida-regras.js). Todo número dele tem de estar na técnica (api/_bw-resumida.js); a escala de
// cada classe, as mudanças, os gráficos e o disclaimer saem do dado, nunca do texto. Arquivos em
// cache/bw-auto/<mês>/clientes/ (ou --saida): carta-clientes.html, carta-clientes.pdf, conferencia-clientes.json e
// sigilo-clientes.json. Grava só com 0 bloqueio na conferência e nenhum achado grave de sigilo.
//
// Saída: 0 pronto; 3 pronto, mas há o que olhar (bloqueio, sigilo, [VERIFICAR], PDF que não saiu); 1 erro.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { raizPrincipal, carregarAmbiente, acharChrome, imprimir } from './bw-auto.mjs';
import {
  RE_MES, nomeDoMes, participantesDaTranscricao, termosDeSigilo, lerListaPrivada, textoVisivel, varrerSigilo, contarVerificar,
  paginaParaImprimir,
} from './_bw-auto.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTA_PRIVADA = path.join('dados', 'bw-privado', 'termos-sigilo.txt');

const AJUDA = `Carta Macro dos clientes (versão resumida, sem peso e sem score).

  node scripts/bw-resumida.mjs --mes=AAAA-MM --texto=<json>            confere e imprime, sem gravar
  node scripts/bw-resumida.mjs --mes=AAAA-MM --texto=<json> --gravar   grava o rascunho, depois de uma cópia
  node scripts/bw-resumida.mjs --mes=AAAA-MM                           refaz o documento do rascunho gravado

  --saida=<pasta>    onde gravar os arquivos (padrão: cache/bw-auto/<mês>/clientes/)
  --copias=<pasta>   onde fica a cópia do rascunho anterior (padrão: dados/bw-privado/backups)
  --por="quem"       quem escreveu o texto, para o registro

Nunca publica: a carta dos clientes vai para a plataforma só depois da revisão.`;

class ErroDeUso extends Error {}
const erro = (msg) => Object.assign(new ErroDeUso(msg), { status: 400 });
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function lerArgs(argv) {
  const o = {};
  for (const a of argv) {
    if (a === '-h' || a === '--ajuda') o.ajuda = true;
    else if (a === '--gravar') o.gravar = true;
    else {
      const m = a.match(/^--([a-z-]+)=([\s\S]*)$/);
      if (!m) throw erro(`Opção desconhecida: ${a} (veja --ajuda).`);
      const [, k, v] = m;
      if (k === 'mes') o.mes = v;
      else if (k === 'texto') o.texto = v;
      else if (k === 'saida') o.saida = v;
      else if (k === 'copias') o.copias = v;
      else if (k === 'por') o.por = v.trim();
      else throw erro(`Opção desconhecida: --${k} (veja --ajuda).`);
    }
  }
  if (!o.ajuda && !o.mes) throw erro('Falta --mes=AAAA-MM.');
  if (o.mes && !RE_MES.test(o.mes)) throw erro('--mes precisa ser AAAA-MM.');
  if (o.gravar && !o.texto) throw erro('--gravar precisa de --texto=<json>: sem texto novo não há o que gravar.');
  return o;
}

/** O HTML que o Chrome imprime, com a base da técnica e o estilo desta versão. Carrega o módulo do navegador sem DOM. */
async function montarHtml(carta, texto) {
  const tinhaDocument = 'document' in globalThis;
  if (!tinhaDocument) globalThis.document = { addEventListener() {}, getElementById() { return null; } };
  try {
    const m = await import('../app/js/bw-resumida-doc.js');
    const css = ['bw-documento.css', 'bw-resumida.css'].map((f) => fs.readFileSync(path.join(RAIZ, 'app', 'css', f), 'utf8')).join('\n');
    return paginaParaImprimir({
      titulo: `Carta Macro Brazil Wealth - ${maiuscula(nomeDoMes(carta.mes))} - Clientes`,
      css, rodape: m.rodapeResumida(carta), paginas: m.paginasResumida(carta), corpo: m.documentoResumido(carta, texto),
    });
  } finally {
    if (!tinhaDocument) delete globalThis.document;
  }
}

function relatar(r) {
  const alertas = [];
  const linha = (t) => console.log(t);
  linha('');
  linha(`Carta dos clientes de ${nomeDoMes(r.mes)} (técnica: ${r.statusTecnica || 'sem status'}), arquivos em ${r.saida}`);
  const c = r.conferencia;
  linha(`  números: ${c.numeros.conferidos} de ${c.numeros.total} conferidos contra a técnica; ${c.resumo.bloqueado} bloqueio(s), ${c.resumo.revisar} para revisar`);
  for (const i of c.itens.filter((x) => x.status === 'bloqueado')) linha(`    [bloqueado] ${i.caminho}: ${i.motivo}${i.contexto ? `  (...${i.contexto.trim()}...)` : ''}`);
  for (const i of c.itens.filter((x) => x.status === 'revisar')) linha(`    [revisar] ${i.caminho}: ${i.motivo}`);
  if (c.resumo.bloqueado) alertas.push(`${c.resumo.bloqueado} bloqueio(s) na conferência`);
  const altas = r.achados.filter((a) => a.severidade === 'alta');
  linha(`  sigilo: ${r.participantes} participante(s) da reunião e ${r.listaPrivada} termo(s) da lista privada; ${altas.length} grave(s), ${r.achados.length - altas.length} para olhar`);
  for (const a of r.achados.slice(0, 12)) linha(`    [${a.severidade}] "${a.termo}" (${a.origem}) ${a.ocorrencias}x: ${a.trechos[0] || ''}`);
  if (altas.length) alertas.push('nome ou assunto interno no texto');
  if (r.verificarMarcas) alertas.push('marcas [VERIFICAR] no texto');
  if (r.pdf.ok) {
    const semFonte = Object.entries(r.pdf.fontes).filter(([, ok]) => !ok).map(([f]) => f);
    linha(`  PDF: ${path.join(r.saida, 'carta-clientes.pdf')} (${r.pdf.paginas} páginas, ${Math.round(r.pdf.bytes / 1024)} KB)${semFonte.length ? `; fontes não confirmadas: ${semFonte.join(', ')}` : ''}`);
    if (semFonte.length) alertas.push(`fontes não confirmadas no PDF (${semFonte.join(', ')})`);
  } else {
    linha(`  PDF não saiu: ${r.pdf.motivo}`);
    if (process.env.PRISMA_BW_SEM_PDF !== '1') alertas.push('o PDF não saiu');
  }
  if (r.gravado) linha(`  gravado: bw:resumida:${r.mes} (rascunho)${r.copia ? `; cópia do anterior em ${r.copia}` : ''}`);
  else if (r.pediuGravar) linha('  NADA foi gravado: corrija o que está bloqueado e rode de novo.');
  linha(alertas.length ? `\nCom o que olhar antes de mandar: ${alertas.join('; ')}.` : '\nPronta para a revisão. Publicar não é com este script.');
  return alertas.length ? 3 : 0;
}

export async function principal(argv) {
  const o = lerArgs(argv);
  if (o.ajuda) { console.log(AJUDA); return 0; }
  const raizPrinc = raizPrincipal();
  carregarAmbiente([RAIZ, raizPrinc]);
  const [{ cartaParaDocumento }, { conferirResumida }, { lerRegistro, gravarRegistro }] = await Promise.all([
    import('../api/_bw-carta.js'), import('../api/_bw-resumida.js'), import('../api/_bw-registros.js'),
  ]);

  const doc = await cartaParaDocumento(o.mes);
  if (!doc?.carta) throw erro(`Não há carta técnica de ${o.mes}: a versão dos clientes sai dela.`);
  const id = `bw:resumida:${o.mes}`;
  const atual = await lerRegistro(id);
  let texto;
  if (o.texto) {
    try { texto = JSON.parse(fs.readFileSync(path.resolve(o.texto), 'utf8')); } catch (e) { throw erro(`Não deu para ler ${o.texto}: ${e.message}`); }
  } else {
    texto = atual?.payload?.texto;
    if (!texto) throw erro(`Não há rascunho gravado em ${id}: passe --texto=<json>.`);
  }

  const conferencia = conferirResumida({ texto, carta: doc.carta, grupos: doc.grupos, ordem: doc.ordem });
  const saida = path.resolve(o.saida || path.join(RAIZ, 'cache', 'bw-auto', o.mes, 'clientes'));
  fs.mkdirSync(saida, { recursive: true, mode: 0o700 });
  const html = await montarHtml(doc.carta, texto);
  const arqHtml = path.join(saida, 'carta-clientes.html');
  fs.writeFileSync(arqHtml, html, { mode: 0o600 });
  fs.writeFileSync(path.join(saida, 'conferencia-clientes.json'), JSON.stringify({ mes: o.mes, ...conferencia }, null, 2), { mode: 0o600 });

  // Sigilo sobre o documento inteiro, com a mesma varredura da técnica: quem falou na reunião, a lista privada e os
  // assuntos da casa.
  const participantes = participantesDaTranscricao(doc.carta.transcricao?.texto || '');
  const extras = [...new Set([RAIZ, raizPrinc])].flatMap((r) => { const arq = path.join(r, LISTA_PRIVADA); return fs.existsSync(arq) ? lerListaPrivada(fs.readFileSync(arq, 'utf8')) : []; });
  const visivel = textoVisivel(html);
  const achados = varrerSigilo(visivel, termosDeSigilo({ participantes, extras }));
  const verificarMarcas = contarVerificar(visivel);
  fs.writeFileSync(path.join(saida, 'sigilo-clientes.json'), JSON.stringify({ mes: o.mes, participantes: participantes.length, listaPrivada: extras.length, achados }, null, 2), { mode: 0o600 });

  let pdf = { ok: false, motivo: 'impressão desligada (PRISMA_BW_SEM_PDF=1)' };
  if (process.env.PRISMA_BW_SEM_PDF !== '1') {
    const chrome = acharChrome();
    pdf = chrome ? imprimir(chrome, arqHtml, path.join(saida, 'carta-clientes.pdf')) : { ok: false, motivo: 'Chrome não encontrado' };
  }

  let gravado = false;
  let copia = null;
  const altas = achados.filter((a) => a.severidade === 'alta').length;
  if (o.gravar && !conferencia.resumo.bloqueado && !altas && !verificarMarcas) {
    if (atual) {
      const pasta = path.resolve(o.copias || path.join(raizPrinc, 'dados', 'bw-privado', 'backups'));
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      copia = path.join(pasta, `resumida-${o.mes}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(copia, JSON.stringify(atual, null, 2), { mode: 0o600 });
    }
    const payload = {
      mes: o.mes, status: 'rascunho', texto, por: o.por || 'script bw-resumida', gravadoEm: new Date().toISOString(),
      conferencia: { resumo: conferencia.resumo, numeros: conferencia.numeros, itens: conferencia.itens },
      sigilo: { graves: altas, olhar: achados.length - altas },
    };
    await gravarRegistro(id, payload, atual?.atualizado_em || null);
    gravado = true;
  }

  return relatar({
    mes: o.mes, saida, conferencia, achados, participantes: participantes.length, listaPrivada: extras.length, verificarMarcas,
    pdf, gravado, copia, pediuGravar: Boolean(o.gravar), statusTecnica: doc.carta.status,
  });
}

const direto = (() => { try { return fs.realpathSync(process.argv[1] || '') === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (direto) {
  principal(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { console.error(e instanceof ErroDeUso || e?.status === 400 ? e.message : (e?.stack || e?.message || String(e))); process.exitCode = 1; },
  ).finally(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref(); });
}
