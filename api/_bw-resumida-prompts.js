// Carta Macro dos clientes: o que o modelo recebe para escrever a versão para clientes a partir da carta técnica, e o
// que o código faz com a resposta antes de conferir.
//
// A técnica é a única fonte: todo número do texto dos clientes tem de estar nela, escrito igual (a conferência mora em
// api/_bw-resumida.js). As regras vão como `system`, idênticas na redação e na correção, e a técnica vai como insumo
// com cache; só a tarefa muda no fim, então a correção lê o cache que a redação gravou. A tabela de posicionamento, a
// escala, os gráficos, o "O que mudou", o "Sobre esta carta" e o aviso legal saem do dado (app/js/bw-resumida-doc.js):
// o texto não os repete.
//
// Nenhum exemplo daqui traz número de carta de verdade: o modelo copiaria o número, e a conferência deixaria passar
// se ele também existisse na técnica do mês com outro sentido.

import { TERMOS_VETADOS, LIMITE_PARAGRAFO } from './_bw-verificar.js';
import { JARGAO, JARGAO_SIGLAS } from './_bw-resumida.js';
import { ESTRUTURA, linhasDaGrade, resumoDasMudancas, frasesDoTexto } from '../app/js/bw-resumida-regras.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_SEM_ACENTO = MESES.map((m) => m.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');
const nomeDoMes = (mes) => MESES[Number(String(mes).slice(5, 7)) - 1] || '';
const mesDeAno = (mes) => `${nomeDoMes(mes)} de ${String(mes).slice(0, 4)}`;
const dataBr = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}` : '');
/** "2026-12" vira "2026-11"; janeiro volta para dezembro do ano anterior. */
export function mesAnterior(mes) {
  const [a, m] = String(mes).split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}
const mesSeguinte = (mes) => { const [a, m] = String(mes).split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; };

/** Última boa prática, sempre: o peso de cada classe é do perfil de cada cliente, e quem diz é o consultor. */
export const PRATICA_FINAL = 'Antes de mudar a alocação, fale com o seu consultor: o peso de cada classe depende do seu perfil.';

/** Os campos em que um trecho em itálico (*assim*) é bem-vindo. Nos outros, o asterisco sai. */
export const CAMPOS_COM_ITALICO = ['capa.titulo', 'resumo.titulo', 'exterior.titulo', 'brasil.titulo', 'posicionamento.titulo', 'riscos.titulo', 'fechamento.frase'];

// Como dizer ao cliente o que a técnica diz para a mesa. A conferência marca os termos da esquerda (JARGAO).
const COMO_DIZER = [
  ['score, OW, UW, overweight, underweight', 'as palavras da escala (Evitar, Cautela, Neutro, Preferência, Forte preferência)'],
  ['pp, p.p.', '"ponto percentual" por extenso'],
  ['bps, pontos-base', 'não use: cite os dois níveis, se estão na técnica, ou diga a direção'],
  ['carrego', 'o juro que o título paga'],
  ['duration, vértice', 'prazo'],
  ['spread', 'prêmio, diferença de taxa'],
  ['hedge', 'proteção'],
  ['high grade, high yield, HY, IG', 'crédito de empresas com boa nota de risco; crédito de empresas mais arriscadas'],
  ['ETTJ', 'curva de juros'],
  ['implícita', 'inflação embutida nos títulos'],
  ['NTN-B', 'Tesouro IPCA+'],
  ['LTN', 'Tesouro Prefixado'],
  ['DI, DI futuro', 'juros futuros'],
  ['treasury, treasuries', 'título do Tesouro americano'],
  ['yield', 'rendimento, taxa'],
  ['payroll', 'relatório de emprego dos Estados Unidos'],
  ['FOMC', 'Fed'],
  ['dot plot, SEP', 'projeções dos dirigentes do Fed'],
  ['capex', 'investimento'],
  ['guidance', 'projeção da própria empresa'],
  ['hyperscaler', 'grandes empresas de nuvem'],
  ['stock picking', 'escolha de ações'],
  ['equal weight', 'pesos iguais'],
  ['tranche', 'parcela'],
  ['UCITS', 'fundos europeus'],
  ['FedWatch', 'apostas do mercado'],
  ['dominância fiscal', 'explique em palavras: quando a dívida pública limita o efeito dos juros sobre a inflação'],
  ['ex-ante, ex-post', 'esperado, realizado'],
];

export const REGRAS_CLIENTES = `
Você escreve a Carta Macro da Brazil Wealth para os CLIENTES: a versão curta, em linguagem simples, da carta
técnica que o Comitê de Investimentos aprovou neste mês. A técnica é confidencial e fala com a mesa; a dos clientes
fala com quem investe e não é do mercado. Mesma tese e mesma direção de cada classe, sem score, sem peso por perfil
e sem jargão.

