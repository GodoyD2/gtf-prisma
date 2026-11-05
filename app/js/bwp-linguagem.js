// Linguagem de cliente da proposta: o que a apresentação mostra no lugar dos códigos internos.
// O motor trabalha com AID (A01), gatilho (T-CRED-03) e marca ([P/L CEGO]) porque é isso que torna
// a análise auditável; o cliente não lê código. Este módulo é a única tradução, usada pela
// apresentação, pela tela e pelo texto que o modelo recebe. Puro, sem DOM.

export const TEMAS = ['Crédito', 'Tributação', 'Liquidez', 'Alocação', 'Produtos', 'Custos', 'Informação'];

/** Nome de cada achado em português de cliente, e o tema em que ele aparece. */
export const ACHADO = {
  'T-CRED-01': { tema: 'Crédito', nome: 'Emissor fora do filtro de solvência da casa' },
  'T-CRED-02': { tema: 'Crédito', nome: 'Emissor sem dados públicos de solvência' },
  'T-CRED-03': { tema: 'Crédito', nome: 'Exposição acima da garantia do FGC' },
  'T-CRED-04': { tema: 'Crédito', nome: 'Crédito fora do universo bancário, sem FGC' },
  'T-CRED-05': { tema: 'Crédito', nome: 'Saldo abaixo do valor aplicado, sem resgate' },
  'T-CRED-06': { tema: 'Crédito', nome: 'Crédito longo sem rating nem FGC' },
  'T-CRED-07': { tema: 'Crédito', nome: 'Concentração em um único emissor' },
  'T-TRIB-01': { tema: 'Tributação', nome: 'Pouca renda fixa isenta para o perfil tributário' },
  'T-TRIB-02': { tema: 'Tributação', nome: 'Come-cotas antecipando imposto' },
  'T-TRIB-03': { tema: 'Tributação', nome: 'Prazos curtos com alíquota acima de 15%' },
  'T-TRIB-04': { tema: 'Informação', nome: 'Titularidade a confirmar' },
  'T-TRIB-05': { tema: 'Tributação', nome: 'Imposto sucessório americano sobre ativo nos EUA' },
  'T-TRIB-06': { tema: 'Tributação', nome: 'Previdência no regime progressivo' },
  'T-TRIB-07': { tema: 'Tributação', nome: 'Vendas acima da isenção sem apuração' },
  'T-TRIB-08': { tema: 'Tributação', nome: 'Fundo no exterior sem diferimento' },
  'T-LIQ-01': { tema: 'Liquidez', nome: 'Reserva imediata abaixo do mínimo do perfil' },
  'T-LIQ-02': { tema: 'Liquidez', nome: 'Caixa descoberto nos próximos seis meses' },
  'T-LIQ-03': { tema: 'Liquidez', nome: 'Caixa descoberto entre sete e dezoito meses' },
  'T-LIQ-04': { tema: 'Liquidez', nome: 'Patrimônio travado além de dois anos' },
  'T-LIQ-05': { tema: 'Liquidez', nome: 'Evento programado sem vencimento casado' },
  'T-LIQ-06': { tema: 'Liquidez', nome: 'Caixa dependente de ativo marcado a mercado' },
  'T-LIQ-07': { tema: 'Liquidez', nome: 'Sem reserva de emergência estruturada' },
  'T-ALO-01': { tema: 'Alocação', nome: 'Classe muito fora da banda do perfil' },
  'T-ALO-02': { tema: 'Alocação', nome: 'Classe fora da banda do perfil' },
  'T-ALO-03': { tema: 'Alocação', nome: 'Sem exposição internacional' },
  'T-ALO-04': { tema: 'Alocação', nome: 'Prefixado acima do teto de 10%' },
  'T-ALO-05': { tema: 'Alocação', nome: 'Multimercados acima do teto de 10%' },
  'T-ALO-06': { tema: 'Alocação', nome: 'Concentração em uma única classe' },
  'T-ALO-07': { tema: 'Informação', nome: 'Residência fiscal a confirmar para o exterior' },
  'T-ALO-08': { tema: 'Informação', nome: 'Perfil a confirmar' },
  'T-PROD-01': { tema: 'Produtos', nome: 'Ação fora do universo conservador' },
  'T-PROD-02': { tema: 'Produtos', nome: 'Ação fora do universo conservador' },
  'T-PROD-03': { tema: 'Produtos', nome: 'FII de gestora fora do universo elegível' },
  'T-PROD-04': { tema: 'Produtos', nome: 'FII que não passa no filtro estrutural' },
  'T-PROD-05': { tema: 'Produtos', nome: 'COE ou nota estruturada' },
  'T-PROD-06': { tema: 'Produtos', nome: 'Veículo americano no lugar do UCITS irlandês' },
  'T-PROD-07': { tema: 'Produtos', nome: 'Carteira pulverizada em muitas posições pequenas' },
  'T-PROD-08': { tema: 'Produtos', nome: 'Concentração acima dos limites da casa' },
  'T-PROD-09': { tema: 'Produtos', nome: 'Posição fora do mandato da casa' },
  'T-PROD-10': { tema: 'Produtos', nome: 'Fundo abaixo do próprio benchmark' },
  'T-FEE-01': { tema: 'Custos', nome: 'Custo total acima de 1,5% ao ano' },
  'T-FEE-02': { tema: 'Custos', nome: 'Renda fixa rendendo abaixo do CDI' },
  'T-FEE-03': { tema: 'Custos', nome: 'Rebate de distribuição embutido em fundo' },
  'T-FEE-04': { tema: 'Custos', nome: 'Spread de emissão de COE' },
  'T-FEE-05': { tema: 'Custos', nome: 'Spread de balcão na renda fixa bancária' },
  'T-FEE-06': { tema: 'Informação', nome: 'Patrimônio abaixo do ponto de equilíbrio da consultoria' },
  'T-EST-01': { tema: 'Informação', nome: 'Patrimônio sem estrutura sucessória' },
  'T-EST-02': { tema: 'Informação', nome: 'Custódia a conferir' },
  'T-EST-03': { tema: 'Informação', nome: 'Extrato sem custo de aquisição em boa parte da carteira' },
  'T-EST-04': { tema: 'Informação', nome: 'Ativo a identificar' },
  'T-EST-05': { tema: 'Informação', nome: 'Carteiras recomendadas em revisão' },
};
export const nomeDoAchado = (id) => ACHADO[id]?.nome || 'Ponto de atenção';
export const temaDoAchado = (id) => ACHADO[id]?.tema || 'Informação';

