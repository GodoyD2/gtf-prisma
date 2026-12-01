// Testes do corretor da Carta Macro (scripts/_bw-corrigir.mjs e a linha de comando scripts/bw-corrigir.mjs).
// A carta daqui é FICTÍCIA, de 2099-01, com números do painel de teste: nada de carta real entra no repositório.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  aplicarCorrecoes, validarCorrecoes, conferirPauta, camposVisiveis, textosDaCarta, paragrafosLongos, recorte, ErroDeCorrecao,
} from '../scripts/_bw-corrigir.mjs';
import { lerArgs } from '../scripts/bw-corrigir.mjs';
import { verificar } from '../api/_bw-carta.js';
import { PERFIS } from '../api/_bw-prompts.js';
import { LIMITE_PARAGRAFO } from '../api/_bw-verificar.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const PAINEL = JSON.parse(fs.readFileSync(path.join(AQUI, 'fixtures', 'bw-macro-2026-10-30.json'), 'utf8'));
const MES = '2099-01';
const AGORA = '2099-01-02T12:00:00.000Z';

const bloco = (tipo, titulo, texto = '') => ({ tipo, titulo, texto });

function carta() {
  const principal = {
    mes: MES,
    status: 'rascunho',
    painel: PAINEL,
    transcricao: { texto: 'Fulano Ficticio: abertura.\nCiclana Inventada: juros.\nFulano Ficticio: bolsa.\nCiclana Inventada: dólar.\nFulano Ficticio: fecho.' },
    grade: { confirmada: true, classes: [{ classe: 'RF Pré', score: 30, anterior: 50 }] },
    tese: 'x',
    teseConfirmada: true,
    alocacao: { confirmada: true, pesos: Object.fromEntries(PERFIS.map((p) => [p, { 'RF Pós-fixada': 60, 'RF Inflação': 40 }])) },
    projecoes: [{ indicador: 'Selic (fim)', ano: '2027', valor: 15 }],
    pauta: { secoes: [{ secao: 'internacional', subsecoes: [{ titulo: 'Fed sobe em dezembro.', foco: 'Fed e curva.', graficos: [{ titulo: 'Treasuries de 2 e 10 anos' }] }] }] },
  };
  const grupos = {
    abertura: {
      secoes: [
        { id: 'capa', titulo: 'Capa', manchete: 'Juros parados, bolsa em alta.', blocos: [bloco('paragrafo', '', 'Edição de janeiro.')] },
        { id: 'resumo', titulo: 'Resumo', blocos: [bloco('paragrafo', 'Juro parado.', 'A Selic segue em 13,75%.')] },
      ],
      numeros: [{ trecho: '13,75%', origem: 'painel', ref: 'selic' }],
      pendencias: [],
    },
    posicionamento: {
      secoes: [
        { id: 'posicionamento', titulo: 'Posicionamento', blocos: [bloco('paragrafo', 'Selic no fim de 2027.', 'A projeção da casa é 15,00% no fim de 2027.')] },
        { id: 'alocacao', titulo: 'Alocação', blocos: [bloco('paragrafo', 'Pesos.', 'Os pesos saem do motor.')] },
        { id: 'classes', titulo: 'Classes', blocos: [bloco('classe', 'RF Pré.', 'Score baixo.')] },
      ],
      numeros: [{ trecho: '15,00%', origem: 'comite', ref: 'projecao.Selic (fim).2027' }],
      pendencias: [],
    },
    internacional: {
      secoes: [{ id: 'internacional', titulo: 'Internacional', manchete: 'Fed em foco.', blocos: [bloco('subsecao', 'Fed sobe em dezembro.'), bloco('paragrafo', 'Curva.', 'A curva americana achata.')] }],
      numeros: [],
      pendencias: [],
    },
    domestico: {
      secoes: [{
        id: 'domestico', titulo: 'Doméstico', manchete: 'Bolsa em alta.',
        blocos: [bloco('subsecao', 'Bolsa sobe no mês.', 'A bolsa sobe *sem euforia*.'), bloco('paragrafo', 'Fechamento.', 'O Ibovespa fechou em 167.922 pontos.')],
      }],
      numeros: [{ trecho: '167.922', origem: 'painel', ref: 'ibov@2026-10-30' }],
      pendencias: [],
    },
    economia: {
      secoes: [{ id: 'economia', titulo: 'Economia', blocos: [bloco('paragrafo', 'Atividade.', 'Atividade parada.')] }],
      numeros: [],
      pendencias: [],
    },
    politica: {
      secoes: [
        { id: 'politica', titulo: 'Política', blocos: [bloco('subsecao', 'Fazenda definida.'), bloco('paragrafo', 'O nome.', 'O mercado reage ao nome.')] },
        { id: 'riscos', titulo: 'Riscos', blocos: [bloco('risco', 'Fiscal.', 'Direção negativa para juros.')] },
      ],
      numeros: [],
      pendencias: ['Confirmar a resposta ao risco 1.'],
    },
  };
  return { principal, grupos };
}

