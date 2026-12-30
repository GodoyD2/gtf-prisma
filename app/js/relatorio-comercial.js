// Apresentação comercial da carteira, para quem ainda não é cliente.
//
// A narrativa é fixa e editorial (problema, solução, público, metodologia,
// risco, acompanhamento): mora aqui, versionada, porque muda quando a casa
// muda o discurso, não todo mês. Os números são vivos e vêm do MESMO objeto
// que alimenta o deck mensal e a nota: rentabilidade, composição e métricas
// nunca ficam desatualizados numa apresentação que vai para prospecção.
//
// Conteúdo herdado da apresentação que a casa já usava, com três ajustes:
// erros de digitação corrigidos, a frequência unificada em mensal (que é como
// a carteira opera de fato hoje, no fechamento do primeiro dia útil) e o texto
// de risco da Agressiva desamarrado do de Dividendos, de onde tinha sido
// copiado com "empresas pagadoras de dividendos" e tudo.

import * as fmt from './fmt.js';
import { retornoPorAtivo } from './engine.js';
import {
  linhaAcumulada, miniLinha, esc, sinal, rotuloBench, MOSTRA_YIELD, NOMES_LONGOS, capaDaCarteira, assinaturaDe, formatoTecnico,
  baseTecnica, notaDoIndice, CRITERIO_DE_RECOMENDACAO,
} from './relatorio.js';

const MARCA = '#202456';

/**
 * Setor de cada papel, escrito à mão.
 *
 * Não existe fonte automática confiável: a brapi não devolve setor no plano em
 * uso e a classificação da B3 é fina demais para uma rosca de apresentação
 * (28 subsetores viram confete). Papel novo sem setor cai em "Outros" e o
 * conferidor de números aponta, em vez de quebrar a página.
 */
const SETOR = {
  ITUB4: 'Financeiro', BBSE3: 'Financeiro', CXSE3: 'Financeiro', BPAC11: 'Financeiro',
  JPMC34: 'Financeiro', BOAC34: 'Financeiro',
  VALE3: 'Commodities', KLBN11: 'Commodities', UNIP6: 'Commodities', RIOT34: 'Commodities',
  PETR4: 'Energia', VBBR3: 'Energia', PRIO3: 'Energia', CHVX34: 'Energia',
  AXIA3: 'Utilities', CSMG3: 'Utilities', EQTL3: 'Utilities',
  SAUD3: 'Saúde', FLRY3: 'Saúde', UNHH34: 'Saúde', LILY34: 'Saúde',
  MBRF3: 'Consumo', PCAR3: 'Consumo', SMFT3: 'Consumo', COCA34: 'Consumo', AMZO34: 'Consumo',
  SEER3: 'Consumo',
  VIVT3: 'Telecom',
  JHSF3: 'Imobiliário', MDNE3: 'Imobiliário', CURY3: 'Imobiliário',
  ASML34: 'Tecnologia', A1MD34: 'Tecnologia', MUTC34: 'Tecnologia', C2RW34: 'Tecnologia',
  A1NE34: 'Tecnologia', ITLC34: 'Tecnologia', AAPL34: 'Tecnologia', TSMC34: 'Tecnologia',
  D1EL34: 'Tecnologia', MSFT34: 'Tecnologia', P2LT34: 'Tecnologia', P2AN34: 'Tecnologia',
  ROXO34: 'Financeiro', BERK34: 'Financeiro', VISA34: 'Financeiro',
  GGBR4: 'Commodities', SUZB3: 'Commodities',
  CMIG4: 'Utilities', CPLE3: 'Utilities', TAEE11: 'Utilities', SBSP3: 'Utilities',
  TIMS3: 'Telecom', DISB34: 'Comunicação', S1PO34: 'Comunicação',
  TSLA34: 'Consumo', WALM34: 'Consumo',
  EMBJ3: 'Indústria', IVVB11: 'Exterior (ETF)',
};

/*
 * Papéis que entraram na tabela no giro de 01/12/2026. Ficam à parte porque alguns já tinham passado
 * pelas carteiras sem setor: os fechamentos anteriores, redesenhados pela tela, continuam saindo como saíram.
 */
const SETOR_DESDE_DEZ_2026 = {
  M1TA34: 'Comunicação', MRVE3: 'Imobiliário', CPFE3: 'Utilities',
  ABCB4: 'Financeiro', PYPL34: 'Financeiro', GOAU4: 'Commodities', EXXO34: 'Energia',
  ALOS3: 'Imobiliário', LEVE3: 'Consumo', MCDC34: 'Consumo', AIRB34: 'Consumo',
  NVDC34: 'Tecnologia', N1VO34: 'Saúde', NASD11: 'Exterior (ETF)',
};

const PALETA_SETOR = ['#202456', '#4450bd', '#5c6bf5', '#4ea8f5', '#35d6a4', '#e3b341', '#c8385a', '#8b93ab'];

/** Rosca de alocação setorial, plana. A de pizza 3D do deck antigo distorce
 *  a área das fatias, que é justamente o que o gráfico existe para mostrar. */
