// O desenho da Carta Macro em PDF (app/js/bw-documento.js), com carta e textos fictícios. Cada caso
// veio de um defeito visto numa carta de verdade: frase de cartão quebrada, gráfico na subseção
// errada, lista colada numa linha só, numeração fora de ordem e nota de origem que não vale na carta.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
globalThis.document ??= { addEventListener() {}, getElementById() { return null; } };
const { documentoDaCarta, valorENota, semNotaDaCarta, subsecaoDoTema, TEMAS_DOS_GRAFICOS, CLASSES } = await import('../app/js/bw-documento.js');
const PAINEL = JSON.parse(fs.readFileSync(path.join(AQUI, 'fixtures', 'bw-macro-2026-10-30.json'), 'utf8'));

test('cartão: o número sai da nota só quando abre o texto', () => {
  assert.deepEqual(valorENota('12,34% ao ano, sem mudança.'), { valor: '12,34%', nota: 'ao ano, sem mudança.' });
  assert.deepEqual(valorENota('*123.456 pontos* em 03/11. Recuo no mês.'), { valor: '123.456', nota: 'pontos em 03/11. Recuo no mês.' });
  assert.deepEqual(valorENota('R$ 5,12 no fechamento.'), { valor: 'R$ 5,12', nota: 'no fechamento.' });
  assert.deepEqual(valorENota('3,25-3,50% depois do corte.'), { valor: '3,25-3,50%', nota: 'depois do corte.' }, 'faixa é um número só');
  // No meio da frase, o número com unidade vai para o cartão e a frase fica inteira: tirado dali, ela
  // saía "chegou a  do PIB".
  const meio = 'A dívida bruta chegou a 61,2% do PIB em setembro.';
  assert.deepEqual(valorENota(meio), { valor: '61,2%', nota: meio });
  assert.deepEqual(valorENota('Em 2 semanas, o juro foi a 9,87%.'), { valor: '9,87%', nota: 'Em 2 semanas, o juro foi a 9,87%.' }, 'o número sem unidade não é o do cartão');
  assert.deepEqual(valorENota('Próxima reunião em 09/12.'), { valor: '', nota: 'Próxima reunião em 09/12.' }, 'data não é número de cartão');
});

test('fonte: a oração sobre a carta sai, o resto da fonte fica', () => {
  const brent = PAINEL.internacional.brent.fonte;
  assert.match(brent, /a carta usa/, 'o painel fotografado traz a nota escrita para a tela');
  assert.equal(semNotaDaCarta(brent), 'Yahoo Finance · Brent futuro NYMEX (BZ), primeiro contrato não vencido');
  assert.equal(semNotaDaCarta('Fonte A; a carta usa outra · B3'), 'Fonte A · B3', 'o separador seguinte fica com o espaço');
  assert.equal(semNotaDaCarta('Anbima · Curva Zero · 30/10/2026'), 'Anbima · Curva Zero · 30/10/2026');
  assert.equal(semNotaDaCarta('BCB; série mensal'), 'BCB; série mensal', 'ponto e vírgula que não fala da carta fica');
  assert.equal(semNotaDaCarta(undefined), '');
});

