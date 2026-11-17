// Leitor do Excel "Posição Consolidada" da XP, em código: o formato é fixo, então ler com o modelo
// seria pagar para adivinhar o que dá para ler exato. Sai no mesmo formato da leitura pelo modelo
// (api/_bwp-leitura.js) e passa pela mesma conferência.
//
// As categorias da XP ("Renda Fixa > Pós-Fixada", "Fundos de Investimento") NÃO viram classe: a
// classe é a BW, decidida aqui pela regra da SKILL.md §Agente 1. Seção que este leitor não conhece
// devolve null, e o arquivo inteiro vai para o modelo: melhor pagar a leitura que inventar classe.
//
// Formato conferido em 05/11/2026 num arquivo real (conta 336122): título "XP" e "Conta: N |
// DD/MM/AAAA" na 1ª linha, "Este é o seu patrimônio" com o total embaixo, e blocos "98,4%|Renda
// Fixa" (categoria, valor na última coluna) seguidos de "98,40%|Pós-Fixada<TAB>colunas" e linhas.

import { lerTaxa } from '../app/js/taxa.js';

const fin = Number.isFinite;
const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const RE_SECAO = /^\s*[\d.,]+\s*%\s*\|\s*(.+)$/;

/** "R$ 1.082.984,76" → 1082984.76; "1551956.58516113" (número cru do Excel) → como está. */
export function numeroXp(t) {
  const s = String(t ?? '').replace(/R\$|US\$|\s/g, '');
  if (!s || s === '-') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const v = Number(s.replace(/\./g, '').replace(',', '.'));
  return fin(v) ? v : null;
}
const dataXp = (t) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(t || '')); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

export function indexador(taxa) {
  const t = norm(taxa);
  if (/ipca|ima-b|igpm|igp-m/.test(t)) return 'IPCA+';
  if (/cdi|selic|di\b/.test(t)) return /\+/.test(t) ? 'CDI+' : 'CDI%';
  if (/%/.test(t)) return 'Pré';
  return null;
}
const CLASSE_DO_INDEXADOR = { 'CDI%': 'RF Pós-fixada', 'CDI+': 'RF Pós-fixada', 'IPCA+': 'RF Inflação', 'Pré': 'RF Pré' };

/** Título de renda fixa: "LCI CEF - OUT/2027" → subclasse LCI, emissor CEF. */
function tituloRf(nome) {
  const m = /^(LCI|LCA|CDB|LC|LF|LFS|RDB|CRI|CRA|DEB|DEBENTURE|NTN-?B|NTN-?F|LTN|LFT|TESOURO)\b\.?\s*(.*?)(?:\s+-\s+.*)?$/i.exec(String(nome || '').trim());
  if (!m) return null;
  const tipo = m[1].toUpperCase().replace('-', '');
  const resto = m[2].replace(/\s+S\.?A\.?$/i, '').trim();
  if (['NTNB', 'NTNF', 'LTN', 'LFT', 'TESOURO'].includes(tipo)) return { subclasse: 'Título público', emissor: 'Tesouro Nacional', emissorTipo: 'soberano' };
  if (tipo === 'LC') return { subclasse: 'LC', emissor: resto, emissorTipo: 'financeira' };
  if (tipo === 'CRI' || tipo === 'CRA') return { subclasse: tipo, emissor: resto, emissorTipo: 'securitizadora' };
  if (tipo === 'DEB' || tipo === 'DEBENTURE') return { subclasse: 'Deb', emissor: resto, emissorTipo: 'empresa' };
  return { subclasse: tipo === 'LFS' ? 'LF' : tipo, emissor: resto, emissorTipo: 'banco' };
}

/** Classe BW de cada seção da XP. null = seção desconhecida (o arquivo vai para o modelo). */
function classeDaSecao(categoria, sub, nome, taxa) {
  const c = norm(categoria); const s = norm(sub); const n = norm(nome);
  if (/^renda fixa|^tesouro|^titulos publicos/.test(c)) {
    const t = tituloRf(nome);
    if (!t) return null;
    const ix = indexador(taxa) || (/pos/.test(s) ? 'CDI%' : /infla|ipca/.test(s) ? 'IPCA+' : /pre/.test(s) ? 'Pré' : null);
    if (/selic|lft/.test(n)) return { ...t, classe: 'RF Pós-fixada', indexador: 'CDI%' };
    if (!ix) return null;
    return { ...t, classe: CLASSE_DO_INDEXADOR[ix], indexador: ix };
  }
  if (/^fundos de investimento|^fundos$/.test(c)) {
    const base = { subclasse: 'Fundo', emissor: nome, emissorTipo: 'gestora' };
    if (/previd/.test(s)) return { ...base, subclasse: 'Prev', classe: 'Previdência' };
    if (/multimercado/.test(s)) return { ...base, classe: 'Multimercados' };
    if (/acoes/.test(s)) return { ...base, classe: /dividend|defensiv/.test(n) ? 'RV Conservadora' : 'RV Agressiva' };
    if (/renda fixa|credito privado|referenciado|\bdi\b/.test(s)) {
      const cl = /infla|ipca/.test(s) ? 'RF Inflação' : /pre-?fixad|prefixad/.test(s) ? 'RF Pré' : 'RF Pós-fixada';
      return { ...base, classe: cl, indexador: cl === 'RF Pós-fixada' ? 'CDI%' : cl === 'RF Inflação' ? 'IPCA+' : 'Pré' };
    }
    if (/cambial|exterior|internacional/.test(s)) return { ...base, classe: /acoes|equity/.test(n) ? 'RV Exterior' : 'RF Exterior' };
    return null;
  }
  // Classe própria desde a Revisão 2 (a análise reclassifica pela carta usada, D5). A planilha da XP não diz a
  // sub-classe (Tijolo, Papel...): fica a confirmar, e a Fase 1 pergunta (Regras da casa §3).
  if (/^fundos imobiliarios|^fii/.test(c)) return { subclasse: 'FII', classe: 'Fundos Imobiliários', subclasseFii: '[A CONFIRMAR]', emissorTipo: 'gestora' };
  if (/^acoes|^renda variavel/.test(c) && !/fii|imobili/.test(s)) return { subclasse: 'Ação', classe: 'RV Conservadora', emissorTipo: 'empresa' };
  if (/^previdencia/.test(c)) return { subclasse: 'Prev', classe: 'Previdência', emissorTipo: 'gestora', emissor: nome };
  if (/^coe/.test(c)) return { subclasse: 'COE', classe: 'Alternativos', emissorTipo: 'banco' };
  if (/^cripto/.test(c)) return { subclasse: 'Cripto', classe: 'Alternativos', emissorTipo: 'n_a' };
  return null;
}