FONTE
1. A única fonte é a carta técnica que vem nos insumos. Não use memória, notícia nem nada que a técnica não diga.
   O que ela não diz, a carta dos clientes não diz.
2. O sistema desenha sozinho, a partir do dado: a tabela de posicionamento (a escala de cada classe em palavras e a
   mudança contra a carta anterior), a faixa "O que mudou", os gráficos (bolsa americana, petróleo, Ibovespa e dólar
   nos últimos seis meses), a legenda da escala, o "Sobre esta carta", o convite para falar com o consultor, a data
   da próxima edição e o aviso legal. O texto não repete nada disso.

NÚMEROS (todos são conferidos contra a técnica; o que não bater barra a carta)
3. Todo número do texto existe na técnica, escrito do mesmo jeito: o mesmo valor, as mesmas casas decimais e a
   mesma unidade. Um "N,NN%" da técnica é "N,NN%" aqui, nunca arredondado para uma casa.
4. Nenhuma conta nova: nada de diferença, soma, média, conversão de unidade ou arredondamento que a técnica não
   traga pronto. Se ela dá o nível de antes e o de agora, você pode citar os dois; a diferença, só se ela também a
   escrever.
5. Ponto percentual se escreve por extenso ("N,NN ponto percentual", "N,NN pontos percentuais"), nunca "pp".
   Variação em pontos-base não sai: cite os dois níveis, se os dois estão na técnica, ou diga a direção em palavras.
6. Data só a que a técnica diz, a da reunião do Comitê ou a dos dados. As duas últimas estão nos insumos.
7. Nunca score, nunca peso por perfil, nunca variação de peso. A direção de cada classe é dita com as palavras da
   escala que vêm nos insumos (Evitar, Cautela, Neutro, Preferência, Forte preferência; em multimercados e
   previdência, Sem alocação ou Alocação seletiva).
8. Nunca escreva [VERIFICAR] nem deixe lacuna: se um número não está na técnica, tire o número e mantenha a ideia
   em palavras.

SIGILO
9. Nenhum nome de pessoa. Não mencione reunião gravada, transcrição, notas, ata nem quem disse o quê: quem fala é
   "o Comitê".
10. Nada de bastidor: motor de alocação, política de alocação, bandas, metas internas, revisão de documento,
    relatório ou estimativa de banco ou corretora. Nada sobre The Link, GTF, Prisma, assinatura, pacote de produtos
    ou nome de cliente. Órgão oficial e indicador público podem ser citados (Fed, Copom, Banco Central, Boletim Focus,
    IBGE, Tesouro Nacional).
11. Nenhum ativo específico: sem código de negociação, fundo, emissor, gestora ou título com vencimento. Fale de
    classes e de tipos de instrumento ("Tesouro IPCA+ de prazo intermediário", "fundos de crédito imobiliário").

VOZ
12. Impessoal: "o Comitê", "a carta". Nunca primeira pessoa (nós, nosso, acreditamos).
13. Frases curtas e declarativas: o fato, o que ele muda, o que fazer. Na primeira vez em que um termo técnico
    aparece, explique em uma oração curta o que ele quer dizer.