test('gráfico vai para a subseção do tema: título antes da frase, termo inteiro e na ordem da lista', () => {
  const vivas = [
    { titulo: 'Atividade parada, famílias endividadas', frase: 'O consumo perde fôlego.' },
    { titulo: 'Tesouro Direto e a curva', frase: 'Os vértices longos cedem.' },
    { titulo: 'Ouro e bitcoin', frase: 'Os alternativos sobem.' },
    { titulo: 'Primário que estabiliza a dívida', frase: 'O resultado piora.' },
  ];
  assert.equal(subsecaoDoTema(vivas, TEMAS_DOS_GRAFICOS.fiscal), 3, '"dívida" não casa dentro de "endividadas"');
  assert.equal(subsecaoDoTema(vivas, TEMAS_DOS_GRAFICOS.ouro), 2);
  assert.equal(subsecaoDoTema(vivas, TEMAS_DOS_GRAFICOS.curvas), 1);
  assert.equal(subsecaoDoTema(vivas, TEMAS_DOS_GRAFICOS.brent), -1, 'sem subseção do tema, o gráfico não entra em lugar nenhum');
  assert.equal(subsecaoDoTema([{ titulo: 'Atividade', frase: 'A curva de juros sobe.' }, { titulo: 'Curva longa', frase: 'Texto.' }], TEMAS_DOS_GRAFICOS.curvas), 1, 'o título decide antes da frase');
  assert.equal(subsecaoDoTema([{ titulo: 'Atividade', frase: 'Texto.' }, { titulo: 'Mercados', frase: 'A curva de juros cede.' }], TEMAS_DOS_GRAFICOS.curvas), 1, 'sem título do tema, vale a frase');
  assert.equal(subsecaoDoTema([{ titulo: 'Curva e prêmio eleitoral', frase: 'x' }, { titulo: 'Ibovespa sobe', frase: 'y' }], TEMAS_DOS_GRAFICOS.ibovespa), 1, '"ibov" é tentado em todos os títulos antes de "elei"');
});

const sec = (id, manchete, blocos) => ({ id, titulo: id, manchete, blocos });
const sub = (titulo, texto) => ({ tipo: 'subsecao', titulo, texto });
const par = (texto, titulo = '') => ({ tipo: 'paragrafo', titulo, texto });

function cartaDeTeste() {
  const c = {
    mes: '2026-11', comite: '2026-10-28', tese: 'Tese de teste.', painel: PAINEL,
    grade: { classes: CLASSES.map((classe, i) => ({ classe, score: [5, 30, 50, 70, 95][i % 5], anterior: 50 })) },
  };
  const grupos = {
    abertura: { secoes: [
      sec('capa', 'Manchete da capa.', [
        { tipo: 'destaque', titulo: 'Selic.', texto: '12,34% ao ano, sem mudança.' },
        { tipo: 'destaque', titulo: 'Dívida bruta', texto: 'A dívida bruta chegou a 61,2% do PIB em setembro.' },
        { tipo: 'destaque', titulo: 'Próxima reunião', texto: 'Próxima reunião em 09/12.' },
        par('O Comitê decidiu:\n- manter a classe A;\n- reduzir a classe B.', 'Decisão do Comitê'),
        par('Nota sobre a edição.', 'Sobre esta edição'),
      ]),
      sec('resumo', 'Resumo de teste.', [{ tipo: 'fato', titulo: '01 Primeiro fato', texto: 'Um parágrafo sem lista, com 2,5% de alta.' }]),
    ] },
    posicionamento: { secoes: [sec('posicionamento', 'Manchete do posicionamento.', [1, 2, 3, 4].map((n) => par(`Texto da coluna ${n}.`, `Coluna ${n}.`)))] },
    internacional: { secoes: [sec('internacional', 'Manchete internacional.', [
      sub('Fed e Treasuries', 'O Fed corta e a curva americana inclina.'),
      { tipo: 'destaque', titulo: 'Fed Funds.', texto: '3,25-3,50% depois do corte.' },
      par('Texto do Fed.'),
      sub('Petróleo e geopolítica', 'O petróleo cede.'),
      par('Texto do petróleo.'),
    ])] },
    domestico: { secoes: [sec('domestico', 'Manchete doméstica.', [
      sub('Curva de juros e o prêmio eleitoral', 'A curva devolve parte do prêmio.'),
      par('Intro:\n- 2 anos: recuo.\n- 5 anos: recuo menor.', 'Vértices'),
      sub('Ibovespa recupera parte da queda', 'A bolsa sobe no mês.'),
      par('Texto da bolsa.'),
      sub('Dólar cede desde o pico', 'O câmbio volta.'),
      par('Texto do câmbio.'),
    ])] },
    economia: { secoes: [sec('economia', 'Manchete da economia.', [
      sub('Atividade parada, famílias endividadas', 'A atividade perde fôlego.'),
      par('Texto da atividade.'),
      sub('Contas públicas, dívida em alta', 'O resultado primário piora.'),
      par('Texto fiscal.'),
    ])] },
  };
  return { c, grupos };
}

