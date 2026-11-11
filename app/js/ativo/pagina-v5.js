// Página da empresa (#/ativo/PETR4): o cabeçalho que não muda e as abas.
//
// O cabeçalho responde "o que é e quanto custa" antes de qualquer aba: caminho
// setorial, código, preço, onde ele está na faixa de 52 semanas, tamanho,
// liquidez e o que as casas dizem. As abas dividem o resto por função, e
// trocar de aba só troca o painel: o dado é pedido uma vez (`pegarAtivo`, com
// cache) e cada aba desenha a partir dele, sem voltar ao servidor.
//
// São cinco abas (desenho aprovado, Empresa) montadas com os oito módulos
// `aba-*.js`, que seguem como eram: esta página só os agrupa. Fundamentos
// junta indicadores, resultados e qualidade; Valuation traz os pares.

import * as fmt from '../fmt.js';
import { esc, estadoVazio } from '../ui.js';
import {
  pegarAtivo, lerPreferencia, gravarPreferencia, ehFavorito, alternarFavorito, registrarVisita,
  limparTicker, nomeSetor, caminhoDoSetor, linkSetor, linkEmpresa, linkComparar, traco, recado,
  campoDeBusca, nomeBonito,
} from './comum.js';
import { indicador } from './catalogo.js';
import { trocaSuave } from '../motion.js';

const fin = Number.isFinite;

// ===========================================================================
// Abas
// ===========================================================================

/*
 * As cinco abas da página e os módulos que cada uma junta, na ordem em que
 * aparecem dentro dela. O módulo é a "parte": tem o contrato de sempre
 * ({ id, rotulo, disponivel, html, montar }) e não sabe em que aba está.
 *
 * `ROTULO_DA_PARTE` troca o título da parte só onde o do módulo repetiria o da
 * aba: dentro de Valuation, a parte "Valuation" é o preço justo.
 */
const ABAS = [
  { id: 'visao', rotulo: 'Visão geral', partes: ['visao'] },
  { id: 'fundamentos', rotulo: 'Fundamentos', partes: ['indicadores', 'resultados', 'qualidade'] },
  { id: 'valuation', rotulo: 'Valuation', partes: ['valuation', 'pares'] },
  { id: 'dividendos', rotulo: 'Dividendos', partes: ['dividendos'] },
  { id: 'research', rotulo: 'Research', partes: ['research'] },
];
const ROTULO_DA_PARTE = { valuation: 'Preço justo', pares: 'Pares do setor' };
const PARTES = ABAS.flatMap((a) => a.partes);
// Quem pede "indicadores" ou "pares" (as abas antigas, que os módulos ainda chamam pelo nome) cai na aba que os contém.
const ABA_DA_PARTE = Object.fromEntries(ABAS.flatMap((a) => a.partes.map((p) => [p, a.id])));

/*
 * Os módulos chegam por import dinâmico, um a um.
 *
 * Um import estático que falha (arquivo que ainda não existe, erro de sintaxe
 * no meio de uma edição) derruba este módulo inteiro: a página não abriria nem
 * a visão geral. Carregando cada um por si, o que falhou some com um aviso no
 * console e o resto da página funciona.
 */
async function carregarPartes() {
  const resultados = await Promise.allSettled(PARTES.map((nome) => import(`./aba-${nome}.js`)));
  const partes = new Map();
  resultados.forEach((r, i) => {
    const modulo = r.status === 'fulfilled' ? r.value?.default : null;
    if (modulo && typeof modulo.html === 'function') {
      partes.set(PARTES[i], { id: PARTES[i], rotulo: ROTULO_DA_PARTE[PARTES[i]] || modulo.rotulo || PARTES[i], modulo });
    } else {
      console.warn(`[ativo] parte "${PARTES[i]}" fora do ar:`, r.status === 'rejected' ? (r.reason?.message || r.reason) : 'sem export default { html }');
    }
  });
  return partes;
}

// `disponivel` de outro módulo que lança não pode derrubar a página: a parte some.
function parteDisponivel(parte, d) {
  if (typeof parte.modulo.disponivel !== 'function') return true;
  try {
    return !!parte.modulo.disponivel(d);
  } catch (erro) {
    console.warn(`[ativo] parte "${parte.id}": disponivel() falhou`, erro);
    return false;
  }
}

/** As abas que este papel tem: cada uma com as partes disponíveis, e só as que ficaram com alguma. */
function abasDoPapel(partes, d) {
  return ABAS
    .map((a) => ({ ...a, partes: a.partes.map((p) => partes.get(p)).filter((p) => p && parteDisponivel(p, d)) }))
    .filter((a) => a.partes.length);
}

