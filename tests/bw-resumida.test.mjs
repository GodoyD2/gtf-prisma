// A Carta Macro dos clientes (bw-resumida-*), com carta técnica e texto fictícios: a escala em palavras, a mudança
// contra a carta anterior, a conferência dos números contra a técnica e o documento de sete folhas. Nenhum número
// aqui é de carta de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
globalThis.document ??= { addEventListener() {}, getElementById() { return null; } };
const {
  leituraDoScore, mudanca, linhasDaGrade, resumoDasMudancas, CLASSES_CLIENTE, GRUPOS_CLIENTE,
} = await import('../app/js/bw-resumida-regras.js');
const {
  conferirResumida, conferirEstrutura, pesosProibidos, textosDaTecnica, hashDaTecnica, JARGAO, JARGAO_SIGLAS,
} = await import('../api/_bw-resumida.js');
const P = await import('../api/_bw-resumida-prompts.js');
const { TERMOS_VETADOS } = await import('../api/_bw-verificar.js');
const { documentoResumido, paginasResumida, rodapeResumida } = await import('../app/js/bw-resumida-doc.js');
const { graficoLinhas } = await import('../app/js/bw-documento.js');
const PAINEL = JSON.parse(fs.readFileSync(path.join(AQUI, 'fixtures', 'bw-macro-2026-10-30.json'), 'utf8'));

const GRADE = {
  classes: [
    { classe: 'RF Pós-fixada', score: 92, anterior: 95 },
    { classe: 'RF Inflação', score: 65, anterior: 55 },
    { classe: 'RF Pré', score: 45, anterior: 45 },
    { classe: 'RF Exterior', score: 30, anterior: 35 },
    { classe: 'Multimercados', score: 0, anterior: 0 },
    { classe: 'RV Conservadora', score: 58, anterior: 52 },
    { classe: 'RV Agressiva', score: 12, anterior: 12 },
    { classe: 'Fundos Imobiliários', score: 47 },
    { classe: 'RV Exterior', score: 75, anterior: 68 },
    { classe: 'Alternativos', score: 8, anterior: 10 },
    { classe: 'Previdência', score: 0, anterior: 0 },
  ],
};

const CARTA = {
  mes: '2031-04',
  comite: '2031-03-28',
  tese: 'O juro real alto sustenta a renda fixa pós-fixada.',
  grade: GRADE,
  alocacao: {
    pesos: { Moderado: { 'RF Pós-fixada': 41.73, 'RF Inflação': 18.26 } },
    variacoes: { Moderado: { 'RF Inflação': 2.18 } },
  },
  painel: { referencia: '2031-03-31' },
};

const GRUPOS = {
  resumo: {
    secoes: [{
      id: 'resumo',
      titulo: 'Resumo',
      manchete: 'A bolsa subiu 4,35% no mês e o juro longo caiu 0,42 ponto percentual.',
      blocos: [
        { titulo: 'Juros', texto: 'O Tesouro IPCA+ 2041 paga 6,85% acima da inflação em 27/03. A Selic segue em 11,25%.' },
        { titulo: 'Dólar', texto: 'O dólar fechou em R$ 4,9876, queda de 1,12% no mês.' },
      ],
    }],
  },
  alocacao: { secoes: [{ id: 'alocacao', titulo: 'Alocação', blocos: [{ texto: 'O Moderado fica com 41,73% em RF Pós-fixada e 3,33% em RV Agressiva.' }] }] },
};
const ORDEM = ['resumo', 'alocacao'];

