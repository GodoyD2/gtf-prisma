// Guia de Renda Fixa · Emissores bancários (The Link Research), a partir do IF.data pela API do Bacen.
// A referência é o PDF de 06/2026 do Felipe Corleta (skill guia-emissores-bancarios, 17/11/2026): 129
// instituições b1 e b2, 23 no Tier 1, 97 no Tier 2, 5 no Tier 3 e 4 sem dados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  guiaDoIfData, classificar, cartaoDoGuia, tierPeloGuia, mudancasDeTier, nomeLegivel, periodoDoLucro,
  trimestresAte, ultimaDataBase, buscarIfData, conglomeradoPelosMembros, linhasDoIfData, conferirGuia, CORTES,
} from '../api/_emissores.js';
import { tierDoEmissor } from '../api/_bwp-cartoes.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const IFDATA = JSON.parse(fs.readFileSync(path.join(AQUI, 'fixtures', 'ifdata-resumo-2026-06.json'), 'utf8'));
const guia = guiaDoIfData(IFDATA);
const porNome = (n) => guia.instituicoes.find((i) => i.nome === n);

test('06/2026: reproduz o guia do Corleta, 129 instituições e 23/97/5/4', () => {
  assert.equal(guia.total, 129);
  assert.deepEqual(guia.contagem, { 1: 23, 2: 97, 3: 5, 'sem dados': 4 });
  assert.equal(guia.dataBase, '06/2026');
  assert.equal(guia.dataCorte, '2026-06-30');
  // Tier 1 na ordem do PDF (por ativo): os seis S1 e os de porte com capital acima de 13%.
  assert.deepEqual(guia.instituicoes.filter((i) => i.tier === 1).map((i) => i.nome).slice(0, 8), ['Itaú', 'BB', 'Caixa Econômica Federal', 'Bradesco', 'Santander', 'BTG Pactual', 'XP', 'Safra']);
  assert.deepEqual(guia.instituicoes.filter((i) => i.tier === 3).map((i) => i.nome), ['Bco De Lage Landen Brasil S.A.', 'Banco Digimais', 'Genial', 'Banco Afinz BM', 'Bco Arbi S.A.']);
  assert.deepEqual(guia.instituicoes.filter((i) => i.tier === 'sem dados').map((i) => i.nome).sort(), ['BRB', 'Bco Guanabara S.A.', 'Novo Bco Continental S.A. - BM', 'Original'].sort());
});

test('06/2026: números da tabela do PDF, nas unidades da API (reais e fração)', () => {
  const itau = porNome('Itaú');
  assert.equal(Math.round(itau.ativo / 1e8) / 10, 2846.4, 'ativo em R$ bi');
  assert.equal(Math.round(itau.pl / 1e8) / 10, 249.8);
  assert.equal(Math.round(itau.basileia * 10000) / 100, 15.35);
  assert.equal(Math.round(itau.imobilizacao * 10000) / 100, 18.22);
  assert.equal(Math.round(itau.lucro / 1e6), 24670, 'lucro em R$ mi');
  assert.equal(Math.round(itau.roe * 1000) / 10, 9.9);
  const digimais = porNome('Banco Digimais');
  assert.equal(Math.round(digimais.basileia * 10000) / 100, -4.62);
  assert.equal(digimais.tier, 3);
});

test('o lucro do IF.data é o do SEMESTRE em junho e dezembro, e os sinais dizem o período', () => {
  assert.equal(periodoDoLucro('202606'), 'semestre');
  assert.equal(periodoDoLucro('202612'), 'semestre');
  assert.equal(periodoDoLucro('202603'), 'trimestre');
  assert.equal(periodoDoLucro('202609'), 'trimestre');
  assert.deepEqual(porNome('Volkswagen').sinais, ['PREJUÍZO NO SEMESTRE', 'CAPITAL FINO']);
  assert.deepEqual(porNome('Banco C6').sinais, ['CAPITAL FINO']);
  assert.deepEqual(porNome('Itaú').sinais, []);
});

