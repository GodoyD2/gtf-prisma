// O pacote do site em dois lados (funil de assinatura, 24/11/2026): o que qualquer visitante baixa
// (research/dados.js) e o que é de assinante (api/_site-pago.js, que vai no bundle da Function e só sai
// por /api/assinatura?acao=conteudo, conferido o plano).
//
// PURO: recebe a saída do site-dados.mjs e devolve { publico, pago }.
//   - O lado pago é montado SEMPRE: com a cobrança desligada ele só fica guardado.
//   - vitrine falso (cobrança desligada): `publico` é a própria saída, campo a campo, como sempre foi.
//   - vitrine verdadeiro: `publico` perde a recomendação e o preço-alvo da equipe (fica só "existe
//     recomendação", em `guiaV`) e a composição das carteiras recomendadas (fica só quantos papéis), e
//     ganha `vitrine: true`, que é o que manda o site buscar o resto na rota.
//
// `guia` vira null na vitrine de propósito: todo leitor do site já trata "papel sem recomendação", então
// nenhum deles quebra nem mostra dado; quem desenha a vitrine trancada lê `guiaV`.
//
// Sistema de valor (25/11/2026): o que é de assinante é a LEITURA (o veredito, a explicação, o sinal do lucro e
// o "fora da régua"), que sai de `v` na vitrine e deixa `vV: true` no lugar. O que alimenta listas e lentes
// abertas continua em `v`: a régua, o múltiplo de hoje e a mediana, o desconto, o trimestre, a sensibilidade
// a juros e dólar. As contagens de `mercado.resumoValor` também ficam (são totais, como os do Guia).
//
// O que ainda NÃO passa por aqui (segue público, a trava é só visual): os arquivos de historico/ (balanços,
// aluguel, opções, bancos lá fora).

export const VERSAO_PAGO = 2;
/** Os campos da leitura do Sistema de valor que são de assinante. */
export const LEITURA_DO_SISTEMA = ['veredito', 'explicacao', 'lucro', 'fora'];
const leituraDe = (v) => { const o = {}; for (const k of LEITURA_DO_SISTEMA) if (v && k in v) o[k] = v[k]; return o; };
const semLeitura = (v) => { const o = { ...v }; for (const k of LEITURA_DO_SISTEMA) delete o[k]; return { ...o, vV: true }; };

/** O que sobra da recomendação na vitrine: que existe, de qual guia, e se tem alvo. Nunca o rótulo nem o valor. */
export const vitrineDoGuia = (g) => (g && g.rec ? { livro: g.livro || 'acoes', alvo: typeof g.alvo === 'number' && Number.isFinite(g.alvo) } : null);

export function separar(saida, { vitrine = false } = {}) {
  const pago = { v: VERSAO_PAGO, geradoEm: saida.geradoEm || null, dataPreco: saida.dataPreco || null, guia: {}, valor: {}, carteiras: {} };
  for (const [t, e] of Object.entries(saida.empresas || {})) {
    if (e && e.guia) pago.guia[t] = e.guia;
    if (e && e.v && e.v.veredito) pago.valor[t] = leituraDe(e.v);
  }
  for (const c of saida.carteiras || []) {
    pago.carteiras[c.id] = { composicao: c.composicao || [], papeis: c.prov12?.papeis || null };
  }
  if (!vitrine) return { publico: saida, pago };

  const empresas = {};
  for (const [t, e] of Object.entries(saida.empresas || {})) {
    const temLeitura = !!(e && e.v && e.v.veredito);
    if (!e || (!e.guia && !temLeitura)) { empresas[t] = e; continue; }
    const g = e.guia ? vitrineDoGuia(e.guia) : null;
    empresas[t] = { ...e, ...(e.guia ? { guia: null } : {}), ...(g ? { guiaV: g } : {}), ...(temLeitura ? { v: semLeitura(e.v) } : {}) };
  }
  const carteiras = (saida.carteiras || []).map((c) => {
    const n = (c.composicao || []).length;
    const limpa = { ...c, composicao: [], composicaoN: n };
    if (c.prov12 && Array.isArray(c.prov12.papeis)) limpa.prov12 = { ...c.prov12, papeis: [], papeisN: c.prov12.papeis.length };
    return limpa;
  });
  return { publico: { ...saida, empresas, carteiras, vitrine: true }, pago };
}

/** O módulo que vai no bundle da Function (JSON.parse de uma string carrega mais rápido que literal). */
export const moduloPago = (pago) => `// Lado pago do pacote do site, gerado por scripts/site-dados.mjs. Não editar à mão.\nexport default JSON.parse(${JSON.stringify(JSON.stringify(pago))});\n`;

/**
 * A cobrança está ligada? Quem manda é a Vercel (PRISMA_COBRANCA), e o gerador roda no Mac: PRISMA_COBRANCA
 * no .env.local ('1' ou '0') vale primeiro; sem ela, pergunta ao site no ar (/api/assinatura?acao=config) e
 * guarda a resposta; sem resposta, vale a última guardada; sem nenhuma, desligada (o site como sempre foi).
 * Devolve { ligada, de } e, em `guardar`, o que gravar no cache (ou null).
 */
export async function cobrancaLigada({ env = process.env, fetchFn = globalThis.fetch, guardado = null, prazoMs = 8000 } = {}) {
  const local = String(env.PRISMA_COBRANCA ?? '').trim();
  if (local === '1' || local === '0') return { ligada: local === '1', de: '.env.local', guardar: null };
  const base = String(env.PRISMA_SITE_URL || 'https://prismabythelink.vercel.app').replace(/\/+$/, '');
  try {
    const r = await fetchFn(`${base}/api/assinatura?acao=config`, { signal: AbortSignal.timeout(prazoMs) });
    const j = r.ok ? await r.json() : null;
    if (j && typeof j.cobranca === 'boolean') return { ligada: j.cobranca, de: 'site no ar', guardar: { ligada: j.cobranca, em: new Date().toISOString() } };
  } catch { /* cai na guardada */ }
  if (guardado && typeof guardado.ligada === 'boolean') return { ligada: guardado.ligada, de: `última resposta guardada (${guardado.em || 'sem data'})`, guardar: null };
  return { ligada: false, de: 'sem resposta do site e nada guardado', guardar: null };
}