function roscaSetores(fatias, { tamanho = 360 } = {}) {
  const cx = tamanho / 2;
  const raio = tamanho / 2 - 6;
  const grosso = 64;
  const TAU = Math.PI * 2;
  let ang = -Math.PI / 2;
  const arcos = fatias.map((f, i) => {
    const varre = f.peso * TAU;
    const a0 = ang;
    const a1 = ang + varre;
    ang = a1;
    const rm = raio - grosso / 2;
    const x0 = cx + rm * Math.cos(a0); const y0 = cx + rm * Math.sin(a0);
    const x1 = cx + rm * Math.cos(a1); const y1 = cx + rm * Math.sin(a1);
    const grande = varre > Math.PI ? 1 : 0;
    const meio = (a0 + a1) / 2;
    const rot = f.peso >= 0.06
      ? `<text x="${(cx + (raio + 0) * Math.cos(meio) * 0.0 + rm * Math.cos(meio)).toFixed(1)}" y="${(cx + rm * Math.sin(meio) + 4).toFixed(1)}"
           text-anchor="middle" font-size="13" font-weight="700" fill="#fff" font-family="ui-monospace,monospace">${Math.round(f.peso * 100)}%</text>`
      : '';
    return `<path d="M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${rm} ${rm} 0 ${grande} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}"
      fill="none" stroke="${PALETA_SETOR[i % PALETA_SETOR.length]}" stroke-width="${grosso}"/>` + rot;
  }).join('');
  return `<svg viewBox="0 0 ${tamanho} ${tamanho}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    ${arcos}
    <text x="${cx}" y="${cx - 6}" text-anchor="middle" font-size="15" fill="#8b93ab">alocação</text>
    <text x="${cx}" y="${cx + 15}" text-anchor="middle" font-size="15" font-weight="600" fill="#0f1424">por setor</text>
  </svg>`;
}

/** Drawdown da carteira: a área entre o topo anterior e o preço, sempre <= 0. */
function graficoDrawdown(pontos, { largura = 1160, altura = 250 } = {}) {
  if (pontos.length < 3) return '';
  const dd = [];
  let pico = 1;
  for (const p of pontos) {
    pico = Math.max(pico, 1 + p.acumulado);
    dd.push((1 + p.acumulado) / pico - 1);
  }
  const min = Math.min(...dd, -0.02);
  const m = { topo: 14, dir: 20, base: 30, esq: 56 };
  const la = largura - m.esq - m.dir;
  const aa = altura - m.topo - m.base;
  const px = (i) => m.esq + (i / (dd.length - 1)) * la;
  const py = (v) => m.topo + (v / min) * aa;

  const grade = [0, min / 2, min].map((v) => `
    <line x1="${m.esq}" y1="${py(v).toFixed(1)}" x2="${m.esq + la}" y2="${py(v).toFixed(1)}" stroke="#e2e5f0" stroke-width="1"/>
    <text x="${m.esq - 9}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#8b93ab" font-family="ui-monospace,monospace">${fmt.pct(v, 0, false)}</text>`).join('');

  const linha = dd.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
  const area = `${linha} L${(m.esq + la).toFixed(1)} ${m.topo} L${m.esq} ${m.topo} Z`;

  const datas = pontos.map((p) => p.dt);
  const nRot = 6;
  const rotulos = Array.from({ length: nRot }, (_, k) => {
    const i = Math.round((k / (nRot - 1)) * (datas.length - 1));
    return `<text x="${px(i).toFixed(1)}" y="${altura - 8}" text-anchor="middle" font-size="10.5" fill="#8b93ab">${esc(fmt.mesAno(datas[i]))}</text>`;
  }).join('');

  const fundo = dd.indexOf(min);
  return `<svg viewBox="0 0 ${largura} ${altura}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    ${grade}
    <path d="${area}" fill="rgba(200,56,90,0.12)"/>
    <path d="${linha}" fill="none" stroke="#c8385a" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="${px(fundo).toFixed(1)}" cy="${py(min).toFixed(1)}" r="3.5" fill="#c8385a"/>
    <text x="${px(fundo).toFixed(1)}" y="${(py(min) + 18).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#c8385a" font-family="ui-monospace,monospace">${fmt.pct(min, 1)}</text>
    ${rotulos}
  </svg>`;
}

