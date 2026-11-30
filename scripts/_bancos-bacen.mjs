// IF.data do Banco Central por banco listado: as contas, sem rede (tests/bancos-bacen.test.mjs). Quem baixa e grava é o
// scripts/bancos-bacen.mjs. Tudo medido na API em 30/11/2026:
// - O relatório muda de plano de contas em 03/2025 (Resolução CMN 4.966): as contas do ativo, do passivo e da DRE são
//   outras, e as de capital (relatório 5) e de crédito por modalidade (11 e 13) são as mesmas.
// - O CRÉDITO até 12/2024 só existe por conglomerado FINANCEIRO (TipoInstituicao 2, outro código) e, de 03/2025 em diante,
//   pelo prudencial (tipo 1). Balanço, DRE e capital são sempre do prudencial.
// - O lucro e toda a DRE são o acumulado no SEMESTRE: junho e dezembro viram trimestre pela diferença.
// - Saldo nulo não é zero.
const fin = Number.isFinite;
export const NOVO = '202503';
/** Primeira data-base com crédito por modalidade, risco e clientes no tipo 2 fica a cargo da API; balanço prudencial começa aqui. */
export const DESDE = '201403';

/** Banco listado cujo CNPJ na CVM não é o da instituição no IF.data, conferido à mão em 30/11/2026. */
export const A_MAO = {
  BRBI11: { cnpj: '13220493', nome: 'BR Partners Banco de Investimento' },
  ROXO34: { cnpj: '18236120', financeiro: '30680829', nome: 'Nu (Nu Pagamentos, Nu Financeira, Nu Investimentos)', brasil: 'Nu Holdings' },
  INBR34: { cnpj: '00416968', nome: 'Banco Inter', brasil: 'Inter & Co' },
  XPBR31: { cnpj: '33264668', nome: 'XP (Banco XP e corretora)', brasil: 'XP Inc.' },
};

/** A instituição do papel no cadastro: pela tabela, ou o CNPJ base da companhia igual ao de um banco (B1 ou B2). Nunca por nome. */
export function ligarBanco(ticker, cnpjDaCompanhia, cadastro) {
  const mao = A_MAO[ticker];
  const base = mao?.cnpj || String(cnpjDaCompanhia || '').replace(/\D/g, '').padStart(14, '0').slice(0, 8);
  if (!mao && !/[1-9]/.test(String(cnpjDaCompanhia || ''))) return null;
  const m = cadastro.find((x) => x.CodInst === base);
  if (!m) return null;
  if (!mao && !['B1', 'B2'].includes(String(m.Tcb).toUpperCase())) return null;
  const f = mao?.financeiro ? cadastro.find((x) => x.CodInst === mao.financeiro) : m;
  return { cnpj: base, instituicao: mao?.nome || m.NomeInstituicao, prudencial: m.CodConglomeradoPrudencial || base, financeiro: f?.CodConglomeradoFinanceiro || f?.CodInst || base, segmento: m.Sr || null, holding: mao?.brasil || null };
}

/** Contas por plano: [relatório, contas a somar]. Soma exige todas as contas com número. */
const PLANO = {
  antigo: {
    ativo: ['1', ['78182']], carteira: ['1', ['78183']], captacoes: ['1', ['78185']], pl: ['1', ['78186']],
    depositos: ['3', ['78287']], depVista: ['3', ['78282']], depPoupanca: ['3', ['78283']], depPrazo: ['3', ['78286']], lci: ['3', ['78289']], lca: ['3', ['78290']], lf: ['3', ['78291']],
  },
  novo: {
    ativo: ['1', ['140220']], carteira: ['1', ['141873']], captacoes: ['1', ['140239']], pl: ['1', ['140246']],
    depositos: ['3', ['140228']], depVista: ['3', ['140222']], depPoupanca: ['3', ['140223']], depPrazo: ['3', ['140225']], lci: ['3', ['140231']], lca: ['3', ['140232']], lf: ['3', ['140233']],
  },
};
/** DRE acumulada no semestre (vira trimestre em `isolar`). Só linhas que existem nos dois planos, fora as marcadas. */
const DRE = {
  antigo: { rendasCredito: ['78203'], captacao: ['78209'], perdas: ['78213'], intermediacao: ['78215'], servicos: ['78216'], tarifas: ['78217'], pessoal: ['78218'], administrativas: ['78219'], antesIr: ['78226'], lucro: ['78187'] },
  novo: { rendasCredito: ['141835'], captacao: ['141847'], perdas: ['141840', '142851', '142852', '141853'], intermediacao: ['141851'], pagamentos: ['141855'], servicos: ['141857'], tarifas: ['141856'], pessoal: ['141858'], administrativas: ['141859'], antesIr: ['141867'], lucro: ['141870'] },
};
export const CAMPOS_DRE = ['rendasCredito', 'captacao', 'perdas', 'intermediacao', 'pagamentos', 'servicos', 'tarifas', 'pessoal', 'administrativas', 'antesIr', 'lucro'];
const CAPITAL = { basileia: '79664', capitalPrincipal: '79659', nivel1: '79660', alavancagem: '79661', imobilizacao: '79662', rwa: '79665', pr: '79649' };
const BRUTO_CREDITO = ['140201', '140207', '140212', '145831'];
const PERDA_CREDITO = ['140202', '140208', '140213', '145832'];