const coluna = (cab, ...nomes) => cab.findIndex((h) => nomes.some((n) => norm(h) === norm(n) || norm(h).startsWith(norm(n))));

/** Abas do .xlsx (api/_planilha.js) → leitura no formato do modelo, ou null se não for a XP. */
export function lerPlanilhaXp(abas) {
  const aba = abas.find((a) => norm(a.linhas[0]?.[0]) === 'xp' && a.linhas.some((l) => /^este e o seu patrimonio$/.test(norm(l[0]))));
  if (!aba) return null;
  const L = aba.linhas;
  const cabTotal = L.findIndex((l) => /^este e o seu patrimonio$/.test(norm(l[0])));
  const totalFonte = numeroXp(L[cabTotal + 1]?.[0]);
  const dataExtrato = dataXp(L[0].find((x) => /Conta:/i.test(x)));
  const posicoes = []; const avisos = [];
  let categoria = null; let sub = null; let cab = null;
  for (const l of L.slice(cabTotal + 2)) {
    if (/^saldo (projetado|disponivel)/.test(norm(l[0]))) { cab = null; continue; }
    const secao = RE_SECAO.exec(l[0] || '');
    if (secao) {
      const titulos = l.slice(1).filter((x) => x && !/^R\$/.test(x));
      if (titulos.length) { sub = secao[1].trim(); cab = l; } else { categoria = secao[1].trim(); sub = null; cab = null; }
      continue;
    }
    if (!cab || !l[0]) continue;
    const iPos = coluna(cab, 'Posição a mercado', 'Posição');
    const iAplic = coluna(cab, 'Valor aplicado');
    const iVenc = coluna(cab, 'Vencimento');
    const iTaxa = coluna(cab, 'Taxa');
    const iQtd = coluna(cab, 'Qtd. cotas', 'Quantidade', 'Qtd');
    const iPm = coluna(cab, 'Preço médio');
    const nome = l[0].trim();
    const cl = classeDaSecao(categoria, sub, nome, iTaxa >= 0 ? l[iTaxa] : '');
    if (!cl) return null; // seção que o leitor não conhece: o arquivo vai para o modelo
    const valor = numeroXp(l[iPos]);
    if (!fin(valor)) return null;
    const venc = iVenc >= 0 ? dataXp(l[iVenc]) : null;
    const p = {
      descricao: nome, moeda: 'BRL', classe: cl.classe, subclasse: cl.subclasse, emissor: cl.emissor || null, emissorTipo: cl.emissorTipo,
      ticker: ['Ação', 'FII'].includes(cl.subclasse) ? nome.split(/\s/)[0].toUpperCase() : null, gestora: null,
      quantidade: iQtd >= 0 ? numeroXp(l[iQtd]) : null, precoMedio: iPm >= 0 ? numeroXp(l[iPm]) : null,
      valor, aplicado: iAplic >= 0 ? numeroXp(l[iAplic]) : null,
      vencimento: venc ? venc.slice(0, 7) : 'n_a',
      // Título bancário só no vencimento; ação e FII em D+2; título público em D+1 marcado a mercado.
      liquidez: cl.subclasse === 'Título público' ? 'D+1' : ['Ação', 'FII'].includes(cl.subclasse) ? 'D+2' : cl.subclasse === 'Fundo' || cl.subclasse === 'Prev' ? '' : /liquidez diaria/.test(norm(nome)) ? 'D+0' : 'no_venc',
      indexador: cl.indexador || null, taxa: iTaxa >= 0 ? lerTaxa(l[iTaxa], cl.indexador)?.taxa ?? null : null, domicilio: 'BR', taxaAdm: null, flags: [], evidencia: l.filter(Boolean).join(' | '),
    };
    if (cl.subclasse === 'Título público') p.marcadoMercado = true;
    posicoes.push(p);
  }
  if (!posicoes.length) return null;
  return { custodia: 'XP Investimentos', dataExtrato, totalFonte, posicoes, avisos, perguntas: [], leitor: 'XP (código)' };
}
