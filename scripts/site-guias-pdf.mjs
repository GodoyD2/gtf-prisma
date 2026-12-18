// O Guia de Ações e o Guia de BDRs em PDF para o site público (pedido do dono, 26/11/2026: "quando abrir o guia de
// ações e guia de BDRs, já abrir direto pra aquele PDF, nem que seja um rascunho do que temos atualmente").
//
//   node scripts/site-guias-pdf.mjs           os dois guias
//   GUIAS_PDF_SAIDA=<pasta> ...               ensaio: grava os PDFs e o índice nessa pasta, sem tocar no api/_guias/
//
// As folhas são as MESMAS da aba PDF do Guia no Prisma interno (app/js/guia-pdf.js + app/css/guia.css), com a última
// edição publicada ou, sem nenhuma, o rascunho com a marca d'água (documentoDoGuia, api/_guia.js). O Chrome sem tela
// imprime. Saem em api/_guias/ (fora do git, no bundle da Function de assinatura, não servidos como estático): o PDF
// traz recomendação e alvo da equipe, que com a cobrança ligada são do plano Investidor. Quem entrega é
// /api/assinatura?acao=guia-pdf&livro=acoes|bdrs, e ?acao=guias diz o que existe (mês, páginas, se é rascunho).
//
// A capa (desde 27/11/2026, pedido do dono: as capas do vídeo de divulgação "também no próprio site") é a do livro do
// relatório, com a tinta e o desenho de research/capas-arte.js, a mesma arte da estante da home. Só o PDF do site a
// pede (`capa: 'livro'`): o Guia interno continua abrindo direto na tabela, como a equipe pediu em 11/11/2026.
//
// Guia que falha (Supabase fora, universo ausente, Chrome que não imprime) mantém o PDF anterior dele.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { documentoDoGuia } from '../api/_guia.js';
import { paginasDoGuia, folhasHtml } from '../app/js/guia-pdf.js';
import { moduloDoPdf, moduloDoIndiceDosGuias, LIVROS_DO_SITE, nomeDoArquivo } from './_guias-pdf.mjs';
// Script comum do site, sem export: deixa a arte das capas em globalThis.PrismaCapas.
import '../research/capas-arte.js';

carregarEnv();
const executar = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = process.env.GUIAS_PDF_SAIDA ? path.resolve(process.env.GUIAS_PDF_SAIDA) : path.join(RAIZ, 'api/_guias');
const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/chromium', '/opt/pw-browsers/chromium',
].filter(Boolean).find((c) => fs.existsSync(c));

const css = fs.readFileSync(path.join(RAIZ, 'app/css/guia.css'), 'utf8');

function paginaHtml(doc) {
  const C = globalThis.PrismaCapas;
  // A impressão usa HTML temporário, fora da raiz servida. Embuta a gravura para o PDF funcionar sem servidor.
  const rota = C.caminho(doc.livro);
  const dados = rota ? fs.readFileSync(path.join(RAIZ, rota)).toString('base64') : '';
  const arte = { svg: C.arte(doc.livro, { cls: 'gui-cl-arte', id: 'guip', dados }), fundo: C.fundo(doc.livro) };
  const { paginas } = paginasDoGuia({ ...doc, ids: 'guip', capa: 'livro', arte });
  // A cópia de impressão do Guia é a mesma do botão "Imprimir ou salvar em PDF": só que aqui é o documento inteiro.
  return {
    paginas: paginas.length,
    html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${doc.nome} - ${doc.edicao.mes}${doc.rascunho ? ' (rascunho)' : ''}</title>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@118,800&display=swap" rel="stylesheet">
<style>${css}
/* Regras exclusivas da folha de abertura dos PDFs públicos. */
.gui-impressao .gui-capa-l .gui-cl-luz{display:none}
.gui-impressao .gui-capa-l .gui-cl-arte{top:auto;bottom:81mm;right:0;width:132mm;height:auto}
.gui-impressao .gui-capa-l .gui-cl-meio{max-width:143mm}
.gui-impressao .gui-capa-l .gui-t1{font:400 95px/.95 "Times New Roman",Times,serif;letter-spacing:-.04em;max-width:8ch}
.gui-impressao .gui-capa-l .gui-cl-base{margin-top:18mm}

${doc.livro === 'bdrs' ? `
.gui-impressao .gui-capa-l :is(.gui-t1,.gui-capa-kicker,.gui-capa-kicker b,.gui-capa-kicker i,.gui-capa-meta,.gui-capa-meta b,.gui-t3,.gui-cd-n b,.gui-cd-n span,.gui-capa-pe,.gui-capa-pe *){color:#1b1346;border-color:#1b13465c}
.gui-impressao .gui-capa-l .gui-cl-base{border-color:#1b134650}
.gui-impressao .gui-capa-l .gui-logo-capa path{fill:#1b1346}
` : ''}
@page { size: A4 landscape; margin: 0; }
html,body{margin:0;padding:0;background:#fff}
.gui-impressao{display:block !important;background:#fff}
.gui-impressao .gui-pdf-mesa{display:block;padding:0}
.gui-impressao .gui-pg-rot{display:none !important}
.gui-impressao .gui-pg-cx{zoom:1 !important;break-after:page;page-break-after:always;break-inside:avoid}
.gui-impressao .gui-pg-cx:last-child{break-after:auto;page-break-after:auto}
.gui-impressao .gui-pg{height:209.9mm;box-shadow:none;border-radius:0}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
</style></head><body><div class="gui-impressao"><div class="gui-raiz">${folhasHtml(paginas, 'guip')}</div></div></body></html>`,
  };
}

async function imprimir(html, destino) {
  const temporario = destino.replace(/\.pdf$/, '.html');
  fs.writeFileSync(temporario, html);
  try {
    await executar(CHROME, [
      '--headless', '--disable-gpu', '--no-pdf-header-footer', '--no-sandbox',
      // A Inter vem do Google Fonts (o @import do guia.css): sem a espera o PDF sai na fonte de reserva.
      '--virtual-time-budget=8000',
      `--print-to-pdf=${destino}`,
      `file://${temporario}`,
    ], { maxBuffer: 32 * 1024 * 1024, timeout: 120000 });
  } finally { fs.rmSync(temporario, { force: true }); }
}