const TEXTO = {
  capa: {
    titulo: 'O juro real alto *sustenta a renda fixa*.',
    subtitulo: 'A Selic segue em 11,25% e a bolsa subiu 4,35% no mês.',
    kpis: [
      { rotulo: 'Selic', valor: '11,25%', nota: 'Sem mudança no mês' },
      { rotulo: 'Dólar', valor: 'R$ 4,9876', nota: 'Queda de 1,12% no mês' },
    ],
  },
  resumo: {
    titulo: 'Renda fixa *na frente*.',
    tese: 'O juro real alto sustenta a renda fixa pós-fixada.',
    destaques: [
      { titulo: 'Juros', texto: 'O Tesouro IPCA+ 2041 paga 6,85% acima da inflação em 27/03.' },
      { titulo: 'Bolsa', texto: 'A bolsa subiu 4,35% no mês.' },
      { titulo: 'Dólar', texto: 'O dólar fechou em R$ 4,9876.' },
    ],
  },
  exterior: {
    titulo: 'Lá fora, *calma*.',
    blocos: [{ titulo: 'Bolsas', texto: 'As bolsas subiram no mês.' }, { titulo: 'Juros', texto: 'Os juros ficaram parados.' }],
  },
  brasil: {
    titulo: 'No Brasil, *juro em queda*.',
    blocos: [{ titulo: 'Juros', texto: 'O juro longo caiu 0,42 ponto percentual.' }, { titulo: 'Bolsa', texto: 'A bolsa subiu 4,35% no mês.' }],
  },
  posicionamento: {
    titulo: 'A direção de cada classe.',
    intro: 'Para cada classe, a preferência do Comitê.',
    classes: Object.fromEntries(GRADE.classes.map((l) => [l.classe, `Leitura do Comitê para ${l.classe}.`])),
  },
  riscos: {
    titulo: 'O que pode mudar.',
    intro: 'Três pontos.',
    itens: [
      { titulo: 'Fiscal', texto: 'Gasto acima do previsto.' },
      { titulo: 'Inflação', texto: 'Alimentos em alta.' },
      { titulo: 'Exterior', texto: 'Juros americanos em alta.' },
    ],
  },
  praticas: { titulo: 'Boas práticas', itens: ['Mantenha a reserva de emergência.', 'Faça a transição em etapas.', 'Fale com o seu consultor.'] },
  fechamento: { frase: 'O juro decide *o próximo passo*.', calendario: [{ quando: '28/03', o: 'Copom' }] },
};

const conferir = (texto) => conferirResumida({ texto, carta: CARTA, grupos: GRUPOS, ordem: ORDEM });
/** O texto fictício com uma troca no caminho dado. */
function com(caminho, valor) {
  const t = structuredClone(TEXTO);
  const partes = caminho.split('.');
  let o = t;
  for (const p of partes.slice(0, -1)) o = o[p];
  if (valor === undefined) delete o[partes.at(-1)]; else o[partes.at(-1)] = valor;
  return t;
}
const achados = (r, origem) => r.itens.filter((i) => i.origem === origem);

test('escala: os cortes da técnica em cinco palavras, sem o score', () => {
  const nome = (s, c = 'RF Pré') => leituraDoScore(s, c)?.nome;
  assert.equal(nome(0), 'Evitar');
  assert.equal(nome(10), 'Evitar');
  assert.equal(nome(11), 'Cautela');
  assert.equal(nome(39), 'Cautela');
  assert.equal(nome(40), 'Neutro');
  assert.equal(nome(59), 'Neutro');
  assert.equal(nome(60), 'Preferência');
  assert.equal(nome(89), 'Preferência');
  assert.equal(nome(90), 'Forte preferência');
  assert.equal(nome(100), 'Forte preferência');
  assert.equal(nome(120), 'Forte preferência', 'fora da escala fica na ponta');
  assert.equal(leituraDoScore(null, 'RF Pré'), null);
  assert.equal(leituraDoScore(Number.NaN, 'RF Pré'), null);
});

test('escala: multimercado e previdência têm banda de 0 a 10%, e zero é sem alocação, não evitar', () => {
  for (const c of ['Multimercados', 'Previdência']) {
    assert.deepEqual([leituraDoScore(0, c).nome, leituraDoScore(0, c).passo], ['Sem alocação', 0]);
    assert.equal(leituraDoScore(5, c).nome, 'Alocação seletiva');
  }
});

test('mudança contra a carta anterior', () => {
  assert.equal(mudanca(55, 65).texto, 'Aumentou');
  assert.equal(mudanca(95, 92).texto, 'Reduziu');
  assert.equal(mudanca(45, 45).texto, 'Mantida');
  assert.equal(mudanca(undefined, 47).texto, 'Nova na carta', 'classe sem score anterior entrou na carta');
  assert.equal(mudanca(40, null), null);
});

