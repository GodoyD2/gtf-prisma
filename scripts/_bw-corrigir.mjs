// Correção de uma Carta Macro já redigida, sem chamar o modelo: o que a revisão pediu, escrito num arquivo de
// correções (o da carta real fica em dados/bw-privado/, fora do git) e aplicado pelo mesmo caminho do "Salvar" da tela
// (editarGrupo no api/_bw-carta.js): grupo marcado como editado e os números trocados herdando a origem do que estava
// na mesma posição (herdarDeclaracoes). A herança compara campo com campo, então as mudanças de estrutura (mover,
// inserções), que deslocam os campos, vêm DEPOIS dela.
//
// Toda troca exige o trecho de origem uma vez só na seção: se o texto mudou desde a revisão, a correção para com o nome
// dela em vez de cair no lugar errado. Puro: ler e gravar ficam em scripts/bw-corrigir.mjs. Testes em
// tests/bw-corrigir.test.mjs.

import { extrairNumeros } from '../api/_bw-verificar.js';
import { TIPOS_DE_BLOCO } from '../api/_bw-prompts.js';
import { herdarDeclaracoes } from '../api/_bw-carta.js';

export const OPERACOES = ['trocas', 'definir', 'declaracoes', 'pendencias', 'projecoes', 'pauta', 'mover', 'insercoes'];
export const ORIGENS = ['painel', 'conta', 'comite', 'transcricao', 'pesquisa', 'notas', 'carta_anterior', 'estrutural'];
const CHAVES = new Set(['mes', 'descricao', 'nota', ...OPERACOES]);
const PEDEM = { painel: 'ref', comite: 'ref', conta: 'conta', transcricao: 'citacao', pesquisa: 'citacao', notas: 'citacao', carta_anterior: 'citacao' };

export class ErroDeCorrecao extends Error {}
const erro = (msg) => new ErroDeCorrecao(msg);
const texto = (v) => typeof v === 'string';
const cheio = (v) => texto(v) && v.trim().length > 0;
const contar = (onde, de) => (texto(onde) && de ? onde.split(de).length - 1 : 0);

/** Recusa o arquivo inteiro antes de mexer em qualquer coisa: chave desconhecida, operação sem id, id repetido. */
export function validarCorrecoes(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw erro('O arquivo de correções tem de ser um objeto JSON.');
  for (const k of Object.keys(c)) if (!CHAVES.has(k)) throw erro(`Chave desconhecida no arquivo de correções: "${k}". Valem: ${[...CHAVES].join(', ')}.`);
  if (c.mes !== undefined && !/^\d{4}-\d{2}$/.test(String(c.mes))) throw erro(`"mes" tem de ser AAAA-MM; veio "${c.mes}".`);
  const ids = new Set();
  for (const op of OPERACOES) {
    if (c[op] === undefined) continue;
    if (op === 'pendencias') {
      if (!c[op] || typeof c[op] !== 'object' || Array.isArray(c[op])) throw erro('"pendencias" é um objeto { grupo: [textos] }.');
      for (const [g, lista] of Object.entries(c[op])) {
        if (!Array.isArray(lista) || !lista.every(texto)) throw erro(`pendencias.${g} tem de ser uma lista de textos.`);
      }
      continue;
    }
    if (!Array.isArray(c[op])) throw erro(`"${op}" tem de ser uma lista.`);
    for (const item of c[op]) {
      if (!item || typeof item !== 'object' || !cheio(item.id)) throw erro(`Item de "${op}" sem "id": ${JSON.stringify(item).slice(0, 120)}`);
      if (ids.has(item.id)) throw erro(`O id "${item.id}" aparece duas vezes no arquivo.`);
      ids.add(item.id);
    }
  }
  return c;
}

/** Os campos de texto de uma seção, com o mesmo rótulo que a conferência usa ("bloco 3 titulo", "bloco 3"). */
function camposDaSecao(s) {
  const campos = [{ onde: 'manchete', ler: () => s.manchete, gravar: (v) => { s.manchete = v; } }];
  (s.blocos || []).forEach((b, i) => {
    campos.push({ onde: `bloco ${i + 1} titulo`, ler: () => b.titulo, gravar: (v) => { b.titulo = v; } });
    campos.push({ onde: `bloco ${i + 1}`, ler: () => b.texto, gravar: (v) => { b.texto = v; } });
  });
  return campos;
}

