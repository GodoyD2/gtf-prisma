// Sigilo da Carta Macro da BW: quem falou na reunião e o que é assunto interno, para nada disso sair na carta.
//
// Mora em api/ porque a versão para clientes também é gerada pela tela, e a Function não vê scripts/ (o .vercelignore
// tira a pasta do deploy). Os comandos do Mac (scripts/bw-auto.mjs, bw-resumida.mjs, bw-corrigir.mjs) leem daqui pelo
// scripts/_bw-auto.mjs, que reexporta. A lista privada de termos (dados/bw-privado/termos-sigilo.txt) só existe no Mac:
// quem chama diz se a leu. Nada aqui lê disco, rede ou relógio.

/** Sem acento e em minúsculas: "Comitê" e "COMITE" são a mesma palavra para os filtros. */
const dobrar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Rótulo que tem cara de nome e não é: título de aba, de seção do resumo, palavra de transição.
const NAO_SAO_NOMES = new Set(['orador', 'participante', 'participantes', 'resumo', 'observacoes', 'observacao', 'transcricao', 'proximas etapas',
  'detalhes', 'anotacoes', 'pauta', 'nota', 'notas', 'obs', 'ps', 'resultado', 'resultados', 'conclusao', 'decisao', 'decisoes', 'pergunta', 'resposta',
  'exemplo', 'atencao', 'importante', 'objetivo', 'data', 'hora', 'local', 'assunto', 'tema', 'fonte', 'link', 'http', 'https']);
// Palavra que não aparece num nome de gente: "Então assim: ..." é fala, não rótulo de quem falou.
const PALAVRAS_DE_FALA = new Set(['por', 'exemplo', 'entao', 'assim', 'tipo', 'olha', 'bom', 'enfim', 'agora', 'ponto', 'ou', 'seja', 'nao', 'sim',
  'mas', 'que', 'para', 'pra', 'com', 'como', 'isso', 'aqui', 'ai', 'la', 'ja', 'tambem', 'porque', 'quando', 'onde', 'qual', 'quem', 'o', 'a', 'os',
  'as', 'um', 'uma', 'no', 'na', 'em', 'eu', 'ele', 'ela', 'nos', 'voce', 'gente', 'tem', 'foi', 'vai', 'e', 'é', 'se', 'mais', 'muito', 'primeiro',
  'segundo', 'terceiro', 'item', 'slide', 'pagina', 'cenario', 'carta', 'score', 'scores', 'selic', 'ipca', 'cdi']);
const PARTICULAS = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'di', 'du', 'del', 'van', 'von', 'dal', 'della']);
// Sobrenome ou nome que é palavra do português: a carta pode ter "marco fiscal" e "vale" sem ser o nome de ninguém.
const PALAVRAS_COMUNS = new Set(['marco', 'rosa', 'santos', 'costa', 'lima', 'campos', 'franco', 'leal', 'neves', 'paz', 'bueno', 'vale', 'prado',
  'castro', 'rocha', 'ramos', 'reis', 'sales', 'luz', 'cruz', 'monte', 'serra', 'pinto', 'vieira', 'bastos', 'aguiar', 'fontes', 'martins', 'nunes',
  'brasil', 'pereira', 'oliveira', 'carvalho', 'mendes', 'moreira', 'barros', 'freitas', 'batista', 'cunha', 'medeiros', 'teixeira', 'moura',
  'silva', 'souza', 'sousa', 'lopes', 'dias', 'alves', 'gomes', 'ribeiro', 'rodrigues', 'ferreira', 'machado', 'cardoso', 'rocha', 'correia',
  'pires', 'fernandes', 'araujo', 'soares', 'duarte', 'guerra', 'fonseca', 'miranda', 'nogueira', 'andrade', 'borges', 'brito', 'cordeiro',
  'domingos', 'esteves', 'figueiredo', 'flores', 'garcia', 'godoy', 'godoi', 'guimaraes', 'jesus', 'lacerda', 'leite', 'macedo', 'maia', 'matos',
  'melo', 'mello', 'meireles', 'mota', 'peixoto', 'queiroz', 'sampaio', 'siqueira', 'tavares', 'torres', 'vasconcelos', 'xavier', 'paulo', 'bento',
  'cristina', 'cristiano', 'clemente', 'constante', 'firmino', 'inocencio', 'justo', 'pacheco', 'prudente', 'severo', 'vitoria', 'vitor', 'gloria',
  'graca', 'dores', 'fe', 'esperanca', 'caridade', 'alegria', 'sol', 'mar', 'rios', 'vilela', 'villela', 'barbosa', 'bezerra', 'cavalcanti']);

/**
 * Quem falou na reunião, pelas linhas `Nome: fala` da transcrição. O Meet escreve o nome da conta, às vezes todo em
 * minúsculas; por isso a caixa não decide, e decidem a repetição (rótulo de quem fala volta muitas vezes) e as listas
 * de palavras que não são nome.
 */
export function participantesDaTranscricao(texto) {
  const contagem = new Map();
  const re = /^\s*(\p{L}[\p{L}'’.-]*(?:[ \t]+\p{L}[\p{L}'’.-]*){0,5})[ \t]*:[ \t]/u;
  for (const linha of String(texto || '').normalize('NFC').split('\n')) {
    const m = linha.match(re);
    if (!m) continue;
    const nome = m[1].replace(/[.]+$/, '').trim();
    const d = dobrar(nome);
    if (!d || NAO_SAO_NOMES.has(d)) continue;
    const partes = d.split(/\s+/);
    if (partes.some((p) => PALAVRAS_DE_FALA.has(p))) continue;
    const ja = contagem.get(d) || { nome, vezes: 0 };
    ja.vezes += 1;
    contagem.set(d, ja);
  }
  return [...contagem.values()]
    .filter((x) => x.vezes >= (x.nome.includes(' ') ? 2 : 3))
    .sort((a, b) => b.vezes - a.vezes);
}