test('grade: toda classe tem nome de cliente e grupo, na ordem dos grupos', () => {
  const noGrupo = GRUPOS_CLIENTE.flatMap((g) => g.classes);
  for (const l of GRADE.classes) {
    assert.ok(CLASSES_CLIENTE[l.classe]?.nome && CLASSES_CLIENTE[l.classe]?.oque, `${l.classe} sem nome ou descrição`);
    assert.ok(noGrupo.includes(l.classe), `${l.classe} fora dos grupos`);
  }
  const grupos = linhasDaGrade(GRADE);
  assert.deepEqual(grupos.map((g) => g.nome), ['Renda fixa', 'Renda variável', 'Outros']);
  assert.deepEqual(grupos[2].linhas.map((l) => l.classe), ['Multimercados', 'Alternativos', 'Previdência']);
  const fii = grupos[1].linhas.find((l) => l.classe === 'Fundos Imobiliários');
  assert.deepEqual([fii.nome, fii.leitura.nome, fii.mudanca.texto], ['Fundos imobiliários', 'Neutro', 'Nova na carta']);
  const so = linhasDaGrade({ classes: [{ classe: 'RV Exterior', score: 75, anterior: 68 }] });
  assert.deepEqual(so.map((g) => g.nome), ['Renda variável'], 'grupo sem classe na grade não aparece');
});

test('o que mudou: classes agrupadas pela mudança, com o nome de cliente', () => {
  const m = resumoDasMudancas(GRADE);
  assert.deepEqual(m.sobe, ['Renda fixa atrelada à inflação', 'Ações de grandes empresas', 'Ações no exterior']);
  assert.deepEqual(m.desce, ['Renda fixa pós-fixada', 'Renda fixa no exterior', 'Alternativos']);
  assert.deepEqual(m.nova, ['Fundos imobiliários']);
  assert.equal(m.igual.length, 4);
});

test('conferência: o texto certo passa inteiro', () => {
  const r = conferir(TEXTO);
  assert.deepEqual(r.itens, []);
  assert.equal(r.numeros.conferidos, r.numeros.total);
  assert.ok(r.numeros.total >= 10);
});

test('conferência: a seção de alocação não sustenta número, e o peso do motor bloqueia', () => {
  assert.ok(!textosDaTecnica(GRUPOS, ORDEM, CARTA).some((t) => t.includes('41,73')));
  const pesos = pesosProibidos(CARTA);
  assert.ok(pesos.has('41,73') && pesos.has('2,18'));
  const r = conferir(com('brasil.blocos', [
    { titulo: 'Carteira', texto: 'A renda fixa pós-fixada fica com 41,73% da carteira.' },
    { titulo: 'Bolsa', texto: 'A fatia de ações menores é de 3,33%.' },
  ]));
  assert.deepEqual(achados(r, 'peso').map((i) => i.trecho), ['41,73%']);
  assert.deepEqual(achados(r, 'numero').map((i) => i.trecho), ['3,33%'], 'número que só a alocação diz não tem fonte');
  assert.ok(r.itens.every((i) => i.status === 'bloqueado'));
});

test('conferência: número que a técnica não diz, score solto e marca de verificar bloqueiam', () => {
  const r = conferir(com('exterior.blocos', [
    { titulo: 'Bolsas', texto: 'As bolsas subiram 9,99% no mês.' },
    { titulo: 'Nota', texto: 'A renda fixa pós-fixada tem nota 92 na grade. [VERIFICAR: fonte]' },
  ]));
  assert.deepEqual(achados(r, 'numero').map((i) => i.trecho), ['9,99%']);
  assert.deepEqual(achados(r, 'score').map((i) => i.trecho), ['92']);
  assert.equal(achados(r, 'verificar').length, 1);
  assert.equal(r.resumo.bloqueado, 3);
  assert.equal(achados(r, 'numero')[0].caminho, 'exterior.blocos[0].texto');
});

test('conferência: data que a técnica não diz bloqueia, em dd/mm e por extenso', () => {
  const r = conferir(com('exterior.blocos', [
    { titulo: 'Agenda', texto: 'A reunião de 28 de março e o dado de 27/03 estão na técnica.' },
    { titulo: 'Outra', texto: 'O dado sai em 15/04, e a reunião foi em 29 de março.' },
  ]));
  assert.deepEqual(achados(r, 'data').map((i) => i.trecho), ['15/04', '29 de março']);
});