function acharSecao(grupos, secaoId, grupoDeclarado, id) {
  if (!cheio(secaoId)) throw erro(`${id}: falta "secao".`);
  for (const [g, p] of Object.entries(grupos)) {
    const secao = (p?.secoes || []).find((s) => s.id === secaoId);
    if (!secao) continue;
    if (grupoDeclarado && grupoDeclarado !== g) throw erro(`${id}: a seção "${secaoId}" é do grupo "${g}", não de "${grupoDeclarado}".`);
    return { grupo: g, secao };
  }
  throw erro(`${id}: a seção "${secaoId}" não existe nesta carta.`);
}

/** O bloco cujo título contém o trecho, um só na seção. */
function acharBloco(secao, trecho, id, { tipo } = {}) {
  if (!cheio(trecho)) throw erro(`${id}: falta o título do bloco.`);
  const achados = (secao.blocos || []).map((b, i) => [b, i]).filter(([b]) => contar(b.titulo, trecho) > 0);
  if (!achados.length) throw erro(`${id}: nenhum bloco de "${secao.id}" tem "${trecho}" no título.`);
  if (achados.length > 1) throw erro(`${id}: ${achados.length} blocos de "${secao.id}" têm "${trecho}" no título (${achados.map(([, i]) => `bloco ${i + 1}`).join(', ')}). Use um trecho mais longo.`);
  const [bloco, indice] = achados[0];
  if (tipo && bloco.tipo !== tipo) throw erro(`${id}: o bloco "${bloco.titulo}" é do tipo "${bloco.tipo}", não "${tipo}".`);
  return [bloco, indice];
}

/** Um pedaço em volta da mudança, para o relatório mostrar o que mudou sem despejar o parágrafo inteiro. */
export function recorte(antes, depois, folga = 40) {
  const a = String(antes ?? '');
  const d = String(depois ?? '');
  let ini = 0;
  while (ini < a.length && ini < d.length && a[ini] === d[ini]) ini += 1;
  let fa = a.length;
  let fd = d.length;
  while (fa > ini && fd > ini && a[fa - 1] === d[fd - 1]) { fa -= 1; fd -= 1; }
  const de = Math.max(0, ini - folga);
  const pre = de > 0 ? '…' : '';
  return {
    antes: `${pre}${a.slice(de, Math.min(a.length, fa + folga))}${fa + folga < a.length ? '…' : ''}`,
    depois: `${pre}${d.slice(de, Math.min(d.length, fd + folga))}${fd + folga < d.length ? '…' : ''}`,
  };
}

function trocar(secao, { id, de, para }) {
  if (!cheio(de)) throw erro(`${id}: "de" vazio.`);
  if (!texto(para)) throw erro(`${id}: "para" tem de ser texto.`);
  if (de === para) throw erro(`${id}: "de" e "para" são iguais.`);
  const campos = camposDaSecao(secao).map((c) => ({ ...c, vezes: contar(c.ler(), de) })).filter((c) => c.vezes);
  const total = campos.reduce((a, c) => a + c.vezes, 0);
  if (!total) throw erro(`${id}: o trecho não está em "${secao.id}": "${de.slice(0, 90)}${de.length > 90 ? '…' : ''}"`);
  if (total > 1) throw erro(`${id}: o trecho aparece ${total} vezes em "${secao.id}" (${campos.map((c) => `${c.onde}${c.vezes > 1 ? ` ×${c.vezes}` : ''}`).join(', ')}). Use um trecho mais longo.`);
  const [c] = campos;
  const antes = c.ler();
  const depois = antes.replace(de, () => para);
  c.gravar(depois);
  return { onde: c.onde, antes, depois };
}

function declaracaoValida(d) {
  if (!ORIGENS.includes(d.origem)) throw erro(`${d.id}: origem "${d.origem}" não existe. Valem: ${ORIGENS.join(', ')}.`);
  if (!cheio(d.trecho)) throw erro(`${d.id}: falta "trecho".`);
  if (!extrairNumeros(d.trecho)[0]) throw erro(`${d.id}: o trecho "${d.trecho}" não tem número que a conferência leia.`);
  const campo = PEDEM[d.origem];
  if (campo && !cheio(d[campo])) throw erro(`${d.id}: origem "${d.origem}" pede "${campo}".`);
  return { trecho: d.trecho, origem: d.origem, ref: d.ref || '', conta: d.conta || '', citacao: d.citacao || '' };
}

/**
 * Aplica as correções numa cópia da carta. Devolve a carta nova, o relatório linha a linha e o que mudou; não grava.
 * `grupos` é { grupo: payload } com os grupos ativos; `principal` é o payload da edição (projeções e pauta).
 */
