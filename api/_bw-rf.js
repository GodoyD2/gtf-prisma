// Brazil Wealth · Renda fixa: entrega da base da tela (`/api/data?acao=bw-rf`).
//
// Montada no Mac por scripts/bw-rf.mjs (ANBIMA e, com a pasta do Drive sincronizada, os runs dos distribuidores) e
// publicada na linha `bw:rf` do sx_base. Aqui só se confere a área `bw` do login e se entrega: local, o arquivo de
// cache/rf/; na Vercel, o Supabase (cache/ não sobe no deploy). A área nasce fechada (api/_permissoes.js), e quem não
// a enxerga não recebe nem o JSON: os runs são material de uso interno dos distribuidores.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { barrarArea } from './_permissoes.js';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL = path.join(RAIZ, 'cache', 'rf', 'bw-rf.json');
const VALIDADE = 5 * 60 * 1000;
let guardado = null;
let lidoEm = 0;

export async function lerRendaFixa() {
  // PRISMA_BW_RF: o teste aponta para uma base fixa.
  const local = process.env.PRISMA_BW_RF || LOCAL;
  if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, 'utf8'));
  if (guardado && Date.now() - lidoEm < VALIDADE) return guardado;
  const u = process.env.SUPABASE_URL;
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!u || !k) return null;
  const r = await fetch(`${u}/rest/v1/sx_base?id=eq.bw:rf&select=payload,atualizado_em`, {
    headers: { apikey: k, Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
  const linha = (await r.json())?.[0];
  if (linha?.payload) { guardado = { ...linha.payload, publicadoEm: linha.atualizado_em }; lidoEm = Date.now(); }
  return guardado;
}

export async function executarBwRf({ token }) {
  const barrado = await barrarArea({ token, area: 'bw', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return barrado;
  try {
    const base = await lerRendaFixa();
    if (!base) return { status: 404, body: { erro: 'Renda fixa ainda não publicada. Rode scripts/bw-rf.mjs --publicar.' } };
    return { status: 200, body: base };
  } catch (e) {
    return { status: 502, body: { erro: `Não consegui ler a renda fixa: ${e.message}` } };
  }
}

const fin = Number.isFinite;

/**
 * Consulta do Carlos (ferramenta `renda_fixa` do api/_assistente.js): o mercado pela ANBIMA e, se houver, a prateleira
 * dos runs filtrada, só fatos e compacta. A ordem é pela taxa DENTRO do filtro pedido; o risco vai junto em cada linha
 * (nível do banco, ANBIMA, balanço do grupo), para a resposta nunca ser só "a maior taxa".
 */
export async function consultarRendaFixa(e = {}) {
  const base = await lerRendaFixa();
  if (!base) return { aviso: 'Renda fixa ainda não publicada.' };
  const m = base.mercado;
  const t = m.termometro.serie[m.termometro.serie.length - 1];
  const mercado = {
    anbimaDe: m.ultimoDia, diasGuardados: m.datas.length,
    premioMedianoPp: { ipcaSobreNtnb: t.IPCA.mediana, diSobreDi: t.DI.mediana },
    mudancaMesmaAmostra: m.termometro.mudancas,
    radarSemana: (m.radar.semana.piora || []).slice(0, 5).map((x) => ({ codigo: x.codigo, emissor: x.emissor, premioAntes: x.spreadAntes, premio: x.spread, precoEstimado: x.precoPeloPremio })),
  };
  const p = base.prateleira;
  if (e.categoria === 'mercado') return { mercado };
  if (!p) return { mercado, prateleira: 'Sem os runs ainda: a pasta "Runs de Crédito" do Drive não está sincronizada no Mac.' };
  const q = String(e.busca || '').toUpperCase();
  let xs = p.ofertas.filter((o) => (e.categoria === 'bancario' ? o.categoria === 'Bancário' : e.categoria === 'credito' ? o.categoria !== 'Bancário' : true));
  if (e.indexador) xs = xs.filter((o) => o.indexador === e.indexador);
  if (typeof e.isento === 'boolean') xs = xs.filter((o) => (o.isento_ir === 'Sim') === e.isento);
  const anos = (o) => (fin(o.prazo_dias) ? o.prazo_dias / 365 : null);
  if (fin(e.prazoAnosMin)) xs = xs.filter((o) => fin(anos(o)) && anos(o) >= e.prazoAnosMin);
  if (fin(e.prazoAnosMax)) xs = xs.filter((o) => fin(anos(o)) && anos(o) <= e.prazoAnosMax);
  if (q) xs = xs.filter((o) => [o.codigo, o.ativo, o.emissor, o.banco?.nome, o.grupo?.ticker].some((v) => String(v || '').toUpperCase().includes(q)));
  // Banco: só Tier 1 e 2 da lista da casa, salvo pedido explícito; a regra da casa é não comprar de banco sem nível.
  let foraPorNivel = 0;
  if (!e.incluirBancoSemNivel) {
    const antes = xs.length;
    xs = xs.filter((o) => o.categoria !== 'Bancário' || [1, 2].includes(o.banco?.casa));
    foraPorNivel = antes - xs.length;
  }
  const limite = Math.min(20, Math.max(1, Number(e.limite) || 8));
  // Banco (já filtrado pelo nível) vai pela taxa; crédito vai pelo vencimento, porque pela taxa os primeiros seriam os
  // devedores que o mercado acha mais arriscados (o mesmo cuidado do detalhe da proposta, app/js/rf-comparar.js).
  const ordem = (a, b) => (a.categoria === 'Bancário' && b.categoria === 'Bancário' ? (b.taxa ?? -Infinity) - (a.taxa ?? -Infinity) : String(a.vencimento || '9999').localeCompare(String(b.vencimento || '9999')));
  const ofertas = xs.slice().sort(ordem).slice(0, limite).map((o) => ({
    loja: o.distribuidor, data: o.data_run, ativo: o.ativo, codigo: o.codigo, indexador: o.indexador, taxa: o.taxa, isento: o.isento_ir,
    vencimento: o.vencimento, prazoAnos: fin(anos(o)) ? Math.round(anos(o) * 10) / 10 : null,
    banco: o.banco ? { nome: o.banco.nome, nivelNaCasa: o.banco.casa, nivelNoGuiaIfData: o.banco.guia } : undefined,
    fgc: o.fgc, equivalenteTributado: o.equivalente,
    anbimaVespera: o.anbima ? { taxa: o.anbima.taxa, data: o.anbima.data } : undefined, lojaMenosAnbimaPp: o.difAnbima, precoContraAnbimaPct: o.precoAnbima,
    premioPp: o.anbima?.premio ?? o.premioCurva, grupo: o.grupo ? { ticker: o.grupo.ticker, relacao: o.grupo.relacao, divLiqEbitda: o.grupo.divLiqEbitda } : undefined,
    alertas: o.alertas,
  }));
  return {
    prateleiraAte: p.ate, lojas: p.frescor, encontradas: xs.length, mostradas: ofertas.length, cortadas: Math.max(0, xs.length - ofertas.length), foraPorNivel, ordem: "banco pela taxa (só Tier 1 e 2 da casa); crédito pelo vencimento", ofertas, mercado,
    nota: 'Uso interno: o run é material dos distribuidores e não se repassa ao cliente. Nível do banco é o da lista da casa (o mesmo da proposta); "sem dados" quer dizer que a casa não compra até alguém classificar. No BTG a taxa é a máxima do material.',
  };
}