test('conferência: a unidade tem de ser a mesma da técnica', () => {
  const r = conferir(com('brasil.blocos', [
    { titulo: 'Bolsa', texto: 'A bolsa subiu 4,35 pontos no mês.' },
    { titulo: 'Juros', texto: 'O juro longo caiu 0,42%.' },
  ]));
  assert.deepEqual(achados(r, 'unidade').map((i) => i.trecho), ['4,35 pontos', '0,42%']);
  assert.ok(achados(r, 'unidade').every((i) => i.status === 'revisar'));
  const extenso = conferir(com('brasil.blocos', [
    { titulo: 'Juros', texto: 'O juro longo caiu 0,42 pontos percentuais.' },
    { titulo: 'Bolsa', texto: 'A bolsa subiu 4,35% no mês.' },
  ]));
  assert.deepEqual(extenso.itens, [], 'ponto percentual no singular e no plural é a mesma unidade');
});

test('conferência: termo de mesa e voz', () => {
  const r = conferir(com('exterior.blocos', [
    { titulo: 'Juros', texto: 'A duration da NTN-B caiu.' },
    { titulo: 'Leitura', texto: 'Acreditamos que os juros caem.' },
  ]));
  assert.deepEqual(achados(r, 'jargao').map((i) => i.trecho).sort(), ['NTN-B', 'duration']);
  assert.ok(achados(r, 'jargao').every((i) => i.status === 'revisar'));
  assert.equal(achados(r, 'voz')[0]?.status, 'bloqueado');
});

test('estrutura: parte faltando ou lista fora do tamanho vira erro, nunca página em branco', () => {
  assert.deepEqual(conferirEstrutura(TEXTO, CARTA), []);
  const semRiscos = conferirEstrutura(com('riscos', undefined), CARTA);
  assert.deepEqual(semRiscos.map((i) => i.caminho), ['riscos']);
  const doisDestaques = conferirEstrutura(com('resumo.destaques', TEXTO.resumo.destaques.slice(0, 2)), CARTA);
  assert.deepEqual(doisDestaques.map((i) => [i.caminho, i.status]), [['resumo.destaques', 'bloqueado']]);
  const classes = { ...TEXTO.posicionamento.classes, Criptomoedas: 'Texto.' };
  delete classes['RF Pré'];
  const r = conferirEstrutura(com('posicionamento.classes', classes), CARTA);
  assert.deepEqual(r.map((i) => [i.caminho, i.status]), [
    ['posicionamento.classes.RF Pré', 'bloqueado'],
    ['posicionamento.classes.Criptomoedas', 'revisar'],
  ]);
});