14. Sem metáfora, sem adjetivo enfático, sem conectivo retórico, sem emoji e sem travessão (use ponto ou vírgula).
15. A construção "não é X, é Y" no máximo uma vez na carta inteira.
16. Cada campo de texto tem um parágrafo só e no máximo ${LIMITE_PARAGRAFO} caracteres.
17. Termos vetados, com ou sem acento: ${TERMOS_VETADOS.map((t) => `"${t}"`).join(', ')}.
18. Termos de mesa, que a conferência marca para revisão: ${[...JARGAO, ...JARGAO_SIGLAS].map((t) => `"${t}"`).join(', ')}.
    Use a tabela COMO DIZER.
19. O nome de cada classe é o do cliente, que vem nos insumos ("Renda fixa prefixada"), nunca o da técnica.

COMO DIZER (termo da técnica: como dizer ao cliente)
${COMO_DIZER.map(([a, b]) => `- ${a}: ${b}`).join('\n')}
Podem ficar como estão: CDI, IPCA, IPCA-15, Selic, PIB, Copom, Fed, Boletim Focus, Ibovespa, S&P 500, Nasdaq, IOF,
Imposto de Renda, FGC, ETF, BDR, COE, PGBL, VGBL e os nomes dos títulos do Tesouro Direto.

FORMATO
20. Números no padrão brasileiro: vírgula decimal, ponto de milhar, "R$" e "US$" separados do número por espaço,
    "%" colado ao número.
21. Um trecho em itálico, marcado com asteriscos (*assim*), de três a seis palavras, só nestes campos: o título da
    capa, os títulos do resumo, do exterior, do Brasil, do posicionamento e dos riscos, e a frase do fechamento.
    Nenhum outro asterisco no texto.
