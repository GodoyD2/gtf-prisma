// Leitura técnica de um papel, para a página de cada ativo do relatório das carteiras.
//
// Desde 27/11/2026 quem assina as carteiras automatizadas é credenciado CNPI-T (análise
// técnica), e o relatório passou a trazer, papel a papel, o critério técnico com que a
// posição é acompanhada: tendência pelas médias móveis simples de 50 e 200 pregões,
// momento pelo IFR de 14, e suporte e resistência pela mínima
// e pela máxima dos últimos 3 meses. A regra é fixa e escrita aqui, para o texto do
// relatório (`CRITERIO_TECNICO`) e a conta nunca divergirem.
//
// PURO: recebe os fechamentos ajustados até a data de corte (mais antigo primeiro).

export const PREGOES_3M = 63;
export const PREGOES_52S = 252;

export const CRITERIO_TECNICO = {
  tendencia: 'Tendência pelas médias móveis simples de 50 e 200 pregões: alta com o preço acima das duas e a de 50 acima da de 200; baixa com o preço abaixo das duas e a de 50 abaixo da de 200; nos outros casos, lateral.',
  momento: 'Momento pelo IFR de 14 pregões (média de Wilder), com 70 como sobrecompra e 30 como sobrevenda.',
  niveis: 'Suporte e resistência pela mínima e pela máxima de fechamento dos últimos 3 meses (63 pregões).',
  contexto: 'O comentário sobre a empresa é complementar e não altera a regra.',
  // Só na base técnica (giro de janeiro de 2027 em diante): os documentos anteriores não imprimem esta linha.
  regiao: 'Região de suporte ou de resistência quando o preço está a até 5% do nível.',
};

/** Distância até o nível, sobre o preço, para dizer que o papel está na região dele. */
export const REGIAO = 0.05;

export function mediaSimples(valores, n) {
  if (valores.length < n) return null;
  let s = 0;
  for (let i = valores.length - n; i < valores.length; i++) s += valores[i];
  return s / n;
}