const aplicar = (c, correcoes) => aplicarCorrecoes(c, { mes: MES, ...correcoes }, { agora: AGORA, arquivo: 'correcoes-teste.json' });
const secao = (grupos, g, id) => grupos[g].secoes.find((s) => s.id === id);
const itensDe = (v, status) => v.itens.filter((i) => i.status === status);

test('a carta de teste nasce limpa: tudo conferido, publicável e sem aviso de pauta', () => {
  const { principal, grupos } = carta();
  const v = verificar(principal, grupos);
  assert.equal(v.resumo.bloqueado, 0, JSON.stringify(itensDe(v, 'bloqueado')));
  assert.equal(v.resumo.revisar, 0, JSON.stringify(itensDe(v, 'revisar')));
  assert.equal(v.resumo.ok, 3);
  assert.equal(v.podePublicar, true);
  assert.deepEqual(conferirPauta(principal, grupos), []);
});

test('validarCorrecoes recusa o arquivo antes de mexer em qualquer coisa', () => {
  assert.throws(() => validarCorrecoes([]), ErroDeCorrecao);
  assert.throws(() => validarCorrecoes({ trocass: [] }), /Chave desconhecida.*"trocass"/);
  assert.throws(() => validarCorrecoes({ mes: '2099-1' }), /AAAA-MM/);
  assert.throws(() => validarCorrecoes({ trocas: [{ secao: 'domestico', de: 'a', para: 'b' }] }), /sem "id"/);
  assert.throws(() => validarCorrecoes({ trocas: [{ id: 'X1' }], mover: [{ id: 'X1' }] }), /"X1" aparece duas vezes/);
  assert.throws(() => validarCorrecoes({ pendencias: { politica: 'um texto' } }), /pendencias\.politica tem de ser uma lista/);
  assert.throws(() => validarCorrecoes({ pendencias: ['a'] }), /"pendencias" é um objeto/);
  assert.throws(() => validarCorrecoes({ trocas: {} }), /"trocas" tem de ser uma lista/);
  assert.doesNotThrow(() => validarCorrecoes({ mes: MES, descricao: 'x', nota: 'y', trocas: [] }));
});

test('troca: muda um trecho só, marca o grupo como editado e não mexe na carta de entrada', () => {
  const c = carta();
  const antes = structuredClone(c);
  const r = aplicar(c, { trocas: [{ id: 'T1', secao: 'domestico', de: 'sem euforia', para: 'com cautela' }] });
  assert.equal(secao(r.grupos, 'domestico', 'domestico').blocos[0].texto, 'A bolsa sobe *com cautela*.');
  assert.deepEqual(c, antes, 'a carta de entrada não pode mudar');
  assert.deepEqual(r.mudados, ['domestico']);
  assert.equal(r.principalMudou, false);
  assert.equal(r.grupos.domestico.editado, true);
  assert.equal(r.grupos.domestico.editadoEm, AGORA);
  assert.deepEqual(r.grupos.domestico.ajustesManuais, [{ em: AGORA, origem: 'bw-corrigir', arquivo: 'correcoes-teste.json', ids: ['T1'] }]);
  assert.equal(r.grupos.economia.editado, undefined, 'grupo sem correção fica como estava');
  assert.deepEqual(r.principal, antes.principal);
  const [linha] = r.relatorio;
  assert.equal(linha.op, 'troca');
  assert.equal(linha.onde, 'bloco 1');
  assert.equal(linha.grupo, 'domestico');
});