22. Títulos de indicador, de destaque, de bloco e de risco vão sem ponto final; texto corrido vai com ponto final.
`.trim();

// ------------------------------------------------------------------ esquema da resposta

const TEXTO = (description) => ({ type: 'string', description });
const ITEM = (props) => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });

/**
 * Esquema da carta dos clientes. As classes vão como lista com `enum` (só as da grade do mês); o código as passa para
 * o formato de objeto do documento. Quantidade de itens fica no texto da descrição e é conferida pelo código: o
 * esquema não aceita mínimo e máximo de itens.
 */
export function esquemaResumida(classes) {
  return ITEM({
    capa: ITEM({
      titulo: TEXTO('Manchete do mês, como achado e não rótulo, até 100 caracteres, com um trecho em itálico, sem ponto final.'),
      subtitulo: TEXTO('Duas frases que resumem o mês e a postura do Comitê, de 250 a 330 caracteres, com ponto final.'),
      kpis: { type: 'array', description: 'Exatamente 4 números do mês.', items: ITEM({
        rotulo: TEXTO('O que é o número, de 1 a 3 palavras, até 16 caracteres.'),
        valor: TEXTO('O número exatamente como a técnica o escreve, com a unidade, até 9 caracteres.'),
        nota: TEXTO('O que o número quer dizer, de 25 a 45 caracteres, sem ponto final.'),
      }) },
    }),
    resumo: ITEM({
      titulo: TEXTO('A ideia central do mês, até 80 caracteres, com um trecho em itálico e ponto final.'),
      tese: TEXTO('A tese do Comitê em linguagem simples, de 350 a 420 caracteres, um parágrafo.'),
      destaques: { type: 'array', description: 'Exatamente 3 destaques.', items: ITEM({
        titulo: TEXTO('De 25 a 40 caracteres, sem ponto final.'),
        texto: TEXTO('De 280 a 350 caracteres, um parágrafo.'),
      }) },
    }),
    exterior: ITEM({
      titulo: TEXTO('O achado do cenário internacional, até 55 caracteres, com um trecho em itálico e ponto final.'),
      intro: TEXTO('Abertura da página, de 170 a 200 caracteres.'),
      blocos: { type: 'array', description: 'Três blocos (de 2 a 4).', items: ITEM({
        titulo: TEXTO('De 15 a 25 caracteres, sem ponto final.'),
        texto: TEXTO('De 280 a 340 caracteres, um parágrafo.'),
      }) },
    }),
    brasil: ITEM({
      titulo: TEXTO('O achado do cenário brasileiro, até 60 caracteres, com um trecho em itálico e ponto final.'),
      intro: TEXTO('Abertura da página, de 170 a 200 caracteres.'),
      blocos: { type: 'array', description: 'Quatro blocos (de 2 a 5).', items: ITEM({
        titulo: TEXTO('De 15 a 30 caracteres, sem ponto final.'),
        texto: TEXTO('De 250 a 300 caracteres, um parágrafo.'),
      }) },
    }),
    posicionamento: ITEM({
      titulo: TEXTO('Até 45 caracteres, com um trecho em itálico e ponto final.'),
      intro: TEXTO('Como ler a tabela e a direção geral, de 200 a 230 caracteres.'),
      classes: { type: 'array', description: 'Uma entrada por classe da grade, na ordem dos insumos.', items: ITEM({
        classe: { type: 'string', enum: classes, description: 'O nome da classe na técnica, exatamente como na lista.' },
        texto: TEXTO('De 120 a 170 caracteres: a direção em palavras da escala, o motivo principal e, se a técnica disser, o tipo de instrumento.'),
      }) },
    }),
    riscos: ITEM({
      titulo: TEXTO('Até 60 caracteres, com um trecho em itálico e ponto final.'),
      intro: TEXTO('De 70 a 90 caracteres.'),
      itens: { type: 'array', description: 'Cinco riscos (de 3 a 6), os que a técnica aponta.', items: ITEM({
        titulo: TEXTO('De 15 a 30 caracteres, sem ponto final.'),
        texto: TEXTO('De 110 a 190 caracteres: o risco e o que ele mudaria.'),
      }) },
    }),
    praticas: ITEM({
      titulo: TEXTO('Até 30 caracteres, sem ponto final e sem itálico.'),
      itens: { type: 'array', description: 'De 4 a 6 boas práticas para o momento, sem a de falar com o consultor (o sistema acrescenta).', items: TEXTO('De 60 a 120 caracteres, com ponto final.') },
    }),
    fechamento: ITEM({
      frase: TEXTO('A postura do mês numa frase, de 60 a 80 caracteres, com um trecho em itálico e ponto final.'),
      calendario: { type: 'array', description: 'De 2 a 4 eventos da próxima janela com data na técnica.', items: ITEM({
        quando: TEXTO('A data no formato dd/mm, como a técnica a diz.'),
        o: TEXTO('O evento, de 20 a 60 caracteres, com maiúscula no começo e sem ponto final.'),
      }) },
    }),
  });
}

export const ESQUEMA_RESUMIDA_CORRECAO = ITEM({
  trocas: { type: 'array', description: 'Um item por campo reescrito.', items: ITEM({
    caminho: TEXTO('O caminho do campo, exatamente como na lista de problemas (ex.: resumo.destaques[1].texto).'),
    texto: TEXTO('O campo inteiro, reescrito.'),
  }) },
});

// ------------------------------------------------------------------ insumos e tarefa

const COMPARACAO = {
  sobe: 'preferência maior que na carta anterior',
  desce: 'preferência menor que na carta anterior',
  igual: 'mesma preferência da carta anterior',
  nova: 'entrou na carta neste mês',
};

/** As palavras da grade (nunca o score), na ordem da tabela do documento. */
export function gradeEmPalavras(grade) {
  const linhas = [];
  for (const g of linhasDaGrade(grade)) {
    linhas.push(`${g.nome}:`);
    for (const l of g.linhas) linhas.push(`- ${l.classe} (para o cliente: "${l.nome}"): ${l.leitura?.nome || 'sem leitura'}; ${COMPARACAO[l.mudanca?.tipo] || 'sem comparação'}.`);
  }
  return linhas.join('\n');
}

/**
 * O bloco que vai com cache, igual na redação e na correção: a técnica (sem a alocação por perfil), a grade em
 * palavras, as datas e, se houver, a carta dos clientes do mês anterior como modelo de tom.
 */
export function insumosResumida({ carta, grupos, ordem, anterior = null }) {
  const L = [];
  L.push(`═══════════ CARTA TÉCNICA DO COMITÊ · ${cap(mesDeAno(carta.mes))} ═══════════`);
  L.push('A única fonte da carta dos clientes. Confidencial: score, peso, nomes e bastidores ficam aqui.');
  L.push(`Reunião do Comitê: ${dataBr(carta.comite) || 'sem data'}. Dados até: ${dataBr(carta.painel?.referencia) || 'sem data'}. Próxima edição: ${cap(mesDeAno(mesSeguinte(carta.mes)))}.`);
  if (carta.tese) L.push('', 'TESE DO MÊS', String(carta.tese));
  for (const g of ordem || Object.keys(grupos || {})) {
    for (const s of grupos?.[g]?.secoes || []) {
      if (s.id === 'alocacao') continue;
      L.push('', `## ${s.titulo || s.id}`);
      if (s.manchete) L.push(String(s.manchete));
      for (const b of s.blocos || []) {
        if (b.titulo) L.push(`### ${b.titulo}`);
        if (b.texto) L.push(String(b.texto));
      }
    }
  }
  L.push('', '═══════════ DIREÇÃO DE CADA CLASSE, EM PALAVRAS ═══════════');
  L.push('O sistema desenha esta tabela no documento. No texto de cada classe, use estas palavras, nunca o score.');
  L.push(gradeEmPalavras(carta.grade));
  const m = resumoDasMudancas(carta.grade);
  const lista = (x) => (x.length ? x.join(', ') : 'nenhuma');
  L.push('', `O QUE MUDOU CONTRA A CARTA DE ${nomeDoMes(mesAnterior(carta.mes)).toUpperCase()} (o sistema desenha esta faixa)`);
  L.push(`Preferência maior: ${lista(m.sobe)}. Preferência menor: ${lista(m.desce)}. Entrou na carta: ${lista(m.nova)}. Sem mudança: ${lista(m.igual)}.`);
  const frases = anterior ? frasesDoTexto(anterior) : [];
  if (frases.length) {
    L.push('', `═══════════ CARTA DOS CLIENTES DE ${nomeDoMes(mesAnterior(carta.mes)).toUpperCase()} (SÓ MODELO DE TOM) ═══════════`);
    L.push('Modelo de tom, tamanho e estrutura. Os números e os fatos dela NÃO valem para este mês: não repita nenhum.');
    for (const f of frases) L.push(`${f.caminho}: ${f.texto}`);
  }
  return L.join('\n');
}