test('documento: sete folhas, a leitura em palavras e nenhum score', () => {
  const html = documentoResumido({ ...CARTA, painel: { ...PAINEL, referencia: '2031-03-31' } }, TEXTO);
  assert.equal((html.match(/<section /g) || []).length, 7);
  assert.equal((html.match(/class="bwd-escura /g) || []).length, 2, 'capa e fechamento escuros');
  const leituras = [...html.matchAll(/<div class="bwr-leitura">(.*?)<\/div>\s*<\/div>/gs)].map((m) => m[1]);
  assert.equal(leituras.length, GRADE.classes.length);
  for (const l of leituras) assert.doesNotMatch(l.replace(/<[^>]+>/g, '').replace(/style="[^"]*"/g, ''), /\d/, 'score não sai na linha');
  const nomes = leituras.map((l) => l.match(/<b style="[^"]*">([^<]*)<\/b>/)[1]);
  assert.deepEqual(nomes, ['Forte preferência', 'Preferência', 'Neutro', 'Cautela', 'Neutro', 'Cautela', 'Neutro', 'Preferência', 'Sem alocação', 'Evitar', 'Sem alocação']);
  assert.match(html, /Nova na carta/);
  assert.match(html, /carta de março de 2031/);
  assert.match(html, /Próxima edição<\/b><span>Maio de 2031/);
  assert.match(html, /Comitê de Investimentos da Brazil Wealth, reunido em 28\/03\/2031/);
  assert.match(html, /data de fechamento \(31\/03\/2031\)/);
  assert.doesNotMatch(html, /VERIFICAR|undefined|NaN|null/);
  const graficos = [...html.matchAll(/<p class="bwd-graf-rot">Gráfico (\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(graficos, [1, 2, 3, 4], 'quatro gráficos do painel, numerados em ordem');
});

test('documento: sem a série no painel, o gráfico some e a numeração segue', () => {
  const { sp500, ...internacional } = PAINEL.internacional || {};
  assert.ok(sp500, 'o painel de teste tem a série do S&P 500');
  const html = documentoResumido({ ...CARTA, painel: { ...PAINEL, internacional } }, TEXTO);
  assert.deepEqual([...html.matchAll(/<p class="bwd-graf-rot">Gráfico (\d+)/g)].map((m) => Number(m[1])), [1, 2, 3]);
});

test('impressão: rodapé sem "confidencial" e uma página nomeada por folha clara', () => {
  assert.doesNotMatch(rodapeResumida(CARTA), /CONFIDENCIAL/i);
  assert.match(rodapeResumida(CARTA), /ABRIL 2031/);
  const p = paginasResumida(CARTA);
  for (const n of ['bwr-res', 'bwr-ext', 'bwr-bra', 'bwr-pos', 'bwr-ris', 'escura']) assert.match(p, new RegExp(`@page ${n} `));
});

test('gráfico: com ultimoLivre, o último valor fica do lado de onde a linha não vem', () => {
  const serie = (valores) => valores.map((valor, i) => ({ data: `2031-01-${String(i + 1).padStart(2, '0')}`, valor }));
  const desce = serie([5, 7, 9, 11, 13, 15, 17, 19, 20, 18, 16, 15, 14, 13, 12]);
  const sobe = serie([5, 7, 9, 11, 13, 15, 17, 19, 20, 18, 16, 13, 14, 15, 16]);
  const ultimo = (html, v) => {
    const m = html.match(new RegExp(`<circle cx="[^"]+" cy="([^"]+)" r="2.6" style="fill:#000"/><text x="[^"]+" y="([^"]+)" class="vl" style="fill:#000">${v}</text>`));
    return Number(m[2]) - Number(m[1]);
  };
  const g = (pontos, ultimoLivre) => graficoLinhas({ numero: 1, rotulo: 'x', tit: 'x', series: [{ nome: 'x', cor: '#000', pontos }], sufixo: '', casas: 0, fonteTxt: 'x', meia: true, ultimoLivre });
  assert.equal(ultimo(g(desce, true), 12), 12, 'chegando descendo, o número vai para baixo do ponto');
  assert.equal(ultimo(g(sobe, true), 16), -6, 'chegando subindo, fica em cima');
  assert.equal(ultimo(g(desce, false), 12), -6, 'sem a opção, sai como a técnica sempre saiu');
});

test('conferência: data por extenso na técnica sustenta o dd/mm e o par de dias, e só eles', () => {
  const extra = ['O Copom se reúne em 9 e 10 de abril.'];
  const t = structuredClone(TEXTO);
  t.fechamento.calendario = [{ quando: '09/04', o: 'Copom, primeiro dia' }, { quando: '10/04', o: 'Decisão do Copom' }];
  t.brasil.blocos[1].texto = 'O Copom se reúne em 9 e 10 de abril.';
  const ok = conferirResumida({ texto: t, carta: CARTA, grupos: GRUPOS, ordem: ORDEM, fontesExtras: extra });
  assert.deepEqual(ok.itens, []);
  t.fechamento.calendario.push({ quando: '11/04', o: 'Ata do Copom' });
  t.brasil.blocos[1].texto = 'O Copom se reúne em 8 e 9 de abril.';
  const r = conferirResumida({ texto: t, carta: CARTA, grupos: GRUPOS, ordem: ORDEM, fontesExtras: extra });
  assert.deepEqual(r.itens.map((i) => [i.caminho, i.trecho, i.origem, i.status]), [
    ['brasil.blocos[1].texto', '8 e 9 de abril', 'data', 'bloqueado'],
    ['fechamento.calendario[2].quando', '11/04', 'data', 'bloqueado'],
  ]);
});

test('conferência: travessão e a segunda antítese da carta pedem revisão; uma só passa', () => {
  const t = structuredClone(TEXTO);
  t.exterior.blocos = [
    { titulo: 'Bolsas', texto: 'As bolsas subiram — e os juros ficaram parados.' },
    { titulo: 'Risco', texto: 'O risco não é o juro, é o fiscal.' },
  ];
  assert.deepEqual(conferir(t).itens.map((i) => [i.caminho, i.trecho, i.status, i.origem]), [
    ['exterior.blocos[0].texto', '—', 'revisar', 'voz'],
  ], 'uma antítese na carta inteira passa');
  t.brasil.blocos[1].texto = 'A alta não vem do câmbio, vem do serviço.';
  const duas = conferir(t);
  assert.deepEqual(duas.itens.map((i) => [i.caminho, i.status, i.origem]), [
    ['exterior.blocos[0].texto', 'revisar', 'voz'],
    ['brasil.blocos[1].texto', 'revisar', 'voz'],
  ]);
  assert.match(duas.itens[1].trecho, /^não vem do câmbio, vem/);
  t.brasil.blocos[1].texto = 'A alta não vem do câmbio, vem do serviço. O ganho não foi do preço, foi do volume.';
  const noCampo = conferir(t).itens.filter((i) => i.caminho === 'brasil.blocos[1].texto');
  assert.equal(noCampo.length, 2, 'cada antítese a mais marcada uma vez, sem repetir');
  assert.notEqual(noCampo[0].trecho, noCampo[1].trecho);
});

test('impressão digital da técnica: muda com o texto, a grade e as datas; a alocação não conta', () => {
  const h = (carta = CARTA, grupos = GRUPOS) => hashDaTecnica({ carta, grupos, ordem: ORDEM });
  assert.match(h(), /^[0-9a-f]{16}$/);
  assert.equal(h(structuredClone(CARTA), structuredClone(GRUPOS)), h());
  const aloc = structuredClone(GRUPOS);
  aloc.alocacao.secoes[0].blocos[0].texto = 'O Moderado fica com 40,00% em RF Pós-fixada.';
  assert.equal(h(CARTA, aloc), h(), 'a seção de alocação não sustenta número da carta dos clientes');
  assert.equal(h({ ...CARTA, alocacao: { pesos: { Moderado: { 'RF Pós-fixada': 40 } } } }), h());
  const texto = structuredClone(GRUPOS);
  texto.resumo.secoes[0].blocos[1].texto = 'O dólar fechou em R$ 4,9875, queda de 1,12% no mês.';
  const score = structuredClone(CARTA);
  score.grade.classes[0].score = 91;
  for (const [nome, outro] of [
    ['texto', h(CARTA, texto)],
    ['score', h(score)],
    ['comitê', h({ ...CARTA, comite: '2031-03-27' })],
    ['dados', h({ ...CARTA, painel: { referencia: '2031-03-30' } })],
  ]) assert.notEqual(outro, h(), `${nome} mudou e a impressão digital não`);
});

test('insumos: a técnica sem a alocação, a grade em palavras e nunca score, citação ou justificativa', () => {
  const carta = structuredClone(CARTA);
  carta.grade.classes = carta.grade.classes.map((l) => ({ ...l, citacoes: ['Trecho da reunião que não sai.'], justificativa: 'Justificativa interna que não sai.' }));
  const ins = P.insumosResumida({ carta, grupos: GRUPOS, ordem: ORDEM });
  assert.ok(ins.includes('O Tesouro IPCA+ 2041 paga 6,85% acima da inflação em 27/03.'));
  assert.ok(ins.includes(CARTA.tese));
  for (const fora of ['41,73', '3,33', 'Trecho da reunião', 'Justificativa interna']) assert.ok(!ins.includes(fora), `${fora} vazou para os insumos`);
  for (const s of [92, 95, 75, 68, 58, 52, 47]) assert.doesNotMatch(ins, new RegExp(`(?<![\\d,])${s}(?![\\d,])`), `score ${s} nos insumos`);
  assert.match(ins, /- RF Pós-fixada \(para o cliente: "Renda fixa pós-fixada"\): Forte preferência; preferência menor que na carta anterior\./);
  assert.match(ins, /- Fundos Imobiliários \(para o cliente: "Fundos imobiliários"\): Neutro; entrou na carta neste mês\./);
  assert.match(ins, /- Multimercados \(para o cliente: "Fundos multimercado"\): Sem alocação; mesma preferência da carta anterior\./);
  assert.ok(ins.includes('Reunião do Comitê: 28/03/2031. Dados até: 31/03/2031. Próxima edição: Maio de 2031.'));
  assert.ok(!ins.includes('MODELO DE TOM'), 'sem carta anterior, sem o bloco de tom');
  const comAnterior = P.insumosResumida({ carta, grupos: GRUPOS, ordem: ORDEM, anterior: TEXTO });
  assert.ok(comAnterior.startsWith(ins), 'a carta anterior vai no fim, depois da técnica');
  assert.ok(comAnterior.includes('CARTA DOS CLIENTES DE MARÇO (SÓ MODELO DE TOM)'));
  assert.ok(comAnterior.includes('posicionamento.classes.RF Pré: Leitura do Comitê para RF Pré.'));
});

/** Todo nó do esquema, com o caminho, para conferir o que a API exige. */
function nosDoEsquema(no, caminho = '', out = []) {
  if (!no || typeof no !== 'object') return out;
  out.push([caminho || '(raiz)', no]);
  for (const [k, v] of Object.entries(no.properties || {})) nosDoEsquema(v, `${caminho}.${k}`, out);
  if (no.items) nosDoEsquema(no.items, `${caminho}[]`, out);
  return out;
}

test('tarefa e esquema: as classes da grade, na ordem, e nada que a API recuse', () => {
  const classes = GRADE.classes.map((l) => l.classe);
  const tarefa = P.promptResumida({ carta: CARTA });
  assert.ok(tarefa.includes('abril de 2031'));
  assert.ok(tarefa.includes(classes.join('; ')));
  const esquema = P.esquemaResumida(classes);
  assert.deepEqual(esquema.properties.posicionamento.properties.classes.items.properties.classe.enum, classes);
  for (const e of [esquema, P.ESQUEMA_RESUMIDA_CORRECAO]) {
    for (const [onde, no] of nosDoEsquema(e)) {
      assert.ok(!('minItems' in no) && !('maxItems' in no), `${onde}: a API não aceita mínimo e máximo de itens`);
      if (no.type === 'object') {
        assert.equal(no.additionalProperties, false, `${onde} aceita campo a mais`);
        assert.deepEqual(no.required, Object.keys(no.properties), `${onde}: todo campo é obrigatório`);
      }
    }
  }
});

test('regras: os termos vetados e de mesa estão todos no texto do modelo, e nenhum exemplo traz número', () => {
  for (const t of [...TERMOS_VETADOS, ...JARGAO, ...JARGAO_SIGLAS]) assert.ok(P.REGRAS_CLIENTES.includes(`"${t}"`), `"${t}" fora das regras`);
  for (const [nome, txt] of [['regras', P.REGRAS_CLIENTES], ['tarefa', P.promptResumida({ carta: CARTA })], ['correção', P.promptCorrecaoResumida([], [])]]) {
    assert.doesNotMatch(txt, /\d,\d/, `${nome} com número de exemplo`);
  }
});

test('normalização: classes na ordem da grade, listas no tamanho, itálico só onde cabe e a prática final do sistema', () => {
  const j = structuredClone(TEXTO);
  j.posicionamento.classes = [
    ...Object.entries(TEXTO.posicionamento.classes).reverse().map(([classe, texto]) => ({ classe, texto })),
    { classe: 'Criptomoedas', texto: 'Classe que a grade não tem.' },
    { classe: 'RF Pré', texto: 'Segunda entrada da mesma classe.' },
  ];
  j.praticas.itens = ['Mantenha a reserva de emergência.', '  ', 'Faça a transição em etapas.', 'Fale com o seu consultor antes de mudar: o peso depende do seu perfil.'];
  j.resumo.tese = 'O juro real alto *sustenta* a renda fixa pós-fixada.';
  j.capa.titulo = 'O juro real alto *sustenta a renda fixa.';
  j.fechamento.calendario = [{ quando: '28 de março', o: 'Copom' }];
  const n = P.normalizarResumida(j, CARTA);
  assert.deepEqual(Object.keys(n.posicionamento.classes), GRADE.classes.map((l) => l.classe));
  assert.equal(n.posicionamento.classes['RF Pré'], 'Leitura do Comitê para RF Pré.', 'a primeira entrada da classe vale');
  assert.deepEqual(n.praticas.itens, ['Mantenha a reserva de emergência.', 'Faça a transição em etapas.', P.PRATICA_FINAL]);
  assert.equal(n.resumo.tese, TEXTO.resumo.tese, 'asterisco fora dos campos de itálico sai');
  assert.equal(n.capa.titulo, 'O juro real alto sustenta a renda fixa.', 'asterisco sem par sai');
  assert.equal(n.resumo.titulo, TEXTO.resumo.titulo, 'itálico em par fica');
  assert.deepEqual(n.fechamento.calendario, [{ quando: '28/03', o: 'Copom' }]);
  assert.deepEqual(conferirEstrutura(n, CARTA), []);
  assert.deepEqual(conferir(n).itens, []);
  const nada = P.normalizarResumida(null, CARTA);
  assert.deepEqual(nada.praticas.itens, [P.PRATICA_FINAL]);
  assert.ok(conferirEstrutura(nada, CARTA).length > 10, 'resposta vazia vira erro de estrutura, nunca exceção');
});

test('caminhos: lidos, gravados e recusados', () => {
  assert.deepEqual(P.partesDoCaminho('resumo.destaques[1].texto'), ['resumo', 'destaques', 1, 'texto']);
  assert.deepEqual(P.partesDoCaminho('posicionamento.classes.RF Pré'), ['posicionamento', 'classes', 'RF Pré']);
  for (const c of ['capa', 'outra.titulo', '__proto__.titulo', 'capa.__proto__', 'capa.constructor.x', 'resumo.destaques[x]', '', 'capa..titulo', null]) {
    assert.equal(P.partesDoCaminho(c), null, `"${c}" devia ser recusado`);
  }
  assert.equal(P.lerCampo(TEXTO, 'resumo.destaques[1].texto'), 'A bolsa subiu 4,35% no mês.');
  assert.equal(P.lerCampo(TEXTO, 'posicionamento.classes.RF Pré'), 'Leitura do Comitê para RF Pré.');
  for (const c of ['resumo.destaques[9].texto', 'capa.toString', 'capa', 'exterior.intro']) assert.equal(P.lerCampo(TEXTO, c), undefined, c);
  const novo = P.definirCampo(TEXTO, 'exterior.blocos[2].texto', 'Terceiro bloco.');
  assert.deepEqual(novo.exterior.blocos[2], { texto: 'Terceiro bloco.' });
  assert.equal(TEXTO.exterior.blocos.length, 2, 'a original não muda');
  assert.equal(P.definirCampo(TEXTO, 'exterior.intro', 'Abertura.').exterior.intro, 'Abertura.');
  assert.equal(P.definirCampo(TEXTO, 'capa.titulo', 'Outro título.').capa.titulo, 'Outro título.');
  for (const [c, v] of [
    ['exterior.blocos[4].texto', 'Buraco na lista.'],
    ['resumo.destaques', 'Lista virando texto.'],
    ['capa.titulo.x', 'Campo dentro de texto.'],
    ['capa.titulo', 5],
    ['capa[0].x', 'Índice em objeto.'],
    ['__proto__.x', 'Protótipo.'],
  ]) assert.equal(P.definirCampo(TEXTO, c, v), null, `${c} devia ser recusado`);
  assert.equal({}.x, undefined, 'nada escrito no protótipo');
});

test('calendário: a data vira dd/mm', () => {
  assert.equal(P.dataDoCalendario('9/4'), '09/04');
  assert.equal(P.dataDoCalendario(' 28/03 '), '28/03');
  assert.equal(P.dataDoCalendario('9 de abril'), '09/04');
  assert.equal(P.dataDoCalendario('28 de Março'), '28/03');
  assert.equal(P.dataDoCalendario('Fim do mês'), 'Fim do mês', 'o que não é data fica como veio, e a conferência decide');
});

test('correção: cada problema com caminho, trecho e motivo, e os campos como estão', () => {
  const p = P.promptCorrecaoResumida(
    [
      { caminho: 'exterior.blocos[0].texto', trecho: '9,99%', motivo: '9,99% não aparece na carta técnica.', contexto: 'As bolsas subiram 9,99% no mês.' },
      { caminho: 'riscos', trecho: '', motivo: 'Falta a parte "riscos".' },
    ],
    [{ caminho: 'exterior.blocos[0].texto', texto: 'As bolsas subiram 9,99% no mês.' }],
  );
  assert.ok(p.includes('1. [exterior.blocos[0].texto] "9,99%": 9,99% não aparece na carta técnica.'));
  assert.ok(p.includes('   contexto: As bolsas subiram 9,99% no mês.'));
  assert.ok(p.includes('2. [riscos]: Falta a parte "riscos".'));
  assert.ok(p.includes('CAMPOS COMO ESTÃO HOJE:\n[exterior.blocos[0].texto] As bolsas subiram 9,99% no mês.'));
  assert.equal(P.mesAnterior('2031-04'), '2031-03');
  assert.equal(P.mesAnterior('2031-01'), '2030-12');
});