/** "indicadores, resultados e qualidade": a lista como se fala. */
function listaFalada(itens) {
  if (itens.length <= 1) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

/*
 * A frase ao lado das abas diz onde foi parar o que antes era aba própria. Sai
 * das partes que o papel tem de fato: banco sem pares não promete pares.
 */
function notaDasAbas(abas) {
  const frases = [];
  const fundamentos = abas.find((a) => a.id === 'fundamentos');
  if (fundamentos && fundamentos.partes.length > 1) frases.push(`Fundamentos junta ${listaFalada(fundamentos.partes.map((p) => p.rotulo.toLowerCase()))}.`);
  if (abas.find((a) => a.id === 'valuation')?.partes.some((p) => p.id === 'pares')) frases.push('Valuation traz os pares do setor.');
  return frases.join(' ');
}

// Aba lembrada entre visitas; na sessão vale a do estado, como o `modoFundamentos` da tela antiga.
const PREFERENCIA_ABA = 'pagina.aba';

// ===========================================================================
// Preço e referência
// ===========================================================================

const ultimoFinito = (lista) => {
  if (!Array.isArray(lista)) return null;
  for (let i = lista.length - 1; i >= 0; i--) if (fin(lista[i])) return lista[i];
  return null;
};

/*
 * A referência é o último fechamento publicado pela B3, e ela pode atrasar.
 * Até três pregões é o ritmo normal da base (fim de semana, feriado, o
 * arquivo do dia que ainda não saiu); passou disso, o cabeçalho avisa, porque
 * todo indicador da página usa esse preço.
 */
const PREGOES_DE_TOLERANCIA = 3;

function pregoesDesde(iso) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(iso ?? ''))) return null;
  const fim = new Date();
  let n = 0;
  for (const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`); d < fim; d.setDate(d.getDate() + 1)) {
    const dia = d.getDay();
    if (dia !== 0 && dia !== 6) n++;
  }
  // O próprio dia do fechamento não conta como atraso.
  return Math.max(0, n - 1);
}

/*
 * Variação do último pregão e faixa de 52 semanas do papel ABERTO.
 *
 * A linha do universo descreve o papel principal da empresa: na página de
 * PETR3, o `d1` e a mínima e a máxima dela seriam os do PETR4, que tem outro
 * preço. Quando o papel aberto é o principal, vale o número do servidor; na
 * outra classe, a mesma conta sai da série ajustada do próprio papel, que a
 * resposta já traz (último sobre penúltimo fechamento; mínima e máxima dos
 * fechamentos dos últimos 12 meses, como em `desempenho` no servidor).
 */
function mercadoDoPapel(d, papel) {
  const linha = d.linha;
  if (linha && linha.ticker === papel) {
    return { d1: linha.retornos?.d1 ?? null, min52: linha.risco?.min52 ?? null, max52: linha.risco?.max52 ?? null, doPrincipal: true };
  }
  const pa = d.precoAjustado;
  const datas = pa?.d || [];
  const valores = pa?.c || [];
  const n = valores.length;
  const d1 = n >= 2 && valores[n - 1] > 0 && valores[n - 2] > 0 ? valores[n - 1] / valores[n - 2] - 1 : null;
  let min52 = null;
  let max52 = null;
  if (n) {
    const fim = datas[n - 1];
    const corte = `${Number(fim.slice(0, 4)) - 1}${fim.slice(4)}`;
    for (let i = n - 1; i >= 0 && datas[i] > corte; i--) {
      const v = valores[i];
      if (!(v > 0)) continue;
      if (min52 === null || v < min52) min52 = v;
      if (max52 === null || v > max52) max52 = v;
    }
  }
  return { d1, min52, max52, doPrincipal: false };
}

// ===========================================================================
// Consenso
// ===========================================================================

const ROTULO_DO_CONSENSO = { compra: 'Compra', neutro: 'Neutro', venda: 'Venda', dividido: 'Dividido' };

/*
 * O selo é a recomendação da maioria das casas, e empate é "dividido".
 *
 * Chamar de "compra" um placar de 3 a 3 seria escolher um lado que as casas
 * não escolheram. A contagem completa fica no hover.
 */
function consensoDe(d, precoAtual, papel) {
  const r = d.linha?.research;
  const c = d.ativo?.encontrado ? d.ativo.consenso : null;
  const fonte = r || c;
  if (!fonte) return null;
  const compra = fonte.compra || 0;
  const neutro = fonte.neutro || 0;
  const venda = fonte.venda || 0;
  const total = compra + neutro + venda;
  const alvo = fin(fonte.alvoMediano) ? fonte.alvoMediano : null;
  // research.upside é calculado sobre o papel principal (PETR4). Aberto outro papel
  // da mesma empresa (PETR3), o potencial tem de ser sobre o preço que está na tela.
  const outroPapel = d.linha?.ticker && papel && d.linha.ticker !== papel;
  const sobreTela = alvo && precoAtual > 0 ? alvo / precoAtual - 1 : null;
  const upside = !outroPapel && fin(r?.upside) ? r.upside : sobreTela;
  let rotulo = null;
  if (total) {
    const maior = Math.max(compra, neutro, venda);
    const empatados = [compra, neutro, venda].filter((x) => x === maior).length;
    rotulo = empatados > 1 ? 'dividido' : compra === maior ? 'compra' : venda === maior ? 'venda' : 'neutro';
  }
  return { rotulo, compra, neutro, venda, total, casas: fonte.casas ?? total, alvo, upside, comPrecoAlvo: fonte.comPrecoAlvo ?? null };
}

// ===========================================================================
// Cabeçalho
// ===========================================================================

const ROTULO_DO_TIPO = { bdr: 'BDR', etf: 'ETF', unit: 'Unit' };

// Cor da palavra do consenso: compra é alta, venda é baixa, neutro e dividido não tomam lado.
const CLASSE_DO_CONSENSO = { compra: 'alta', venda: 'baixa', neutro: '', dividido: '' };

function formatarCnpj(cnpj) {
  const s = String(cnpj ?? '').replace(/\D/g, '');
  return s.length === 14 ? `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}` : '';
}

/*
 * Mercado › setor › subsetor › segmento, cada nível abrindo o seu nó.
 *
 * A B3 repete o nome quando o nível não se divide ("Petróleo, Gás e
 * Biocombustíveis" é setor e subsetor), e a trilha com o mesmo nome duas
 * vezes seguidas só ocupa espaço: o repetido sai, e o link do que fica aponta
 * para o nível mais raso, que contém o outro.
 */
function trilhaDoSetor(d) {
  const partes = ['<a href="#/ativo">Mercado</a>'];
  const origem = d.linha || d.multiplos?.setor || null;
  const caminho = caminhoDoSetor(origem);
  // BDR e ETF trazem um setor de texto mas ficam fora da árvore (grupoSetorial null):
  // o link levaria a um grupo que não os contém, então viram texto simples.
  const naArvore = Boolean(d.linha?.grupoSetorial || d.setor);
  const semClasse = !caminho.length || (!naArvore && nomeSetor(caminho[0]) === nomeSetor('Não Classificados'));
  if (!semClasse) {
    const niveis = [];
    caminho.forEach((nome, i) => {
      if (i > 0 && nomeSetor(nome) === nomeSetor(caminho[i - 1])) return;
      niveis.push({ nome: nomeSetor(nome), link: naArvore ? linkSetor(caminho.slice(0, i + 1)) : null });
    });
    niveis.forEach((n, i) => {
      // O último nível é onde o papel está: fica em segundo plano, como no desenho, e ainda abre o grupo.
      const fim = i === niveis.length - 1 && niveis.length > 1;
      partes.push(n.link
        ? `<a href="${n.link}"${fim ? ' class="es-pg-trilha-fim"' : ''}>${esc(n.nome)}</a>`
        : `<span>${esc(n.nome)}</span>`);
    });
  }
  return `<nav class="es-pg-trilha" aria-label="Caminho">${partes.join('<span aria-hidden="true"> › </span>')}</nav>`;
}

function outrasClasses(d, papel) {
  const linha = d.linha;
  const lista = (linha?.tickers || []).filter((t) => t && t !== papel);
  if (!lista.length) return '';
  const links = lista.map((t) => `<a href="${linkEmpresa(t)}"${t === linha.ticker ? ' title="papel principal, o de maior liquidez"' : ''}>${esc(t)}</a>`).join(', ');
  return `<span class="es-pg-pilula">${lista.length === 1 ? 'outra classe' : 'outras classes'}: ${links}</span>`;
}

const celula = (rotulo, miolo, { classe = '', titulo = '' } = {}) => `<div class="es-pg-dado${classe ? ` ${classe}` : ''}"${titulo ? ` title="${esc(titulo)}"` : ''}>
    <div class="es-pg-rot">${esc(rotulo)}</div>${miolo}
  </div>`;

function celulaPreco(d, info) {
  const { precoAtual, mercado, dataDoPreco, papel } = info;
  if (!fin(precoAtual)) {
    const motivo = d.linha?.semCotacao ? 'sem cotação na base da B3: a empresa não negocia aqui ou ficou fora do corte de liquidez' : 'sem série de preço na base da B3';
    return celula('Preço', `<div class="es-pg-valor">${traco(motivo)}</div>`);
  }
  const d1 = mercado.d1;
  const variacao = fin(d1)
    ? ` <span class="es-pg-var ${fmt.classeSinal(d1)}" title="variação no último pregão${mercado.doPrincipal ? '' : `, de ${esc(papel)}`}">${fmt.pct(d1, 2)}</span>`
    : '';
  // Papel ilíquido: o último negócio pode ser anterior ao último pregão da base.
  const semNegocio = d.dataPreco && dataDoPreco && dataDoPreco < d.dataPreco;
  const nota = dataDoPreco ? `${semNegocio ? 'último negócio em' : 'fechamento de'} ${fmt.data(dataDoPreco)}` : '';
  return celula('Preço', `<div class="es-pg-valor">${fmt.moeda(precoAtual)}${variacao}</div>${nota ? `<div class="es-pg-nota">${nota}</div>` : ''}`);
}

/* Onde o preço está entre a mínima e a máxima de 52 semanas: o trilho, o ponto e os dois extremos embaixo. */
function celula52(info) {
  const { precoAtual, mercado } = info;
  const { min52, max52 } = mercado;
  if (!fin(precoAtual) || !fin(min52) || !fin(max52) || !(max52 > min52)) {
    return celula('52 semanas', `<div class="es-pg-valor">${traco(fin(precoAtual) ? 'menos de dois preços diferentes em 52 semanas' : 'sem preço para a faixa de 52 semanas')}</div>`);
  }
  const posicao = Math.min(1, Math.max(0, (precoAtual - min52) / (max52 - min52)));
  const leitura = `${fmt.moeda(precoAtual)} entre a mínima de ${fmt.moeda(min52)} e a máxima de ${fmt.moeda(max52)} em 52 semanas`;
  return celula('52 semanas', `<div class="es-pg-faixa" role="img" aria-label="${esc(leitura)}"><span style="left:${(posicao * 100).toFixed(1)}%"></span></div>
    <div class="es-pg-extremos"><span>${fmt.moeda(min52)}</span><span>${fmt.moeda(max52)}</span></div>`, { titulo: leitura });
}

function celulaConsenso(cons, podeAbrir, papelDoAlvo) {
  if (!cons?.rotulo) return '';
  const partes = [`${cons.total} ${cons.total === 1 ? 'casa' : 'casas'}`];
  if (fin(cons.alvo)) partes.push(`alvo ${fmt.moeda(cons.alvo)}`);
  const titulo = `${cons.compra} compra, ${cons.neutro} neutro, ${cons.venda} venda`
    + `${fin(cons.alvo) ? `. Preço-alvo mediano entre ${cons.comPrecoAlvo ?? cons.total} casas com alvo em real` : ''}`
    + `${papelDoAlvo ? `; os alvos são de ${papelDoAlvo}, o potencial é sobre o preço deste papel` : ''}.`;
  const miolo = `<div class="es-pg-rot">Consenso das casas</div>
    <div class="es-pg-valor ${CLASSE_DO_CONSENSO[cons.rotulo] || ''}">${ROTULO_DO_CONSENSO[cons.rotulo]}</div>
    <div class="es-pg-nota">${partes.join(', ')}</div>`;
  return podeAbrir
    ? `<button type="button" class="es-pg-dado es-pg-dado-bt" data-ac-pg-ir="research" title="${esc(titulo)} Abrir o research.">${miolo}</button>`
    : `<div class="es-pg-dado" title="${esc(titulo)}">${miolo}</div>`;
}

function cabecalhoHtml(d, info) {
  const { papel, pedido, consenso, abas } = info;
  const linha = d.linha;
  const nome = linha?.nome || d.ativo?.nome || d.fundamentos?.razao || '';
  const razao = linha?.razao || d.fundamentos?.razao || '';
  const cnpj = formatarCnpj(linha?.cnpj || d.fundamentos?.cnpj);
  const tituloNome = [razao, cnpj && `CNPJ ${cnpj}`].filter(Boolean).join(' · ');
  const tipo = ROTULO_DO_TIPO[linha?.tipo] || '';
  const favorito = ehFavorito(papel);

  const vm = linha?.valorDeMercado ?? d.multiplos?.valorDeMercado ?? null;
  // ETF não tem valor de mercado de empresa: a célula seria sempre um traço.
  const ehFundo = linha?.tipo === 'etf' && !fin(vm);
  const motivoVm = d.multiplos?.motivoSemMercado || indicador('valorDeMercado')?.explicacao || 'sem quantidade de ações na B3';
  const liquidez = linha?.liquidez ?? null;
  const outroPapel = linha && linha.ticker !== papel ? linha.ticker : null;

  const recados = [];
  if (pedido !== papel && d.precos?.ticker) recados.push(`${pedido} negocia hoje como ${papel}: preço, demonstrações e indicadores são os de ${papel}.`);
  // O atraso é o da BASE (último pregão que a B3 publicou), não o do papel: o
  // ilíquido que não negociou ontem já diz "último negócio em" ao lado do preço.
  const dataDaBase = d.dataPreco || info.dataDoPreco;
  const atraso = pregoesDesde(dataDaBase);
  if (atraso !== null && atraso > PREGOES_DE_TOLERANCIA) {
    recados.push(`Preços do fechamento de ${fmt.data(dataDaBase)}, há ${atraso} pregões: os indicadores desta página usam esse fechamento até a próxima atualização da B3.`);
  }
  // Aviso de assunto específico vai para a parte dele (avisosDaParte); o resto fica aqui, numa linha.
  const gerais = (linha?.avisos || []).filter((a) => a && !abasDoAviso(a).length);
  for (const aviso of gerais) recados.push(aviso);

  const celulaVm = ehFundo ? '' : celula('Valor de mercado', fin(vm)
    ? `<div class="es-pg-valor">${fmt.moedaCurta(vm)}</div>${linha?.mercadoAproximado ? '<div class="es-pg-nota" title="uma das classes não tem cotação e entrou pelo preço da outra">aproximado</div>' : ''}`
    : `<div class="es-pg-valor">${traco(motivoVm)}</div>`, { titulo: fin(vm) ? indicador('valorDeMercado')?.explicacao || '' : '' });
  const celulaLiquidez = celula('Liquidez média', fin(liquidez)
    ? `<div class="es-pg-valor">${fmt.moedaCurta(liquidez)}</div><div class="es-pg-nota">por dia${outroPapel ? `, do ${esc(outroPapel)}` : ''}</div>`
    : `<div class="es-pg-valor">${traco(linha?.semCotacao ? 'sem cotação na base da B3' : 'sem volume negociado na base da B3')}</div>`,
  { titulo: fin(liquidez) ? `${indicador('liquidez')?.explicacao || ''}${outroPapel ? ` Liquidez do ${outroPapel}, o papel principal.` : ''}` : '' });

  return `${trilhaDoSetor(d)}
    <div class="es-pg-topo">
      <h1 class="es-pg-ticker">${esc(papel)}</h1>
      ${nome ? `<span class="es-pg-nome"${tituloNome ? ` title="${esc(tituloNome)}"` : ''}>${esc(nomeBonito(nome, linha?.ticker || papel))}</span>` : ''}
      ${tipo ? `<span class="es-pg-pilula">${tipo}</span>` : ''}
      ${outrasClasses(d, papel)}
      <span class="es-pg-cresce"></span>
      <button type="button" class="es-bt es-bt-forte" data-ac-pg-fav aria-pressed="${favorito}"
        title="${favorito ? 'Tirar dos favoritos' : 'Guardar nos favoritos'}"><span>${favorito ? 'Favorito' : 'Favoritar'}</span></button>
      <a class="es-bt es-bt-forte" href="${linkComparar([papel])}" title="Comparar ${esc(papel)} com outros papéis">Comparar</a>
    </div>
    <section class="es-pg-numeros" aria-label="Números do papel">
      ${celulaPreco(d, info)}
      ${celula52(info)}
      ${celulaVm}
      ${celulaLiquidez}
      ${celulaConsenso(consenso, abas.some((a) => a.id === 'research'), outroPapel)}
    </section>
    ${recados.length ? `<div class="es-pg-recados">${recados.map((t) => `<p class="ac-recado" title="${esc(t)}">${esc(t)}</p>`).join('')}</div>` : ''}`;
}

/*
 * "O que as casas dizem", ao lado do gráfico de preço da Visão geral: a
 * recomendação da maioria, o alvo mediano, o potencial sobre o preço da tela e
 * quantas casas cobrem. É o consenso do cabeçalho por extenso, com o caminho
 * para o research. Sem casa nenhuma, o cartão não existe.
 */
function cartaoDasCasas(cons, podeAbrir) {
  if (!cons?.rotulo && !fin(cons?.alvo)) return '';
  const linhas = [];
  if (cons.rotulo) linhas.push(['Recomendação', `<b class="${CLASSE_DO_CONSENSO[cons.rotulo] || ''}" title="${cons.compra} compra, ${cons.neutro} neutro, ${cons.venda} venda">${ROTULO_DO_CONSENSO[cons.rotulo]}</b>`]);
  if (fin(cons.alvo)) linhas.push(['Preço-alvo mediano', `<b>${fmt.moeda(cons.alvo)}</b>`]);
  if (fin(cons.upside)) linhas.push(['Potencial sobre o fechamento', `<b class="${fmt.classeSinal(cons.upside)}">${fmt.pct(cons.upside, 1)}</b>`]);
  // As casas com recomendação, a mesma contagem do cabeçalho: uma casa só com relatório setorial não entra.
  const casas = cons.total || (fin(cons.casas) ? cons.casas : 0);
  if (casas) {
    const comAlvo = fin(cons.comPrecoAlvo) && fin(cons.alvo) ? `, ${cons.comPrecoAlvo} com alvo` : '';
    linhas.push(['Cobertura', `<b>${casas} ${casas === 1 ? 'casa' : 'casas'}${comAlvo}</b>`]);
  }
  if (!linhas.length) return '';
  return `<section class="es-cartao es-pg-casas">
    <h2>O que as casas dizem</h2>
    ${linhas.map(([rotulo, valor]) => `<div class="es-par"><span>${rotulo}</span>${valor}</div>`).join('')}
    ${podeAbrir ? '<button type="button" class="es-pg-abrir" data-es-pg-ir="research">Abrir o research</button>' : ''}
  </section>`;
}

/*
 * Encaixa o cartão das casas na Visão geral sem mexer no módulo dela: ao lado
 * do preço, acima do Raio-X quando ele existe. Roda ANTES do `montar` do
 * módulo, para o gráfico já nascer medindo a largura final da coluna.
 */
function encaixarCasas(corpo, html) {
  if (!html) return;
  const lado = document.createElement('div');
  lado.className = 'es-pg-lado';
  lado.innerHTML = html;
  const raio = corpo.querySelector('.ac-vg-raio');
  if (raio) {
    raio.replaceWith(lado);
    lado.appendChild(raio);
    return;
  }
  const preco = corpo.querySelector('.ac-vg-preco');
  if (!preco) { corpo.querySelector('.ac-vg')?.prepend(lado); return; }
  const grade = document.createElement('div');
  grade.className = 'grade g-2-1 ac-vg-topo';
  preco.replaceWith(grade);
  grade.append(preco, lado);
}

/*
 * Os avisos do servidor falam de um assunto: o do LPA por papel cotado só faz
 * sentido ao lado do Graham, o do IFRS do banco ao lado de lucro e P/L. No
 * cabeçalho eles ocupavam toda aba (96px no celular) e contradiziam a aba
 * aberta ("LPA R$ 9,76" acima de uma grade que mostra R$ 10,35).
 */
function abasDoAviso(texto) {
  const t = String(texto || '');
  if (/\bLPA\b|\bVPA\b/.test(t)) return ['valuation'];
  if (/IFRS|BRGAAP|consolidad/i.test(t)) return ['indicadores', 'resultados'];
  return [];
}

function avisosDaParte(d, parte) {
  return (d.linha?.avisos || []).filter((a) => a && abasDoAviso(a).includes(parte));
}

/*
 * O grupo de comparação da empresa (o nó de `d.setor`), já com o nome
 * corrigido e o link. Vai no contexto porque toda aba que escreve "mediana
 * do segmento" precisa dizer qual segmento, e do mesmo jeito.
 */
function descreverGrupo(d) {
  const no = d.setor;
  const g = d.linha?.grupoSetorial;
  const bruto = no?.nome || g?.nome;
  if (!bruto) return null;
  const nivel = no?.nivel || g?.nivel || 'setor';
  const nome = nomeSetor(bruto);
  return {
    nivel,
    nome,
    texto: `${nivel} ${nome}`,
    link: Array.isArray(g?.caminho) && g.caminho.length ? linkSetor(g.caminho) : null,
    empresas: no?.empresas ?? g?.empresas ?? null,
  };
}

// ===========================================================================
// Estados de tela
// ===========================================================================

const esqueletoHtml = () => `<div class="ac-pg es es-pg" aria-busy="true">
  <div class="esqueleto es-pg-esq-topo"></div>
  <div class="es-cartao esqueleto es-pg-esq-numeros"></div>
  <div class="esqueleto es-pg-esq-abas"></div>
  <div class="es-cartao esqueleto es-pg-esq-corpo"></div>