test('troca: trecho ausente, repetido, grupo trocado ou seção inexistente param com o nome da correção', () => {
  const c = carta();
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T1', secao: 'domestico', de: 'com euforia', para: 'x' }] }), /T1: o trecho não está em "domestico"/);
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T2', secao: 'domestico', de: 'sobe', para: 'sobe muito' }] }), /T2: o trecho aparece 2 vezes em "domestico" \(bloco 1 titulo, bloco 1\)/);
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T3', grupo: 'economia', secao: 'domestico', de: 'sem euforia', para: 'x' }] }), /T3: a seção "domestico" é do grupo "domestico", não de "economia"/);
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T4', secao: 'cenarios', de: 'a', para: 'b' }] }), /T4: a seção "cenarios" não existe/);
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T5', secao: 'domestico', de: 'sem euforia', para: 'sem euforia' }] }), /iguais/);
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T6', secao: 'domestico', de: '', para: 'x' }] }), /"de" vazio/);
  assert.throws(() => aplicar(c, { trocas: [{ id: 'T7', de: 'a', para: 'b' }] }), /T7: falta "secao"/);
});

test('número trocado herda a origem do que estava na mesma posição, e a conferência barra o valor que a origem não sustenta', () => {
  const r = aplicar(carta(), { trocas: [{ id: 'T1', secao: 'domestico', de: '167.922', para: '167.900' }] });
  const herdada = r.grupos.domestico.numeros.find((n) => n.herdadaDe);
  assert.ok(herdada, 'a declaração tem de ser herdada');
  assert.match(herdada.trecho, /167\.900/);
  assert.match(herdada.herdadaDe, /167\.922/);
  assert.equal(herdada.ref, 'ibov@2026-10-30');
  const v = verificar(r.principal, r.grupos);
  const barrados = itensDe(v, 'bloqueado');
  assert.equal(barrados.length, 1);
  assert.match(barrados[0].motivo, /Painel diz/);
  assert.equal(v.podePublicar, false);
});

test('declaração do arquivo vence a herança, e declaração inválida para com o nome', () => {
  const r = aplicar(carta(), {
    trocas: [{ id: 'T1', secao: 'domestico', de: '167.922', para: '167.900' }],
    declaracoes: [{ id: 'D1', secao: 'domestico', trecho: '167.900', origem: 'conta', conta: '{ibov@2026-10-30} - 22' }],
  });
  assert.equal(r.grupos.domestico.numeros.some((n) => n.herdadaDe), false);
  assert.equal(r.grupos.domestico.numeros[0].origem, 'conta');
  assert.deepEqual(r.grupos.domestico.ajustesManuais.at(-1).ids, ['T1', 'D1']);
  const v = verificar(r.principal, r.grupos);
  assert.equal(v.resumo.bloqueado, 0, JSON.stringify(itensDe(v, 'bloqueado')));
  assert.equal(v.podePublicar, true);

  const c = carta();
  assert.throws(() => aplicar(c, { declaracoes: [{ id: 'D2', secao: 'domestico', trecho: '167.922', origem: 'memoria' }] }), /D2: origem "memoria" não existe/);
  assert.throws(() => aplicar(c, { declaracoes: [{ id: 'D3', secao: 'domestico', trecho: '167.922', origem: 'painel' }] }), /D3: origem "painel" pede "ref"/);
  assert.throws(() => aplicar(c, { declaracoes: [{ id: 'D4', secao: 'domestico', trecho: 'sem número', origem: 'estrutural' }] }), /D4: .*não tem número/);
  assert.throws(() => aplicar(c, { declaracoes: [{ id: 'D5', trecho: '1,0%', origem: 'estrutural' }] }), /D5: declaração sem "grupo" ou "secao"/);
});