/** Série da média móvel simples, alinhada aos valores (null até ter n pontos). */
export function serieMediaSimples(valores, n) {
  const out = new Array(valores.length).fill(null);
  let s = 0;
  for (let i = 0; i < valores.length; i++) {
    s += valores[i];
    if (i >= n) s -= valores[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

/** IFR de Wilder. Sem queda no período, 100; sem alta, 0. */
export function ifr(valores, n = 14) {
  if (valores.length < n + 1) return null;
  let ganho = 0;
  let perda = 0;
  for (let i = 1; i <= n; i++) {
    const d = valores[i] - valores[i - 1];
    if (d > 0) ganho += d; else perda -= d;
  }
  ganho /= n;
  perda /= n;
  for (let i = n + 1; i < valores.length; i++) {
    const d = valores[i] - valores[i - 1];
    ganho = (ganho * (n - 1) + Math.max(d, 0)) / n;
    perda = (perda * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (perda === 0) return ganho === 0 ? 50 : 100;
  return 100 - 100 / (1 + ganho / perda);
}

export function leituraTecnica(precos) {
  const v = (precos || []).filter(Number.isFinite);
  if (v.length < 2) return null;
  const preco = v[v.length - 1];
  const mm50 = mediaSimples(v, 50);
  const mm200 = mediaSimples(v, 200);

  let tendencia = null;
  if (mm50 !== null && mm200 !== null) {
    if (preco > mm50 && preco > mm200 && mm50 > mm200) tendencia = 'alta';
    else if (preco < mm50 && preco < mm200 && mm50 < mm200) tendencia = 'baixa';
    else tendencia = 'lateral';
  }

  const ifr14 = ifr(v, 14);
  let zonaIfr = null;
  if (ifr14 !== null) zonaIfr = ifr14 >= 70 ? 'sobrecompra' : ifr14 <= 30 ? 'sobrevenda' : 'neutro';

  const tres = v.slice(-(PREGOES_3M + 1));
  const retorno3m = v.length > PREGOES_3M ? preco / v[v.length - 1 - PREGOES_3M] - 1 : null;
  const ano = v.slice(-PREGOES_52S);
  const max52 = Math.max(...ano);

  return {
    preco,
    mm50,
    mm200,
    tendencia,
    ifr14,
    zonaIfr,
    retorno3m,
    suporte: Math.min(...tres),
    resistencia: Math.max(...tres),
    max52,
    min52: Math.min(...ano),
    daMaxima52: preco / max52 - 1,
  };
}

export const ROTULO_TENDENCIA = { alta: 'Alta', baixa: 'Baixa', lateral: 'Lateral' };

const reais = (v) => `R$ ${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;
const umaCasa = (v) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v);
const inteiro = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(v);

/**
 * O argumento técnico da posição, uma frase curta, pela mesma regra do `CRITERIO_TECNICO`.
 * Vai por padrão no fim do racional da tese de cada papel, sem ninguém escrever. Os valores das
 * médias já estão na faixa ao lado do gráfico, então a frase só diz a leitura. Em tendência de
 * baixa não inventa sinal de compra: aponta o suporte como o nível que a posição observa. Sem
 * série suficiente, devolve null e o racional sai como foi escrito.
 */
export function argumentoTecnico(tec) {
  if (!tec || !Number.isFinite(tec.preco)) return null;
  const { preco, mm50, mm200, tendencia, ifr14, zonaIfr, suporte } = tec;
  const partes = [];

  if (tendencia === 'alta') partes.push('tendência de alta, com o preço acima das médias de 50 e 200 pregões e a de 50 acima da de 200');
  else if (tendencia === 'lateral') {
    if (preco > mm200 && mm50 > mm200) partes.push('tendência de longo prazo de alta, com o preço e a média de 50 pregões acima da de 200');
    else if (preco > mm50 && preco > mm200) partes.push('preço acima das médias de 50 e 200 pregões, ainda sem a de 50 cruzar a de 200');
    else if (preco > mm200) partes.push('preço acima da média de 200 pregões');
    else if (preco > mm50) partes.push('preço de volta acima da média de 50 pregões');
    else partes.push('tendência lateral, com o preço abaixo das médias de 50 e 200 pregões');
  } else if (tendencia === 'baixa') partes.push('tendência ainda de baixa, com o preço abaixo das médias de 50 e 200 pregões');
  else if (Number.isFinite(mm50)) partes.push(`preço ${preco >= mm50 ? 'acima' : 'abaixo'} da média de 50 pregões, sem histórico para a de 200`);

  if (Number.isFinite(ifr14)) {
    const zona = zonaIfr === 'sobrevenda' ? 'em sobrevenda' : zonaIfr === 'sobrecompra' ? 'em sobrecompra, o que pede atenção à entrada' : 'fora das zonas extremas';
    partes.push(`IFR 14 em ${inteiro(ifr14)}, ${zona}`);
  }

  if (Number.isFinite(suporte)) {
    // Distância medida sobre o PREÇO, que é o que a frase diz. Sobre o suporte, o PCAR3 a 3,94 com
    // suporte em 2,03 saía "94% abaixo do preço" (o certo é 48%).
    const folga = 1 - suporte / preco;
    partes.push(`suporte de 3 meses em ${reais(suporte)}${folga > 0.005 ? `, ${inteiro(folga * 100)}% abaixo do preço,` : ''} como nível de referência da posição`);
  }

  if (!partes.length) return null;
  const frase = partes.join('; ');
  return `Argumento técnico: ${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`;
}

/**
 * O racional da recomendação em texto corrido (pedido do Arthur, 30/12/2026: "em texto mesmo, e não em tópicos", quase
 * todo técnico, "com um leve toque fundamentalista"). Sai da regra do `CRITERIO_TECNICO`, com os valores, e não inventa
 * sinal que a regra não deu: papel em baixa é dito assim, e só se fala em região a até 5% do nível. `contexto` é a frase
 * da empresa, cadastrada por papel (`toqueFundamentalista`), e fecha o texto. `n` é a ordem do papel na carteira e só
 * alterna a redação, para as páginas não repetirem a mesma frase. Devolve os parágrafos.
 */
export function racionalCorrido(tec, { ticker = 'O papel', contexto = '', n = 0 } = {}) {
  if (!tec || !Number.isFinite(tec.preco)) return [];
  const { preco, mm50, mm200, tendencia, ifr14, zonaIfr, suporte, resistencia } = tec;
  const vez = (lista, passo = 0) => lista[(n + passo) % lista.length];
  const P = reais(preco);
  const lado = (mm) => (preco >= mm ? 'acima' : 'abaixo');
  const primeiro = [];
  const segundo = [];

  if (tendencia) {
    const medias = lado(mm50) === lado(mm200)
      ? `${lado(mm50)} das médias móveis de 50 pregões (${reais(mm50)}) e de 200 (${reais(mm200)})`
      : `${lado(mm50)} da média móvel de 50 pregões (${reais(mm50)}) e ${lado(mm200)} da de 200 (${reais(mm200)})`;
    const cruz = mm50 >= mm200 ? 'acima' : 'abaixo';
    primeiro.push(vez({
      alta: [
        `${ticker} segue em tendência de alta. Cotado a ${P}, o papel está ${medias}, com a mais curta acima da mais longa.`,
        `O gráfico joga a favor da posição em ${ticker}: o preço de ${P} está ${medias}, e a de 50 está acima da de 200, o que completa a leitura de alta.`,
        `A compra de ${ticker} acompanha a tendência, que é de alta. Em ${P}, o papel negocia ${medias}, e a média curta está acima da longa.`,
        `Com o preço em ${P}, ${ticker} está ${medias}. A média de 50 também está acima da de 200, e as três condições da nossa regra para tendência de alta estão atendidas.`,
      ],
      lateral: [
        `${ticker} está sem tendência definida. O preço de ${P} está ${medias}, com a média de 50 ${cruz} da de 200, e por isso a compra se apoia mais nos níveis de preço do que na direção.`,
        `Pela nossa regra, ${ticker} anda de lado: em ${P}, o papel está ${medias}, enquanto a média de 50 está ${cruz} da de 200.`,
        `A tendência de ${ticker} ainda é lateral. Cotado a ${P}, o papel está ${medias}, e a média de 50 está ${cruz} da de 200. Falta alinhamento para falar em alta.`,
        `Em ${P}, ${ticker} está ${medias}. Com a média de 50 ${cruz} da de 200, o conjunto não forma uma tendência, e quem orienta a posição são o suporte e a resistência.`,
      ],
      baixa: [
        `${ticker} ainda está em tendência de baixa. O preço de ${P} está ${medias}, com a mais curta abaixo da mais longa. A compra não parte da direção do papel, e sim dos níveis de preço.`,
        `A tendência de ${ticker} segue de baixa: em ${P}, o papel está ${medias}, e a de 50 está abaixo da de 200. É uma posição contra a tendência, que depende da reação do preço.`,
        `Pelas médias, a direção de ${ticker} ainda é de queda. O papel vale ${P} e está ${medias}, com a curta abaixo da longa, sem sinal de virada até aqui.`,
        `O preço de ${P} deixa ${ticker} ${medias}. Como a média de 50 também está abaixo da de 200, a leitura é de baixa, e a posição exige mais atenção ao nível de saída.`,
      ],
    }[tendencia]));
  } else if (Number.isFinite(mm50)) {
    primeiro.push(`${ticker} ainda não tem 200 pregões de histórico para a leitura de tendência. O preço de ${P} está ${lado(mm50)} da média móvel de 50 pregões (${reais(mm50)}).`);
  }

  if (Number.isFinite(ifr14)) {
    const x = umaCasa(ifr14);
    const passo = Math.floor(n / 4);
    if (zonaIfr === 'sobrecompra') {
      primeiro.push(vez([
        `O IFR de 14 pregões, em ${x}, já está em sobrecompra: a alta recente foi rápida, e uma correção de curto prazo não seria surpresa.`,
        `O ponto de atenção é o IFR de 14 pregões, em ${x}, na zona de sobrecompra, sinal de que o papel subiu rápido e pode corrigir no curto prazo.`,
      ], passo));
    } else if (zonaIfr === 'sobrevenda') {
      primeiro.push(vez([
        `O IFR de 14 pregões, em ${x}, está em sobrevenda: a queda recente foi rápida e aumenta a chance de reação no curto prazo.`,
        `Com o IFR de 14 pregões em ${x}, na zona de sobrevenda, a queda recente parece esticada, o que abre espaço para uma reação.`,
      ], passo));
    } else if (x === '70,0') {
      primeiro.push(`O IFR de 14 pregões, em ${x}, está no limite da zona de sobrecompra, sinal de que o papel subiu rápido.`);
    } else if (ifr14 >= 65) {
      primeiro.push(vez([
        `O IFR de 14 pregões, em ${x}, está perto da zona de sobrecompra, mas ainda não entrou nela.`,
        `O momento é forte, com o IFR de 14 pregões em ${x}, pouco abaixo da zona de sobrecompra.`,
      ], passo));
    } else {
      primeiro.push(vez([
        `O IFR de 14 pregões está em ${x}, fora das zonas de sobrecompra e de sobrevenda.`,
        `O momento é neutro, com o IFR de 14 pregões em ${x}.`,
        `O IFR de 14 pregões, em ${x}, não mostra exagero de compra nem de venda.`,
        `Já o IFR de 14 pregões marca ${x}, dentro da faixa neutra.`,
      ], passo));
    }
  }

  if (Number.isFinite(suporte) && Number.isFinite(resistencia)) {
    const abaixo = 1 - suporte / preco;
    const acima = resistencia / preco - 1;
    const S = reais(suporte);
    const R = reais(resistencia);
    const dS = `${umaCasa(abaixo * 100)}%`;
    const dR = `${umaCasa(acima * 100)}%`;
    const passo = Math.floor(n / 4) + 1;
    if (abaixo <= REGIAO && acima <= REGIAO) {
      segundo.push(`O papel está numa faixa estreita, entre o suporte de 3 meses em ${S} (${dS} abaixo) e a resistência em ${R} (${dR} acima). A saída da faixa, para cima ou para baixo, define a direção.`);
    } else if (abaixo <= 0.0005) {
      segundo.push(`O preço está na mínima de 3 meses, em região de suporte, ainda sem reação, e a resistência fica em ${R}, ${dR} acima. A compra aposta na defesa desse nível, e novo fechamento abaixo dele invalida a leitura.`);
    } else if (abaixo <= REGIAO) {
      const contra = tendencia === 'baixa' ? 'mesmo com a tendência de baixa' : 'neste ponto';
      segundo.push(vez([
        `O que justifica a compra ${contra} é a região de suporte: o papel está a ${dS} da mínima de 3 meses, em ${S}, nível em que a queda parou nesse período. A resistência fica em ${R}, ${dR} acima, e um fechamento abaixo do suporte invalida a leitura.`,
        `O preço, porém, está em região de suporte, a ${dS} dos ${S} em que a queda parou nos últimos 3 meses. É essa proximidade que sustenta a entrada ${contra}, porque deixa o risco delimitado: fechamento abaixo do nível encerra a leitura. Do outro lado, a resistência está em ${R}, ${dR} acima.`,
        `A entrada se explica pelo nível de preço. A mínima de 3 meses, em ${S}, está só ${dS} abaixo e funciona como suporte, com a resistência em ${R}, ${dR} acima. Se o papel fechar abaixo do suporte, a leitura deixa de valer.`,
      ], passo));
    } else if (acima > 0 && acima <= 0.0005) {
      // A um centavo da máxima não é a máxima: dizer "fechou na máxima" seria falso.
      segundo.push(`O preço está praticamente na máxima de 3 meses, em ${R}, e um fechamento acima dela ${tendencia === 'alta' ? 'confirma a continuidade da alta' : 'melhora a leitura'}. O suporte fica em ${S}, ${dS} abaixo.`);
    } else if (acima <= 0) {
      const forca = tendencia === 'alta' ? 'o que confirma a força do movimento' : 'um sinal de melhora que a tendência ainda não confirmou';
      segundo.push(vez([
        `O papel fechou na máxima de 3 meses, sem resistência acima dele no período, ${forca}. O suporte fica em ${S}, ${dS} abaixo.`,
        `Não há resistência acima do preço nos últimos 3 meses, já que ele está na máxima do período, ${forca}. A referência de risco é o suporte em ${S}, ${dS} abaixo.`,
        `O fechamento é o mais alto dos últimos 3 meses, ${forca}. O suporte mais próximo no período está em ${S}, a ${dS} de distância.`,
      ], passo));
    } else if (acima <= REGIAO) {
      segundo.push(vez(tendencia === 'alta' ? [
        `O preço está em região de resistência, a ${dR} da máxima de 3 meses, em ${R}. A tendência favorece o rompimento, e um fechamento acima desse nível confirma a continuidade da alta. O suporte está em ${S}, ${dS} abaixo.`,
        `O próximo teste é a resistência de 3 meses em ${R}, ${dR} acima. Com a tendência a favor, o rompimento é o cenário que a posição busca, e o suporte em ${S}, ${dS} abaixo, serve de referência de risco.`,
        `Falta pouco para a resistência de 3 meses: ela está em ${R}, ${dR} acima do preço. Um fechamento acima dela abre caminho para a alta continuar, enquanto o suporte fica em ${S}, ${dS} abaixo.`,
      ] : [
        `O preço está em região de resistência, a ${dR} da máxima de 3 meses, em ${R}. A compra espera o rompimento: um fechamento acima do nível melhora a leitura, e a perda de força nele mantém o papel na faixa. O suporte está em ${S}, ${dS} abaixo.`,
        `A resistência de 3 meses, em ${R}, está só ${dR} acima, e é o rompimento dela que a posição procura. Se o papel perder força ali, volta para a faixa, que tem suporte em ${S}, ${dS} abaixo.`,
      ], passo));
    } else {
      segundo.push(vez({
        alta: [
          `O preço está fora das regiões de suporte e de resistência de 3 meses, com o suporte em ${S}, ${dS} abaixo, e a resistência em ${R}, ${dR} acima. Sem um nível próximo, quem sustenta a compra é a própria tendência.`,
          `Entre o suporte de 3 meses em ${S} (${dS} abaixo) e a resistência em ${R} (${dR} acima), o papel ainda tem espaço para andar, e a compra se apoia na tendência.`,
          `A resistência de 3 meses está em ${R}, ${dR} acima, e o suporte em ${S}, ${dS} abaixo. O preço não está em nenhuma das duas regiões, e a tendência é o principal argumento.`,
        ],
        baixa: [
          `O papel já se afastou da mínima de 3 meses, em ${S}, hoje ${dS} abaixo do preço, uma reação que ainda não reverteu a tendência. A resistência fica em ${R}, ${dR} acima, e um fechamento abaixo do suporte invalida a leitura.`,
          `A mínima de 3 meses, em ${S}, ficou ${dS} abaixo do preço, sinal de alguma reação, embora insuficiente para virar a tendência. O limite de risco é esse suporte, e a resistência está em ${R}, ${dR} acima.`,
          `O preço não está colado no suporte: a mínima de 3 meses é ${S}, ${dS} abaixo, e a resistência, ${R}, fica ${dR} acima. Houve reação desde a mínima, mas a virada ainda precisa de confirmação, e perder o suporte invalida a leitura.`,
        ],
      }[tendencia] || [
        `O preço está entre o suporte de 3 meses em ${S}, ${dS} abaixo, e a resistência em ${R}, ${dR} acima. O suporte é o limite de risco da compra, e fechamento abaixo dele invalida a leitura.`,
        `A faixa de 3 meses vai de ${S} (${dS} abaixo do preço) a ${R} (${dR} acima). A posição trabalha dentro dela, e um fechamento abaixo do suporte invalida a leitura.`,
        `O suporte de 3 meses está em ${S}, ${dS} abaixo, e é ele que define o risco da entrada. Do outro lado, a resistência fica em ${R}, ${dR} acima.`,
      ], passo));
    }
  }
  if (contexto) segundo.push(contexto);
  return [primeiro.join(' '), segundo.join(' ')].filter(Boolean);
}
