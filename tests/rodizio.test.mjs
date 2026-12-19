import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import '../research/fotos-capa.js';

const F = globalThis.FotosSite;
const caminho = s => new URL('../research/' + s, import.meta.url);
const ler = s => fs.readFileSync(caminho(s), 'utf8');
const fonte = ler('rodizio.js');
function carregar(extra = {}) {
  const ctx = { FotosSite:F, ...extra };
  vm.runInNewContext(fonte, ctx);
  return ctx.PrismaRodizio;
}
test('O catálogo completo tem foto local, tema ativo e crédito, sem arquivos duplicados', () => {
  const R = carregar();
  const novas = Object.values(R.albuns).flat();
  const creditos = ler('creditos-fotograficos.html');
  assert.ok(novas.length >= 150);
  assert.equal(new Set(novas).size, novas.length);
  assert.deepEqual(new Set(R.expandir(F.IDS)), new Set([...F.IDS, ...novas]));
  assert.deepEqual(new Set(fs.readdirSync(caminho('fotos/rodizio')).filter(x => x.endsWith('.jpg'))),
    new Set(novas.map(id => id.slice(8) + '.jpg')));
  const hashes = new Set();
  for (const id of novas) {
    const foto = fs.readFileSync(caminho('fotos/' + id + '.jpg'));
    assert.equal(foto.readUInt16BE(), 0xffd8, id);
    assert.ok(foto.length < 520000, id);
    assert.ok(creditos.includes('href="fotos/' + id + '.jpg"'), id);
    hashes.add(createHash('sha256').update(foto).digest('hex'));
  }
  assert.equal(hashes.size, novas.length);
  assert.ok(ler('index.html').includes('href="/research/creditos-fotograficos.html"'));
});
test('A legenda da redação orienta as imagens e o mesmo tema varia entre visitas', () => {
  let texto;
  const localStorage = { getItem:() => texto, setItem:(_, v) => { texto = v; } };
  const possiveis = new Set(carregar().expandir(['plataforma']));
  const escolhidas = new Set();
  for (let i = 0; i < possiveis.size; i++) {
    const foto = carregar({ localStorage }).escolher(['plataforma','petroleo','bolsa']);
    assert.ok(possiveis.has(foto), foto);
    escolhidas.add(foto);
  }
  assert.deepEqual(escolhidas, possiveis);
  assert.deepEqual(JSON.parse(texto), [...escolhidas]);
});
test('Não duplica no destaque nem nas 12 escolhas anteriores, inclusive sem armazenamento', () => {
  const falha = () => { throw Error('armazenamento indisponível'); };
  for (const storage of [undefined, { getItem:falha, setItem:falha }, { getItem:() => '{' }]) {
    const R = carregar({ localStorage:storage });
    const ultimas = [];
    for (let i = 0; i < 20; i++) {
      const usadas = new Set();
      for (const opcoes of [[],['bolsa'],['copom'],['plataforma'],['proventos'],['proventos']]) {
        const foto = R.escolher(opcoes, usadas);
        assert.ok(!ultimas.includes(foto), foto);
        usadas.add(foto);
        ultimas.push(foto);
        if (ultimas.length > 12) ultimas.shift();
      }
      assert.equal(usadas.size, 6);
    }
  }
});
test('Notícias da B3 usam o setor correto, inclusive quando a manchete cita o Safra', () => {
  const fotos = F.porTexto(['Dividendos em risco? Por que Safra perdeu encanto com Caixa Seguridade (CXSE3) e BB Seguridade (BBSE3)']);
  assert.equal(fotos[0], 'proventos');
  assert.ok(fotos.includes('bancos') && !fotos.includes('colheita'));
  assert.equal(F.porTexto(['Safra de soja deve crescer'])[0], 'colheita');
  assert.equal(F.porTexto(['MRV (MRVE3) vende ativos'])[0], 'construcao');
  assert.equal(F.porTexto(['PETR4'])[0], 'plataforma');
});
test('Só renova após percorrer o carrossel. Troca fora da tela e conserva a foto se a rede falhar', async () => {
  let erro = false;
  class Image { decode() { return erro ? Promise.reject(Error('offline')) : Promise.resolve(); } }
  const R = carregar({ Image, setTimeout:fn => fn() });
  const imgs = ['bolsa','copom','plataforma'].map(id => ({
    dataset:{ temas:id, foto:id }, src:id, isConnected:true, closest:() => true
  }));
  const c = R.ligar(imgs.map(x => ({ querySelector:() => x })));
  const passo = async k => { c.mostrar(k); await new Promise(r => setImmediate(r)); };
  await passo(1);
  await passo(0);
  assert.equal(imgs[0].src,'bolsa');
  await passo(1);
  await passo(2);
  assert.match(imgs[0].src, /^\/research\/fotos\//);
  assert.equal(imgs[2].src, 'plataforma');
  erro = true;
  await passo(0);
  assert.equal(imgs[1].src, 'copom');
  erro = false;
  c.mostrar(1);
  c.desligar();
  await new Promise(r => setImmediate(r));
  assert.equal(imgs[2].src, 'plataforma');
});