</div>`;

function erroHtml(pedido, erro) {
  return `<div class="cartao">${estadoVazio({
    titulo: `Não consegui abrir ${pedido}`,
    texto: `O servidor respondeu: ${erro?.message || 'erro desconhecido'}.`,
    acao: '<div class="ac-pg-vazio-acoes"><button type="button" class="btn" data-ac-pg-tentar>Tentar de novo</button><a class="btn btn-fantasma" href="#/ativo">Voltar ao mercado</a></div>',
  })}</div>`;
}

// ===========================================================================
// Montagem
// ===========================================================================

async function montarUmaVez(raiz, estado, { forcar = false, tentarDeNovo }) {
  const pedido = limparTicker(estado?.ticker);
  if (!pedido) {
    raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Nenhum papel escolhido', texto: 'Abra uma empresa pela busca do Mercado.', acao: '<a class="btn" href="#/ativo">Ir para o mercado</a>' })}</div>`;
    return () => {};
  }

  raiz.innerHTML = esqueletoHtml();
  let d;
  let partes;
  try {
    [d, partes] = await Promise.all([pegarAtivo({ ticker: pedido }, { forcar }), carregarPartes()]);
  } catch (erro) {
    // Saiu da tela enquanto esperava: nada a desenhar.
    if (!raiz.isConnected) return () => {};
    raiz.innerHTML = erroHtml(pedido, erro);
    const botao = raiz.querySelector('[data-ac-pg-tentar]');
    const aoClicar = () => tentarDeNovo();
    botao?.addEventListener('click', aoClicar);
    return () => botao?.removeEventListener('click', aoClicar);
  }
  if (!raiz.isConnected) return () => {};

  const achou = !!(d?.linha || d?.precos?.d?.length || d?.ativo?.encontrado || d?.fundamentos?.encontrado);
  if (!achou) {
    raiz.innerHTML = `<div class="cartao ac-pg-nada">${estadoVazio({
      titulo: `Nada encontrado para ${pedido}`,
      texto: 'O código não está na base de preços da B3, nas demonstrações da CVM nem no acervo de research. Confira o código ou procure pelo nome.',
      acao: '<div class="ac-pg-nada-busca" data-ac-pg-busca></div>',
    })}</div>`;
    const busca = campoDeBusca({ placeholder: 'Ticker ou nome da empresa', autofoco: true });
    raiz.querySelector('[data-ac-pg-busca]')?.appendChild(busca.el);
    return () => busca.destruir();
  }

  // O papel que negocia: PETR3 é PETR3, e ELET6 é a AXIA3 que a sucedeu.
  const papel = limparTicker(d.precos?.ticker || d.precoAjustado?.ticker) || pedido;
  const principal = d.linha?.ticker || null;
  const precoAtual = ultimoFinito(d.precos?.c) ?? (papel === principal ? d.linha?.preco ?? null : null);
  const dataDoPreco = d.precos?.ultimaData || d.precos?.d?.[d.precos.d.length - 1] || (papel === principal ? d.linha?.dataPreco : null) || null;
  registrarVisita(papel);

  const abas = abasDoPapel(partes, d);
  const info = {
    papel, pedido, precoAtual, dataDoPreco,
    mercado: mercadoDoPapel(d, papel),
    consenso: consensoDe(d, precoAtual, papel),
    abas,
  };

  if (!abas.length) {
    raiz.innerHTML = `<div class="ac-pg es es-pg">${cabecalhoHtml(d, info)}<div class="cartao">${estadoVazio({ titulo: 'Abas indisponíveis', texto: 'Os módulos da página não carregaram. Recarregue a página.' })}</div></div>`;
    return () => {};
  }

  const nota = notaDasAbas(abas);
  raiz.innerHTML = `<div class="ac-pg es es-pg">
    ${cabecalhoHtml(d, info)}
    <div class="es-pg-abas" role="tablist" aria-label="Abas do papel"${abas.length === 1 ? ' hidden' : ''}>
      ${abas.map((a) => `<button type="button" role="tab" class="es-pg-aba" id="ac-pg-aba-${esc(a.id)}" data-ac-pg-aba="${esc(a.id)}"
        aria-selected="false" aria-controls="ac-pg-painel" tabindex="-1">${esc(a.rotulo)}</button>`).join('')}
      ${nota ? `<span class="es-pg-cresce"></span><span class="es-pg-abas-nota">${esc(nota)}</span>` : ''}
    </div>
    <div class="ac-pg-painel" id="ac-pg-painel" role="tabpanel"></div>
  </div>`;

  const caixaDasAbas = raiz.querySelector('.es-pg-abas');
  const painel = raiz.querySelector('.ac-pg-painel');
  const botoes = [...caixaDasAbas.querySelectorAll('[data-ac-pg-aba]')];
  // null enquanto não há aba montada; depois, as limpezas das partes da aba aberta.
  let limpezasDaAba = null;
  let abaAtual = null;
  let geracao = 0;

  const ctx = {
    estado,
    papel,
    precoAtual,
    // Extras do contexto (o contrato pede estado, papel e precoAtual):
    principal,
    dataPreco: d.dataPreco || dataDoPreco,
    grupo: descreverGrupo(d),
    // Variação do dia e faixa de 52 semanas do papel ABERTO, e a data do último negócio dele.
    mercado: info.mercado,
    dataDoPreco,
    // Os módulos pedem a aba pelo nome antigo ("indicadores", "pares"): cai na aba que a contém, rolada até a parte.
    irParaAba: (id) => abrirAba(id, { escolhida: true, rolar: true }),
  };

  const desmontarAba = () => {
    const lista = limpezasDaAba || [];
    limpezasDaAba = null;
    for (const fn of lista) {
      if (typeof fn !== 'function') continue;
      try { fn(); } catch (erro) { console.warn('[ativo] limpeza da aba falhou', erro); }
    }
  };

  /** Leva a tela até o começo de um elemento do painel, logo abaixo da faixa de abas (que gruda no topo). */
  const rolarAte = (elemento, { soSeAcima = false } = {}) => {
    const tela = raiz.closest('.tela');
    if (!tela || !elemento) return;
    const topo = elemento.getBoundingClientRect().top;
    // Onde a faixa de abas fica DEPOIS de rolar: grudada no alto da tela (no celular ela não gruda e sai junto).
    const grudada = getComputedStyle(caixaDasAbas).position === 'sticky';
    const base = tela.getBoundingClientRect().top + (grudada ? caixaDasAbas.offsetHeight : 0);
    if (soSeAcima && topo >= base) return;
    tela.scrollTop += topo - base - 12;
  };

  const parteNoPainel = (id) => painel.querySelector(`[data-parte="${CSS.escape(id)}"]`);

  /*
   * Monta uma parte (um módulo aba-*.js) no elemento dela. Cada parte tem o
   * próprio `.ac-pg-corpo`, novo a cada abertura: evento ligado com `delegar`
   * no corpo não tem como ser desligado, e no elemento reaproveitado ele se
   * somaria a cada volta à aba. Elemento novo leva os eventos velhos junto.
   * Uma parte que falha diz que falhou e as outras da aba seguem de pé.
   */
  function montarParte(parte, corpo, minha) {
    try {
      const avisos = avisosDaParte(d, parte.id);
      corpo.innerHTML = (avisos.length ? `<div class="ac-pg-avisos">${avisos.map((t) => recado(t)).join('')}</div>` : '')
        + (parte.modulo.html(d, ctx) || '');
      if (parte.id === 'visao') encaixarCasas(corpo, cartaoDasCasas(info.consenso, abas.some((a) => a.id === 'research')));
      const r = typeof parte.modulo.montar === 'function' ? parte.modulo.montar(corpo, d, ctx) : null;
      if (r && typeof r.then === 'function') {
        // Montagem assíncrona: se o usuário já trocou de aba, a limpeza roda na chegada.
        r.then((fn) => {
          if (typeof fn !== 'function') return;
          if (minha === geracao && limpezasDaAba) limpezasDaAba.push(fn);
          else fn();
        }).catch((erro) => console.warn(`[ativo] parte "${parte.id}" falhou ao montar`, erro));
      } else if (typeof r === 'function') {
        limpezasDaAba.push(r);
      }
    } catch (erro) {
      console.error(`[ativo] parte "${parte.id}" falhou`, erro);
      corpo.innerHTML = `<div class="cartao">${estadoVazio({ titulo: `${parte.rotulo} falhou`, texto: String(erro?.message || erro) })}</div>`;
    }
  }

  /**
   * Abre uma aba. `pedido` é o id da aba ou o de uma parte dela (os nomes das
   * oito abas antigas): pedindo a parte, a aba abre e a tela rola até ela.
   */
  function abrirAba(pedido, { escolhida = false, rolar = false, foco = false } = {}) {
    const aba = abas.find((a) => a.id === (ABA_DA_PARTE[pedido] || pedido)) || abas[0];
    // Só rola até a parte quem a pediu pelo nome e ela não é a primeira da aba.
    const parteAlvo = rolar && aba.partes.findIndex((p) => p.id === pedido) > 0 ? pedido : null;
    if (escolhida) {
      if (estado) estado.aba = aba.id;
      gravarPreferencia(PREFERENCIA_ABA, aba.id);
    }
    if (abaAtual === aba.id && limpezasDaAba !== null) {
      if (parteAlvo) rolarAte(parteNoPainel(parteAlvo));
      return;
    }
    // Troca de aba esmaece o conteúdo novo; a primeira aba da página entra com a tela.
    const trocaDeAba = abaAtual !== null;
    desmontarAba();
    abaAtual = aba.id;
    limpezasDaAba = [];
    const minha = ++geracao;

    for (const b of botoes) {
      const ativa = b.dataset.acPgAba === aba.id;
      b.setAttribute('aria-selected', String(ativa));
      b.tabIndex = ativa ? 0 : -1;
      b.classList.toggle('ativa', ativa);
      if (ativa && foco) b.focus();
    }
    painel.setAttribute('aria-labelledby', `ac-pg-aba-${aba.id}`);

    const composta = aba.partes.length > 1;
    const caixa = document.createElement('div');
    caixa.className = 'es-pg-aba-corpo';
    caixa.dataset.aba = aba.id;
    if (composta) {
      // Aba de várias partes: um atalho para cada uma no alto, porque a página fica longa.
      const atalhos = document.createElement('nav');
      atalhos.className = 'es-pg-partes';
      atalhos.setAttribute('aria-label', `Nesta aba de ${aba.rotulo}`);
      atalhos.innerHTML = aba.partes.map((p) => `<button type="button" data-es-pg-parte="${esc(p.id)}">${esc(p.rotulo)}</button>`).join('');
      caixa.appendChild(atalhos);
    }
    const corpos = aba.partes.map((parte) => {
      const secao = document.createElement('section');
      secao.className = 'es-pg-parte';
      secao.dataset.parte = parte.id;
      if (composta) {
        secao.setAttribute('aria-label', parte.rotulo);
        secao.innerHTML = `<h2 class="es-pg-parte-tit">${esc(parte.rotulo)}</h2>`;
      }
      const corpo = document.createElement('div');
      corpo.className = 'ac-pg-corpo';
      corpo.dataset.aba = parte.id;
      secao.appendChild(corpo);
      caixa.appendChild(secao);
      return corpo;
    });
    // No documento antes de montar: os gráficos medem a largura do próprio elemento.
    painel.replaceChildren(caixa);
    if (trocaDeAba) trocaSuave(caixa);
    aba.partes.forEach((parte, i) => montarParte(parte, corpos[i], minha));

    /*
     * Quem rolou até o fim de uma aba longa e troca de aba cairia no meio da
     * outra. Se o começo do painel ficou acima da faixa de abas (que gruda no
     * topo), a tela volta até ele; pedida uma parte, vai até ela.
     */
    if (parteAlvo) rolarAte(parteNoPainel(parteAlvo));
    else if (rolar) rolarAte(painel, { soSeAcima: true });
  }

  // ---- Eventos da página (cabeçalho, faixa de abas e o que a página põe no painel). Os das partes são delas.
  const aoClicar = (ev) => {
    const botaoAba = ev.target.closest('[data-ac-pg-aba]');
    if (botaoAba && caixaDasAbas.contains(botaoAba)) {
      abrirAba(botaoAba.dataset.acPgAba, { escolhida: true, rolar: true });
      return;
    }
    const atalho = ev.target.closest('[data-es-pg-parte]');
    if (atalho && painel.contains(atalho)) {
      rolarAte(parteNoPainel(atalho.dataset.esPgParte));
      return;
    }
    // `data-ac-pg-ir` é do cabeçalho; `data-es-pg-ir` é do que esta página encaixa dentro do painel.
    const ir = ev.target.closest('[data-ac-pg-ir]');
    if (ir && raiz.contains(ir) && !painel.contains(ir)) {
      abrirAba(ir.dataset.acPgIr, { escolhida: true, rolar: true });
      return;
    }
    const irDoPainel = ev.target.closest('[data-es-pg-ir]');
    if (irDoPainel && raiz.contains(irDoPainel)) {
      abrirAba(irDoPainel.dataset.esPgIr, { escolhida: true, rolar: true });
      return;
    }
    const fav = ev.target.closest('[data-ac-pg-fav]');
    if (fav && raiz.contains(fav)) {
      const agora = alternarFavorito(papel);
      fav.setAttribute('aria-pressed', String(agora));
      fav.title = agora ? 'Tirar dos favoritos' : 'Guardar nos favoritos';
      const texto = fav.querySelector('span');
      if (texto) texto.textContent = agora ? 'Favorito' : 'Favoritar';
    }
  };

  // Setas, Home e End andam pelas abas, como numa lista de abas de sistema.
  const aoTeclar = (ev) => {
    const atual = botoes.indexOf(document.activeElement);
    if (atual < 0) return;
    let proxima = null;
    if (ev.key === 'ArrowRight') proxima = (atual + 1) % botoes.length;
    else if (ev.key === 'ArrowLeft') proxima = (atual - 1 + botoes.length) % botoes.length;
    else if (ev.key === 'Home') proxima = 0;
    else if (ev.key === 'End') proxima = botoes.length - 1;
    if (proxima === null) return;
    ev.preventDefault();
    abrirAba(botoes[proxima].dataset.acPgAba, { escolhida: true, foco: true });
  };

  raiz.addEventListener('click', aoClicar);
  caixaDasAbas.addEventListener('keydown', aoTeclar);

  /*
   * Aba inicial: a da sessão, senão a lembrada, senão a visão geral. Quem
   * estava na aba Research de uma empresa e abre outra sem research cai na
   * visão geral, mas a preferência não é trocada: a próxima empresa com
   * research abre de novo no Research. Preferência guardada com o nome de uma
   * aba antiga ("indicadores") abre a aba que hoje a contém.
   */
  const pedida = estado?.aba || lerPreferencia(PREFERENCIA_ABA, null) || 'visao';
  abrirAba(pedida);

  return () => {
    geracao++;
    desmontarAba();
    raiz.removeEventListener('click', aoClicar);
    caixaDasAbas.removeEventListener('keydown', aoTeclar);
  };
}

/**
 * Monta a página da empresa de `estado.ticker` em `raiz`.
 *
 * Mesmo contrato do `montar` das telas: devolve a limpeza, que desfaz a aba
 * aberta (gráficos, observadores) e os eventos. `ctx` é o da tela (a página
 * não depende de carteira) e fica sem uso.
 *
 * @param raiz    elemento da tela (o `.tela-conteudo` que o main.js cria)
 * @param _ctx    contexto de carteira, nulo nesta rota
 * @param estado  estado do app: `ticker` (da rota) e `aba` (a aba da sessão)
 * @returns () => void
 */
export async function montarPaginaDaEmpresa(raiz, _ctx, estado) {
  let limpar = () => {};
  let desmontada = false;
  const montar = async (forcar = false) => {
    try { limpar(); } catch { /* ok */ }
    limpar = () => {};
    const nova = await montarUmaVez(raiz, estado, { forcar, tentarDeNovo: () => montar(true) });
    if (desmontada) { try { nova(); } catch { /* ok */ } return; }
    limpar = nova;
  };
  await montar();
  return () => {
    desmontada = true;
    try { limpar(); } catch { /* ok */ }
  };
}

export default montarPaginaDaEmpresa;