const num = (v) => (fin(v) ? v : null);
const somaTodas = (xs) => (xs.length && xs.every(fin) ? xs.reduce((a, x) => a + x, 0) : null);
const somaQueHa = (xs) => { const v = xs.filter(fin); return v.length ? v.reduce((a, x) => a + x, 0) : null; };
const razao = (a, b) => (fin(a) && fin(b) && b > 0 ? a / b : null);

/** Modalidades de um relatório de crédito (11 ou 13): [modalidade, total, vencido a partir de 15 dias]. */
export function modalidades(rel, nomes) {
  const m = new Map();
  for (const [conta, saldo] of Object.entries(rel || {})) {
    const [grupo, coluna] = nomes[conta] || [];
    if (!grupo || !fin(saldo)) continue;
    if (!m.has(grupo)) m.set(grupo, { total: null, vencido: null });
    if (/^Total$/i.test(coluna)) m.get(grupo).total = saldo;
    else if (/^Vencido a Partir de 15/i.test(coluna)) m.get(grupo).vencido = saldo;
  }
  return [...m].filter(([, x]) => fin(x.total) && x.total > 0).map(([n, x]) => [n, x.total, x.vencido]);
}

/**
 * Um trimestre de um banco. `pru` e `cred` são { relatório: { conta: saldo } }: o prudencial (tipo 1) e o do crédito (o
 * mesmo, de 03/2025 em diante; o conglomerado financeiro, antes). A DRE sai acumulada, em `dre`.
 */