test('ordem dos filtros: Tier 3 vence porte; S1 é Tier 1 com qualquer ativo; sem Basileia, sem dados', () => {
  const base = { sr: 'S3', ativo: 100e9, basileia: 0.15, imobilizacao: 0.1 };
  assert.equal(classificar(base), 1, 'ativo acima de 50 bi e Basileia acima de 13%');
  assert.equal(classificar({ ...base, basileia: 0.125 }), 2, 'capital fino não é Tier 1');
  assert.equal(classificar({ ...base, sr: 'S1', basileia: 0.105 }), 3, 'S1 abaixo de 11% é Tier 3: o risco vem antes');
  assert.equal(classificar({ ...base, imobilizacao: 0.51 }), 3);
  assert.equal(classificar({ sr: 'S1', ativo: 1e9, basileia: 0.12, imobilizacao: 0.2 }), 1, 'S1 é Tier 1 mesmo com capital fino');
  assert.equal(classificar({ ...base, basileia: null }), 'sem dados');
  assert.equal(classificar({ ...base, ativo: 49.9e9 }), 2);
  // Cortes calibráveis pela mesa: o guia aceita outros.
  const g = guiaDoIfData({ ...IFDATA, cortes: { ...CORTES, ativoTier1: 100e9 } });
  assert.ok(g.contagem[1] < 23, 'subir o corte de porte tira bancos do Tier 1');
});

test('nome legível: sigla por palavra inteira (sem o "BBva" do script original)', () => {
  assert.equal(nomeLegivel('BBVA BRASIL BI S.A.'), 'BBVA Brasil BI S.A.');
  assert.equal(nomeLegivel('BBC S.A.'), 'BBC S.A.');
  assert.equal(nomeLegivel('ITAU - PRUDENCIAL'), 'Itaú');
  assert.equal(nomeLegivel('BANCO C6 - PRUDENCIAL'), 'Banco C6');
  assert.equal(nomeLegivel('CAIXA ECONÔMICA FEDERAL'), 'Caixa Econômica Federal');
});

test('cartão emissores-bancarios no formato do contrato da The Link Research', () => {
  const c = cartaoDoGuia(guia, { publicadoEm: '2026-11-17' });
  for (const k of ['card_id', 'versao', 'data_corte', 'vigencia_ate', 'cadencia', 'autor', 'responsavel', 'publicado_em']) assert.ok(c.meta[k], `front-matter sem ${k}`);
  assert.equal(c.meta.card_id, 'emissores-bancarios');
  assert.equal(c.meta.autor, 'The Link Research');
  assert.equal(c.meta.data_corte, '2026-06-30');
  assert.equal(c.meta.vigencia_ate, '2027-01-31', 'até o fim do sétimo mês depois da data-base');
  assert.equal(c.meta.status, 'rascunho', 'publicar é do Research');
  // As regras do contrato (CONTRATO-CARTOES §3): tier 1, 2, 3 ou "sem dados"; nenhum nome em dois tiers.
  const vistos = new Set();
  for (const [tier, nomes] of c.dados.tiers) {
    assert.ok([1, 2, 3, 'sem dados'].includes(tier));
    for (const n of nomes) { assert.ok(!vistos.has(n), `${n} em dois tiers`); vistos.add(n); }
  }
  assert.equal(c.dados.fgc.tetoPorInstituicao, 250000);
  assert.equal(c.dados.instituicoes.length, 129);
  // O markdown é lido de volta pelo mesmo formato (front-matter e bloco json).
  const m = /^---\n([\s\S]*?)\n---\n[\s\S]*```json\n([\s\S]*?)\n```/.exec(c.markdown);
  assert.ok(m);
  assert.deepEqual(JSON.parse(m[2]).tiers, c.dados.tiers);
});

