// Página da empresa (#/ativo/PETR4): o cabeçalho que não muda e as abas.
//
// O cabeçalho responde "o que é e quanto custa" antes de qualquer aba: código,
// setor, preço, onde ele está na faixa de 52 semanas, tamanho, liquidez e o
// que as casas dizem. As abas dividem o resto por função, e trocar de aba só
// troca o painel: o dado é pedido uma vez (`pegarAtivo`, com cache) e cada aba
// desenha a partir dele, sem voltar ao servidor e sem recarregar a tela.

import * as fmt from '../fmt.js';
import { esc, estadoVazio } from '../ui.js';
import {
  pegarAtivo, lerPreferencia, gravarPreferencia, ehFavorito, alternarFavorito, registrarVisita,
  limparTicker, nomeSetor, caminhoDoSetor, linkSetor, linkEmpresa, linkComparar, traco, recado,
  campoDeBusca,
} from './comum.js';
import { indicador } from './catalogo.js';
import { faixa52 } from './graficos.js';

const fin = Number.isFinite;

// ===========================================================================
// Abas
// ===========================================================================

/*
 * As abas chegam por import dinâmico, uma a uma.
 *
 * Cinco delas são escritas em paralelo por outros módulos, e um import
 * estático que falha (arquivo que ainda não existe, erro de sintaxe no meio
 * de uma edição) derruba este módulo inteiro: a página não abriria nem a
 * visão geral. Carregando cada uma por si, a que falhou some com um aviso no
 * console e o resto da página funciona.
 */
const ORDEM_DAS_ABAS = ['visao', 'indicadores', 'resultados', 'dividendos', 'valuation', 'research', 'pares', 'qualidade'];

async function carregarAbas() {
  const resultados = await Promise.allSettled(ORDEM_DAS_ABAS.map((nome) => import(`./aba-${nome}.js`)));
  const abas = [];
  resultados.forEach((r, i) => {
    const modulo = r.status === 'fulfilled' ? r.value?.default : null;
    if (modulo && typeof modulo.html === 'function') {
      abas.push({ id: String(modulo.id || ORDEM_DAS_ABAS[i]), rotulo: modulo.rotulo || ORDEM_DAS_ABAS[i], modulo });
    } else {
      console.warn(`[ativo] aba "${ORDEM_DAS_ABAS[i]}" fora do ar:`, r.status === 'rejected' ? (r.reason?.message || r.reason) : 'sem export default { html }');
    }
  });
  return abas;
}

