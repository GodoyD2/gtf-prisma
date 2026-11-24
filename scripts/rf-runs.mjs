// Lê os runs de renda fixa da pasta "Runs de Crédito" do Drive (Originais/AAAA-MM/), que o Corleta alimenta todo dia.
// Usado por scripts/bw-rf.mjs; sozinho, mostra o que leu:
//
//   node scripts/rf-runs.mjs            -> resumo por arquivo e os avisos
//   RF_PASTA=<pasta> node scripts/rf-runs.mjs   -> outra pasta (teste)
//
// SOMENTE LEITURA, como o acervo de research: nada aqui cria, move, renomeia ou apaga arquivo na pasta do Drive (a
// conta do Arthur é editora dela, então a garantia é o código). Este script não escreve nada; quem grava a base lida
// (cache/rf/runs-base.json, fora do git e do deploy) é o scripts/bw-rf.mjs.
//
// O PDF de crédito privado da Safra é lido por api/_pdf-texto.js (posição de cada letra), NÃO pelo PDFKit: o arquivo
// vem do Chrome com fontes Type3 e o PDFKit devolve as letras fora de ordem, com zero linha lida (conferido em
// 23/11/2026 nos cinco PDFs da pasta). Com o leitor próprio as seções fecham e as 6.502 linhas dos 24 arquivos batem
// campo a campo com a planilha do Corleta.
//
// A pasta precisa estar no "Meu Drive" (atalho) para o Google Drive para Desktop sincronizar: pasta só compartilhada
// não aparece em ~/Library/CloudStorage. E com o app fechado a pasta fica congelada na última lista que ele conhecia,
// então sem o processo "Google Drive" vivo a leitura nem começa (a mesma regra do sincronizar-sellside.mjs).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { abasDoXlsx } from '../api/_planilha.js';
import { textoDoPdf } from '../api/_pdf-texto.js';
import { tipoDoArquivo, lerSafraTerceiros, lerSafraProprio, lerSafraCreditoPrivado, lerAgoraBancarios, lerAgoraCreditoPrivado, lerBtgSemanal } from '../api/_rf-runs.js';

const NOME_DA_PASTA = 'Runs de Crédito';

/** A pasta sincronizada, em qualquer conta do Drive para Desktop; nunca pela camada interna `.Encrypted`. */
export function acharPasta() {
  if (process.env.RF_PASTA) return fs.existsSync(process.env.RF_PASTA) ? process.env.RF_PASTA : null;
  const base = path.join(os.homedir(), 'Library', 'CloudStorage');
  if (!fs.existsSync(base)) return null;
  for (const conta of fs.readdirSync(base, { withFileTypes: true })) {
    if (!conta.isDirectory() || !conta.name.startsWith('GoogleDrive-')) continue;
    for (const raiz of ['Meu Drive', 'My Drive']) {
      const p = path.join(base, conta.name, raiz, NOME_DA_PASTA);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

const driveVivo = () => spawnSync('/usr/bin/pgrep', ['-x', 'Google Drive']).status === 0;

/** Todas as linhas dos runs da pasta, com os avisos de leitura (seção que não fecha, taxa descartada, arquivo ilegível). */
export async function lerRunsDaPasta({ pasta = acharPasta() } = {}) {
  if (!pasta) return { pasta: null, linhas: null, avisos: ['A pasta "Runs de Crédito" não está sincronizada neste Mac (falta o atalho no Meu Drive).'] };
  if (!process.env.RF_PASTA && !driveVivo()) return { pasta, linhas: null, avisos: ['O Google Drive para Desktop está fechado: a pasta mostraria a última lista que ele conhecia.'] };
  const originais = path.join(pasta, 'Originais');
  const arquivos = [];
  if (fs.existsSync(originais)) {
    for (const mes of fs.readdirSync(originais, { withFileTypes: true })) {
      if (!mes.isDirectory() || mes.name.startsWith('.')) continue;
      for (const f of fs.readdirSync(path.join(originais, mes.name), { withFileTypes: true })) {
        const t = f.isFile() && tipoDoArquivo(f.name);
        if (t) arquivos.push({ caminho: path.join(originais, mes.name, f.name), nome: f.name, ...t });
      }
    }
  }
  const linhas = [];
  const avisos = [];
  const porArquivo = [];
  for (const a of arquivos.sort((x, y) => x.nome.localeCompare(y.nome))) {
    try {
      let lidas = [];
      if (a.tipo === 'credito_privado.pdf') {
        const t = textoDoPdf(fs.readFileSync(a.caminho));
        avisos.push(...t.avisos.map((x) => `${a.nome}: ${x}`));
        const r = lerSafraCreditoPrivado(t.texto, a.data, a.nome);
        lidas = r.linhas; avisos.push(...r.avisos);
      } else if (a.tipo === 'semanal.csv') {
        lidas = lerBtgSemanal(fs.readFileSync(a.caminho, 'utf8'), a.data, a.nome);
      } else {
        const abas = abasDoXlsx(fs.readFileSync(a.caminho));
        if (a.tipo === 'bancarios_terceiros.xlsx') lidas = lerSafraTerceiros(abas, a.data, a.nome);
        else if (a.tipo === 'bancarios_safra.xlsx') lidas = lerSafraProprio(abas, a.data, a.nome);
        else if (a.tipo === 'credito_privado.xlsx') lidas = lerAgoraCreditoPrivado(abas, a.data, a.nome);
        else if (a.tipo === 'bancarios.xlsx') { const r = lerAgoraBancarios(abas, a.data, a.nome); lidas = r.linhas; avisos.push(...r.avisos); }
      }
      if (!lidas.length) avisos.push(`${a.nome}: nenhuma linha lida (o formato da fonte mudou?)`);
      linhas.push(...lidas);
      porArquivo.push({ arquivo: a.nome, linhas: lidas.length });
    } catch (e) {
      avisos.push(`${a.nome}: não consegui ler (${e.message})`);
      porArquivo.push({ arquivo: a.nome, linhas: 0, erro: e.message });
    }
  }
  return { pasta, arquivos: porArquivo, linhas, avisos };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await lerRunsDaPasta();
  console.log(`  pasta: ${r.pasta || 'não encontrada'}`);
  for (const a of r.arquivos || []) console.log(`  ${a.arquivo}: ${a.linhas}${a.erro ? ` (erro: ${a.erro})` : ''}`);
  console.log(`  total: ${r.linhas ? r.linhas.length : 0} linhas`);
  for (const a of r.avisos) console.log(`  aviso: ${a}`);
}