test('o cartão serve ao motor da proposta de hoje (tierDoEmissor), com os nomes que os extratos usam', () => {
  const { tiers } = cartaoDoGuia(guia).dados;
  const casos = { 'Itaú Unibanco': 1, 'BANCO DO BRASIL S.A.': 1, 'LCI CAIXA': 1, 'C6 Bank': 2, 'Banco BMG': 2, 'Banco Genial': 3, BRB: 'sem dados', 'Banco Safra': 1, 'Banco BV': 1, 'Banco Daycoval': 2, 'Banco Paulista': 2, 'Banco Original': 'sem dados' };
  for (const [nome, tier] of Object.entries(casos)) assert.equal(tierDoEmissor(nome, null, tiers), tier, nome);
});

test('os 129 nomes do IF.data voltam o próprio nível pelo motor da proposta de hoje, menos a Caixa Geral', () => {
  const { tiers } = cartaoDoGuia(guia).dados;
  const errados = guia.instituicoes.filter((i) => tierDoEmissor(i.nome, null, tiers) !== i.tier || tierDoEmissor(i.nomeIfData.replace(/ - PRUDENCIAL$/, ''), null, tiers) !== i.tier).map((i) => i.nome);
  // O tierDoEmissor pega a PRIMEIRA chave que casa, e "caixa" (Caixa Econômica, Tier 1) casa antes de "caixa
  // geral" (Tier 2). Tirar "caixa" faria "LCI CAIXA" sair sem dados, que é o caso comum. tierPeloGuia acerta.
  assert.deepEqual(errados, ['Caixa Geral']);
});

test('tier pelo guia: vence a chave mais longa, então "Banco Caixa Geral" não vira a Caixa Econômica', () => {
  assert.equal(tierPeloGuia('Banco Caixa Geral', guia).instituicao, 'Caixa Geral');
  assert.equal(tierPeloGuia('Banco Caixa Geral', guia).tier, 2);
  assert.equal(tierPeloGuia('LCI CAIXA', guia).instituicao, 'Caixa Econômica Federal');
  assert.equal(tierPeloGuia('Banco Mercantil do Brasil', guia).instituicao, 'Mercantil Do Brasil');
  assert.equal(tierPeloGuia('Banco Qualquer', guia).tier, 'sem dados', 'fora do guia: sem dados, nunca chute');
});

test('mudanças de nível entre duas data-bases', () => {
  const antes = JSON.parse(JSON.stringify(guia));
  const c6 = antes.instituicoes.find((i) => i.nome === 'Banco C6');
  c6.tier = 1;
  antes.instituicoes = antes.instituicoes.filter((i) => i.nome !== 'Original');
  const m = mudancasDeTier(antes, guia);
  assert.deepEqual(m.map((x) => [x.nome, x.de, x.para]), [['Banco C6', 1, 2], ['Original', null, 'sem dados']]);
});

test('API do IF.data: erro dentro de um 200 é erro, nunca "sem dado"; vazio é data-base não publicada', async () => {
  let chamadas = 0;
  const erroMascarado = async () => { chamadas++; return { ok: true, status: 200, text: async () => '/*{\n  "codigo" : 500,\n  "mensagem" : "Erro desconhecido"\n}*/' }; };
  await assert.rejects(() => buscarIfData('202606', { fetchFn: erroMascarado, tentativas: 3, intervaloMs: 1 }), /indisponível depois de 3 tentativas/);
  assert.equal(chamadas, 3, 'tenta de novo antes de desistir');
  // Na segunda tentativa a Olinda entrega (como em 17/11/2026 à noite).
  let n = 0;
  const volta = async (url) => { n++; return { ok: true, status: 200, text: async () => (n === 1 ? '/*{"codigo":500}*/' : JSON.stringify({ value: /IfDataCadastro/.test(url) ? IFDATA.cadastro : IFDATA.valores })) }; };
  const r = await buscarIfData('202606', { fetchFn: volta, intervaloMs: 1 });
  assert.equal(guiaDoIfData(r).total, 129);
  // Data-base ainda não publicada: lista vazia, sem erro; a última é a mais nova com dado.
  const ate06 = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ value: /AnoMes=2026(09|12)/.test(url) ? [] : [IFDATA.valores[0]] }) });
  assert.equal(await ultimaDataBase({ hoje: new Date('2026-11-17T12:00:00Z'), fetchFn: ate06, intervaloMs: 1 }), '202606');
  assert.deepEqual(trimestresAte(new Date('2026-11-17T12:00:00Z'), 3), ['202609', '202606', '202603']);
  assert.deepEqual(trimestresAte(new Date('2027-01-05T12:00:00Z'), 2), ['202612', '202609']);
  assert.throws(() => guiaDoIfData({ anoMes: '202609', valores: [], cadastro: [] }), /nenhuma instituição/, 'guia vazio não sai');
});

