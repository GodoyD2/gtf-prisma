import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agregar, grupoDoCargo, lerCsv } from '../scripts/site-insiders.mjs';

const CAB = 'CNPJ_Companhia;Nome_Companhia;Data_Referencia;Versao;Tipo_Empresa;Empresa;Tipo_Cargo;Tipo_Movimentacao;Descricao_Movimentacao;Tipo_Operacao;Tipo_Ativo;Caracteristica_Valor_Mobiliario;Intermediario;Data_Movimentacao;Quantidade;Preco_Unitario;Volume';
const l = (v, emp, cargo, mov, ativo, q, p, vol) => `00.000.000/0001-91;X;2026-10-01;${v};${emp};X;${cargo};${mov};;;${ativo};ON;;2026-10-05;${q};${p};${vol}`;

test('só compra e venda à vista de ações da própria companhia, na última versão', () => {
  const linhas = lerCsv([CAB,
    l(1, 'Companhia', 'Diretor ou Vinculado', 'Compra à vista', 'Ações', 100, 10, 1000), // versão velha: sai
    l(2, 'Companhia', 'Diretor ou Vinculado', 'Compra à vista', 'Ações', 200, 10, 2000),
    l(2, 'Companhia', 'Conselho de Administração ou Vinculado', 'Venda à vista', 'Ações', 50, 10, ''), // volume pela conta
    l(2, 'Companhia', 'Diretor ou Vinculado', 'Ações de plano de remuneração', 'Ações', 999, 10, 9990), // não é negócio
    l(2, 'Controladora', 'Controlador ou Vinculado', 'Compra à vista', 'Ações', 1, 10, 10), // outra empresa do grupo
    l(2, 'Companhia', 'Diretor ou Vinculado', 'Compra à vista', 'Debêntures', 5, 1000, 5000), // não é ação
  ].join('\n'));
  const a = agregar(linhas)['00000000000191']['2026-10'];
  assert.equal(a.diretoria.compra, 2000);
  assert.equal(a.conselho.venda, 500);
  assert.equal(Object.keys(a).length, 2);
});

test('grupo do cargo', () => {
  assert.equal(grupoDoCargo('Controlador ou Vinculado'), 'controlador');
  assert.equal(grupoDoCargo('Conselho Fiscal ou Vinculado'), 'fiscal');
  assert.equal(grupoDoCargo(''), null);
});