/** Narrativa por carteira. O texto é o produto: mexer aqui é decisão editorial. */
const NARRATIVA = {
  'gtf-dividendos': {
    tagline: 'Uma estratégia de investimentos focada em geração de renda passiva, com empresas sólidas.',
    perfil: 'Agressivo',
    problemaTitulo: 'O desafio de gerar <em>renda</em> de forma eficiente',
    problema: [
      'Juros e renda fixa não garantem renda real no longo prazo',
      'Juros dependem do cenário econômico e podem cair ao longo do tempo',
      'Dividendos permitem participar diretamente do lucro das empresas',
      'Escolher ações pagadoras por conta própria exige tempo, método e disciplina',
      'Falta de estratégia leva a renda instável e decisões emocionais',
    ],
    solucaoTitulo: 'A solução: uma estratégia <em>estruturada</em> de dividendos',
    solucao: [
      'Empresas sólidas e lucrativas',
      'Seleção baseada na capacidade recorrente de pagamento de dividendos',
      'Diversificação entre setores para reduzir risco e volatilidade',
      'Gestão ativa e rebalanceamento mensal',
      'Estratégia para o médio e o longo prazo',
    ],
    publico: [
      ['Renda passiva recorrente', 'Quer receber proventos com regularidade, sem abrir mão da valorização do patrimônio.'],
      ['Médio e longo prazo', 'Entende que dividendos compõem resultado com o tempo, não em semanas.'],
      ['Tolerância a oscilação', 'Aceita a variação de curto prazo do mercado de ações em troca do fluxo de renda.'],
      ['Método e disciplina', 'Prefere uma estratégia com critérios claros a palpites e movimentos por impulso.'],
    ],
    metodologia: [
      'Histórico consistente de pagamento de dividendos',
      'Presença no IDIV, o índice de dividendos da B3',
      'Empresas sólidas e lucrativas',
      'Análise fundamentalista focada em geração de caixa',
    ],
    risco: [
      ['Critérios de seleção rigorosos', 'A análise fundamentalista é a principal ferramenta para escolher ativos que ofereçam dividendos consistentes e proteção patrimonial.'],
      ['Controle de concentração', 'Limite de 20% por ativo e de 40% por setor protege a carteira de concentrações excessivas.'],
      ['Acompanhamento macroeconômico', 'Taxa de juros, inflação e contexto regulatório têm peso relevante na análise, dada a relação direta desses fatores com empresas pagadoras de dividendos.'],
    ],
  },
  'gtf-bdrs': {
    tagline: 'Uma estratégia de investimentos focada em diversificação internacional, com acesso ao desempenho de empresas líderes globais.',
    perfil: 'Moderado/Agressivo',
    problemaTitulo: 'A dificuldade de buscar <em>retornos globais</em>',
    problema: [
      'Acesso direto a mercados internacionais nem sempre é simples para o investidor local',
      'Exposição concentrada em um único país aumenta riscos geográficos e setoriais',
      'Falta de método dificulta a seleção de empresas globais de qualidade',
      'Oscilações cambiais impactam o retorno quando não são bem gerenciadas',
      'Ausência de estratégia reduz o potencial de valorização no longo prazo',
    ],
    solucaoTitulo: 'A solução: uma estratégia estruturada em <em>BDRs</em>',
    solucao: [
      'BDRs de empresas líderes globais, ampliando o universo de oportunidades',
      'Diversificação internacional, reduzindo concentração geográfica e setorial',
      'Seleção baseada em análise fundamentalista e assimetria de preço',
      'Atuação ativa e disciplinada, com critérios claros',
      'Foco na maturação das teses ao longo do tempo',
    ],
    publico: [
      ['Diversificação internacional', 'Quer exposição em dólar e a empresas líderes globais sem sair da B3.'],
      ['Médio e longo prazo', 'Entende que teses globais maturam ao longo de trimestres, não de pregões.'],
      ['Tolerância a oscilação global', 'Aceita a variação dos mercados internacionais e do câmbio no curto prazo.'],
      ['Método e disciplina', 'Prefere uma estratégia com critérios claros a perseguir a manchete do dia.'],
    ],
    metodologia: [
      'Teses com assimetria clara de retorno',
      'Identificação de catalisadores relevantes',
      'Análise fundamentalista aliada ao cenário macroeconômico',
      'Empresas líderes nos seus setores, com vantagem competitiva durável',
    ],
    risco: [
      ['Critérios de seleção rigorosos', 'A análise fundamentalista é a principal ferramenta para selecionar BDRs de empresas globais com potencial de valorização, a partir de teses consistentes e assimetrias de preço.'],
      ['Controle de concentração', 'Limite de 15% por ativo reduz riscos excessivos e evita concentração indesejada em uma única empresa.'],
      ['Acompanhamento macroeconômico', 'Juros, inflação, câmbio e política monetária internacional têm peso relevante na análise, com influência direta sobre o desempenho dos BDRs.'],
    ],
  },
  'gtf-agressiva': {
    tagline: 'Uma estratégia de investimentos focada em maximizar a valorização de capital, com gestão ativa e disciplinada.',
    perfil: 'Agressivo',
    problemaTitulo: 'A dificuldade de buscar rendimentos <em>acima da média</em>',
    problema: [
      'Retornos médios de mercado nem sempre atendem objetivos mais ambiciosos',
      'Índices amplos diluem oportunidades de alta convicção',
      'Falta de método aumenta o risco emocional e as decisões precipitadas',
      'Timing e seleção inadequados reduzem o potencial de retorno',
      'Falta de estratégia leva a retorno instável e decisões emocionais',
    ],
    solucaoTitulo: 'A solução: uma estratégia <em>agressiva</em> e estruturada',
    solucao: [
      'Gerar alfa consistente ao longo do ciclo de mercado',
      'Explorar oportunidades em small caps, crescimento, valor, reestruturação e dividendos',
      'Atuação ativa e disciplinada, sem vieses fixos',
      'Convicção combinada com controle de risco',
      'Estratégia para o médio e o longo prazo',
    ],
    publico: [
      ['Valorização expressiva', 'Busca crescimento de capital acima dos índices amplos, e aceita o risco disso.'],
      ['Médio e longo prazo', 'Entende que teses de alta convicção precisam de tempo para maturar.'],
      ['Tolerância a oscilação relevante', 'Convive com quedas maiores no caminho em troca do potencial de retorno.'],
      ['Método e convicção', 'Prefere posições concentradas com critério a diversificação sem tese.'],
    ],
    metodologia: [
      'Teses com assimetria clara de retorno',
      'Identificação de catalisadores relevantes',
      'Análise fundamentalista aliada ao cenário macroeconômico',
      'Universo amplo: small caps, crescimento, valor e reestruturação',
    ],
    risco: [
      ['Critérios de seleção rigorosos', 'A análise fundamentalista é a principal ferramenta para escolher ativos com elevado potencial de valorização, a partir de teses consistentes e assimetrias de preço.'],
      ['Controle de concentração', 'Limite de 15% por ativo e de 30% por setor protege a carteira de concentrações excessivas.'],
      ['Acompanhamento macroeconômico', 'Taxa de juros, inflação e contexto regulatório têm peso relevante na análise, pelo efeito direto que exercem sobre o apetite a risco do mercado.'],
    ],
  },
};

/*
 * A partir do fechamento de 01/12/2026 quem assina é CNPI-T (análise técnica), e o material
 * troca as frases que davam a análise fundamentalista como ferramenta principal. Até o de
 * novembro o texto é o de cima, como saiu: o formato é escolhido pela data do fechamento.
 */