export function promptResumida({ carta }) {
  const classes = (carta?.grade?.classes || []).map((l) => l.classe);
  return `TAREFA: escrever a carta dos clientes de ${mesDeAno(carta.mes)} a partir da carta técnica dos insumos, campo a
campo, no esquema pedido.

- Capa: a manchete do mês, duas frases de abertura e exatamente 4 números do mês. Cada número da capa é um dado
  que a técnica traz escrito, com a mesma unidade (juro, inflação, câmbio, bolsa, o que o mês destacar).
- Em resumo: a ideia central, a tese em linguagem simples e exatamente 3 destaques, um por assunto.
- Cenário internacional: título, abertura e três blocos com o que a técnica diz do exterior e o que isso muda para
  quem investe no Brasil.
- Cenário Brasil: título, abertura e quatro blocos (juros e inflação, atividade, contas públicas, eleição ou o que a
  técnica destacar).
- Posicionamento: título, abertura que explica como ler a tabela e um texto para CADA uma destas ${classes.length}
  classes, nesta ordem: ${classes.join('; ')}. Cada texto diz a direção com as palavras da escala dos insumos, o
  motivo principal e, se a técnica disser, o tipo de instrumento.
- Riscos: título, abertura e cinco riscos que a técnica aponta, cada um com o que ele mudaria.
- Boas práticas: título e de 4 a 6 práticas para o momento. Não escreva a de falar com o consultor: o sistema
  acrescenta.
- Fechamento: a postura do mês numa frase e de 2 a 4 eventos da próxima janela, só com data que a técnica diz.

Antes de devolver, releia: todo número está escrito igual na técnica? Algum nome de pessoa, termo vetado, termo de
mesa, travessão ou primeira pessoa ficou no texto?`;
}