export function aplicarCorrecoes({ principal, grupos }, correcoes, { agora = new Date().toISOString(), arquivo = '' } = {}) {
  validarCorrecoes(correcoes);
  if (correcoes.mes && principal?.mes && correcoes.mes !== principal.mes) throw erro(`O arquivo é da carta de ${correcoes.mes}, e a carta lida é de ${principal.mes}.`);
  const p = structuredClone(principal || {});
  const gs = structuredClone(grupos || {});
  const originais = structuredClone(Object.fromEntries(Object.entries(gs).map(([g, x]) => [g, x?.secoes || []])));
  const relatorio = [];
  const mudados = new Set();
  const idsPorGrupo = {};
  const marcar = (g, id) => { mudados.add(g); (idsPorGrupo[g] ||= []).push(id); };
  const textoMudou = new Set();

  // 1. Texto: trocas e campos vazios preenchidos.
  for (const t of correcoes.trocas || []) {
    const { grupo, secao } = acharSecao(gs, t.secao, t.grupo, t.id);
    const r = trocar(secao, t);
    relatorio.push({ id: t.id, op: 'troca', grupo, secao: secao.id, ...r });
    marcar(grupo, t.id);
    textoMudou.add(grupo);
  }
  for (const d of correcoes.definir || []) {
    const { grupo, secao } = acharSecao(gs, d.secao, d.grupo, d.id);
    if (!['texto', 'titulo'].includes(d.campo)) throw erro(`${d.id}: "campo" é "texto" ou "titulo".`);
    if (!cheio(d.para)) throw erro(`${d.id}: "para" vazio.`);
    const [bloco, i] = acharBloco(secao, d.bloco, d.id);
    if (cheio(bloco[d.campo])) throw erro(`${d.id}: o ${d.campo} do bloco ${i + 1} de "${secao.id}" já tem texto; use uma troca.`);
    const antes = bloco[d.campo] || '';
    bloco[d.campo] = d.para;
    relatorio.push({ id: d.id, op: 'definir', grupo, secao: secao.id, onde: d.campo === 'titulo' ? `bloco ${i + 1} titulo` : `bloco ${i + 1}`, antes, depois: d.para });
    marcar(grupo, d.id);
    textoMudou.add(grupo);
  }

  // 2. Origem dos números: as declarações novas na frente (a herança usa a primeira de cada número) e a herança pelo
  //    caminho da tela, contra as seções como estavam antes das trocas.
  const novas = {};
  for (const d of correcoes.declaracoes || []) {
    const grupo = d.secao ? acharSecao(gs, d.secao, d.grupo, d.id).grupo : d.grupo;
    if (!grupo || !gs[grupo]) throw erro(`${d.id}: declaração sem "grupo" ou "secao" que exista.`);
    (novas[grupo] ||= []).push(declaracaoValida(d));
    relatorio.push({ id: d.id, op: 'declaracao', grupo, secao: d.secao || '', onde: d.origem, antes: '', depois: `${d.trecho} ← ${d.ref || d.conta || d.citacao}` });
    marcar(grupo, d.id);
  }
  for (const g of Object.keys(gs)) {
    const atuais = gs[g].numeros || [];
    const lista = [...(novas[g] || []), ...atuais];
    if (textoMudou.has(g)) gs[g].numeros = herdarDeclaracoes(originais[g], gs[g].secoes, lista);
    else if (novas[g]?.length) gs[g].numeros = lista;
  }

  // 3. Estrutura, depois da herança.
  for (const m of correcoes.mover || []) {
    const { grupo, secao } = acharSecao(gs, m.secao, m.grupo, m.id);
    if (!cheio(m.frase)) throw erro(`${m.id}: "frase" vazia.`);
    const [bloco, i] = acharBloco(secao, m.bloco, m.id, { tipo: 'subsecao' });
    const velho = bloco.texto || '';
    bloco.texto = m.frase;
    if (m.manterTexto && cheio(velho)) secao.blocos.splice(i + 1, 0, { tipo: 'paragrafo', titulo: '', texto: velho });
    relatorio.push({ id: m.id, op: 'mover', grupo, secao: secao.id, onde: `bloco ${i + 1}`, antes: velho, depois: m.manterTexto && cheio(velho) ? `${m.frase}  [o texto antigo vira o parágrafo seguinte]` : m.frase });
    marcar(grupo, m.id);
  }
  for (const ins of correcoes.insercoes || []) {
    const { grupo, secao } = acharSecao(gs, ins.secao, ins.grupo, ins.id);
    if (!Array.isArray(ins.blocos) || !ins.blocos.length) throw erro(`${ins.id}: "blocos" vazio.`);
    const blocos = ins.blocos.map((b, k) => {
      if (!TIPOS_DE_BLOCO.includes(b?.tipo)) throw erro(`${ins.id}: bloco ${k + 1} com tipo "${b?.tipo}". Valem: ${TIPOS_DE_BLOCO.join(', ')}.`);
      if (!texto(b.titulo ?? '') || !texto(b.texto ?? '')) throw erro(`${ins.id}: título e texto do bloco ${k + 1} têm de ser texto.`);
      if (!cheio(b.titulo) && !cheio(b.texto)) throw erro(`${ins.id}: bloco ${k + 1} sem título e sem texto.`);
      return { tipo: b.tipo, titulo: b.titulo || '', texto: b.texto || '' };
    });
    const [, i] = acharBloco(secao, ins.depoisDe, ins.id);
    secao.blocos.splice(i + 1, 0, ...blocos);
    relatorio.push({ id: ins.id, op: 'insercao', grupo, secao: secao.id, onde: `depois do bloco ${i + 1}`, antes: '', depois: blocos.map((b) => `[${b.tipo}] ${b.titulo}${b.titulo && b.texto ? ' · ' : ''}${b.texto}`).join('\n') });
    marcar(grupo, ins.id);
  }

  // 4. Pendências do grupo (a lista inteira passa a ser a do arquivo).
  for (const [g, lista] of Object.entries(correcoes.pendencias || {})) {
    if (!gs[g]) throw erro(`pendencias: o grupo "${g}" não existe nesta carta.`);
    relatorio.push({ id: `pendencias.${g}`, op: 'pendencias', grupo: g, secao: '', onde: 'pendencias', antes: (gs[g].pendencias || []).join(' | '), depois: lista.join(' | ') });
    gs[g].pendencias = [...lista];
    marcar(g, `pendencias.${g}`);
  }

  // 5. A edição: projeções e pauta.
  const idsPrincipal = [];
  for (const pr of correcoes.projecoes || []) {
    const achadas = (p.projecoes || []).filter((x) => x.indicador === pr.indicador && String(x.ano) === String(pr.ano));
    if (achadas.length !== 1) throw erro(`${pr.id}: ${achadas.length} projeções de "${pr.indicador}" em ${pr.ano}.`);
    const [x] = achadas;
    if (!Number.isFinite(Number(pr.de)) || !Number.isFinite(Number(pr.para))) throw erro(`${pr.id}: "de" e "para" têm de ser números.`);
    if (Number(x.valor) !== Number(pr.de)) throw erro(`${pr.id}: a projeção está em ${x.valor}, não em ${pr.de}.`);
    const antes = x.valor;
    x.valor = typeof x.valor === 'string' ? String(pr.para) : Number(pr.para);
    relatorio.push({ id: pr.id, op: 'projecao', grupo: '', secao: '', onde: `${pr.indicador} ${pr.ano}`, antes: String(antes), depois: String(x.valor) });
    idsPrincipal.push(pr.id);
  }
  for (const pt of correcoes.pauta || []) {
    if (!cheio(pt.de) || !texto(pt.para) || pt.de === pt.para) throw erro(`${pt.id}: "de" e "para" inválidos.`);
    const subs = (p.pauta?.secoes || []).find((x) => x.secao === pt.secao)?.subsecoes;
    if (!subs) throw erro(`${pt.id}: a pauta não tem a seção "${pt.secao}".`);
    const campos = subs.flatMap((s, k) => [
      { onde: `subseção ${k + 1} título`, ler: () => s.titulo, gravar: (v) => { s.titulo = v; } },
      { onde: `subseção ${k + 1} foco`, ler: () => s.foco, gravar: (v) => { s.foco = v; } },
      ...(s.graficos || []).map((gr, j) => ({ onde: `subseção ${k + 1} gráfico ${j + 1}`, ler: () => gr.titulo, gravar: (v) => { gr.titulo = v; } })),
    ]).map((c) => ({ ...c, vezes: contar(c.ler(), pt.de) })).filter((c) => c.vezes);
    const total = campos.reduce((a, c) => a + c.vezes, 0);
    if (total !== 1) throw erro(`${pt.id}: o trecho aparece ${total} vez(es) na pauta de "${pt.secao}".`);
    const [c] = campos;
    const antes = c.ler();
    c.gravar(antes.replace(pt.de, () => pt.para));
    relatorio.push({ id: pt.id, op: 'pauta', grupo: '', secao: pt.secao, onde: c.onde, antes, depois: c.ler() });
    idsPrincipal.push(pt.id);
  }

  const registro = (ids) => ({ em: agora, origem: 'bw-corrigir', arquivo, ids });
  for (const g of mudados) {
    gs[g] = { ...gs[g], editado: true, editadoEm: agora, ajustesManuais: [...(gs[g].ajustesManuais || []), registro(idsPorGrupo[g])] };
  }
  const principalMudou = idsPrincipal.length > 0;
  const principalNovo = principalMudou ? { ...p, ajustesManuais: [...(p.ajustesManuais || []), registro(idsPrincipal)] } : p;
  return { principal: principalNovo, grupos: gs, relatorio, mudados: [...mudados], principalMudou };
}

