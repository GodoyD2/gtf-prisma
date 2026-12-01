// Carta Macro automática da BW: as regras puras do comando scripts/bw-auto.mjs (testes em tests/bw-auto.test.mjs).
//
// O Apps Script do Comitê (scripts/bw-comite-apps-script.gs, instalado na conta da BW) copia as anotações do Gemini, a
// transcrição e a apresentação de cada reunião para a pasta "Prisma · Comitê BW" do Drive, que o Mac sincroniza. Aqui
// se lê o que ele gravou, se escolhe a reunião da BW (a mesma pasta recebe a reunião de outras mesas), se monta a
// transcrição e as notas que a carta recebe, se escolhe o painel com o fechamento do mês e se confere a carta pronta
// contra vazamento de nome e de assunto interno. Nada aqui lê disco, rede ou relógio: o comando passa tudo.

import { temPregao } from './_feriados-b3.mjs';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
export const nomeDoMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
export const diaBr = (iso) => (RE_DIA.test(iso || '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso || 'sem data');

/** Sem acento e em minúsculas: "Comitê" e "COMITE" são a mesma palavra para os filtros. */
export const dobrar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ------------------------------------------------------------------ capturas do Comitê

// `AAAA-MM-DD tipo - título curto.txt`. Os arquivos gravados antes de o título entrar no nome não têm o sufixo.
const RE_NOME = /^(\d{4}-\d{2}-\d{2}) (anotacoes|transcricao|apresentacao)(?: - (.+?))?\.txt$/;

export function lerNomeDaCaptura(nome) {
  const m = String(nome || '').normalize('NFC').match(RE_NOME);
  return m ? { data: m[1], tipo: m[2], titulo: m[3] || '' } : null;
}

/**
 * Uma captura: primeira linha o nome do documento original, segunda o link, linha em branco e o texto. Documento com
 * abas vem com `## <título da aba>` antes de cada uma (as anotações do Gemini trazem a transcrição numa aba própria);
 * apresentação vem slide a slide (`--- Slide N`) e fica numa aba só. Arquivo com outro nome (passado à mão) tem a data
 * e o tipo lidos do título original.
 */
export function lerCaptura(texto, nome = '') {
  const doNome = lerNomeDaCaptura(nome);
  const t = String(texto ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').normalize('NFC');
  const linhas = t.split('\n');
  const original = (linhas[0] || '').trim();
  const link = /^https?:\/\//.test((linhas[1] || '').trim()) ? linhas[1].trim() : '';
  const corpo = linhas.slice(link ? 2 : 1).join('\n');
  const dataOriginal = original.match(/(\d{4})[/-](\d{2})[/-](\d{2})/);
  const meta = doNome || {
    data: dataOriginal ? `${dataOriginal[1]}-${dataOriginal[2]}-${dataOriginal[3]}` : null,
    tipo: /apresenta|--- slide/i.test(original + corpo.slice(0, 200)) ? 'apresentacao' : /transcri|transcript/i.test(original) ? 'transcricao' : 'anotacoes',
    titulo: '',
  };
  let abas;
  if (meta.tipo === 'apresentacao') abas = [{ titulo: 'Apresentação', texto: corpo.trim() }];
  else {
    abas = [];
    let atual = { titulo: '', linhas: [] };
    for (const l of corpo.split('\n')) {
      const m = l.match(/^## (.{1,80})$/);
      if (m) { abas.push(atual); atual = { titulo: m[1].trim(), linhas: [] }; } else atual.linhas.push(l);
    }
    abas.push(atual);
    abas = abas.map((a) => ({ titulo: a.titulo, texto: a.linhas.join('\n').trim() }));
  }
  return { ...meta, nome: String(nome || '').normalize('NFC'), original, link, abas: abas.filter((a) => a.texto) };
}

/**
 * Reunião do Comitê da BW: o título (o do arquivo ou o do documento original) diz Comitê E BW. A mesma pasta recebe o
 * comitê de outras mesas: em 23/11/2026 chegou um "Comitê de Investimentos" que era da GTF, sem BW no nome, e a
 * "Weekly - BW" não é comitê. Na dúvida fica de fora, e o comando diz por quê; quem tiver certeza passa o arquivo.
 */
export function ehDoComite(c) {
  const t = dobrar(`${c?.titulo || ''} ${c?.original || ''}`);
  return /comit/.test(t) && /\bbw\b|brazil wealth/.test(t);
}

/**
 * A reunião: a mais recente da BW (ou a da data pedida), com tudo o que veio dela no mesmo dia. A data da reunião vem
 * das anotações e da transcrição; a apresentação só acompanha.
 */
export function escolherReuniao(capturas, comite = null) {
  const ignoradas = [];
  const daBw = [];
  for (const c of capturas) {
    if (!c.data) ignoradas.push({ nome: c.nome, motivo: 'sem data no nome nem no título' });
    else if (!ehDoComite(c)) ignoradas.push({ nome: c.nome, motivo: 'não é do Comitê da BW (o título precisa dizer Comitê e BW)' });
    else daBw.push(c);
  }
  const datas = [...new Set(daBw.filter((c) => c.tipo !== 'apresentacao').map((c) => c.data))].sort();
  const data = comite ? (datas.includes(comite) ? comite : null) : datas[datas.length - 1] || null;
  for (const c of daBw) if (c.data !== data) ignoradas.push({ nome: c.nome, motivo: `reunião de outra data (${diaBr(c.data)})` });
  return { data, capturas: data ? daBw.filter((c) => c.data === data) : [], ignoradas, datas };
}

const AVISO_GEMINI = 'gerado pelo Gemini a partir da mesma reunião; pode errar nome e número: na divergência, vale a transcrição';

/**
 * Transcrição e notas da carta. A transcrição é a aba "Transcrição" das anotações do Gemini ou o documento de
 * transcrição; havendo as duas, a mais longa (a outra é cópia). O resto (o resumo do Gemini, a apresentação da reunião)
 * vai nas notas, cada parte dizendo de onde veio. Sem transcrição a carta não sai: o resumo do Gemini perde as falas
 * que justificam cada score. `semTranscricao` aceita só o resumo, quando não houver outro jeito.
 */
export function insumosDaReuniao(capturas, { semTranscricao = false } = {}) {
  const avisos = [];
  const candidatas = [];
  const outras = [];
  const decks = [];
  for (const c of capturas) {
    if (c.tipo === 'apresentacao') { decks.push(c); continue; }
    for (const a of c.abas) {
      if (c.tipo === 'transcricao' || /transcri|transcript/i.test(a.titulo)) candidatas.push({ c, a });
      else outras.push({ c, a });
    }
  }
  candidatas.sort((x, y) => y.a.texto.length - x.a.texto.length);
  const [principal, ...copias] = candidatas;
  for (const x of copias) avisos.push(`transcrição repetida em "${x.c.nome}"${x.a.titulo ? ` (aba ${x.a.titulo})` : ''}: vale a mais longa`);
  const blocos = [
    ...outras.map(({ c, a }) => `RESUMO DO GOOGLE MEET (${a.titulo || 'anotações'}; ${AVISO_GEMINI})\n\n${a.texto}`),
    ...decks.map((c) => `APRESENTAÇÃO DA REUNIÃO (texto dos slides de "${c.original || c.nome}")\n\n${c.abas.map((a) => a.texto).join('\n\n')}`),
  ].filter((b) => b.trim());
  let transcricao;
  if (principal) transcricao = { nome: `${principal.c.original || principal.c.nome}${principal.a.titulo ? ` · ${principal.a.titulo}` : ''}`, texto: principal.a.texto };
  else if (semTranscricao && outras.length) {
    transcricao = { nome: `${outras[0].c.original || outras[0].c.nome} (resumo do Gemini, sem transcrição)`, texto: outras.map(({ a }) => a.texto).join('\n\n') };
    avisos.push('sem transcrição: a carta sai do resumo do Gemini, que não traz as falas');
    return { transcricao, notas: decks.length ? blocos.slice(outras.length).join('\n\n---\n\n') : '', avisos };
  } else {
    throw Object.assign(new Error('A reunião não tem transcrição (nem aba "Transcrição" nas anotações, nem documento de transcrição). Ative a transcrição no Meet ou rode com --sem-transcricao.'), { status: 400 });
  }
  return { transcricao, notas: blocos.join('\n\n---\n\n'), avisos };
}

// ------------------------------------------------------------------ sigilo

export { participantesDaTranscricao, TERMOS_DA_CASA, termosDeSigilo, lerListaPrivada, textoVisivel, varrerSigilo, contarVerificar } from '../api/_bw-sigilo.js';

// ------------------------------------------------------------------ painel

const MES_ANTERIOR = (mes) => { const [a, m] = mes.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };

/** A data dos números do painel: a da curva da ANBIMA, que é o último dado a sair no dia; sem ela, a referência. */
export const dataDosDados = (p) => p?.juros?.curvaAtual?.data || p?.referencia || null;

export function ultimoPregaoDoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  for (let d = new Date(Date.UTC(a, m, 0)).getUTCDate(); d >= 1; d--) {
    const dia = `${mes}-${String(d).padStart(2, '0')}`;
    if (temPregao(dia)) return dia;
  }
  return null;
}

/** A carta de um mês sai com os números do fechamento do mês anterior (a de novembro de 2026, com os de 30/10). */
export const dataAlvoDosDados = (mes) => ultimoPregaoDoMes(MES_ANTERIOR(mes));

/** Entre os painéis à mão (o do cache do Mac, o publicado no Supabase), o de dado mais novo; empate, o gerado por último. */
export function painelMaisNovo(candidatos) {
  const validos = (candidatos || []).filter((c) => c?.painel && dataDosDados(c.painel));
  const gerado = (p) => String(p.geradoEm || p.publicadoEm || '');
  validos.sort((a, b) => dataDosDados(b.painel).localeCompare(dataDosDados(a.painel)) || gerado(b.painel).localeCompare(gerado(a.painel)));
  return validos[0] || null;
}

// ------------------------------------------------------------------ documento

const FONTES = 'https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Fraunces:ital,opsz,wght@1,9..144,600;1,9..144,700;1,9..144,800&display=swap';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A página que o Chrome imprime: o mesmo documento e as mesmas regras de página do botão "Baixar PDF" da tela
 * (app/js/views/bw-carta.js), num arquivo só. As funções do documento entram por parâmetro porque o módulo delas é do
 * navegador e o comando o carrega com o cuidado que ele pede.
 */
export function htmlDaCarta({ carta, grupos, ordem, definicoes }, { documentoDaCarta, rodapeDaCarta, paginasNomeadas, PAGINA_ESCURA, css, titulo }) {
  const corpo = documentoDaCarta({ ...carta, definicoes }, grupos, ordem);
  return paginaParaImprimir({ titulo, css, rodape: rodapeDaCarta(carta), paginas: `${paginasNomeadas(carta)} ${PAGINA_ESCURA}`, corpo });
}

/** O HTML que o Chrome imprime: fontes da carta, a regra geral do @page com o rodapé e as páginas nomeadas depois dela. */
export function paginaParaImprimir({ titulo, css, rodape, paginas, corpo }) {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONTES}" rel="stylesheet">
<style>
${css}
:root { color-scheme: light; }
html, body { margin: 0; padding: 0; background: #fff; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@page { size: A4; margin: 19mm 15mm 17mm; ${rodape} }
${paginas}
</style></head>
<body><div class="bwd-folha rel-impressao">${corpo}</div></body></html>`;
}