const NARRATIVA_TECNICA = {
  'gtf-dividendos': {
    metodologia: [
      'Histórico consistente de pagamento de dividendos',
      'Presença no IDIV, o índice de dividendos da B3',
      'Empresas sólidas e lucrativas',
      'Acompanhamento técnico: tendência, momento e suporte e resistência',
    ],
    risco: [
      ['Critérios de seleção rigorosos', 'Histórico de dividendos e presença no IDIV definem o universo, e uma regra técnica fixa (médias móveis de 50 e 200 pregões, IFR e suporte e resistência) acompanha cada posição.'],
      ['Controle de concentração', 'Limite de 20% por ativo e de 40% por setor protege a carteira de concentrações excessivas.'],
      ['Acompanhamento macroeconômico', 'Taxa de juros, inflação e contexto regulatório têm peso relevante na análise, dada a relação direta desses fatores com empresas pagadoras de dividendos.'],
    ],
  },
  'gtf-bdrs': {
    solucao: [
      'BDRs de empresas líderes globais, ampliando o universo de oportunidades',
      'Diversificação internacional, reduzindo concentração geográfica e setorial',
      'Seleção com critério técnico e assimetria de preço',
      'Atuação ativa e disciplinada, com critérios claros',
      'Foco na maturação das teses ao longo do tempo',
    ],
    metodologia: [
      'Teses com assimetria clara de retorno',
      'Identificação de catalisadores relevantes',
      'Critério técnico de tendência e momento, aliado ao cenário macroeconômico',
      'Empresas líderes nos seus setores, com vantagem competitiva durável',
    ],
    risco: [
      ['Critérios de seleção rigorosos', 'BDRs de empresas líderes globais, acompanhados por regra técnica fixa (médias móveis de 50 e 200 pregões, IFR e suporte e resistência) e por teses com assimetria de preço.'],
      ['Controle de concentração', 'Limite de 15% por ativo reduz riscos excessivos e evita concentração indesejada em uma única empresa.'],
      ['Acompanhamento macroeconômico', 'Juros, inflação, câmbio e política monetária internacional têm peso relevante na análise, com influência direta sobre o desempenho dos BDRs.'],
    ],
  },
  'gtf-agressiva': {
    metodologia: [
      'Teses com assimetria clara de retorno',
      'Identificação de catalisadores relevantes',
      'Critério técnico de tendência e momento, aliado ao cenário macroeconômico',
      'Universo amplo: small caps, crescimento, valor e reestruturação',
    ],
    risco: [
      ['Critérios de seleção rigorosos', 'Ativos com potencial de valorização, acompanhados por regra técnica fixa (médias móveis de 50 e 200 pregões, IFR e suporte e resistência) e por teses com assimetria de preço.'],
      ['Controle de concentração', 'Limite de 15% por ativo e de 30% por setor protege a carteira de concentrações excessivas.'],
      ['Acompanhamento macroeconômico', 'Taxa de juros, inflação e contexto regulatório têm peso relevante na análise, pelo efeito direto que exercem sobre o apetite a risco do mercado.'],
    ],
  },
};

/*
 * Do giro de janeiro de 2027 em diante a base da recomendação é técnica, e o material de venda deixa de apoiar a
 * escolha em lucro, tese, assimetria ou catalisador. O que não aparece aqui vem dos blocos de cima.
 */
const REGRA_TECNICA = 'médias móveis de 50 e 200 pregões, IFR de 14 e suporte e resistência de 3 meses';
const MACRO_TECNICO = ['Regra escrita e repetida', 'O critério é o mesmo em todos os papéis e em todos os meses, e a leitura de cada um está no relatório mensal.'];
const NARRATIVA_BASE_TECNICA = {
  'gtf-dividendos': {
    tagline: 'Uma estratégia de investimentos focada em geração de renda passiva, com empresas pagadoras de dividendos.',
    problema: [
      'Juros e renda fixa não garantem renda real no longo prazo',
      'Juros dependem do cenário econômico e podem cair ao longo do tempo',
      'Dividendos permitem participar diretamente do resultado das empresas',
      'Escolher ações pagadoras por conta própria exige tempo, método e disciplina',
      'Falta de estratégia leva a renda instável e decisões emocionais',
    ],
    solucao: [
      'Universo de empresas com histórico de pagamento de dividendos',
      'Recomendação apoiada em análise técnica, com regra fixa',
      'Diversificação entre setores para reduzir risco e volatilidade',
      'Gestão ativa e rebalanceamento mensal',
      'Estratégia para o médio e o longo prazo',
    ],
    metodologia: [
      'Universo: ações com histórico de pagamento de dividendos',
      'Tendência pelas médias móveis de 50 e 200 pregões',
      'Momento pelo IFR de 14 pregões',
      'Suporte e resistência de 3 meses como níveis de referência',
    ],
    risco: [
      ['Critério técnico', `O histórico de dividendos define o universo, e a recomendação de cada papel se apoia numa regra técnica fixa: ${REGRA_TECNICA}.`],
      ['Controle de concentração', 'Limite de 20% por ativo e de 40% por setor protege a carteira de concentrações excessivas.'],
      MACRO_TECNICO,
    ],
  },
  'gtf-bdrs': {
    solucao: [
      'BDRs de empresas globais, ampliando o universo de oportunidades',
      'Diversificação internacional, reduzindo concentração geográfica e setorial',
      'Recomendação apoiada em análise técnica, com regra fixa',
      'Atuação ativa e disciplinada, com critérios claros',
      'Rebalanceamento mensal, com a mesma disciplina',
    ],
    publico: [
      ['Diversificação internacional', 'Quer exposição em dólar e a empresas líderes globais sem sair da B3.'],
      ['Médio e longo prazo', 'Entende que a estratégia se mede ao longo de trimestres, não de pregões.'],
      ['Tolerância a oscilação global', 'Aceita a variação dos mercados internacionais e do câmbio no curto prazo.'],
      ['Método e disciplina', 'Prefere uma estratégia com critérios claros a perseguir a manchete do dia.'],
    ],
    metodologia: [
      'Universo: BDRs de empresas globais negociados na B3',
      'Tendência pelas médias móveis de 50 e 200 pregões',
      'Momento pelo IFR de 14 pregões',
      'Suporte e resistência de 3 meses como níveis de referência',
    ],
    risco: [
      ['Critério técnico', `A recomendação de cada BDR se apoia numa regra técnica fixa: ${REGRA_TECNICA}. O preço em reais já traz a variação do câmbio.`],
      ['Controle de concentração', 'Limite de 15% por ativo reduz riscos excessivos e evita concentração indesejada em uma única empresa.'],
      MACRO_TECNICO,
    ],
  },
  'gtf-agressiva': {
    solucao: [
      'Busca de retorno acima do índice ao longo do ciclo de mercado',
      'Universo amplo, de small caps a grandes empresas e índices globais',
      'Recomendação apoiada em análise técnica, com regra fixa',
      'Atuação ativa e disciplinada, com controle de risco',
      'Estratégia para o médio e o longo prazo',
    ],
    publico: [
      ['Valorização expressiva', 'Busca crescimento de capital acima dos índices amplos, e aceita o risco disso.'],
      ['Médio e longo prazo', 'Entende que a estratégia precisa de tempo, e não de um único mês, para ser avaliada.'],
      ['Tolerância a oscilação relevante', 'Convive com quedas maiores no caminho em troca do potencial de retorno.'],
      ['Método e disciplina', 'Prefere posições concentradas com critério a diversificação sem regra.'],
    ],
    metodologia: [
      'Universo amplo: ações, BDRs e ETFs negociados na B3',
      'Tendência pelas médias móveis de 50 e 200 pregões',
      'Momento pelo IFR de 14 pregões',
      'Suporte e resistência de 3 meses como níveis de referência',
    ],
    risco: [
      ['Critério técnico', `A recomendação de cada papel se apoia numa regra técnica fixa: ${REGRA_TECNICA}.`],
      ['Controle de concentração', 'Limite de 15% por ativo e de 30% por setor protege a carteira de concentrações excessivas.'],
      MACRO_TECNICO,
    ],
  },
};