/** Termos da casa que nunca vão à carta do cliente ('alta') ou que pedem um olho antes ('revisar'). */
export const TERMOS_DA_CASA = [
  { termo: 'The Link', severidade: 'alta' },
  { termo: 'GTF', severidade: 'alta' },
  { termo: 'desafio de opções', severidade: 'alta' },
  { termo: 'pacote de assinatura', severidade: 'alta' },
  { termo: 'Google Meet', severidade: 'alta' },
  { termo: 'transcrição', severidade: 'alta' },
  { termo: 'Gemini', severidade: 'revisar' },
  { termo: 'Prisma', severidade: 'revisar' },
  { termo: 'assinatura', severidade: 'revisar' },
  { termo: 'assinantes', severidade: 'revisar' },
];

/**
 * A lista que a carta pronta não pode conter: o nome de quem falou na reunião (inteiro, e cada parte com quatro letras
 * ou mais, que pede revisão), os termos da casa e a lista privada (nome de cliente, de outra pessoa da equipe, assunto
 * interno), gravada fora do git em dados/bw-privado/termos-sigilo.txt. Parte de nome que é palavra do português
 * ("Marco", "Vale") só pede revisão; e a parte é comparada com acento, para "Marco" não achar "março".
 */
export function termosDeSigilo({ participantes = [], extras = [] } = {}) {
  const lista = [];
  for (const p of participantes) {
    const nome = String(p?.nome ?? p).trim();
    if (!nome) continue;
    const partes = nome.split(/\s+/);
    if (partes.length > 1) lista.push({ termo: nome, severidade: 'alta', origem: 'quem falou na reunião' });
    for (const parte of partes) {
      const d = dobrar(parte);
      if (d.length < 4 || PARTICULAS.has(d)) continue;
      const comum = PALAVRAS_COMUNS.has(d);
      lista.push({ termo: parte, severidade: partes.length === 1 && !comum ? 'alta' : 'revisar', origem: 'quem falou na reunião', exato: true });
    }
  }
  for (const t of TERMOS_DA_CASA) lista.push({ ...t, origem: 'termo da casa' });
  for (const e of extras) {
    const termo = String(e || '').trim();
    if (termo) lista.push({ termo, severidade: 'alta', origem: 'lista privada' });
  }
  const porChave = new Map();
  for (const t of lista) {
    const k = dobrar(t.termo).trim();
    if (!k) continue;
    const ja = porChave.get(k);
    if (!ja || (ja.severidade !== 'alta' && t.severidade === 'alta')) porChave.set(k, t);
  }
  return [...porChave.values()];
}

/** A lista privada: um termo por linha, `#` comenta. */
export function lerListaPrivada(texto) {
  return String(texto || '').normalize('NFC').split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
}

const ENTIDADES = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', middot: '·', ordm: 'º', ordf: 'ª', deg: '°' };

/** O texto que o cliente lê no documento: sem estilo, sem marcação, com as entidades desfeitas. */
export function textoVisivel(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n.toLowerCase()] ?? (n.toLowerCase() === 'amp' ? m : m))
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// Um caractere por um: os índices do texto dobrado são os do texto original, e o trecho mostrado sai do original.
const umSoDobrado = (ch) => (ch.length === 1 ? ((ch.normalize('NFD')[0] || ' ').toLowerCase()[0] || ' ') : '\u0000');
const umSoMinusculo = (ch) => { if (ch.length !== 1) return '\u0000'; const x = ch.toLowerCase(); return x.length === 1 ? x : ch; };
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Onde cada termo aparece no texto, palavra inteira, com até três trechos de contexto. 'alta' primeiro. */
export function varrerSigilo(texto, termos) {
  const cps = [...String(texto || '').normalize('NFC')];
  const dobrado = cps.map(umSoDobrado).join('');
  const minusculo = cps.map(umSoMinusculo).join('');
  const achados = [];
  for (const t of termos) {
    const alvo = t.exato ? String(t.termo).normalize('NFC').toLowerCase() : dobrar(t.termo);
    const pecas = alvo.trim().split(/\s+/).filter(Boolean).map(escapar);
    if (!pecas.length) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${pecas.join('\\s+')}(?![\\p{L}\\p{N}])`, 'gu');
    const base = t.exato ? minusculo : dobrado;
    const trechos = [];
    let ocorrencias = 0;
    for (const m of base.matchAll(re)) {
      ocorrencias += 1;
      if (trechos.length < 3) trechos.push(cps.slice(Math.max(0, m.index - 60), Math.min(cps.length, m.index + m[0].length + 60)).join('').replace(/\s+/g, ' ').trim());
    }
    if (ocorrencias) achados.push({ termo: t.termo, severidade: t.severidade, origem: t.origem || '', ocorrencias, trechos });
  }
  return achados.sort((a, b) => (a.severidade === 'alta' ? 0 : 1) - (b.severidade === 'alta' ? 0 : 1) || b.ocorrencias - a.ocorrencias);
}

/** Marcas que o redator deixou para alguém conferir. */
export const contarVerificar = (texto) => (String(texto || '').match(/\[VERIFICAR/g) || []).length;
