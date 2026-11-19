// Eventos de cada empresa para as marcas do gráfico de cotação do site público (pedido do dono, 18/11/2026:
// "como no TradingView", com um quarto tipo para evento de capital e as marcas empilhadas). Só dado oficial:
//
//   F  fato relevante      base IPE da CVM (cache/cvm_ipe_<ano>.zip, desde 2003), pela data de entrega
//   R  resultado           ITR e DFP da CVM (cache/cvm_itr|dfp_<ano>.zip, desde 2010): a PRIMEIRA entrega de
//                          cada período. O release (IPE, Press-release com a mesma data de referência) dá o link
//                          e a data, quando sai antes do formulário
//   C  evento de capital   aumento de capital (aviso aos acionistas e comunicado ao mercado da IPE) e
//                          desdobramento, grupamento e bonificação na data ex, lidos do AJUSTE do histórico de
//                          preço (cache/historico-precos.json, o mesmo do gráfico): é o evento que o gráfico aplicou
//   D  provento            data com (cache/simulador-proventos.json), com o valor na escala de ações de hoje
//
// Saída: historico/eventos/<PREFIXO>.json (gitignored, sobe pela GERADOS_PASTAS), uma por empresa do universo
// com CNPJ (BDR fica de fora: o emissor não entrega à CVM e o prefixo cruza com o daqui, JBSS32 x JBSS3).
// Grava numa pasta ao lado e troca no fim; arquivo com os mesmos eventos fica com o geradoEm de antes.
//
//   node scripts/historico-eventos.mjs
//
// O site junta a isto os comunicados dos últimos dias do pacote (e.cvm: a base da IPE é semanal e o plantão
// da B3 cobre os dias depois dela) e os proventos do pacote, para a marca não esperar a noite.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PUBLICO = path.join(RAIZ, 'historico', 'eventos');

const chave = (cnpj) => String(cnpj || '').replace(/\D/g, '').padStart(14, '0');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const LINK_CVM = /^https?:\/\/www\.rad\.cvm\.gov\.br\//;
const link = (l) => (LINK_CVM.test(String(l || '')) ? String(l).replace(/^http:/, 'https:') : null);

/** Assunto como frase: caixa alta vira minúscula com a primeira maiúscula; longo é cortado na palavra. */
export function frase(s, max = 140) {
  let t = String(s || '').replace(/\s+/g, ' ').trim().replace(/^[-–.:;,\s]+|[-–:;,\s]+$/g, '');
  if (!t) return '';
  if (!/[a-zà-ÿ]/.test(t)) t = t.toLowerCase();
  t = t[0].toUpperCase() + t.slice(1);
  if (t.length > max) t = `${t.slice(0, t.lastIndexOf(' ', max - 1) > 60 ? t.lastIndexOf(' ', max - 1) : max - 1)}…`;
  return t;
}

const TRI = { '03': '1T', '06': '2T', '09': '3T', '12': '4T' };
/**
 * Rótulo do resultado. Exercício que fecha em dezembro: "Resultado do 3T25" e, na DFP, "Resultado do 4T25 e
 * do ano". Quem fecha em outro mês (São Martinho, Jalles, Camil, Raízen) não tem "4T" no fim de dezembro: o
 * rótulo diz a data em que o período termina.
 */
export function rotuloResultado(refer, doc, mesFim = '12') {
  const br = refer.split('-').reverse().join('/');
  if (mesFim !== '12') return doc === 'DFP' ? `Resultado do exercício até ${br}` : `Resultado do trimestre até ${br}`;
  const t = TRI[refer.slice(5, 7)];
  if (!t) return `Resultado do período até ${br}`;
  return doc === 'DFP' ? `Resultado do ${t}${refer.slice(2, 4)} e do ano` : `Resultado do ${t}${refer.slice(2, 4)}`;
}