async function principal() {
  if (!CHROME) { console.error('site-guias-pdf: sem Chrome, Brave ou Chromium para imprimir'); process.exit(1); }
  fs.mkdirSync(SAIDA, { recursive: true });
  const indicePath = path.join(SAIDA, 'indice.json');
  let indice = {};
  try { indice = JSON.parse(fs.readFileSync(indicePath, 'utf8')); } catch { indice = {}; }
  let falhas = 0;
  for (const livro of LIVROS_DO_SITE) {
    try {
      const doc = await documentoDoGuia(livro);
      if (!doc || !doc.linhas?.length) throw new Error('guia sem linhas (universo ausente?)');
      const { html, paginas } = paginaHtml(doc);
      // O PDF solto fica em cache/guias/ (para conferir); no bundle vai só o módulo.
      const pdf = path.join(process.env.GUIAS_PDF_SAIDA ? SAIDA : path.join(RAIZ, 'cache/guias'), `${livro}.pdf`);
      fs.mkdirSync(path.dirname(pdf), { recursive: true });
      const novo = `${pdf}.novo.pdf`;
      await imprimir(html, novo);
      const buf = fs.readFileSync(novo);
      if (buf.length < 10000 || buf.subarray(0, 5).toString() !== '%PDF-') throw new Error(`PDF inválido (${buf.length} bytes)`);
      fs.renameSync(novo, pdf);
      fs.writeFileSync(path.join(SAIDA, `${livro}.js`), moduloDoPdf(buf));
      indice[livro] = {
        nome: doc.nome, estado: doc.estado, edicao: doc.edicao.id, mes: doc.edicao.mes,
        elaboradoEm: doc.hoje || null, precosDe: doc.precosDe || null, companhias: doc.linhas.length,
        paginas, bytes: buf.length, arquivo: nomeDoArquivo(doc), geradoEm: new Date().toISOString(),
      };
      console.log(`  ${doc.nome}: ${doc.estado}, ${doc.edicao.mes}, ${doc.linhas.length} companhias, ${paginas} páginas, ${(buf.length / 1024).toFixed(0)} KB`);
    } catch (e) {
      falhas++;
      console.error(`  ${livro}: ${e.message}${indice[livro] ? ' (fica o PDF anterior)' : ''}`);
    }
  }
  fs.writeFileSync(indicePath, JSON.stringify(indice, null, 1));
  fs.writeFileSync(path.join(SAIDA, '_indice.js'), moduloDoIndiceDosGuias(Object.keys(indice).filter((l) => fs.existsSync(path.join(SAIDA, `${l}.js`))), indice));
  if (falhas === LIVROS_DO_SITE.length) process.exit(1);
}

await principal();