function narrativaDe(id, corte) {
  const base = NARRATIVA[id];
  if (base && baseTecnica(corte)) return { ...base, ...NARRATIVA_BASE_TECNICA[id] };
  return base && formatoTecnico(corte) ? { ...base, ...NARRATIVA_TECNICA[id] } : base;
}

/** Moldura comercial: mesmo chassi do deck, rodapé sem prestação de contas. */
function pagina(d, { corpo, numero, total, titulo = '', sub = '' }) {
  const nome = NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '';
  return `<section class="rel-pagina com-pagina">
    ${titulo ? `<div class="rel-topo"><h2>${esc(titulo)}</h2>${sub ? `<div class="rel-sub">${esc(sub)}</div>` : ''}</div><div class="rel-regua"></div>` : ''}
    <div class="rel-corpo">${corpo}</div>
    <div class="rel-rodape">
      <span>CARTEIRA ${esc(nome.toUpperCase())}</span>
      <span class="rel-num">${numero}/${total}</span>
    </div>
  </section>`;
}

const listaNumerada = (itens) => `<ul class="com-lista">${itens.map((t, i) => `<li><span class="n">${String(i + 1).padStart(2, '0')}</span><span>${esc(t)}</span></li>`).join('')}</ul>`;

// -------------------------------------------------------------------- capa

function capa(d, n) {
  const nome = NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '';
  const { arte, classe } = capaDaCarteira(d);
  return `<section class="rel-pagina rel-capa${classe}">
    ${arte ? `<div class="rel-arte" style="background-image:url('${arte}')"></div>` : ''}
    <div class="rel-veu"></div>
    <div class="rel-capa-txt">
      <div class="rel-eyebrow">Carteira recomendada</div>
      <h1>${esc(nome)}</h1>
      <div class="rel-mes" style="max-width:34ch">${esc(n.tagline)}</div>
    </div>
    <div class="rel-ficha">
      <div>Perfil de risco: <b>${esc(n.perfil)}</b> &middot; Frequência de atualização: <b>mensal</b></div>
      <div>Analista: <b>${esc(assinaturaDe(d.corte))}</b></div>
      <div>Dados de desempenho com fechamento em <b>${esc(fmt.data(d.corte))}</b></div>
    </div>
  </section>`;
}

// -------------------------------------------------------------- resultados