// O cadastro como a Olinda entrega desde 19/11/2026: sem a linha do conglomerado (código C...), só as
// instituições, cada uma com o código do grupo e o CNPJ do líder. Os membros aqui são FICTÍCIOS, feitos das
// linhas antigas da fixture: um líder com o tipo, o controle, o segmento e a UF do grupo, e uma financeira.
function cadastroSemConglomerados(antigo) {
  return antigo.flatMap((c, k) => [
    { CodInst: c.CnpjInstituicaoLider, NomeInstituicao: `LIDER ${k}`, Tcb: c.Tcb, Tc: c.Tc, Sr: c.Sr, Uf: c.Uf, CodConglomeradoPrudencial: c.CodInst, CnpjInstituicaoLider: c.CnpjInstituicaoLider },
    { CodInst: `F${String(k).padStart(7, '0')}`, NomeInstituicao: `FINANCEIRA ${k}`, Tcb: 'N1', Tc: 1, Sr: 'S5', Uf: 'AC', CodConglomeradoPrudencial: c.CodInst, CnpjInstituicaoLider: c.CnpjInstituicaoLider },
  ]);
}

test('cadastro sem a linha do conglomerado (API desde 19/11/2026): a linha sai dos membros e o guia fica igual', () => {
  assert.equal(guia.cadastroPelosMembros, 0, 'com a linha do conglomerado no cadastro, ela vale');
  const cadastro = cadastroSemConglomerados(IFDATA.cadastro);
  assert.equal(cadastro.filter((c) => /^C/.test(c.CodInst)).length, 0);
  const nomesConhecidos = Object.fromEntries(guia.instituicoes.map((i) => [i.cod, i.nomeIfData]));
  const novo = guiaDoIfData({ ...IFDATA, cadastro, nomesConhecidos });
  assert.equal(novo.total, 129);
  assert.deepEqual(novo.contagem, guia.contagem);
  assert.equal(novo.semCadastro, 0);
  assert.equal(novo.cadastroPelosMembros, 129);
  assert.equal(novo.hashConteudo, guia.hashConteudo, 'a rodada agendada não vê revisão onde não houve');
  const campos = (i) => [i.cod, i.nome, i.nomeIfData, i.tcb, i.controle, i.sr, i.uf, i.cnpjLider, i.tier, i.chaves.join('|')];
  assert.deepEqual(novo.instituicoes.map(campos), guia.instituicoes.map(campos));
  assert.deepEqual(conferirGuia(novo, guia), []);
  // Grupo que nunca entrou num guia fica com o nome do líder; nível e números não dependem do nome.
  const semNomes = guiaDoIfData({ ...IFDATA, cadastro });
  assert.ok(semNomes.instituicoes.every((i) => i.nomeIfData.startsWith('LIDER ')));
  assert.equal(semNomes.hashConteudo, guia.hashConteudo);
});