test('mapa fiscal: o título usa o PIB Focus do ano seguinte, o mesmo dos cartões', () => {
  // Com o Focus acima de 1,5%, a menor coluna do mapa é 1,5 e não o Focus: o título lia a menor coluna e
  // dizia um primário diferente do cartão "Primário que estabiliza" logo abaixo.
  const { c, grupos } = cartaDeTeste();
  const painel = structuredClone(PAINEL);
  painel.focus.tabela.find((l) => l.indicador === 'PIB Total' && l.ano === '2027').hoje = 2;
  c.painel = painel;
  const html = documentoDaCarta(c, grupos, ['abertura', 'posicionamento', 'internacional', 'domestico', 'economia']);
  const titulo = html.match(/estabilizar a dívida de [\d,]+% do PIB exige primário de <em>([\d,]+)%<\/em>/);
  const cartao = html.match(/<span>Primário que estabiliza<\/span><b>([\d,]+)%<\/b>/);
  assert.ok(titulo && cartao, 'título e cartão no documento');
  assert.equal(titulo[1], cartao[1]);
  assert.equal(titulo[1], '4,9', '(7,9965 − 2) / 102 × 82,93');
  assert.match(html, /<th>PIB real 1,5%<\/th><th>PIB real 2,0% \(Focus 2027\)<\/th>/, 'a menor coluna continua 1,5');
});