function resultados(d, numero, total) {
  const datas = d.pontos.map((p) => p.dt);
  const series = [{ nome: 'Carteira', cor: MARCA, valores: d.pontos.map((p) => p.acumulado), grossa: true }];
  if (d.bench?.serie?.c?.length) {
    const base = d.bench.serie.c[0];
    const porData = new Map(d.bench.serie.d.map((dt, i) => [dt, d.bench.serie.c[i]]));
    let ultimo = base;
    series.push({
      nome: rotuloBench(d),
      cor: '#c8385a',
      valores: datas.map((dt) => { const v = porData.get(dt); if (Number.isFinite(v)) ultimo = v; return ultimo / base - 1; }),
    });
  }
  const mostraYield = MOSTRA_YIELD.has(d.carteira?.id);

  const frase = d.acumBench === null
    ? `Desde ${esc(fmt.data(d.pontos[0]?.dt))}, a carteira acumula <strong>${fmt.pct(d.acumulado, 2)}</strong>.`
    : d.spread >= 0
      ? `Desde ${esc(fmt.data(d.pontos[0]?.dt))}, a carteira acumula <strong>${fmt.pct(d.acumulado, 2)}</strong>, contra ${fmt.pct(d.acumBench, 2)} do ${esc(rotuloBench(d))} no mesmo período: <strong>${fmt.numero(d.spread * 100, 1)} pontos percentuais à frente</strong> do índice de referência.`
      : `Desde ${esc(fmt.data(d.pontos[0]?.dt))}, a carteira acumula <strong>${fmt.pct(d.acumulado, 2)}</strong>, contra ${fmt.pct(d.acumBench, 2)} do ${esc(rotuloBench(d))} no mesmo período.`;

  return pagina(d, {
    titulo: 'Resultados',
    sub: `fechamento de ${fmt.data(d.corte)}`,
    numero,
    total,
    corpo: `<div class="com-faixa-numeros" style="grid-template-columns:repeat(${mostraYield ? 4 : 3},1fr)">
      <div><div class="rot">Acumulado da carteira</div><div class="val ${sinal(d.acumulado)}">${fmt.pct(d.acumulado)}</div><div class="obs">desde ${esc(fmt.data(d.pontos[0]?.dt))}</div></div>
      <div><div class="rot">${esc(rotuloBench(d))} no período</div><div class="val ${d.acumBench === null ? '' : sinal(d.acumBench)}">${d.acumBench === null ? '–' : fmt.pct(d.acumBench)}</div><div class="obs">índice de referência</div></div>
      <div><div class="rot">Diferença</div><div class="val ${d.spread === null ? '' : sinal(d.spread)}">${d.spread === null ? '–' : `${fmt.numero(d.spread * 100, 1)}pp`}</div><div class="obs">carteira menos índice</div></div>
      ${mostraYield ? `<div><div class="rot">Dividend yield</div><div class="val">${fmt.pct(d.dy12m, 1, false)}</div><div class="obs">últimos 12 meses</div></div>` : ''}
    </div>
    <div class="rel-texto" style="font-size:14px"><p>${frase}</p></div>
    <div class="rel-bloco" style="flex:1 1 auto;min-height:0"><h3>Retorno acumulado, carteira contra índice</h3>
      <div class="rel-grafico" style="height:280px;overflow:hidden">${linhaAcumulada({ datas, series, largura: 1160, altura: 280 })}</div>
    </div>
    <div class="rel-nota">Retorno time-weighted sobre a série diária da carteira, com proventos reinvestidos. Preços da
    série histórica oficial da B3, ajustados por evento societário. ${notaDoIndice(d) ? `${esc(notaDoIndice(d))} ` : ''}Rentabilidade passada não representa garantia de
    resultado futuro.</div>`,
  });
}

// -------------------------------------------------------------- composição

function composicao(d, numero, total) {
  /*
   * Para quem não é cliente, a alocação é o produto: não se entrega.
   *
   * A página mostra só a diversificação setorial, calculada da carteira
   * vigente, e um único caso recente que deu certo. Peso por papel e a lista
   * de posições ficam no relatório mensal, que é material de assinante.
   */
  const porSetor = new Map();
  for (const p of d.composicao) {
    const setor = SETOR[p.ticker] || (formatoTecnico(d.corte) && SETOR_DESDE_DEZ_2026[p.ticker]) || 'Outros';
    porSetor.set(setor, (porSetor.get(setor) || 0) + p.peso);
  }
  const fatias = [...porSetor.entries()].map(([nome, peso]) => ({ nome, peso })).sort((a, b) => b.peso - a.peso);

  /*
   * O destaque é a POSIÇÃO ATUAL com o melhor retorno desde a própria entrada.
   *
   * Encadear passagens separadas pela carteira engana duas vezes: o PRIO3 da
   * Agressiva somava +24% de uma posição encerrada em abril com a reentrada do
   * dia do corte, e o gráfico "desde a entrada" nascia com um ponto só. A
   * história que se conta a um prospect é a da posição que está na carteira:
   * entrou em tal dia, rendeu tanto, com proventos. Uma passagem contínua.
   */
  const inicioDaPosse = (ticker) => {
    let qtd = 0;
    let inicio = null;
    for (const t of d.transacoes.filter((t) => t.ticker === ticker && t.dt <= d.corte)) {
      const antes = qtd;
      if (t.tipo === 'compra' || t.tipo === 'bonificacao') qtd += Number(t.qtd) || 0;
      else if (t.tipo === 'venda') qtd = Math.max(0, qtd - (Number(t.qtd) || 0));
      else if (t.tipo === 'desdobramento' || t.tipo === 'grupamento') qtd *= Number(t.fator) || 1;
      if (antes <= 1e-4 && qtd > 1e-4) inicio = t.dt;   // abriu (ou reabriu) posição
      if (qtd <= 1e-4) inicio = null;
    }
    return inicio;
  };

  let destaque = null;
  for (const p of d.composicao) {
    const desde = inicioDaPosse(p.ticker);
    if (!desde) continue;
    const [x] = retornoPorAtivo(d.transacoes, d.series, { de: desde, ate: d.corte })
      .filter((r) => r.ticker === p.ticker);
    if (!x || x.dias < 40) continue;    // posição recém-aberta ainda não é história
    if (destaque && x.retorno <= destaque.ret) continue;
    const s = d.ajustadas?.[p.ticker];
    if (!s?.d?.length) continue;
    const i0 = s.d.findIndex((dt) => dt >= desde);
    const i1 = s.d.findLastIndex((dt) => dt <= d.corte);
    if (i0 < 0 || i1 <= i0) continue;
    destaque = {
      ...p,
      ret: x.retorno,
      dias: x.dias,
      desde,
      valores: s.c.slice(i0, i1 + 1),
      datas: s.d.slice(i0, i1 + 1),
    };
  }

  return pagina(d, {
    titulo: 'Diversificação',
    sub: `alocação setorial em ${fmt.data(d.corte)}`,
    numero,
    total,
    corpo: `<div class="com-rosca" style="grid-template-columns:1.05fr 0.95fr">
      <div style="display:grid;grid-template-columns:330px 1fr;gap:34px;align-items:center">
        <div style="height:340px">${roscaSetores(fatias, { tamanho: 330 })}</div>
        <div class="com-legenda">${fatias.map((f, i) => `<div class="item">
          <span class="bola" style="background:${PALETA_SETOR[i % PALETA_SETOR.length]}"></span>
          <span>${esc(f.nome)}</span><span class="v">${fmt.pct(f.peso, 0, false)}</span>
        </div>`).join('')}</div>
      </div>
      ${destaque ? `<div class="com-destaque">
        <div class="rotulo-destaque">Posição em destaque</div>
        <div class="cabeca"><span class="tk">${esc(destaque.ticker)}</span><span class="nome">${esc(destaque.nome || '')}</span></div>
        <div class="ret ${sinal(destaque.ret)}">${fmt.pct(destaque.ret, 1)}</div>
        <div class="quando">desde a entrada na carteira, em ${esc(fmt.data(destaque.desde))} · ${destaque.dias} pregões</div>
        <div class="rel-grafico" style="height:170px;overflow:hidden;margin-top:14px">${miniLinha({ valores: destaque.valores, datas: destaque.datas, largura: 470, altura: 170 })}</div>
      </div>` : ''}
    </div>
    <div class="rel-nota">Distribuição setorial da carteira vigente; a composição completa, com pesos por ativo, é
    disponibilizada aos clientes no relatório mensal. A posição em destaque é um exemplo de resultado recente, não uma
    recomendação isolada: o retorno mostrado é o da posição vigente desde a data de entrada na carteira, com
    proventos, e a estratégia opera como conjunto, com posições encerradas a qualquer rebalanceamento.
    Preços ajustados por evento societário. Rentabilidade passada não representa garantia de resultado futuro.</div>`,
  });
}