/** O que a conferência barrou, campo a campo, para o modelo reescrever só esses campos. */
export function promptCorrecaoResumida(problemas, campos) {
  return `TAREFA: a conferência automática barrou os trechos abaixo. Reescreva SÓ os campos listados, cada um inteiro,
mantendo a ideia e o tamanho, e devolva cada campo em "trocas" com o caminho exato.

Para cada problema:
- Número que não está na técnica, com outra unidade ou com o sinal trocado: escreva o número como a técnica o
  escreve ou tire o número e mantenha a ideia em palavras. Nunca troque o número por número por extenso.
- Peso do motor, score solto ou data que a técnica não diz: tire.
- Termo de mesa ou sigla: diga em palavras do cliente (tabela COMO DIZER).
- Termo vetado, travessão, antítese repetida ou parágrafo longo: reescreva na voz das regras.
- Nome de pessoa ou assunto interno: tire.
- Campo ou item que falta: escreva o campo com esse caminho (um item novo de lista entra no índice seguinte ao
  último).
Não crie número novo. Não mexa em campo fora da lista.

PROBLEMAS:
${problemas.map((p, i) => `${i + 1}. [${p.caminho}]${p.trecho ? ` "${p.trecho}"` : ''}: ${p.motivo}${p.contexto ? `\n   contexto: ${p.contexto}` : ''}`).join('\n')}

CAMPOS COMO ESTÃO HOJE:
${campos.map((c) => `[${c.caminho}] ${c.texto}`).join('\n')}`;
}

// ------------------------------------------------------------------ o que o código faz com a resposta

const PROIBIDOS = new Set(['__proto__', 'prototype', 'constructor']);

/** "resumo.destaques[1].texto" vira ['resumo', 'destaques', 1, 'texto']. Caminho fora da carta devolve null. */
export function partesDoCaminho(caminho) {
  const partes = [];
  for (const seg of String(caminho || '').split('.')) {
    const m = seg.match(/^([^[\]]+)((?:\[\d+\])*)$/);
    if (!m || PROIBIDOS.has(m[1].trim())) return null;
    partes.push(m[1].trim());
    for (const i of m[2].matchAll(/\[(\d+)\]/g)) partes.push(Number(i[1]));
  }
  return partes.length >= 2 && Object.hasOwn(ESTRUTURA, partes[0]) ? partes : null;
}

/** O texto de um campo, ou undefined. */
export function lerCampo(texto, caminho) {
  const partes = partesDoCaminho(caminho);
  if (!partes) return undefined;
  let v = texto;
  for (const p of partes) { if (v == null || typeof v !== 'object' || !Object.hasOwn(v, p)) return undefined; v = v[p]; }
  return v;
}

/**
 * Grava um campo de texto num caminho da carta, criando o item de lista que falta (só o seguinte ao último: nunca
 * abre buraco). Devolve a carta nova, ou null se o caminho não serve. Não mexe na original.
 */
export function definirCampo(texto, caminho, valor) {
  const partes = partesDoCaminho(caminho);
  if (!partes || typeof valor !== 'string') return null;
  const novo = structuredClone(texto || {});
  let v = novo;
  for (let i = 0; i < partes.length - 1; i++) {
    const p = partes[i];
    const prox = partes[i + 1];
    if (Array.isArray(v) && (typeof p !== 'number' || p > v.length)) return null;
    if (!Array.isArray(v) && typeof p === 'number') return null;
    if (v[p] == null) v[p] = typeof prox === 'number' ? [] : {};
    if (typeof v[p] !== 'object') return null;
    v = v[p];
  }
  const ult = partes[partes.length - 1];
  if (Array.isArray(v) ? typeof ult !== 'number' || ult > v.length : typeof ult === 'number') return null;
  if (v[ult] != null && typeof v[ult] !== 'string') return null;
  v[ult] = valor;
  return novo;
}