test('tipo do conglomerado pelos membros: B1 se algum membro é B1, mesmo com financeira na liderança', () => {
  const m = (CodInst, Tcb, grupo, lider, extra = {}) => ({ CodInst, NomeInstituicao: `INST ${CodInst}`, Tcb, Tc: 2, Sr: 'S5', Uf: 'RJ', CodConglomeradoPrudencial: grupo, CnpjInstituicaoLider: lider, ...extra });
  // Como a Crefisa e a PicPay de 06/2026: a financeira (ou a instituição de pagamento) lidera e o banco está dentro.
  const membros1 = [m('11111111', 'N1', 'C0000001', '11111111', { Tc: 3, Sr: 'S3', Uf: 'SP' }), m('22222222', 'B1', 'C0000001', '11111111')];
  const g1 = conglomeradoPelosMembros('C0000001', membros1);
  assert.deepEqual([g1.Tcb, g1.Tc, g1.Sr, g1.Uf, g1.CnpjInstituicaoLider], ['B1', 3, 'S3', 'SP', '11111111'], 'tipo pelo grupo, o resto pelo líder');
  assert.equal(g1.NomeInstituicao, 'INST 11111111', 'sem nome conhecido, o do líder');
  assert.equal(conglomeradoPelosMembros('C0000001', membros1, 'CREFISA S.A. CFI - PRUDENCIAL').NomeInstituicao, 'CREFISA S.A. CFI - PRUDENCIAL');
  const membros2 = [m('33333333', 'N1', 'C0000002', '33333333'), m('44444444', 'N4', 'C0000002', '33333333')];
  assert.equal(conglomeradoPelosMembros('C0000002', membros2).Tcb, 'N1', 'sem banco dentro, o tipo do líder (fica fora do guia)');
  const membros3 = [m('55555555', 'B2', 'C0000003', '55555555'), m('66666666', 'N2', 'C0000003', '55555555')];
  assert.equal(conglomeradoPelosMembros('C0000003', membros3).Tcb, 'B2');
  const membros4 = [m('77777777', 'B1', 'C0000004', '99999999')];
  assert.equal(conglomeradoPelosMembros('C0000004', membros4), null, 'líder fora do cadastro: não adivinha');
  assert.equal(conglomeradoPelosMembros('C0000005', []), null);
  // No guia: só os grupos com banco entram, e o grupo sem líder é contado como sem cadastro (conferirGuia recusa).
  const valores = ['C0000001', 'C0000002', 'C0000003', 'C0000004'].flatMap((CodInst) => [
    { CodInst, NomeColuna: 'Ativo Total', Saldo: 1e9 }, { CodInst, NomeColuna: 'Índice de Basileia', Saldo: 0.15 },
  ]);
  const linhas = linhasDoIfData(valores, [...membros1, ...membros2, ...membros3, ...membros4]);
  assert.deepEqual(linhas.map((l) => [l.cod, l.tcb]), [['C0000001', 'b1'], ['C0000003', 'b2']]);
  assert.equal(linhas.semCadastro, 1);
  assert.equal(linhas.pelosMembros, 2);
});

test('guia com cara de resposta parcial não sai; o hash percebe revisão do Bacen', async () => {
  const { conferirGuia, hashDoGuia } = await import('../api/_emissores.js');
  assert.deepEqual(conferirGuia(guia, guia), []);
  const metade = guiaDoIfData({ ...IFDATA, cadastro: IFDATA.cadastro.slice(0, 60) });
  assert.match(conferirGuia(metade, guia).join(' '), /queda de mais de 10%/);
  assert.match(conferirGuia(metade, guia).join(' '), /sem cadastro/, 'código com valor e sem cadastro é contado, não some calado');
  const revisado = JSON.parse(JSON.stringify(guia.instituicoes));
  revisado.find((i) => i.nome === 'Banco C6').basileia = 0.1301;
  assert.notEqual(hashDoGuia(revisado), guia.hashConteudo);
  assert.equal(hashDoGuia([...guia.instituicoes].reverse()), guia.hashConteudo, 'a ordem não importa');
});