// -------------------------------------------------------------------- risco

function risco(d, n, numero, total) {
  const p = d.painel || {};
  return pagina(d, {
    titulo: 'Política de risco',
    sub: 'como a carteira se protege',
    numero,
    total,
    corpo: `<div class="com-cartoes" style="grid-template-columns:repeat(3,1fr);flex:0 0 auto">
      ${n.risco.map(([t, x]) => `<div class="com-cartao"><h4>${esc(t)}</h4><p>${esc(x)}</p></div>`).join('')}
    </div>
    <div class="com-faixa-numeros" style="grid-template-columns:repeat(3,1fr)">
      <div><div class="rot">Volatilidade anualizada</div><div class="val">${Number.isFinite(p.volatilidade) ? fmt.pct(p.volatilidade, 1, false) : '–'}</div><div class="obs">oscilação da série diária</div></div>
      <div><div class="rot">Índice de Sharpe</div><div class="val">${Number.isFinite(p.sharpe) ? fmt.numero(p.sharpe) : '–'}</div><div class="obs">retorno acima do CDI por unidade de risco</div></div>
      <div><div class="rot">Queda máxima</div><div class="val">${Number.isFinite(d.quedaMaxima) ? fmt.pct(d.quedaMaxima, 1) : '–'}</div><div class="obs">pior caminho de topo a fundo</div></div>
    </div>
    <div class="rel-bloco" style="flex:1 1 auto;min-height:0"><h3>Drawdown: quanto a carteira já esteve abaixo do próprio topo</h3>
      <div class="rel-grafico" style="height:210px;overflow:hidden">${graficoDrawdown(d.pontos, { altura: 210 })}</div>
    </div>
    <div class="rel-nota">Série diária desde ${esc(fmt.data(d.pontos[0]?.dt))}, fechamento em ${esc(fmt.data(d.corte))}.
    O drawdown mostra a queda desde o topo anterior: é a referência prática de tolerância, não um limite de perda.
    Medidas de risco descrevem o passado.</div>`,
  });
}

// ------------------------------------------------------------ páginas fixas

function acompanhamento(d, numero, total) {
  return pagina(d, {
    titulo: 'Acompanhamento e gestão',
    numero,
    total,
    corpo: `<div class="com-duas" style="grid-template-columns:1fr 1fr;gap:40px">
      <div class="com-cartoes" style="grid-template-columns:1fr">
        <div class="com-cartao"><h4>Relatórios mensais</h4><p>Informe detalhado com a rentabilidade, ${baseTecnica(d.corte) ? `a leitura
        técnica` : `o histórico das
        teses`} e o desempenho de cada ativo, gerado a partir da mesma base que alimenta esta apresentação.</p></div>
        <div class="com-cartao"><h4>Calls mensais</h4><p>Reuniões dedicadas a esclarecer resultados, mudanças no
        portfólio e perspectivas para o mercado.</p></div>
        <div class="com-cartao"><h4>Transparência total</h4><p>Divulgação clara dos parâmetros de risco, da
        rentabilidade e ${baseTecnica(d.corte) ? 'do critério técnico de cada recomendação' : 'dos fundamentos de cada tese de investimento'}.</p></div>
      </div>
      <div style="align-self:center">
        <h3 class="com-manchete" style="font-size:30px">Comitê de investimentos</h3>
        <p class="com-apoio">O comitê de analistas chancela todas as decisões de inclusão e exclusão de ativos,
        assegurando coerência com os objetivos, os critérios e a estratégia estabelecida. Nenhuma posição entra na
        carteira por decisão isolada.</p>
      </div>
    </div>`,
  });
}