export const PRIORIDADE = { C: 'Prioridade máxima', A: 'Prioridade alta', M: 'Atenção', I: 'Informativo' };

// Achado que é recado para a mesa e não argumento para o cliente (cartão 01: "não vai ao cliente
// como argumento"). Some da apresentação e fica nas notas internas.
export const SO_PARA_A_MESA = new Set(['T-FEE-06', 'T-EST-05', 'T-TRIB-04', 'T-ALO-07', 'T-ALO-08', 'T-EST-02', 'T-EST-03', 'T-EST-04']);

/** Marca técnica da posição, em palavras de cliente. */
export const MARCA = {
  '[A CONFIRMAR]': 'A confirmar',
  '[PRELIMINAR]': 'Preliminar',
  '[P/L CEGO]': 'sem custo no extrato',
  '[NÃO IDENTIFICADO]': 'a identificar',
};

/** Nomes das posições de uma lista de AIDs, para o texto de cliente. */
export function nomesDasPosicoes(aids, posicoes, max = 3) {
  // Gatilho de alocação aponta a CLASSE no lugar do AID ("RV Agressiva"): o nome dela já é o texto.
  const nomes = [...new Set((aids || []).map((aid) => posicoes.find((p) => p.aid === aid)?.descricao || (/^A\d{2}/.test(aid) ? null : aid)).filter(Boolean))];
  if (nomes.length <= max) return nomes.join(', ');
  return `${nomes.slice(0, max).join(', ')} e mais ${nomes.length - max}`;
}

/** Código interno que escapou para um texto de cliente: AID, gatilho, marca entre colchetes, bloco. */
export const RE_CODIGO = /\bA\d{2}[a-z]?\b|\bT-[A-Z]{3,4}-\d{2}\b|\[(P\/L CEGO|N[ÃA]O IDENTIFICADO)\]|\bBloco [0-8]\b|\bSELO-1\b|\bAV-\d{2}\b/;