// `disponivel` de outro módulo que lança não pode derrubar a página: a aba some.
function abaDisponivel(aba, d) {
  if (typeof aba.modulo.disponivel !== 'function') return true;
  try {
    return !!aba.modulo.disponivel(d);
  } catch (erro) {
    console.warn(`[ativo] aba "${aba.id}": disponivel() falhou`, erro);
    return false;
  }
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

const ESTRELA = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.55 5.2 5.72.83-4.14 4.03.98 5.7L12 16.67l-5.11 2.69.98-5.7-4.14-4.03 5.72-.83z"/></svg>`;

function formatarCnpj(cnpj) {
  const s = String(cnpj ?? '').replace(/\D/g, '');
  return s.length === 14 ? `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}` : '';
}

/*
 * Setor › subsetor › segmento, cada nível abrindo o seu nó.
 *
 * A B3 repete o nome quando o nível não se divide ("Petróleo, Gás e
 * Biocombustíveis" é setor e subsetor), e a trilha com o mesmo nome duas
 * vezes seguidas só ocupa espaço: o repetido sai, e o link do que fica aponta
 * para o nível mais raso, que contém o outro.
 */
function trilhaDoSetor(d) {
  const origem = d.linha || d.multiplos?.setor || null;
  const caminho = caminhoDoSetor(origem);
  if (!caminho.length) return '';
  // BDR e ETF trazem um setor de texto mas ficam fora da árvore (grupoSetorial null):
  // o link levaria a um grupo que não os contém, então viram texto simples.
  const naArvore = Boolean(d.linha?.grupoSetorial || d.setor);
  if (!naArvore && nomeSetor(caminho[0]) === nomeSetor('Não Classificados')) return '';
  const partes = [];
  caminho.forEach((nome, i) => {
    if (i > 0 && nomeSetor(nome) === nomeSetor(caminho[i - 1])) return;
    partes.push(naArvore
      ? `<a href="${linkSetor(caminho.slice(0, i + 1))}">${esc(nomeSetor(nome))}</a>`
      : `<span>${esc(nomeSetor(nome))}</span>`);
  });
  return `<nav class="ac-pg-trilha" aria-label="Classificação setorial da B3">${partes.join('<span class="ac-pg-sep" aria-hidden="true">›</span>')}</nav>`;
}

function outrasClasses(d, papel) {
  const linha = d.linha;
  const lista = (linha?.tickers || []).filter((t) => t && t !== papel);
  if (!lista.length) return '';
  const chips = lista.map((t) => {
    const principal = t === linha.ticker;
    return `<a class="ac-pg-chip" href="${linkEmpresa(t)}"${principal ? ' title="papel principal, o de maior liquidez"' : ''}>${esc(t)}</a>`;
  }).join('');
  return `<div class="ac-pg-classes"><span class="ac-pg-classes-rot">Outras classes</span>${chips}</div>`;
}

function blocoPreco(d, info) {
  const { precoAtual, mercado, dataDoPreco, papel } = info;
  if (!fin(precoAtual)) {
    const motivo = d.linha?.semCotacao ? 'sem cotação na base da B3: a empresa não negocia aqui ou ficou fora do corte de liquidez' : 'sem série de preço na base da B3';
    return `<div class="ac-pg-preco">
      <span class="kpi-rotulo">Preço</span>
      <span class="ac-pg-preco-valor">${traco(motivo)}</span>
    </div>`;
  }
  const d1 = mercado.d1;
  const variacao = fin(d1)
    ? `<span class="ac-pg-var num ${fmt.classeSinal(d1)}" title="variação no último pregão${mercado.doPrincipal ? '' : `, de ${esc(papel)}`}">${fmt.pct(d1, 2)}</span>`
    : traco('sem variação: o papel não negociou no pregão anterior ao último');
  // Papel ilíquido: o último negócio pode ser anterior ao último pregão da base.
  const semNegocio = d.dataPreco && dataDoPreco && dataDoPreco < d.dataPreco;
  const nota = dataDoPreco
    ? `${semNegocio ? 'último negócio em' : 'fechamento de'} ${fmt.data(dataDoPreco)}`
    : '';
  return `<div class="ac-pg-preco">
    <span class="kpi-rotulo">Preço</span>
    <div class="ac-pg-preco-linha"><span class="ac-pg-preco-valor num">${fmt.moeda(precoAtual)}</span>${variacao}</div>
    ${nota ? `<span class="ac-pg-nota">${nota}</span>` : ''}
  </div>`;
}

function blocoConsenso(cons, podeAbrir, papelDoAlvo) {
  if (!cons?.rotulo) return '';
  const partes = [`${cons.total} ${cons.total === 1 ? 'casa' : 'casas'}`];
  if (fin(cons.alvo)) {
    // A recomendação conta todas as casas; o alvo, só as que têm alvo em real.
    const base = fin(cons.comPrecoAlvo) && cons.comPrecoAlvo !== cons.total ? cons.comPrecoAlvo : null;
    partes.push(`alvo ${fmt.moeda(cons.alvo)}${fin(cons.upside) ? ` <span class="${fmt.classeSinal(cons.upside)}">(${fmt.pct(cons.upside, 1)})</span>` : ''}`);
    if (base) partes.push(`${base} com alvo`);
  }
  const titulo = `${cons.compra} compra, ${cons.neutro} neutro, ${cons.venda} venda`
    + `${fin(cons.alvo) ? `. Preço-alvo mediano entre ${cons.comPrecoAlvo ?? cons.total} casas com alvo em real` : ''}`
    + `${papelDoAlvo ? `; os alvos são de ${papelDoAlvo}, o potencial é sobre o preço deste papel` : ''}.`;
  const miolo = `<span class="kpi-rotulo">Consenso</span>
    <span class="ac-pg-selo ac-pg-selo-${cons.rotulo}">${ROTULO_DO_CONSENSO[cons.rotulo]}</span>
    <span class="ac-pg-nota">${partes.join(' · ')}</span>`;
  return podeAbrir
    ? `<button type="button" class="ac-pg-dado ac-pg-consenso" data-ac-pg-ir="research" title="${esc(titulo)} Abrir o research.">${miolo}</button>`
    : `<div class="ac-pg-dado ac-pg-consenso" title="${esc(titulo)}">${miolo}</div>`;
}

function cabecalhoHtml(d, info) {
  const { papel, pedido, precoAtual, mercado, consenso, abasDisponiveis } = info;
  const linha = d.linha;
  const nome = linha?.nome || d.ativo?.nome || d.fundamentos?.razao || '';
  const razao = linha?.razao || d.fundamentos?.razao || '';
  const cnpj = formatarCnpj(linha?.cnpj || d.fundamentos?.cnpj);
  const tituloNome = [razao, cnpj && `CNPJ ${cnpj}`].filter(Boolean).join(' · ');
  const tipo = ROTULO_DO_TIPO[linha?.tipo] || '';
  const favorito = ehFavorito(papel);

  const vm = linha?.valorDeMercado ?? d.multiplos?.valorDeMercado ?? null;
  // ETF não tem valor de mercado de empresa: o bloco seria sempre um traço.
  const ehFundo = linha?.tipo === 'etf' && !fin(vm);
  const motivoVm = d.multiplos?.motivoSemMercado || indicador('valorDeMercado')?.explicacao || 'sem quantidade de ações na B3';
  const liquidez = linha?.liquidez ?? null;
  const doPrincipal = linha && linha.ticker !== papel ? ` do ${linha.ticker}, o papel principal` : '';

  const recados = [];
  if (pedido !== papel && d.precos?.ticker) recados.push(`${pedido} negocia hoje como ${papel}: preço, demonstrações e indicadores são os de ${papel}.`);
  // O atraso é o da BASE (último pregão que a B3 publicou), não o do papel: o
  // ilíquido que não negociou ontem já diz "último negócio em" ao lado do preço.
  const dataDaBase = d.dataPreco || info.dataDoPreco;
  const atraso = pregoesDesde(dataDaBase);
  if (atraso !== null && atraso > PREGOES_DE_TOLERANCIA) {
    recados.push(`Preços do fechamento de ${fmt.data(dataDaBase)}, há ${atraso} pregões: os indicadores desta página usam esse fechamento até a próxima atualização da B3.`);
  }
  // Aviso de assunto específico vai para a aba dele (avisosDaAba); o resto fica aqui, numa linha.
  const gerais = (linha?.avisos || []).filter((a) => a && !abasDoAviso(a).length);
  for (const aviso of gerais) recados.push(aviso);

  return `<section class="cartao ac-pg-cab">
    <div class="ac-pg-topo">
      <div class="ac-pg-id">
        <div class="ac-pg-titulo">
          <h2 class="ac-pg-ticker">${esc(papel)}</h2>
          ${nome ? `<span class="ac-pg-nome"${tituloNome ? ` title="${esc(tituloNome)}"` : ''}>${esc(nome)}</span>` : ''}
          ${tipo ? `<span class="ac-pg-tipo">${tipo}</span>` : ''}
        </div>
        ${trilhaDoSetor(d)}
        ${outrasClasses(d, papel)}
      </div>
      <div class="ac-pg-acoes">
        <button type="button" class="btn btn-p ac-pg-fav" data-ac-pg-fav aria-pressed="${favorito}"
          title="${favorito ? 'Tirar dos favoritos' : 'Guardar nos favoritos'}">${ESTRELA}<span>${favorito ? 'Favorito' : 'Favoritar'}</span></button>
        <a class="btn btn-p" href="${linkComparar([papel])}" title="Comparar ${esc(papel)} com outros papéis"><svg aria-hidden="true"><use href="#i-comparar"/></svg><span>Comparar</span></a>
      </div>
    </div>
    <div class="ac-pg-numeros">
      ${blocoPreco(d, info)}
      <div class="ac-pg-dado ac-pg-f52">
        <span class="kpi-rotulo">52 semanas</span>
        ${fin(precoAtual) ? faixa52(mercado.min52, mercado.max52, precoAtual) : traco('sem preço para a faixa de 52 semanas')}
      </div>
      ${ehFundo ? '' : `<div class="ac-pg-dado">
        <span class="kpi-rotulo">Valor de mercado</span>
        ${fin(vm)
    ? `<span class="ac-pg-valor num" title="${esc(indicador('valorDeMercado')?.explicacao || '')}">${fmt.moedaCurta(vm)}</span>${linha?.mercadoAproximado ? '<span class="ac-pg-nota" title="uma das classes não tem cotação e entrou pelo preço da outra">aproximado</span>' : ''}`
    : traco(motivoVm)}
      </div>`}
      <div class="ac-pg-dado">
        <span class="kpi-rotulo">Liquidez média</span>
        ${fin(liquidez)
    ? `<span class="ac-pg-valor num" title="${esc(`${indicador('liquidez')?.explicacao || ''}${doPrincipal ? ` Liquidez${doPrincipal}.` : ''}`)}">${fmt.moedaCurta(liquidez)}<small>/dia</small></span>${doPrincipal ? `<span class="ac-pg-nota">do ${esc(linha.ticker)}</span>` : ''}`
    : traco(linha?.semCotacao ? 'sem cotação na base da B3' : 'sem volume negociado na base da B3')}
      </div>
      ${blocoConsenso(consenso, abasDisponiveis.some((a) => a.id === 'research'), linha && linha.ticker !== papel ? linha.ticker : null)}
    </div>
    ${recados.length ? `<div class="ac-pg-recados">${recados.map((t) => `<p class="ac-recado ac-pg-recado-curto" title="${esc(t)}">${esc(t)}</p>`).join('')}</div>` : ''}
  </section>`;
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

function avisosDaAba(d, aba) {
  return (d.linha?.avisos || []).filter((a) => a && abasDoAviso(a).includes(aba));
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

const esqueletoHtml = () => `<div class="ac-pg" aria-busy="true">
  <div class="cartao esqueleto ac-pg-esq-cab"></div>
  <div class="esqueleto ac-pg-esq-abas"></div>
  <div class="cartao esqueleto ac-pg-esq-corpo"></div>
</div>`;

function erroHtml(pedido, erro) {
  return `<div class="cartao">${estadoVazio({
    titulo: `Não consegui abrir ${pedido}`,
    texto: `O servidor respondeu: ${erro?.message || 'erro desconhecido'}.`,
    acao: '<div class="ac-pg-vazio-acoes"><button type="button" class="btn" data-ac-pg-tentar>Tentar de novo</button><a class="btn btn-fantasma" href="#/ativo">Voltar às ações</a></div>',
  })}</div>`;
}

// ===========================================================================
// Montagem
// ===========================================================================

async function montarUmaVez(raiz, estado, { forcar = false, tentarDeNovo }) {
  const pedido = limparTicker(estado?.ticker);
  if (!pedido) {
    raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Nenhum papel escolhido', texto: 'Abra uma empresa pela busca de ações.', acao: '<a class="btn" href="#/ativo">Ir para ações</a>' })}</div>`;
    return () => {};
  }

  raiz.innerHTML = esqueletoHtml();
  let d;
  let abas;
  try {
    [d, abas] = await Promise.all([pegarAtivo({ ticker: pedido }, { forcar }), carregarAbas()]);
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

  const disponiveis = abas.filter((a) => abaDisponivel(a, d));
  const info = {
    papel, pedido, precoAtual, dataDoPreco,
    mercado: mercadoDoPapel(d, papel),
    consenso: consensoDe(d, precoAtual, papel),
    abasDisponiveis: disponiveis,
  };

  if (!disponiveis.length) {
    raiz.innerHTML = `<div class="ac-pg">${cabecalhoHtml(d, info)}<div class="cartao">${estadoVazio({ titulo: 'Abas indisponíveis', texto: 'Os módulos da página não carregaram. Recarregue a página.' })}</div></div>`;
    return () => {};
  }

  raiz.innerHTML = `<div class="ac-pg">
    ${cabecalhoHtml(d, info)}
    <div class="ac-pg-abas" role="tablist" aria-label="Seções da empresa"${disponiveis.length === 1 ? ' hidden' : ''}>
      ${disponiveis.map((a) => `<button type="button" role="tab" class="ac-pg-aba" id="ac-pg-aba-${esc(a.id)}" data-ac-pg-aba="${esc(a.id)}"
        aria-selected="false" aria-controls="ac-pg-painel" tabindex="-1">${esc(a.rotulo)}</button>`).join('')}
    </div>
    <div class="ac-pg-painel" id="ac-pg-painel" role="tabpanel"></div>
  </div>`;

  const caixaDasAbas = raiz.querySelector('.ac-pg-abas');
  const painel = raiz.querySelector('.ac-pg-painel');
  const botoes = [...caixaDasAbas.querySelectorAll('[data-ac-pg-aba]')];
  let limparAba = null;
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
    irParaAba: (id) => abrirAba(id, { escolhida: true, rolar: true }),
  };

  const desmontarAba = () => {
    const fn = limparAba;
    limparAba = null;
    if (typeof fn === 'function') { try { fn(); } catch (erro) { console.warn('[ativo] limpeza da aba falhou', erro); } }
  };

  /*
   * O painel de cada aba é um elemento novo. Evento ligado com `delegar` no
   * próprio painel não tem como ser desligado (a função não devolve nada), e
   * no painel reaproveitado ele se somaria a cada volta à aba: o clique
   * contaria duas, três vezes. Elemento novo leva os eventos velhos junto.
   */
  function abrirAba(id, { escolhida = false, rolar = false, foco = false } = {}) {
    const aba = disponiveis.find((a) => a.id === id) || disponiveis[0];
    if (escolhida) {
      if (estado) estado.aba = aba.id;
      gravarPreferencia(PREFERENCIA_ABA, aba.id);
    }
    if (abaAtual === aba.id && limparAba !== null) return;
    desmontarAba();
    abaAtual = aba.id;
    const minha = ++geracao;

    for (const b of botoes) {
      const ativa = b.dataset.acPgAba === aba.id;
      b.setAttribute('aria-selected', String(ativa));
      b.tabIndex = ativa ? 0 : -1;
      b.classList.toggle('ativa', ativa);
      if (ativa) {
        if (foco) b.focus();
        // Só a faixa de abas rola para mostrar a aba (no celular ela é mais larga que a tela).
        const esquerda = b.offsetLeft - caixaDasAbas.offsetLeft;
        if (esquerda < caixaDasAbas.scrollLeft || esquerda + b.offsetWidth > caixaDasAbas.scrollLeft + caixaDasAbas.clientWidth) {
          caixaDasAbas.scrollLeft = Math.max(0, esquerda - 24);
        }
      }
    }
    painel.setAttribute('aria-labelledby', `ac-pg-aba-${aba.id}`);

    const corpo = document.createElement('div');
    corpo.className = 'ac-pg-corpo';
    corpo.dataset.aba = aba.id;
    painel.replaceChildren(corpo);

    try {
      const avisos = avisosDaAba(d, aba.id);
      corpo.innerHTML = (avisos.length ? `<div class="ac-pg-avisos">${avisos.map((t) => recado(t)).join('')}</div>` : '')
        + (aba.modulo.html(d, ctx) || '');
      const r = typeof aba.modulo.montar === 'function' ? aba.modulo.montar(corpo, d, ctx) : null;
      if (r && typeof r.then === 'function') {
        // Montagem assíncrona: se o usuário já trocou de aba, a limpeza roda na chegada.
        limparAba = () => {};
        r.then((fn) => {
          if (typeof fn !== 'function') return;
          if (minha === geracao) limparAba = fn;
          else fn();
        }).catch((erro) => console.warn(`[ativo] aba "${aba.id}" falhou ao montar`, erro));
      } else {
        limparAba = typeof r === 'function' ? r : () => {};
      }
    } catch (erro) {
      console.error(`[ativo] aba "${aba.id}" falhou`, erro);
      corpo.innerHTML = `<div class="cartao">${estadoVazio({ titulo: `A aba ${aba.rotulo} falhou`, texto: String(erro?.message || erro) })}</div>`;
      limparAba = () => {};
    }

    /*
     * Quem rolou até o fim de uma aba longa e troca de aba cairia no meio da
     * outra. Se o começo do painel ficou acima da faixa de abas (que gruda no
     * topo), a tela volta até ele.
     */
    if (rolar) {
      const tela = raiz.closest('.tela');
      const topoDoPainel = painel.getBoundingClientRect().top;
      const baseDasAbas = caixaDasAbas.getBoundingClientRect().bottom;
      if (tela && topoDoPainel < baseDasAbas) tela.scrollTop -= baseDasAbas - topoDoPainel + 8;
    }
  }

  // ---- Eventos da página (cabeçalho e faixa de abas). Os das abas são delas.
  const aoClicar = (ev) => {
    const botaoAba = ev.target.closest('[data-ac-pg-aba]');
    if (botaoAba && caixaDasAbas.contains(botaoAba)) {
      abrirAba(botaoAba.dataset.acPgAba, { escolhida: true, rolar: true });
      return;
    }
    const ir = ev.target.closest('[data-ac-pg-ir]');
    if (ir && raiz.contains(ir) && !painel.contains(ir)) {
      abrirAba(ir.dataset.acPgIr, { escolhida: true, rolar: true });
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
   * research abre de novo no Research.
   */
  const pedida = estado?.aba || lerPreferencia(PREFERENCIA_ABA, null) || 'visao';
  abrirAba(disponiveis.some((a) => a.id === pedida) ? pedida : disponiveis[0].id);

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