function comoInvestir(d, numero, total) {
  const nome = NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '';
  return pagina(d, {
    numero,
    total,
    corpo: `<div class="com-cta">
      <div>
        <h2 class="com-manchete">Venha investir na carteira <em>${esc(nome)}</em></h2>
        <p class="com-apoio" style="font-size:16px">Fale com o nosso time pelo QR code ao lado e receba a
        apresentação completa, o histórico dos relatórios mensais e os próximos passos para investir.</p>
        <p class="com-apoio">Aplicação mínima sugerida de R$ 25.000. O cliente pode encerrar as posições ou cancelar
        a contratação a qualquer momento.</p>
      </div>
      <div>
        <div class="qr"><img src="app/img/qr-contato.png" alt="QR code de contato"></div>
        <div class="qr-rotulo">Aponte a câmera para falar com o time</div>
      </div>
    </div>
    <div class="com-miudos">Material publicitário, elaborado pelo analista ${esc(assinaturaDe(d.corte))}, com
    dados de fechamento de ${esc(fmt.data(d.corte))}. Não constitui oferta de compra ou venda de valor mobiliário.
    Rentabilidade passada não representa garantia de rentabilidade futura. Investimentos em renda variável estão
    sujeitos a perdas. Antes de investir, avalie a adequação da estratégia ao seu perfil de risco.</div>`,
  });
}

/** As dez páginas da apresentação comercial. */
export function paginasComercial(d) {
  const n = narrativaDe(d.carteira?.id, d.corte);
  if (!n) return '<section class="rel-pagina"><div class="rel-corpo"><p class="rel-texto">Sem narrativa comercial cadastrada para esta carteira.</p></div></section>';

  const total = 9;
  let num = 0;
  return [
    capa(d, n),

    // O problema abre no escuro: é a página de tensão da conversa.
    `<section class="rel-pagina com-pagina com-escura">
      <div class="rel-corpo" style="padding-top:30px"><div class="com-duas">
        <div><h2 class="com-manchete">${n.problemaTitulo}</h2></div>
        ${listaNumerada(n.problema)}
      </div></div>
      <div class="rel-rodape"><span>CARTEIRA ${esc((NOMES_LONGOS[d.carteira?.id] || '').toUpperCase())}</span><span class="rel-num">${++num}/${total}</span></div>
    </section>`,

    // A solução volta para a luz, espelhada: lista à esquerda, manchete à direita.
    pagina(d, { numero: ++num, total, corpo: `<div class="com-duas" style="grid-template-columns:1.1fr 0.9fr">
      ${listaNumerada(n.solucao)}
      <div style="text-align:right"><h2 class="com-manchete">${n.solucaoTitulo}</h2>
        <p class="com-apoio" style="margin-left:auto">Uma carteira gerida com método, rebalanceada todo mês e
        acompanhada de perto por quem a recomenda.</p></div>
    </div>` }),

    resultados(d, ++num, total),

    pagina(d, { titulo: 'Para quem é a carteira?', numero: ++num, total, corpo: `<div class="com-duas" style="grid-template-columns:0.7fr 1.3fr">
      <div><h2 class="com-manchete" style="font-size:34px">Indicada para investidores que...</h2>
        <p class="com-apoio">Horizonte de investimento de médio e longo prazo.</p></div>
      <div class="com-cartoes">${n.publico.map(([t, x]) => `<div class="com-cartao"><h4>${esc(t)}</h4><p>${esc(x)}</p></div>`).join('')}</div>
    </div>` }),

    // Metodologia como processo: quatro etapas na horizontal.
    pagina(d, { titulo: 'Metodologia', sub: 'como a carteira é construída', numero: ++num, total, corpo: `
      <div class="com-etapas">${n.metodologia.map((t, i) => `<div class="com-etapa">
        <span class="n">${String(i + 1).padStart(2, '0')}</span><h4>${esc(t)}</h4>
      </div>`).join('')}</div>
      <div class="com-processo"><strong>O processo se repete todo mês.</strong> ${baseTecnica(d.corte) ? 'Na virada do mês, no fechamento' : 'No fechamento do primeiro dia útil'}, as
      posições vigentes são encerradas e a nova composição é montada ao preço de encerramento do pregão. São
      ${d.mensais.length} períodos seguidos com a mesma disciplina, e cada decisão passa pelo comitê de análise.${baseTecnica(d.corte) ? ` ${esc(CRITERIO_DE_RECOMENDACAO)}` : ''}</div>` }),

    composicao(d, ++num, total),
    risco(d, n, ++num, total),
    acompanhamento(d, ++num, total),

    // Fecha no escuro, espelhando a abertura.
    `<section class="rel-pagina com-pagina com-escura">
      <div class="rel-corpo"><div class="com-cta">
        <div>
          <h2 class="com-manchete">Venha investir na carteira <em>${esc(NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '')}</em></h2>
          <p class="com-apoio" style="font-size:16px">Fale com o nosso time pelo QR code ao lado e receba a
          apresentação completa, o histórico dos relatórios mensais e os próximos passos para investir.</p>
          <p class="com-apoio">Aplicação mínima sugerida de R$ 25.000. O cliente pode encerrar as posições ou
          cancelar a contratação a qualquer momento.</p>
        </div>
        <div>
          <div class="qr"><img src="app/img/qr-contato.png" alt="QR code de contato"></div>
          <div class="qr-rotulo">Aponte a câmera para falar com o time</div>
        </div>
      </div>
      <div class="com-miudos">Material publicitário, elaborado pelo analista ${esc(assinaturaDe(d.corte))}, com
      dados de fechamento de ${esc(fmt.data(d.corte))}. Não constitui oferta de compra ou venda de valor mobiliário.
      Rentabilidade passada não representa garantia de rentabilidade futura. Investimentos em renda variável estão
      sujeitos a perdas. Antes de investir, avalie a adequação da estratégia ao seu perfil de risco.</div></div>
      <div class="rel-rodape"><span>CARTEIRA ${esc((NOMES_LONGOS[d.carteira?.id] || '').toUpperCase())}</span><span class="rel-num">${++num}/${total}</span></div>
    </section>`,
  ].join('');
}