test('mover: a frase-título entra na subseção, e o texto antigo vira parágrafo só quando pedido e quando existe', () => {
  const sem = aplicar(carta(), { mover: [{ id: 'M1', secao: 'domestico', bloco: 'Bolsa sobe no mês', frase: 'A bolsa sobe *pelo terceiro mês*.' }] });
  const s1 = secao(sem.grupos, 'domestico', 'domestico');
  assert.equal(s1.blocos.length, 2);
  assert.equal(s1.blocos[0].texto, 'A bolsa sobe *pelo terceiro mês*.');

  const com = aplicar(carta(), { mover: [{ id: 'M1', secao: 'domestico', bloco: 'Bolsa sobe no mês', frase: 'A bolsa sobe *pelo terceiro mês*.', manterTexto: true }] });
  const s2 = secao(com.grupos, 'domestico', 'domestico');
  assert.equal(s2.blocos.length, 3);
  assert.equal(s2.blocos[0].texto, 'A bolsa sobe *pelo terceiro mês*.');
  assert.deepEqual(s2.blocos[1], { tipo: 'paragrafo', titulo: '', texto: 'A bolsa sobe *sem euforia*.' });
  assert.equal(s2.blocos[2].titulo, 'Fechamento.');

  const vazio = aplicar(carta(), { mover: [{ id: 'M2', secao: 'politica', bloco: 'Fazenda definida', frase: 'O mercado espera o primeiro teste.', manterTexto: true }] });
  assert.equal(secao(vazio.grupos, 'politica', 'politica').blocos.length, 2, 'subseção sem texto não ganha parágrafo vazio');

  assert.throws(() => aplicar(carta(), { mover: [{ id: 'M3', secao: 'domestico', bloco: 'Fechamento', frase: 'x' }] }), /M3: o bloco "Fechamento\." é do tipo "paragrafo", não "subsecao"/);
  assert.throws(() => aplicar(carta(), { mover: [{ id: 'M4', secao: 'domestico', bloco: 'Bolsa sobe no mês', frase: '' }] }), /M4: "frase" vazia/);
  assert.throws(() => aplicar(carta(), { mover: [{ id: 'M5', secao: 'domestico', bloco: 'Inexistente', frase: 'x' }] }), /M5: nenhum bloco de "domestico" tem "Inexistente"/);
});

test('inserções entram depois do bloco pedido, com tipo da carta e algum texto', () => {
  const r = aplicar(carta(), {
    insercoes: [{
      id: 'I1', secao: 'politica', depoisDe: 'O nome.',
      blocos: [{ tipo: 'subsecao', titulo: 'Janela fecha em 15/12.', texto: 'O recesso *define o prazo*.' }, { tipo: 'paragrafo', titulo: 'O prazo.', texto: 'O recesso começa depois da votação.' }],
    }],
  });
  const titulos = secao(r.grupos, 'politica', 'politica').blocos.map((b) => b.titulo);
  assert.deepEqual(titulos, ['Fazenda definida.', 'O nome.', 'Janela fecha em 15/12.', 'O prazo.']);
  assert.equal(r.relatorio[0].onde, 'depois do bloco 2');
  assert.throws(() => aplicar(carta(), { insercoes: [{ id: 'I2', secao: 'politica', depoisDe: 'O nome.', blocos: [{ tipo: 'tabela', titulo: 'x', texto: 'y' }] }] }), /I2: bloco 1 com tipo "tabela"/);
  assert.throws(() => aplicar(carta(), { insercoes: [{ id: 'I3', secao: 'politica', depoisDe: 'O nome.', blocos: [{ tipo: 'paragrafo', titulo: '', texto: '' }] }] }), /I3: bloco 1 sem título e sem texto/);
  assert.throws(() => aplicar(carta(), { insercoes: [{ id: 'I4', secao: 'politica', depoisDe: 'O nome.', blocos: [] }] }), /I4: "blocos" vazio/);
});