// Espelha o normTitulo de app/js/bw-documento.js: é por ele que o gráfico da pauta acha a subseção que o pediu.
const normTitulo = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Gráfico da pauta cuja subseção não existe no texto (com pelo menos um bloco depois do título, como o documento conta)
 * não some: vai para o apêndice da seção. Avisa antes, para a troca de um título não tirar o gráfico do lugar.
 */
export function conferirPauta(principal, grupos) {
  const secoes = Object.values(grupos || {}).flatMap((g) => g?.secoes || []);
  const avisos = [];
  for (const ps of principal?.pauta?.secoes || []) {
    const sec = secoes.find((s) => s.id === ps.secao);
    const vivas = new Set();
    let atual = null;
    let blocos = 0;
    const fechar = () => { if (atual && blocos) vivas.add(normTitulo(atual)); };
    for (const b of sec?.blocos || []) {
      if (b.tipo === 'subsecao') { fechar(); atual = b.titulo; blocos = 0; } else blocos += 1;
    }
    fechar();
    for (const sub of ps.subsecoes || []) {
      if (!(sub.graficos || []).length || vivas.has(normTitulo(sub.titulo))) continue;
      avisos.push({ secao: ps.secao, subsecao: sub.titulo, graficos: sub.graficos.map((g) => g.titulo || ''), motivo: sec ? 'nenhuma subseção do texto tem esse título: o gráfico vai para o apêndice da seção' : 'a seção não está no texto' });
    }
  }
  return avisos;
}

