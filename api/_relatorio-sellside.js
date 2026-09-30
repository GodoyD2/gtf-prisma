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

/*
 * A chave vem da URL e por isso é tratada como hostil.
 *
 * Só passa o formato exato que o índice produz: mês, casa e nome de arquivo
 * `.txt`, sem barra a mais, sem `..`, sem caminho absoluto. Qualquer outra
 * coisa é recusada antes de tocar no disco.
 */
const CHAVE = /^(\d{4}-\d{2})\/([^/]{1,60})\/([^/]{1,200}\.txt)$/;

let raizAcervo;

function acharAcervo() {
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
    if (!item.isDirectory()) continue;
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
  const m = String(chave || '').match(CHAVE);
  if (!m) return null;
  const [, mes, casa, arquivo] = m;
  const nome = arquivo.replace(/\.txt$/, '');

  const acervo = acharAcervo();
  if (acervo) {
    const pdf = path.join(acervo, 'SellSide', mes, casa, `${nome}.pdf`);
    // `resolve` fecha a porta para qualquer travessia que o regex tenha deixado passar.
    if (path.resolve(pdf).startsWith(path.resolve(acervo)) && fs.existsSync(pdf)) {
      return { tipo: 'arquivo', caminho: pdf, nome: `${nome}.pdf` };
    }
  }

  // Busca por título no Drive: abre com a conta de quem clicou, sem expor nada.
  return {
    tipo: 'drive',
    url: `https://drive.google.com/drive/search?q=${encodeURIComponent(`title:"${nome}"`)}`,
    nome,
  };
}