test('projeção: confere o valor de antes, mantém o tipo e a conferência barra o número velho no texto', () => {
  assert.throws(() => aplicar(carta(), { projecoes: [{ id: 'P0', indicador: 'Selic (fim)', ano: '2027', de: 14, para: 13.75 }] }), /P0: a projeção está em 15, não em 14/);
  assert.throws(() => aplicar(carta(), { projecoes: [{ id: 'P0', indicador: 'Selic (fim)', ano: '2028', de: 15, para: 13.75 }] }), /P0: 0 projeções/);
  assert.throws(() => aplicar(carta(), { projecoes: [{ id: 'P0', indicador: 'Selic (fim)', ano: '2027', de: 'quinze', para: 13.75 }] }), /têm de ser números/);

  const r = aplicar(carta(), { projecoes: [{ id: 'P1', indicador: 'Selic (fim)', ano: '2027', de: 15, para: 13.75 }] });
  assert.equal(r.principal.projecoes[0].valor, 13.75);
  assert.equal(typeof r.principal.projecoes[0].valor, 'number');
  assert.equal(r.principalMudou, true);
  assert.deepEqual(r.mudados, []);
  assert.deepEqual(r.principal.ajustesManuais.at(-1).ids, ['P1']);
  const v = verificar(r.principal, r.grupos);
  const barrados = itensDe(v, 'bloqueado');
  assert.equal(barrados.length, 1);
  assert.equal(barrados[0].secao, 'posicionamento');
  assert.match(barrados[0].motivo, /decisão confirmada/);

  const texto = carta();
  texto.principal.projecoes[0].valor = '15';
  const r2 = aplicar(texto, { projecoes: [{ id: 'P2', indicador: 'Selic (fim)', ano: 2027, de: 15, para: 13.75 }] });
  assert.equal(r2.principal.projecoes[0].valor, '13.75', 'valor gravado como texto continua texto');
});

test('pauta: a troca do título só na pauta tira o gráfico da subseção, e a conferência avisa', () => {
  const soPauta = aplicar(carta(), { pauta: [{ id: 'A1', secao: 'internacional', de: 'Fed sobe', para: 'Fed deve subir' }] });
  assert.equal(soPauta.principal.pauta.secoes[0].subsecoes[0].titulo, 'Fed deve subir em dezembro.');
  const avisos = conferirPauta(soPauta.principal, soPauta.grupos);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].subsecao, 'Fed deve subir em dezembro.');
  assert.deepEqual(avisos[0].graficos, ['Treasuries de 2 e 10 anos']);

  const junto = aplicar(carta(), {
    pauta: [{ id: 'A1', secao: 'internacional', de: 'Fed sobe', para: 'Fed deve subir' }],
    trocas: [{ id: 'T1', secao: 'internacional', de: 'Fed sobe', para: 'Fed deve subir' }],
  });
  assert.deepEqual(conferirPauta(junto.principal, junto.grupos), []);
  assert.deepEqual(junto.principal.ajustesManuais.at(-1).ids, ['A1']);

  assert.throws(() => aplicar(carta(), { pauta: [{ id: 'A2', secao: 'internacional', de: 'Fed cai', para: 'x' }] }), /A2: o trecho aparece 0 vez\(es\) na pauta de "internacional"/);
  assert.throws(() => aplicar(carta(), { pauta: [{ id: 'A3', secao: 'domestico', de: 'x', para: 'y' }] }), /A3: a pauta não tem a seção "domestico"/);
  assert.throws(() => aplicar(carta(), { pauta: [{ id: 'A4', secao: 'internacional', de: 'Fed', para: 'Fed' }] }), /A4: "de" e "para" inválidos/);
});

test('definir só preenche campo vazio', () => {
  const r = aplicar(carta(), { definir: [{ id: 'F1', secao: 'politica', bloco: 'Fazenda definida', campo: 'texto', para: 'O mercado espera *o primeiro teste*.' }] });
  assert.equal(secao(r.grupos, 'politica', 'politica').blocos[0].texto, 'O mercado espera *o primeiro teste*.');
  assert.equal(r.relatorio[0].onde, 'bloco 1');
  assert.throws(() => aplicar(carta(), { definir: [{ id: 'F2', secao: 'politica', bloco: 'O nome', campo: 'texto', para: 'x' }] }), /F2: o texto do bloco 2 de "politica" já tem texto; use uma troca/);
  assert.throws(() => aplicar(carta(), { definir: [{ id: 'F3', secao: 'politica', bloco: 'Fazenda definida', campo: 'manchete', para: 'x' }] }), /F3: "campo" é "texto" ou "titulo"/);
  assert.throws(() => aplicar(carta(), { definir: [{ id: 'F4', secao: 'politica', bloco: 'Fazenda definida', campo: 'texto', para: '  ' }] }), /F4: "para" vazio/);
});

