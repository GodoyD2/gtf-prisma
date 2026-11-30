// Arquivos de historico/ que são de assinante (funil de assinatura, 25/11/2026). PURO.
//
// Cinco pastas do site têm conteúdo pago: os balanços desde 2010 (historico/balancos/), aluguel e opções
// (historico/derivados/), os bancos lá fora (historico/bancos-fora/) e os vendidos a descoberto nos EUA
// (historico/vendidos-eua/, decisão do dono de 30/11/2026: a mesma trava do aluguel)
// e a SEC na página do BDR (historico/sec-bdr/, mesma data). São estáticos públicos, então a trava
// na tela era só visual. Com a cobrança ligada:
//   - a CÓPIA DE DEPLOY de cada arquivo vira a versão de vitrine (o que o visitante vê, marcada `vitrine`);
//   - o arquivo inteiro vai no bundle da Function de assinatura (api/_historico/, um módulo por arquivo) e só
//     sai por /api/assinatura?acao=arquivo, conferido o plano (Investidor ou Pro) ou o login da casa.
// A pasta de trabalho nunca é aparada: ela é a fonte, e é dela que o lado pago é gerado.
// O ranking Mais alugadas e os índices das pastas continuam públicos.

// O que o visitante vê dos balanços: os 5 últimos exercícios e os 8 últimos trimestres (RES_VISIVEL do site),
// mais um de cada para as contas contra o período anterior, e 5 anos de múltiplos mês a mês.
export const VITRINE_BALANCOS = { anual: 6, trimestral: 9, meses: 60 };

/** Pasta -> { abertos: arquivos que ficam públicos como estão }. */
export const PASTAS_PAGAS = {
  balancos: { abertos: ['indice.json'] },
  derivados: { abertos: ['ranking-aluguel.json'] },
  'bancos-fora': { abertos: [] },
  'vendidos-eua': { abertos: [] },
  'sec-bdr': { abertos: [] },
};
export const NOME_DE_ARQUIVO = /^[A-Za-z0-9][A-Za-z0-9.-]{0,23}$/;

const ultimos = (lista, n) => (Array.isArray(lista) ? lista.slice(-n) : lista);

/** Balanços: os períodos que o visitante vê, com `vitrine` dizendo quanto ficou de fora. */
export function vitrineDoBalanco(j, limites = VITRINE_BALANCOS) {
  if (!j || typeof j !== 'object') return j;
  const out = { ...j, anual: ultimos(j.anual, limites.anual), trimestral: ultimos(j.trimestral, limites.trimestral) };
  if (j.multiplos && Array.isArray(j.multiplos.d)) {
    const n = j.multiplos.d.length;
    const m = { ...j.multiplos };
    // Toda série alinhada com `d` (pl, pvp, evEbitda, basePl, distorcaoPl...) é cortada junto; o resto fica.
    for (const [k, v] of Object.entries(m)) if (Array.isArray(v) && v.length === n) m[k] = v.slice(-limites.meses);
    // As estatísticas são da série inteira: sem ela, saem (a página usa as de 5 anos do pacote).
    delete m.estatisticas;
    out.multiplos = m;
  }
  out.vitrine = { anual: (j.anual || []).length, trimestral: (j.trimestral || []).length, meses: j.multiplos?.d?.length || 0, desde: j.anual?.[0]?.fim?.slice(0, 4) || null };
  return out;
}

/** Aluguel e opções: só o que existe, sem número nenhum. */
export function vitrineDosDerivados(j) {
  if (!j || typeof j !== 'object') return j;
  const series = (j.opcoes?.venc || []).reduce((n, v) => n + (v.series?.length || 0), 0);
  const volume = (j.opcoes?.resumo?.C?.volume || 0) + (j.opcoes?.resumo?.P?.volume || 0);
  return { t: j.t, geradoEm: j.geradoEm || null, vitrine: { aluguel: !!j.aluguel, opcoes: series >= 5 || volume > 0 } };
}

/** Bancos lá fora: o resumo é aberto; banco a banco e o que mudou são de assinante. */
export function vitrineDosBancos(j) {
  if (!j || typeof j !== 'object') return j;
  const { bancos, mudancas, ...resto } = j;
  return { ...resto, vitrine: { bancos: (bancos || []).length, mudancas: (mudancas || []).length } };
}

/** Vendidos a descoberto nos EUA: só que existe e de quando é, sem número nenhum. */
export function vitrineDosVendidos(j) {
  if (!j || typeof j !== 'object') return j;
  return { t: j.t, em: j.em || null, data: j.data || null, vitrine: { vendidos: true } };
}

/** SEC na página do BDR: só o que existe, sem número nenhum. O link do 10-K, que é público, fica. */
export function vitrineDaSec(j) {
  if (!j || typeof j !== 'object') return j;
  const s = j.seg;
  return { t: j.t, em: j.em || null, doc: j.doc || null, vitrine: { receita: !!(s && (s.segmento || s.produto || s.regiao)), gestoras: !!j.inst, administradores: !!j.neg } };
}

export const VITRINE_DA_PASTA = { balancos: vitrineDoBalanco, derivados: vitrineDosDerivados, 'bancos-fora': vitrineDosBancos, 'vendidos-eua': vitrineDosVendidos, 'sec-bdr': vitrineDaSec };

/** O módulo de um arquivo: o texto JSON como está, para a rota devolver sem ler nem escrever de novo. */
export const moduloDoArquivo = (textoJson) => `export default ${JSON.stringify(textoJson)};\n`;

/** O índice: um import() literal por arquivo (o empacotador da Vercel só segue import de texto fixo). */
export function moduloDoIndice(chaves) {
  const linhas = [...chaves].sort().map((c) => `  ${JSON.stringify(c)}: () => import(${JSON.stringify(`./${c}.js`)}),`);
  return `// Lado pago de historico/ (balanços, aluguel e opções, bancos lá fora), gerado por scripts/historico-pago.mjs.\n// Não editar à mão. Só sai por /api/assinatura?acao=arquivo.\nexport const CARREGAR = {\n${linhas.join('\n')}\n};\n`;
}