test('documento: cartões, listas, gráficos no lugar e numeração em ordem', () => {
  const { c, grupos } = cartaDeTeste();
  const html = documentoDaCarta(c, grupos, ['abertura', 'posicionamento', 'internacional', 'domestico', 'economia']);
  const depois = (a, b) => {
    const ia = html.indexOf(a);
    const ib = html.indexOf(b);
    assert.ok(ia >= 0, `falta ${a}`);
    assert.ok(ib >= 0, `falta ${b}`);
    return ia > ib;
  };

  // Cartões da capa: rótulo sem ponto final, número só quando abre o texto, data não vira número.
  assert.match(html, /<span>Selic<\/span><b>12,34%<\/b><small>ao ano, sem mudança\.<\/small>/);
  assert.match(html, /<span>Dívida bruta<\/span><b>61,2%<\/b><small>A dívida bruta chegou a 61,2% do PIB em setembro\.<\/small>/);
  assert.match(html, /<span>Próxima reunião<\/span><b><\/b><small>Próxima reunião em 09\/12\.<\/small>/);
  assert.match(html, /<div class="bwd-inds n1"><div class="bwd-ind"><span>Fed Funds<\/span><b>3,25-3,50%<\/b>/, 'cartão sozinho ocupa a linha');

  // Listas: linhas com "- " viram lista; sem lista, o parágrafo sai como sempre saiu.
  assert.match(html, /<span>Decisão do Comitê · 28\/10<\/span><p>O Comitê decidiu:<\/p><ul class="bwd-lista"><li>manter a classe A;<\/li><li>reduzir a classe B\.<\/li><\/ul>/);
  assert.match(html, /<p class="bwd-par-texto"><b>Vértices<\/b> Intro:<\/p><ul class="bwd-lista"><li>2 anos: recuo\.<\/li><li>5 anos: recuo menor\.<\/li><\/ul>/);
  assert.match(html, /<p>Um parágrafo sem lista, com <em>2,5%<\/em> de alta\.<\/p>/);
  assert.doesNotMatch(html, /Intro: - 2 anos/, 'a lista não é colada numa linha só');

  // Posicionamento: a manchete é o título da página e não se repete no termômetro.
  const s02 = html.slice(html.indexOf('page: bw-s02'), html.indexOf('</section>', html.indexOf('page: bw-s02')));
  assert.equal((s02.match(/<h2>/g) || []).length, 1);
  assert.match(s02, /bwd-term-cartao sem-tit/);
  assert.doesNotMatch(s02, /bwd-graf-tit/);
  assert.match(s02, /<div class="bwd-colunas n4">/);

  // Faixa de score não se parte no hífen.
  assert.match(html, /Strong UW · <i class="bwd-faixa">0-10<\/i>/);

  // Fonte do Brent sem a nota sobre a carta.
  assert.match(html, /Fonte: Yahoo Finance · Brent futuro NYMEX \(BZ\), primeiro contrato não vencido<\/p>/);
  assert.doesNotMatch(html, /a carta usa/);

  // Cada gráfico na subseção do tema.
  assert.ok(depois('· Treasuries · 2 e 10 anos</p>', 'Cenário internacional · Fed e Treasuries'));
  assert.ok(!depois('· Treasuries · 2 e 10 anos</p>', 'Cenário internacional · Petróleo e geopolítica'), 'Treasuries antes do petróleo');
  assert.ok(depois('· Brent · fechamento mensal</p>', 'Cenário internacional · Petróleo e geopolítica'));
  assert.ok(depois('· Curva pré (DI) · ANBIMA</p>', 'Cenário doméstico · Curva de juros e o prêmio eleitoral'));
  assert.ok(!depois('· Curva pré (DI) · ANBIMA</p>', 'Cenário doméstico · Ibovespa recupera parte da queda'), 'a curva fica na subseção dela');
  assert.ok(depois('· Ibovespa</p>', 'Cenário doméstico · Dólar cede desde o pico'), 'o par Ibovespa e dólar vai depois da última subseção de um dos dois');
  assert.ok(depois('· Primário que estabiliza a dívida (% do PIB)</p>', 'Cenário doméstico · Contas públicas, dívida em alta'), 'o quadro fiscal não vai para a atividade');
  assert.doesNotMatch(html, /Apêndice/, 'todo gráfico fixo achou subseção');

  // Gráficos numerados na ordem de leitura.
  const numeros = [...html.matchAll(/<p class="bwd-graf-rot">Gráfico (\d+)/g)].map((m) => Number(m[1]));
  assert.ok(numeros.length >= 6, `poucos gráficos: ${numeros.length}`);
  assert.deepEqual(numeros, numeros.map((_, i) => i + 1));
});

test('documento: gráfico fixo sem subseção do tema vai para o apêndice da seção', () => {
  const { c, grupos } = cartaDeTeste();
  grupos.internacional.secoes[0].blocos = [sub('China e metais', 'A China desacelera.'), par('Texto da China.')];
  const html = documentoDaCarta(c, grupos, ['abertura', 'posicionamento', 'internacional']);
  const apendice = html.indexOf('03 · Cenário internacional · Apêndice');
  assert.ok(apendice > 0, 'Treasuries e Brent são essenciais e não somem');
  assert.ok(html.indexOf('· Treasuries · 2 e 10 anos</p>') > apendice);
  assert.ok(html.indexOf('· Brent · fechamento mensal</p>') > apendice);
});

test('fechamento: cada item do calendário começa com maiúscula, como o resto da página', () => {
  const { c, grupos } = cartaDeTeste();
  grupos.riscos = { secoes: [sec('riscos', 'Manchete dos riscos.', [
    { tipo: 'monitoramento', titulo: 'Monitoramento', texto: '09/12: decisão do Copom. 15/12: prazo para a votação da proposta. Janeiro: emprego e inflação.' },
  ])] };
  const html = documentoDaCarta(c, grupos, ['abertura', 'riscos']);
  assert.match(html, /<b>09\/12<\/b><span>Decisão do Copom<\/span>/);
  assert.match(html, /<b>15\/12<\/b><span>Prazo para a votação da proposta<\/span>/, 'o item em minúscula no texto sai com maiúscula');
  assert.match(html, /<b>Janeiro<\/b><span>Emprego e inflação<\/span>/);
});