test('pendências: a lista do arquivo substitui a do grupo', () => {
  const r = aplicar(carta(), { pendencias: { politica: [] } });
  assert.deepEqual(r.grupos.politica.pendencias, []);
  assert.deepEqual(r.mudados, ['politica']);
  assert.deepEqual(r.grupos.politica.ajustesManuais.at(-1).ids, ['pendencias.politica']);
  assert.throws(() => aplicar(carta(), { pendencias: { especial: [] } }), /pendencias: o grupo "especial" não existe/);
});

test('arquivo de outro mês não se aplica', () => {
  assert.throws(() => aplicarCorrecoes(carta(), { mes: '2099-02', trocas: [] }), /O arquivo é da carta de 2099-02, e a carta lida é de 2099-01/);
});

test('troca, declaração e mudança de estrutura no mesmo grupo: a herança roda antes de os blocos andarem', () => {
  const r = aplicar(carta(), {
    trocas: [{ id: 'T1', secao: 'domestico', de: '167.922', para: '167.900' }],
    declaracoes: [{ id: 'D1', secao: 'domestico', trecho: '167.900', origem: 'conta', conta: '{ibov@2026-10-30} - 22' }],
    mover: [{ id: 'M1', secao: 'domestico', bloco: 'Bolsa sobe no mês', frase: 'A bolsa sobe *pelo terceiro mês*.', manterTexto: true }],
  });
  const blocos = secao(r.grupos, 'domestico', 'domestico').blocos;
  assert.deepEqual(blocos.map((b) => b.tipo), ['subsecao', 'paragrafo', 'paragrafo']);
  assert.equal(blocos[2].texto, 'O Ibovespa fechou em 167.900 pontos.');
  const v = verificar(r.principal, r.grupos);
  assert.equal(v.resumo.bloqueado, 0, JSON.stringify(itensDe(v, 'bloqueado')));
  assert.deepEqual(r.grupos.domestico.ajustesManuais.at(-1).ids, ['T1', 'D1', 'M1']);
});

test('campos visíveis: texto e pauta com o lugar de cada um, sem o foco, que não sai no documento', () => {
  const { principal, grupos } = carta();
  const campos = camposVisiveis(principal, grupos);
  const locais = campos.map((c) => c.local);
  assert.ok(locais.includes('domestico bloco 2'));
  assert.ok(locais.includes('domestico bloco 1 título'));
  assert.ok(locais.includes('capa manchete'));
  assert.ok(locais.includes('pauta internacional subseção 1 gráfico 1'));
  assert.equal(campos.find((c) => c.local === 'domestico bloco 2').texto, 'O Ibovespa fechou em 167.922 pontos.');
  const tudo = textosDaCarta(principal, grupos);
  assert.ok(tudo.includes('Treasuries de 2 e 10 anos'));
  assert.ok(!tudo.includes('Fed e curva.'), 'o foco da pauta é instrução ao modelo');
  assert.ok(!locais.some((l) => l.includes('bloco 1 título') && l.startsWith('capa')), 'título vazio não entra');
});

test('parágrafos longos saem com o tamanho e o lugar', () => {
  const { grupos } = carta();
  secao(grupos, 'economia', 'economia').blocos.push(bloco('paragrafo', 'Longo.', 'a'.repeat(LIMITE_PARAGRAFO + 50)));
  assert.equal(LIMITE_PARAGRAFO, 550);
  assert.deepEqual(paragrafosLongos(grupos, LIMITE_PARAGRAFO), [{ grupo: 'economia', secao: 'economia', onde: 'bloco 2', tamanho: 600 }]);
  assert.deepEqual(paragrafosLongos(carta().grupos, LIMITE_PARAGRAFO), []);
});