/**
 * Os textos que o leitor vê, campo a campo e com o lugar de cada um: a varredura de nomes aponta o lugar em vez de
 * repetir o trecho, porque o termo da lista de sigilo não se imprime nem no terminal. O foco da pauta não entra: é
 * instrução ao modelo e não sai no documento.
 */
export function camposVisiveis(principal, grupos) {
  const campos = [];
  const por = (local, valor) => { if (cheio(valor)) campos.push({ local, texto: valor }); };
  for (const g of Object.values(grupos || {})) {
    for (const s of g?.secoes || []) {
      por(`${s.id} título`, s.titulo);
      por(`${s.id} manchete`, s.manchete);
      (s.blocos || []).forEach((b, i) => {
        por(`${s.id} bloco ${i + 1} título`, b.titulo);
        por(`${s.id} bloco ${i + 1}`, b.texto);
      });
    }
  }
  por('pauta especial sobretítulo', principal?.pauta?.especial?.sobretitulo);
  for (const ps of principal?.pauta?.secoes || []) {
    (ps.subsecoes || []).forEach((sub, k) => {
      por(`pauta ${ps.secao} subseção ${k + 1}`, sub.titulo);
      (sub.graficos || []).forEach((gr, j) => por(`pauta ${ps.secao} subseção ${k + 1} gráfico ${j + 1}`, gr.titulo));
    });
  }
  return campos;
}

/** Os mesmos textos numa peça só, para a varredura. */
export function textosDaCarta(principal, grupos) {
  return camposVisiveis(principal, grupos).map((c) => c.texto).join('\n');
}

/** Parágrafos acima do limite da voz BW, com o tamanho, para o relatório. */
export function paragrafosLongos(grupos, limite) {
  const longos = [];
  for (const [g, p] of Object.entries(grupos || {})) {
    for (const s of p?.secoes || []) {
      (s.blocos || []).forEach((b, i) => { if ((b.texto || '').length > limite) longos.push({ grupo: g, secao: s.id, onde: `bloco ${i + 1}`, tamanho: b.texto.length }); });
    }
  }
  return longos;
}
