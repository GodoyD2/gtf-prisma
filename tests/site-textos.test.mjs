// Recorte do texto recusado (scripts/site-textos.mjs, 08/12/2026): só nome, ticker ou número fora do pacote saem, por
// parágrafo, e o que sobra tem de passar inteiro na conferência.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recortar, conferir } from '../scripts/site-textos.mjs';

const pac = { texto: 'Ibovespa subiu 1,2% no pregão anterior. Petrobras e Vale. Payroll nos Estados Unidos.', fontes: new Map() };
const texto = {
  titulo: 'Ibovespa sobe 1,2%', linhaFina: 'Petrobras no radar',
  corpo: ['O Ibovespa subiu 1,2%.', 'A Petrobras ficou no radar.', 'A Vale também.', 'A agência Moody\'s fez algo.', 'O payroll sai hoje nos Estados Unidos.'],
  fontes: [],
};

test('tira o parágrafo com o nome que não está no pacote', () => {
  const erros = conferir(texto, pac.texto, pac.fontes);
  assert.ok(erros.some((e) => e.includes("Moody's")));
  const r = recortar(texto, erros, pac, 4);
  assert.equal(r.corpo.length, 4);
  assert.ok(!r.corpo.join(' ').includes("Moody's"));
  assert.deepEqual(conferir(r, pac.texto, pac.fontes), []);
});

test('não recorta quando o erro está no título ou é de outra espécie', () => {
  assert.equal(recortar({ ...texto, titulo: 'Moody\'s mexe na bolsa' }, ["nome que não está no pacote: Moody's"], pac), null);
  assert.equal(recortar(texto, ['termo de recomendação ou previsão: "compre"'], pac), null);
});

test('não publica com menos parágrafos que o mínimo', () => {
  assert.equal(recortar(texto, ["nome que não está no pacote: Moody's", 'nome que não está no pacote: Vale', 'nome que não está no pacote: Petrobras'], pac, 3), null);
});