const numBr = (x, casas = 2) => x.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas });
/**
 * Desdobramento, grupamento e bonificação pela razão de preço do dia ex (preço novo sobre o velho: 0,25 é
 * desdobramento de 1 para 4, 10 é grupamento de 10 para 1, 0,9524 é bonificação de 5%). Razão que não é
 * número redondo não é evento de capital (emenda de papel herdado, relação de troca de fusão) e fica de fora.
 */
export function rotuloDoAjuste(r) {
  if (!(r > 0) || Math.abs(r - 1) < 0.001) return null;
  if (r > 1) {
    const n = Math.round(r);
    return n >= 2 && Math.abs(r - n) / n < 0.01 ? `Grupamento de ${numBr(n, 0)} para 1` : null;
  }
  const q = 1 / r;
  if (q >= 1.98) {
    // Desdobramento: inteiro, ou de meio em meio (2,5 vira "1 para 2,5").
    const meio = Math.round(q * 2) / 2;
    return Math.abs(q - meio) / meio < 0.01 ? `Desdobramento de 1 para ${numBr(meio, 1)}` : null;
  }
  // Fator entre 1 e 2: bonificação, em porcentagem redonda (meio ponto); 1,5 é a de 50% (o "3 para 2").
  const pct = (q - 1) * 100;
  const redonda = Math.round(pct * 2) / 2;
  return pct > 0.4 && Math.abs(pct - redonda) < 0.06 ? `Bonificação de ${numBr(redonda, 1)}% em ações` : null;
}

/**
 * Os eventos que o histórico longo aplicou a um papel: o ajuste (preço ajustado sobre o negociado) é constante
 * entre dois eventos e salta no dia ex. Os saltos perto da emenda de um trecho herdado são a relação de troca
 * com o papel antigo, não evento; ficam de fora.
 */
export function ajustesDoPapel(datas, serie) {
  const out = [];
  if (!serie?.b?.length || !serie?.c?.length) return out;
  const emendas = (serie.h || []).map((h) => h.ate).filter(Boolean);
  const pertoDeEmenda = (d) => emendas.some((e) => Math.abs(Date.parse(d) - Date.parse(e)) < 10 * 864e5);
  let antes = null;
  for (let j = 0; j < serie.c.length; j++) {
    const b = serie.b[j]; const c = serie.c[j];
    if (!(b > 0) || !(c > 0)) continue;
    const f = c / b;
    if (antes != null && Math.abs(f / antes - 1) > 0.001) {
      const d = datas[serie.i + j];
      const r = antes / f;
      const rotulo = rotuloDoAjuste(r);
      if (d && rotulo && !pertoDeEmenda(d)) out.push({ d, r, rotulo });
    }
    antes = f;
  }
  return out;
}

const NOME_PROVENTO = (t) => (/SUBSCR/i.test(t) ? null : /JRS|JUROS|JCP/i.test(t) ? 'JCP' : /RESTIT/i.test(t) ? 'Restituição de capital' : /REND/i.test(t) ? 'Rendimento' : /DIVID/i.test(t) ? 'Dividendo' : 'Provento');
const AUMENTO = /aumento d[eo] capital|aumento do capital social/i;

function lerCsv(zip, padrao) {
  if (!fs.existsSync(zip)) return null;
  let membros;
  try { membros = execFileSync('unzip', ['-Z1', zip]).toString().split('\n').filter(Boolean); } catch { return null; }
  const membro = membros.find((m) => padrao.test(m));
  if (!membro) return null;
  const texto = execFileSync('unzip', ['-p', zip, membro], { maxBuffer: 1024 * 1024 * 1024 }).toString('latin1');
  const linhas = texto.split(/\r?\n/);
  const cab = linhas[0].split(';');
  const idx = Object.fromEntries(cab.map((k, j) => [k, j]));
  return { idx, linhas: linhas.slice(1) };
}

