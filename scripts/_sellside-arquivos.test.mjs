import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {listarArquivos,pdfsSemTexto,prepararFilaPdf} from './_sellside-arquivos.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'prisma-sellside-teste-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  async function arquivo(base, rel, conteudo = 'relatório') {
    const dest = path.join(root, base, rel);
    await fs.mkdir(path.dirname(dest), {recursive: true});
    await fs.writeFile(dest, conteudo);
    return dest;
  }
  return {root,arquivo};
}

test('acervo por mês preserva casas, macro e Unicode e encontra PDFs sem texto', async t => {
  const {root,arquivo} = await fixture(t);
  const textos = ['2026-10/Itaú BBA/PETR4.txt', '2026-10/BBI/Macro/Brasil.TXT'];
  const pdfs = ['2026-10/Itaú BBA/PETR4.pdf', '2026-10/BBI/VALE3.PDF', '2026-09/BBI/ABEV3.pdf'];
  for (const rel of textos) await arquivo('texto', rel);
  for (const rel of pdfs) await arquivo('pdf', rel);
  await arquivo('texto', 'Manual.txt');
  await arquivo('texto', 'avulsos/2026-10/Outro.txt');
  await arquivo('texto', '.Encrypted/2026-10/Restrito.txt');
  await arquivo('pdf', '2026-10/BBI/Planilha.xlsx');
  const encontrados = await listarArquivos(path.join(root, 'texto'), '.txt');
  const documentos = await listarArquivos(path.join(root, 'pdf'), '.pdf');
  assert.deepEqual([...encontrados].sort(), [...textos].sort());
  assert.deepEqual([...documentos].sort(), [...pdfs].sort());
  assert.deepEqual(pdfsSemTexto(documentos, encontrados), ['2026-10/BBI/VALE3.PDF', '2026-09/BBI/ABEV3.pdf']);
});

test('fila reextrai texto ausente e PDF alterado, respeita falhas já registradas e ordem do lote', async t => {
  const {root,arquivo} = await fixture(t);
  const rels = [
    '2026-10/BBI/Z-Novo.pdf', '2026-10/BBI/Y-Alterado.pdf',
    '2026-10/BBI/X-Texto-ausente.pdf', '2026-10/BBI/W-Concluido.pdf',
    '2026-10/BBI/V-Ilegivel.pdf', '2026-09/BBI/A-Antigo.pdf'
  ];
  const registry = {};
  for (const rel of rels) {
    const p = await arquivo('pdf', rel);
    const st = await fs.stat(p), signature = `${st.size}:${st.mtimeMs}`;
    if (/Texto-ausente|Concluido/.test(rel)) registry[rel] = signature;
    if (/Ilegivel/.test(rel)) registry[rel] = 'falha:' + signature;
    if (/Alterado/.test(rel)) registry[rel] = 'falha:assinatura-anterior';
  }
  await arquivo('cache', '2026-10/BBI/W-Concluido.txt');
  const resultado = await prepararFilaPdf(rels, path.join(root, 'pdf'), path.join(root, 'cache'), registry);
  assert.equal(resultado.invalid, 1);
  assert.deepEqual(resultado.queue.map(x => x.rel), [rels[0], rels[1], rels[2], rels[5]]);
  assert.deepEqual(resultado.queue.slice(0, 2).map(x => x.rel), [rels[0], rels[1]]);
  assert.equal(resultado.queue[0].target, path.join(root, 'cache', '2026-10/BBI/Z-Novo.txt'));
  assert.deepEqual(await fs.readdir(path.join(root, 'cache', '2026-10/BBI')), ['W-Concluido.txt']);
});

test('latência do Drive usa leituras paralelas limitadas e não muda a prioridade dos PDFs', async t => {
  const {root,arquivo} = await fixture(t);
  const rels = Array.from({length: 36}, (_, i) => `2026-10/Casa-${String(i).padStart(2, '0')}/Ativo.pdf`);
  for (const rel of rels) await arquivo('pdf', rel);
  let ativos = 0, maximo = 0;
  const pausa = async (fn, tempo = 4) => {
    ativos++; maximo = Math.max(maximo, ativos);
    try { await new Promise(resolve => setTimeout(resolve, tempo)); return await fn(); }
    finally { ativos--; }
  };
  const io = {
    readdir: (...args) => pausa(() => fs.readdir(...args)),
    stat: (...args) => pausa(() => fs.stat(...args), String(args[0]).includes('Casa-35') ? 20 : 4),
    access: (...args) => pausa(() => fs.access(...args))
  };
  const documentos = await listarArquivos(path.join(root, 'pdf'), '.pdf', {concorrencia: 12, io});
  assert.ok(maximo > 1 && maximo <= 12, `leituras simultâneas: ${maximo}`);
  maximo = 0;
  const missing = pdfsSemTexto(documentos, []);
  const {queue} = await prepararFilaPdf(missing, path.join(root, 'pdf'), path.join(root, 'cache'), {}, {concorrencia: 12, io});
  assert.ok(maximo > 1 && maximo <= 12, `consultas simultâneas: ${maximo}`);
  assert.deepEqual(queue.map(x => x.rel), [...rels].reverse());
});

test('falhas de pasta ou de PDF identificam o caminho e o erro de acesso', async t => {
  const {root} = await fixture(t);
  const inexistente = path.join(root, 'não-existe');
  await assert.rejects(listarArquivos(inexistente, '.txt'), e => e.message.includes(inexistente) && e.message.includes('ENOENT'));
  const rel = '2026-10/BBI/VALE3.pdf';
  await assert.rejects(prepararFilaPdf([rel], root, root, {}), e => e.message.includes(rel) && e.message.includes('ENOENT'));
});