export function trimestreDoBanco(am, pru, cred, nomes) {
  const novo = am >= NOVO; const plano = PLANO[novo ? 'novo' : 'antigo'];
  const de = (r, c) => num(pru?.[r]?.[c]);
  const t = { am };
  for (const [k, [r, cs]] of Object.entries(plano)) t[k] = somaTodas(cs.map((c) => de(r, c)));
  for (const [k, c] of Object.entries(CAPITAL)) t[k] = de('5', c);
  if (t.basileia == null) t.basileia = de('1', '79664');
  if (t.imobilizacao == null) t.imobilizacao = de('1', '79662');
  t.dre = {};
  for (const [k, cs] of Object.entries(DRE[novo ? 'novo' : 'antigo'])) t.dre[k] = (k === 'perdas' ? somaQueHa : somaTodas)(cs.map((c) => de('4', c)));
  if (t.dre.lucro == null) t.dre.lucro = de('1', novo ? '141870' : '78187');
  // Perda esperada e carteira bruta, as duas contábeis e do relatório 2: só no plano novo (no antigo a provisão de cartão fica em "outros créditos").
  t.carteiraBruta = novo ? somaQueHa(BRUTO_CREDITO.map((c) => de('2', c))) : null;
  const perda = novo ? somaQueHa(PERDA_CREDITO.map((c) => de('2', c))) : null;
  t.provisao = fin(perda) ? -perda : null;
  t.provisaoPct = razao(t.provisao, t.carteiraBruta);
  // Crédito pelo SCR (relatórios 8, 10, 11, 13 e 16).
  const c = (r, k) => num(cred?.[r]?.[k]);
  const pf = modalidades(cred?.['11'], nomes); const pj = modalidades(cred?.['13'], nomes);
  const soma = (xs, k) => somaQueHa(xs.map((x) => x[k]));
  t.perimetro = novo ? 'prudencial' : 'financeiro';
  t.modPf = pf; t.modPj = pj;
  t.pf = soma(pf, 1); t.pj = soma(pj, 1);
  t.brasil = somaQueHa([t.pf, t.pj]);
  t.exterior = somaQueHa([c('11', '23385'), c('13', '23386')]);
  const vPf = soma(pf, 2); const vPj = soma(pj, 2);
  t.vencido15 = razao(somaQueHa([vPf, vPj]), t.brasil);
  t.vencido15Pf = razao(vPf, t.pf); t.vencido15Pj = razao(vPj, t.pj);
  t.clientes = c('10', '113786');
  // Plano novo: inadimplida e problemáticos sobre a carteira no Brasil (Total Geral menos Exterior: é nela que as classes C1 a C5 fecham).
  const tg = c('16', '24454'); const noBrasil = novo && fin(tg) ? tg - (c('16', '23383') ?? 0) : null;
  t.carteiraScr = noBrasil;
  t.inadimplida = novo ? c('16', '148834') : null;
  t.inadimplencia = razao(t.inadimplida, noBrasil);
  t.problematicos = novo ? razao(c('16', '148833'), noBrasil) : null;
  t.cobertura = razao(t.provisao, t.inadimplida);
  t.carteiras = novo && cred?.['16'] ? [['C1', '148835'], ['C2', '148836'], ['C3', '148837'], ['C4', '148838'], ['C5', '148839']].map(([n, k]) => [n, razao(c('16', k), noBrasil)]).filter(([, v]) => fin(v)) : null;
  // Plano antigo: níveis de risco da Resolução 2.682 (AA a H), E a H sobre a soma dos níveis.
  const r8 = novo ? null : cred?.['8'];
  if (r8) {
    const nivel = (n) => { const k = Object.keys(r8).find((x) => nomes[x]?.[1] === n); return k ? num(r8[k]) : null; };
    t.riscoEH = razao(somaQueHa(['E', 'F', 'G', 'H'].map(nivel)), somaQueHa(['AA', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(nivel)));
  } else t.riscoEH = null;
  return t;
}

const CREDITO = ['pf', 'pj', 'brasil', 'exterior', 'vencido15', 'vencido15Pf', 'vencido15Pj', 'clientes', 'riscoEH'];
/** Tira o crédito de um trimestre, com o motivo (nunca some calado). */
function semCredito(t, motivo) {
  for (const k of CREDITO) t[k] = null;
  t.modPf = []; t.modPj = []; t.motivoCredito = motivo;
}
const amAntes = (am, n) => { let a = +am.slice(0, 4); let m = +am.slice(4) - 3 * n; while (m <= 0) { m += 12; a -= 1; } return `${a}${String(m).padStart(2, '0')}`; };
export { amAntes };

/**
 * A série inteira do banco: DRE isolada no trimestre, ROE de 12 meses e as travas do crédito.
 * Trava do perímetro: até 12/2024 o crédito é do conglomerado financeiro. Se no último trimestre bom dele a carteira fica
 * abaixo de 80% da primeira do prudencial, o financeiro deixa uma parte do grupo de fora (no Nu, a instituição de
 * pagamento, dona de quase todo o cartão) e a série antiga não é comparável: sai.
 */
export function serieDoBanco(trimestres) {
  const ts = trimestres.map((t) => ({ ...t })); const por = new Map(ts.map((t) => [t.am, t]));
  for (const t of ts) {
    const m = t.am.slice(4); const acumula = m === '06' || m === '12';
    const ant = acumula ? por.get(amAntes(t.am, 1)) : null;
    t.tri = {};
    for (const k of CAMPOS_DRE) { const v = t.dre[k]; t.tri[k] = !fin(v) ? null : !acumula ? v : fin(ant?.dre?.[k]) ? v - ant.dre[k] : null; }
    if (!t.motivoCredito && t.perimetro === 'financeiro' && t.am === FORA_DE_ESCALA) semCredito(t, 'Na data-base 12/2024 o Banco Central somou outras operações à carteira por modalidade, e o trimestre não é comparável com os vizinhos.');
  }
  const ult = [...ts].reverse().find((t) => t.am < NOVO && fin(t.brasil)); const pri = ts.find((t) => t.am >= NOVO && fin(t.brasil));
  if (ult && pri && ult.brasil / pri.brasil < 0.8) for (const t of ts) if (t.am < NOVO) semCredito(t, 'Até 12/2024 o Banco Central publicava o crédito só do conglomerado financeiro, que deixa parte deste grupo de fora.');
  for (const t of ts) {
    const q = [0, 1, 2, 3].map((n) => por.get(amAntes(t.am, n))); const pls = [0, 1, 2, 3, 4].map((n) => por.get(amAntes(t.am, n))?.pl);
    t.lucro12 = somaTodas(q.map((x) => x?.tri?.lucro));
    const plm = somaTodas(pls); t.roe = fin(t.lucro12) && fin(plm) && plm > 0 ? t.lucro12 / (plm / 5) : null;
    delete t.dre;
  }
  return ts;
}
export const FORA_DE_ESCALA = '202412';

export function mediana(xs) {
  const v = xs.filter(fin).sort((a, b) => a - b); if (!v.length) return null;
  const k = v.length >> 1; return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
}
