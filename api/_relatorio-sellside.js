// Abre o relatório original a partir da chave do índice.
//
// O índice guarda a chave do arquivo de TEXTO (`2026-08/BTG/Cyrela - BTG -
// 06-08-26.txt`), e o PDF original tem exatamente o mesmo nome no ramo
// `SellSide/`. Conferido no acervo.
//
// Dois caminhos, porque os dois ambientes são diferentes:
//
// - **Local**, com o Drive para Desktop montado: o PDF é servido direto, e o
//   relatório abre no navegador sem sair do Prisma.
// - **Produção**, onde não existe montagem: redireciona para a busca do Drive
//   pelo nome do arquivo. Um clique a mais, e continua respeitando quem tem
//   acesso à pasta, porque quem abre é o Drive com a conta de quem clicou.
//
// O que NÃO se faz aqui é servir o PDF a partir da Vercel: o acervo é research
// de terceiros e não pode virar arquivo público.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { carregarCatalogo, chaveDeRelatorioValida } from './_research.js';

/*
 * A chave vem da URL e por isso é tratada como hostil.
 *
 * Aceita somente a estrutura do catálogo, inclusive o ramo Macro. A chave
 * precisa pertencer ao índice antes de o endpoint consultar o arquivo.
 */
let raizAcervo;

function acharAcervo() {
  if (process.env.PRISMA_SELLSIDE_PASTA) return process.env.PRISMA_SELLSIDE_PASTA;
  if (raizAcervo !== undefined) return raizAcervo;
  raizAcervo = null;
  const nuvem = path.join(os.homedir(), 'Library', 'CloudStorage');
  if (!fs.existsSync(nuvem)) return raizAcervo;
  for (const conta of fs.readdirSync(nuvem)) {
    if (!conta.startsWith('GoogleDrive-')) continue;
    for (const base of ['Meu Drive', 'My Drive', '.shortcut-targets-by-id']) {
      const inicio = path.join(nuvem, conta, base);
      if (!fs.existsSync(inicio)) continue;
      const achado = procurar(inicio, 'SellSide-Texto', 3);
      if (achado) { raizAcervo = path.dirname(achado); return raizAcervo; }
    }
  }
  return raizAcervo;
}

function procurar(raiz, alvo, profundidade) {
  if (profundidade < 0) return null;
  let itens = [];
  try { itens = fs.readdirSync(raiz, { withFileTypes: true }); } catch { return null; }
  for (const item of itens) {
    if (!item.isDirectory() || item.name === '.Encrypted') continue;
    if (item.name === alvo) return path.join(raiz, item.name);
    const fundo = procurar(path.join(raiz, item.name), alvo, profundidade - 1);
    if (fundo) return fundo;
  }
  return null;
}

/**
 * Onde está o relatório da chave.
 * @returns {{ tipo: 'arquivo', caminho: string, nome: string } | { tipo: 'drive', url: string, nome: string } | null}
 */
export function localizarRelatorio(chave) {
  if (!chaveDeRelatorioValida(chave)) return null;
  const arquivo = path.basename(chave);
  const nome = arquivo.replace(/\.txt$/, '');

  const acervo = acharAcervo();
  if (acervo) {
    const basePdf = path.resolve(acervo, 'SellSide');
    const pdf = path.resolve(basePdf, chave.replace(/\.txt$/, '.pdf'));
    // `resolve` fecha a porta para qualquer travessia que o regex tenha deixado passar.
    if (pdf.startsWith(basePdf + path.sep) && fs.existsSync(pdf)) {
      return { tipo: 'arquivo', caminho: pdf, nome: `${nome}.pdf` };
    }
  }

  // Busca por título no Drive: abre com a conta de quem clicou, sem expor nada.
  return {
    tipo: 'drive',
    url: `https://drive.google.com/drive/search?q=${encodeURIComponent(`type:pdf title:"${nome}"`)}`,
    nome,
  };
}

// Pertinência ao catálogo impede usar esta rota para explorar outros arquivos do Drive.
export async function consultarRelatorio(chave, { formato = 'pdf' } = {}) {
  if (!chaveDeRelatorioValida(chave)) return { status: 400, body: { erro: 'Chave de relatório inválida.' } };
  const catalogo = await carregarCatalogo();
  if (!catalogo?.itens?.some((item) => item.chave === chave)) {
    return { status: 404, body: { erro: 'Relatório não encontrado no acervo.' } };
  }
  const alvo = localizarRelatorio(chave);
  if (formato === 'json') {
    return { status: 200, body: {
      tipo: alvo.tipo, nome: alvo.nome,
      url: alvo.tipo === 'drive' ? alvo.url : `/api/relatorio-sellside?chave=${encodeURIComponent(chave)}`,
    } };
  }
  if (alvo.tipo === 'drive') return { status: 302, url: alvo.url };
  const pdf = fs.readFileSync(alvo.caminho);
  if (pdf.subarray(0, 5).toString() !== '%PDF-') {
    return { status: 422, body: { erro: 'O arquivo original não é um PDF legível. Consulte o documento no Drive.' } };
  }
  return { status: 200, pdf, nome: alvo.nome };
}
