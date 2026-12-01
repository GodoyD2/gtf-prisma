// Carta Macro dos clientes: regras puras, lidas pela tela, pelo servidor e pelos testes.
//
// A carta técnica é do Comitê (confidencial, com scores e pesos por perfil). A dos clientes diz a direção de cada
// classe em palavras, sem peso e sem score, e todo número dela tem de existir na técnica: a conferência mora em
// api/_bw-resumida.js, o desenho em app/js/bw-resumida-doc.js.

/** Nome de cada classe para o cliente e o que ela é, numa linha. A chave é o nome da classe na técnica. */
export const CLASSES_CLIENTE = {
  'RF Pós-fixada': { nome: 'Renda fixa pós-fixada', oque: 'Acompanha o CDI: Tesouro Selic, CDBs, LCIs, LCAs e fundos DI.' },
  'RF Inflação': { nome: 'Renda fixa atrelada à inflação', oque: 'Inflação mais uma taxa: Tesouro IPCA+ e títulos atrelados ao IPCA.' },
  'RF Pré': { nome: 'Renda fixa prefixada', oque: 'Taxa travada na compra: Tesouro Prefixado e CDBs prefixados.' },
  'RF Exterior': { nome: 'Renda fixa no exterior', oque: 'Títulos em dólar, como os do Tesouro americano.' },
  Multimercados: { nome: 'Fundos multimercado', oque: 'Combinam juros, câmbio, bolsa e outros mercados.' },
  'RV Conservadora': { nome: 'Ações de grandes empresas', oque: 'Empresas grandes e defensivas e fundos de dividendos.' },
  'RV Agressiva': { nome: 'Ações de empresas menores', oque: 'Empresas médias e pequenas, mais sensíveis ao ciclo da economia.' },
  'Fundos Imobiliários': { nome: 'Fundos imobiliários', oque: 'Imóveis e crédito imobiliário, com renda mensal.' },
  'RV Exterior': { nome: 'Ações no exterior', oque: 'Ações e fundos imobiliários de outros países, via ETFs e BDRs.' },
  Alternativos: { nome: 'Alternativos', oque: 'Ouro, criptoativos, COE, câmbio e empresas de capital fechado.' },
  Previdência: { nome: 'Previdência privada', oque: 'PGBL e VGBL, com função de planejamento sucessório.' },
};

/** Ordem e grupos da tabela de posicionamento (a ordem canônica das classes, em três blocos). */
export const GRUPOS_CLIENTE = [
  { nome: 'Renda fixa', classes: ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior'] },
  { nome: 'Renda variável', classes: ['RV Conservadora', 'RV Agressiva', 'Fundos Imobiliários', 'RV Exterior'] },
  { nome: 'Outros', classes: ['Multimercados', 'Alternativos', 'Previdência'] },
];

/**
 * A escala da técnica (Strong UW a Strong OW, os mesmos cortes) em palavras. `passo` vai de 1 (evitar) a 5 (forte
 * preferência) e é o que o trilho de cinco segmentos desenha. O score nunca sai no documento.
 */
export const ESCALA = [
  { passo: 1, de: 0, ate: 10, nome: 'Evitar', cor: '#7a1f1f' },
  { passo: 2, de: 11, ate: 39, nome: 'Cautela', cor: '#b5413f' },
  { passo: 3, de: 40, ate: 59, nome: 'Neutro', cor: '#6b6b6b' },
  { passo: 4, de: 60, ate: 89, nome: 'Preferência', cor: '#3f8f5a' },
  { passo: 5, de: 90, ate: 100, nome: 'Forte preferência', cor: '#2d6a42' },
];

/** Multimercados e Previdência têm banda de 0 a 10%: zero é "sem alocação", não "evitar". */
export const ASSIMETRICAS = ['Multimercados', 'Previdência'];

export function leituraDoScore(score, classe) {
  if (!Number.isFinite(score)) return null;
  if (ASSIMETRICAS.includes(classe)) return { passo: 0, nome: score > 0 ? 'Alocação seletiva' : 'Sem alocação', cor: '#6b6b6b' };
  const s = Math.max(0, Math.min(100, Math.round(score)));
  return ESCALA.find((f) => s >= f.de && s <= f.ate);
}

/** Mudança de preferência contra a carta anterior. Classe sem score anterior é nova na carta. */
export function mudanca(anterior, score) {
  if (!Number.isFinite(score)) return null;
  if (!Number.isFinite(anterior)) return { tipo: 'nova', simbolo: '+', texto: 'Nova na carta' };
  if (score > anterior) return { tipo: 'sobe', simbolo: '↑', texto: 'Aumentou' };
  if (score < anterior) return { tipo: 'desce', simbolo: '↓', texto: 'Reduziu' };
  return { tipo: 'igual', simbolo: '=', texto: 'Mantida' };
}

/** Uma linha por classe da grade, na ordem dos grupos, com o nome do cliente, a leitura e a mudança. */
export function linhasDaGrade(grade) {
  const porClasse = new Map((grade?.classes || []).map((l) => [l.classe, l]));
  return GRUPOS_CLIENTE.map((g) => ({
    nome: g.nome,
    linhas: g.classes.filter((cl) => porClasse.has(cl)).map((cl) => {
      const l = porClasse.get(cl);
      return { classe: cl, ...CLASSES_CLIENTE[cl], leitura: leituraDoScore(l.score, cl), mudanca: mudanca(l.anterior, l.score) };
    }),
  })).filter((g) => g.linhas.length);
}

/** Classes da grade agrupadas pelo tipo de mudança, para a faixa "O que mudou" do resumo. */
export function resumoDasMudancas(grade) {
  const out = { sobe: [], desce: [], igual: [], nova: [] };
  for (const g of linhasDaGrade(grade)) for (const l of g.linhas) if (l.mudanca) out[l.mudanca.tipo].push(l.nome);
  return out;
}

/**
 * O texto que a carta dos clientes precisa ter. A tela e o script conferem a estrutura antes de desenhar: parte
 * faltando vira erro na conferência, nunca uma página em branco no PDF.
 */
export const ESTRUTURA = {
  capa: ['titulo', 'subtitulo', 'kpis'],
  resumo: ['titulo', 'tese', 'destaques'],
  exterior: ['titulo', 'blocos'],
  brasil: ['titulo', 'blocos'],
  posicionamento: ['titulo', 'intro', 'classes'],
  riscos: ['titulo', 'intro', 'itens'],
  praticas: ['titulo', 'itens'],
  fechamento: ['frase', 'calendario'],
};

/** Todas as frases do texto dos clientes, com o caminho de onde vieram (a conferência usa o caminho no relatório). */
export function frasesDoTexto(texto) {
  const out = [];
  const anda = (v, caminho) => {
    if (typeof v === 'string') { if (v.trim()) out.push({ caminho, texto: v }); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => anda(x, `${caminho}[${i}]`)); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) anda(x, caminho ? `${caminho}.${k}` : k);
  };
  anda(texto, '');
  return out;
}