test('recorte mostra só o pedaço em volta da mudança', () => {
  const r = recorte(`${'a'.repeat(100)}X${'b'.repeat(100)}`, `${'a'.repeat(100)}Y${'b'.repeat(100)}`, 10);
  assert.deepEqual(r, { antes: `…${'a'.repeat(10)}X${'b'.repeat(10)}…`, depois: `…${'a'.repeat(10)}Y${'b'.repeat(10)}…` });
  assert.deepEqual(recorte('abc', 'abd'), { antes: 'abc', depois: 'abd' });
});

test('argumentos da linha de comando', () => {
  assert.deepEqual(lerArgs(['--mes=2099-01', '--arquivo=a.json', '--arquivo=b.json']), { arquivos: ['a.json', 'b.json'], gravar: false, conferir: false, ajuda: false, mes: '2099-01' });
  assert.equal(lerArgs(['--ajuda']).ajuda, true);
  assert.equal(lerArgs(['--mes=2099-01', '--restaurar=c.json', '--gravar']).restaurar, 'c.json');
  assert.throws(() => lerArgs(['--arquivo=a.json']), /Falta --mes=AAAA-MM/);
  assert.throws(() => lerArgs(['--mes=2099-01']), /Falta --arquivo/);
  assert.throws(() => lerArgs(['--mes=2099-01', '--arquivo=a.json', '--gravar', '--conferir']), /--gravar e --conferir juntos/);
  assert.throws(() => lerArgs(['--mes=2099-01', '--arquivo=a.json', '--restaurar=c.json']), /--restaurar não se mistura/);
  assert.throws(() => lerArgs(['--mes=2099-01', '--arquivo=a.json', '--forcar']), /Opção desconhecida: --forcar/);
});

// ------------------------------------------------------------------ a linha de comando, com a base num arquivo

function baseTemporaria() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-corrigir-'));
  const { principal, grupos } = carta();
  const reg = (id, payload) => [id, { id, payload, atualizado_em: '2099-01-01T00:00:00.000Z' }];
  const linhas = Object.fromEntries([reg(`bw:carta:${MES}`, principal), ...Object.entries(grupos).map(([g, p]) => reg(`bw:carta:${MES}:${g}`, p))]);
  const base = path.join(dir, 'bw.json');
  fs.writeFileSync(base, JSON.stringify(linhas), { mode: 0o600 });
  return { dir, base, copias: path.join(dir, 'copias'), lerBase: () => JSON.parse(fs.readFileSync(base, 'utf8')) };
}

function rodar(b, args, correcoes) {
  const arqs = [];
  (correcoes || []).forEach((c, k) => {
    const arq = path.join(b.dir, `correcoes-${k}.json`);
    fs.writeFileSync(arq, JSON.stringify({ mes: MES, ...c }));
    arqs.push(`--arquivo=${arq}`);
  });
  const env = { ...process.env, PRISMA_BW_ARQUIVO: b.base };
  delete env.VERCEL;
  return spawnSync(process.execPath, ['scripts/bw-corrigir.mjs', `--mes=${MES}`, ...arqs, `--copias=${b.copias}`, ...args], { cwd: RAIZ, env, encoding: 'utf8' });
}

test('linha de comando: sem --gravar só confere e não toca na base', () => {
  const b = baseTemporaria();
  const bytes = fs.readFileSync(b.base, 'utf8');
  const r = rodar(b, [], [{ trocas: [{ id: 'T1', secao: 'domestico', de: 'sem euforia', para: 'com cautela' }] }]);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /Só conferência: 1 registro\(s\) mudariam \(domestico\)/);
  assert.match(r.stdout, /depois: 3 ok, 0 para revisar, 0 bloqueado\(s\); publicável: sim/);
  assert.equal(fs.readFileSync(b.base, 'utf8'), bytes);
  assert.equal(fs.existsSync(b.copias) && fs.readdirSync(b.copias).length > 0, false, 'conferência não faz cópia');
});