const DIA_MES = new RegExp(`^(\\d{1,2})\\s+de\\s+(${MESES_SEM_ACENTO.join('|')})$`);
/** "5/12" e "5 de dezembro" viram "05/12": o calendário do documento é sempre dd/mm. */
export function dataDoCalendario(q) {
  const t = String(q || '').trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (m) return `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}`;
  m = semAcento(t).match(DIA_MES);
  if (m) return `${m[1].padStart(2, '0')}/${String(MESES_SEM_ACENTO.indexOf(m[2]) + 1).padStart(2, '0')}`;
  return t;
}

/** Tira espaço sobrando e linha em branco repetida; fora dos campos de itálico, tira o asterisco. */
function limpar(valor, italico) {
  let t = String(valor ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // Itálico só em par: asterisco sem par vira texto com asterisco solto no PDF.
  if (!italico || (t.match(/\*/g) || []).length % 2) t = t.replace(/\*/g, '');
  return t;
}

const mesmaPratica = (x) => { const s = semAcento(x); return s.includes('consultor') && s.includes('perfil'); };

/**
 * Do JSON do modelo para o texto do documento: classes em objeto (só as da grade, na ordem dela), listas no tamanho
 * do documento, asterisco só onde há itálico, data do calendário em dd/mm e a boa prática final do sistema.
 */
export function normalizarResumida(j, carta) {
  const caminhosComItalico = new Set(CAMPOS_COM_ITALICO);
  const txt = (parte, campo) => limpar(j?.[parte]?.[campo], caminhosComItalico.has(`${parte}.${campo}`));
  const lista = (v, max, fn) => (Array.isArray(v) ? v : []).map(fn).filter((x) => x != null).slice(0, max);
  const par = (x, campos) => {
    if (!x || typeof x !== 'object') return null;
    const o = Object.fromEntries(campos.map((c) => [c, limpar(x[c], false)]));
    return Object.values(o).some(Boolean) ? o : null;
  };
  const grade = (carta?.grade?.classes || []).map((l) => l.classe);
  const classes = {};
  const vindas = Array.isArray(j?.posicionamento?.classes) ? j.posicionamento.classes
    : Object.entries(j?.posicionamento?.classes || {}).map(([classe, texto]) => ({ classe, texto }));
  for (const c of grade) {
    const achada = vindas.find((x) => x?.classe === c && String(x.texto || '').trim());
    if (achada) classes[c] = limpar(achada.texto, false);
  }
  const praticas = lista(j?.praticas?.itens, 6, (x) => { const t = limpar(x, false); return t && !mesmaPratica(t) ? t : null; });
  return {
    capa: { titulo: txt('capa', 'titulo'), subtitulo: txt('capa', 'subtitulo'), kpis: lista(j?.capa?.kpis, 4, (x) => par(x, ['rotulo', 'valor', 'nota'])) },
    resumo: { titulo: txt('resumo', 'titulo'), tese: txt('resumo', 'tese'), destaques: lista(j?.resumo?.destaques, 3, (x) => par(x, ['titulo', 'texto'])) },
    exterior: { titulo: txt('exterior', 'titulo'), intro: txt('exterior', 'intro'), blocos: lista(j?.exterior?.blocos, 5, (x) => par(x, ['titulo', 'texto'])) },
    brasil: { titulo: txt('brasil', 'titulo'), intro: txt('brasil', 'intro'), blocos: lista(j?.brasil?.blocos, 5, (x) => par(x, ['titulo', 'texto'])) },
    posicionamento: { titulo: txt('posicionamento', 'titulo'), intro: txt('posicionamento', 'intro'), classes },
    riscos: { titulo: txt('riscos', 'titulo'), intro: txt('riscos', 'intro'), itens: lista(j?.riscos?.itens, 6, (x) => par(x, ['titulo', 'texto'])) },
    praticas: { titulo: txt('praticas', 'titulo') || 'Boas práticas', itens: [...praticas, PRATICA_FINAL] },
    fechamento: {
      frase: txt('fechamento', 'frase'),
      calendario: lista(j?.fechamento?.calendario, 6, (x) => { const o = par(x, ['quando', 'o']); return o ? { ...o, quando: dataDoCalendario(o.quando) } : null; }),
    },
  };
}