function principal() {
  const agora = new Date().toISOString();
  const ANO = Number(agora.slice(0, 4));
  const universo = JSON.parse(fs.readFileSync(path.join(CACHE, 'universo.json'), 'utf8'));
  const empresas = Object.values(universo.empresas || {}).filter((e) => e.cnpj && e.tipo !== 'bdr' && !e.sucedidaPor);
  const porCnpj = new Map(empresas.map((e) => [chave(e.cnpj), { e, f: [], c: [], rel: new Map(), ent: new Map(), mesFim: null }]));

  // 1. IPE: fatos relevantes, avisos e comunicados de aumento de capital, e os releases de resultado.
  let ipeAte = null;
  for (let ano = 2003; ano <= ANO; ano++) {
    const csv = lerCsv(path.join(CACHE, `cvm_ipe_${ano}.zip`), /^ipe_cia_aberta_\d{4}\.csv$/);
    if (!csv) continue;
    const { idx } = csv;
    for (const ln of csv.linhas) {
      if (!ln) continue;
      const c = ln.split(';');
      const alvo = porCnpj.get(chave(c[idx.CNPJ_Companhia]));
      if (!alvo) continue;
      const d = c[idx.Data_Entrega];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) continue;
      if (!ipeAte || d > ipeAte) ipeAte = d;
      const cat = c[idx.Categoria]; const tipo = c[idx.Tipo] || ''; const assunto = c[idx.Assunto] || '';
      const l = link(c[idx.Link_Download]);
      if (cat === 'Fato Relevante') alvo.f.push([d, frase(assunto) || 'Fato relevante', l]);
      else if ((cat === 'Aviso aos Acionistas' || cat === 'Comunicado ao Mercado') && (AUMENTO.test(tipo) || AUMENTO.test(assunto))) {
        alvo.c.push([d, frase(AUMENTO.test(assunto) ? assunto : tipo) || 'Aumento de capital', l]);
      } else if (cat === 'Dados Econômico-Financeiros' && tipo === 'Press-release') {
        const ref = c[idx.Data_Referencia];
        const atual = alvo.rel.get(ref);
        if (/^\d{4}-\d{2}-\d{2}$/.test(ref || '') && (!atual || d < atual.d)) alvo.rel.set(ref, { d, l });
      }
    }
  }

  // 2. ITR e DFP: a primeira entrega de cada período; o mês do fim do exercício sai da DFP.
  let entregaAte = null;
  for (let ano = 2010; ano <= ANO; ano++) {
    for (const doc of ['ITR', 'DFP']) {
      const csv = lerCsv(path.join(CACHE, `cvm_${doc.toLowerCase()}_${ano}.zip`), new RegExp(`^${doc.toLowerCase()}_cia_aberta_\\d{4}\\.csv$`));
      if (!csv) continue;
      const { idx } = csv;
      for (const ln of csv.linhas) {
        if (!ln) continue;
        const c = ln.split(';');
        const alvo = porCnpj.get(chave(c[idx.CNPJ_CIA]));
        if (!alvo) continue;
        const ref = c[idx.DT_REFER]; const d = c[idx.DT_RECEB];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ref || '') || !/^\d{4}-\d{2}-\d{2}$/.test(d || '')) continue;
        if (!entregaAte || d > entregaAte) entregaAte = d;
        if (doc === 'DFP') alvo.mesFim = ref.slice(5, 7);
        const atual = alvo.ent.get(ref);
        if (!atual || d < atual.d) alvo.ent.set(ref, { d, doc: atual?.doc === 'DFP' ? 'DFP' : doc });
        else if (doc === 'DFP') atual.doc = 'DFP';
      }
    }
  }

  // 3. Preço longo (os eventos que o gráfico aplicou) e proventos.
  const longo = JSON.parse(fs.readFileSync(path.join(CACHE, 'historico-precos.json'), 'utf8'));
  const proventos = JSON.parse(fs.readFileSync(path.join(CACHE, 'simulador-proventos.json'), 'utf8')).series || {};

  const nova = path.join(CACHE, '.historico-eventos-nova');
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  let gravadas = 0; let iguais = 0; let bytes = 0;
  const conta = { f: 0, r: 0, c: 0, d: 0, des: 0 };
  for (const { e, f, c, rel, ent, mesFim } of porCnpj.values()) {
    const unico = (lista) => {
      const vistos = new Set();
      return lista.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
        .filter((x) => { const k = `${x[0]}|${x[1].toLowerCase()}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
    };
    const r = [...ent.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([ref, x]) => {
      const release = rel.get(ref);
      const d = release && release.d < x.d && Date.parse(x.d) - Date.parse(release.d) < 15 * 864e5 ? release.d : x.d;
      return [d, rotuloResultado(ref, x.doc, mesFim || '12'), release?.l || null];
    });
    const papeis = {};
    for (const t of [...new Set([e.ticker, ...(e.tickers || [])].filter(Boolean))]) {
      const serie = longo.series?.[t];
      const ajustes = ajustesDoPapel(longo.datas, serie);
      const des = ajustes.map((a) => [a.d, a.rotulo]);
      // Provento na escala de hoje: cada evento com data ex DEPOIS da data com multiplica o valor pela razão.
      const inicio = serie ? longo.datas[serie.i] : null;
      const pv = proventos[t];
      const d = [];
      if (pv?.d?.length) {
        pv.d.forEach((dc, k) => {
          const nome = NOME_PROVENTO(pv.t?.[k] || '');
          const v = pv.v?.[k];
          if (!nome || !fin(v) || v <= 0 || (inicio && dc < inicio)) return;
          const escala = ajustes.filter((a) => a.d > dc).reduce((s, a) => s * a.r, 1);
          d.push([dc, Number((v * escala).toPrecision(6)), nome]);
        });
      }
      if (des.length || d.length) papeis[t] = { ...(des.length ? { c: des } : {}), ...(d.length ? { d: d.sort((a, b) => a[0].localeCompare(b[0])) } : {}) };
      conta.des += des.length; conta.d += d.length;
    }
    const corpo = {
      prefixo: e.prefixo,
      ate: { ipe: ipeAte, entregas: entregaAte },
      f: unico(f),
      r,
      c: unico(c),
      papeis,
    };
    conta.f += corpo.f.length; conta.r += r.length; conta.c += corpo.c.length;
    if (!corpo.f.length && !r.length && !corpo.c.length && !Object.keys(papeis).length) continue;
    let geradoEm = agora;
    const anterior = path.join(PUBLICO, `${e.prefixo}.json`);
    if (fs.existsSync(anterior)) {
      try {
        const { geradoEm: g, ...resto } = JSON.parse(fs.readFileSync(anterior, 'utf8'));
        if (JSON.stringify(resto) === JSON.stringify(corpo)) { geradoEm = g; iguais += 1; }
      } catch { /* ilegível: grava o novo */ }
    }
    const texto = JSON.stringify({ geradoEm, ...corpo });
    fs.writeFileSync(path.join(nova, `${e.prefixo}.json`), texto);
    bytes += texto.length;
    gravadas += 1;
  }
  if (gravadas < 100) throw new Error(`só ${gravadas} empresas com evento: a pasta de antes fica`);
  // Troca no fim: carga que cai no meio deixa a pasta da noite anterior inteira.
  const velha = path.join(CACHE, '.historico-eventos-velha');
  fs.rmSync(velha, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(PUBLICO), { recursive: true });
  if (fs.existsSync(PUBLICO)) fs.renameSync(PUBLICO, velha);
  fs.renameSync(nova, PUBLICO);
  fs.rmSync(velha, { recursive: true, force: true });
  console.log(`resumo: ${gravadas} empresas em historico/eventos/ (${iguais} sem mudança, ${(bytes / 1e6).toFixed(1)} MB) · IPE até ${ipeAte} · entregas até ${entregaAte} · ${conta.f} fatos relevantes, ${conta.r} resultados, ${conta.c} aumentos de capital, ${conta.des} desdobramentos/grupamentos/bonificações, ${conta.d} datas com`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