test('linha de comando: --gravar guarda a cópia antes, grava e --restaurar desfaz', () => {
  const b = baseTemporaria();
  const original = b.lerBase();
  const r = rodar(b, ['--gravar'], [{ trocas: [{ id: 'T1', secao: 'domestico', de: 'sem euforia', para: 'com cautela' }] }]);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /Gravado: bw:carta:2099-01:domestico/);
  const gravada = b.lerBase();
  const dom = gravada[`bw:carta:${MES}:domestico`];
  assert.equal(dom.payload.secoes[0].blocos[0].texto, 'A bolsa sobe *com cautela*.');
  assert.equal(dom.payload.ajustesManuais.at(-1).origem, 'bw-corrigir');
  assert.notEqual(dom.atualizado_em, original[`bw:carta:${MES}:domestico`].atualizado_em);
  assert.deepEqual(gravada[`bw:carta:${MES}`], original[`bw:carta:${MES}`], 'a edição não muda sem projeção ou pauta');

  const [copia] = fs.readdirSync(b.copias);
  assert.match(copia, /^2099-01-.*-antes-da-correcao\.json$/);
  const arqCopia = path.join(b.copias, copia);
  assert.equal(fs.statSync(arqCopia).mode & 0o777, 0o600);

  const v = rodar(b, [`--restaurar=${arqCopia}`, '--gravar']);
  assert.equal(v.status, 0, v.stderr || v.stdout);
  assert.match(v.stdout, /Restaurado: bw:carta:2099-01:domestico/);
  const restaurada = b.lerBase();
  for (const id of Object.keys(original)) assert.deepEqual(restaurada[id].payload, original[id].payload, id);
  assert.ok(fs.readdirSync(b.copias).some((f) => f.endsWith('-antes-de-restaurar.json')));
});

test('linha de comando: número sem origem recusa a correção e nada é gravado', () => {
  const b = baseTemporaria();
  const bytes = fs.readFileSync(b.base, 'utf8');
  const r = rodar(b, ['--gravar'], [{ trocas: [{ id: 'T1', secao: 'economia', de: 'Atividade parada.', para: 'Atividade parada, com 42,5% de capacidade ociosa.' }] }]);
  assert.equal(r.status, 3, r.stderr || r.stdout);
  assert.match(r.stdout, /BLOQUEADO · economia · bloco 1 · 42,5%/);
  assert.match(r.stdout, /RECUSADO: .*Nada foi gravado\./);
  assert.equal(fs.readFileSync(b.base, 'utf8'), bytes);
});

test('linha de comando: nome de quem falou na reunião recusa a correção e o relatório aponta o lugar, não o nome', () => {
  const b = baseTemporaria();
  const r = rodar(b, ['--gravar'], [{ trocas: [{ id: 'T1', secao: 'domestico', de: 'sem euforia', para: 'segundo Fulano Ficticio' }] }]);
  assert.equal(r.status, 3, r.stderr || r.stdout);
  const linhaAlta = r.stdout.split('\n').find((l) => l.startsWith('  alta · quem falou na reunião'));
  assert.ok(linhaAlta, r.stdout);
  assert.match(linhaAlta, /0 → 1 · domestico bloco 1/);
  assert.doesNotMatch(linhaAlta, /Fulano|Ficticio/);
  assert.match(r.stdout, /RECUSADO: .*lista de sigilo/);
});

test('linha de comando: erro de uso sai com 1', () => {
  const b = baseTemporaria();
  const ambos = rodar(b, ['--gravar', '--conferir'], [{ trocas: [] }]);
  assert.equal(ambos.status, 1);
  assert.match(ambos.stderr, /--gravar e --conferir juntos/);
  const env = { ...process.env, PRISMA_BW_ARQUIVO: b.base };
  const semMes = spawnSync(process.execPath, ['scripts/bw-corrigir.mjs', '--arquivo=x.json'], { cwd: RAIZ, env, encoding: 'utf8' });
  assert.equal(semMes.status, 1);
  assert.match(semMes.stderr, /Falta --mes=AAAA-MM/);
});
