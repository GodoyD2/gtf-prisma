import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventario, acharLogo, motivoParaRecusar, iconesDoHtml, lerPng } from '../scripts/_logos.mjs';

const CODIGO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = process.env.PRISMA_RAIZ_DADOS || CODIGO;

test('todo ticker do site tem logo em research/logos ou historico/logos (ou o motivo em sem-fonte.json)', (t) => {
  const { itens, faltando } = inventario(RAIZ);
  for (const f of faltando) t.diagnostic(`sem ${f}: os tickers dele não foram conferidos`);
  if (!itens.length) return t.skip('dados do site não existem nesta máquina');
  let semFonte = {}; try { semFonte = JSON.parse(fs.readFileSync(path.join(RAIZ, 'historico/logos/sem-fonte.json'), 'utf8')); } catch { /* ainda não rodou */ }
  const sem = itens.filter((x) => !acharLogo([CODIGO, RAIZ], x));
  for (const x of sem) if (semFonte[x.t]) t.diagnostic(`${x.t}: ${semFonte[x.t].motivo}`);
  assert.deepEqual(sem.filter((x) => !semFonte[x.t]).map((x) => x.t), [], 'rode npm run logos');
});

test('nenhum SVG dos logos executa nada nem busca arquivo de fora', () => {
  for (const pasta of [path.join(CODIGO, 'research/logos'), path.join(CODIGO, 'research/logos/etf'), path.join(RAIZ, 'historico/logos')]) {
    if (!fs.existsSync(pasta)) continue;
    for (const f of fs.readdirSync(pasta)) if (f.endsWith('.svg')) assert.equal(motivoParaRecusar(fs.readFileSync(path.join(pasta, f), 'utf8')), null, f);
  }
});

test('as recusas do SVG', () => {
  const s = (x) => motivoParaRecusar(`<svg xmlns="http://www.w3.org/2000/svg">${x}</svg>`);
  assert.equal(s('<path d="M0 0"/><use href="#a"/><rect fill="url(#g)"/>'), null);
  assert.equal(s('<image href="data:image/png;base64,iVBOR"/>'), null);
  for (const x of ['<script>1</script>', '<path onclick="a()"/>', '<path/onload=a()>', '<image href="https://x.com/a.png"/>', '<image href="//x.com/a.png"/>', '<rect fill="url(https://x.com/a)"/>', '<foreignObject/>', '<a href="javascript:a()"/>']) assert.notEqual(s(x), null, x);
  assert.notEqual(motivoParaRecusar('<html></html>'), null);
});

test('ícones do site: apple-touch primeiro, depois o SVG e o maior; máscara e folha de estilo ficam fora', () => {
  const u = iconesDoHtml('<link rel="icon" sizes="32x32" href="/p.png"><link rel="mask-icon" href="/m.svg"><link rel=stylesheet href="/icon.css"><link rel="icon" href="a.svg"><link rel="apple-touch-icon" href=\'/t.png?a=1&amp;b=2\'>', 'https://x.com.br/');
  assert.deepEqual(u.slice(0, 3), ['https://x.com.br/t.png?a=1&b=2', 'https://x.com.br/a.svg', 'https://x.com.br/p.png']);
});

test('PNG que não é PNG', () => assert.equal(lerPng(Buffer.from('x'.repeat(50))), null));
