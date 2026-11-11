import * as fmt from '../fmt.js';
import { esc, estadoVazio, toast } from '../ui.js';
import { linkEmpresa, pegarAtivo } from '../ativo/comum.js';
import { abrirRelatorio } from '../ativo/relatorios.js';
import { guardarPosicoes, flip } from '../motion.js';

const POR_PAGINA = 20;
const TIPOS = [
  { id: 'empresa', nome: 'Empresa' },
  { id: 'setorial', nome: 'Setorial' },
  { id: 'macro', nome: 'Macroeconomia' },
];

// Voltar de uma empresa ou do Drive mantém o ponto da pesquisa nesta sessão.
let pesquisa = { busca: '', setor: '', casa: '', tipo: '', de: '', ate: '', pagina: 1 };

function opcoes(itens, selecionado, padrao) {
  const lista = itens.map((item) => (typeof item === 'string' ? { id: item, nome: item } : item));
  if (selecionado && !lista.some((item) => item.id === selecionado)) lista.push({ id: selecionado, nome: selecionado });
  return `<option value="">${esc(padrao)}</option>${lista.map((item) => `<option value="${esc(item.id)}"${item.id === selecionado ? ' selected' : ''}>${esc(item.nome)}</option>`).join('')}`;
}

function temFiltros() {
  return ['busca', 'setor', 'casa', 'tipo', 'de', 'ate'].some((chave) => String(pesquisa[chave]).trim());
}

function iconeExterno() {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M14 4h6v6M20 4l-9 9M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>';
}

function linhaDoRelatorio(item, indice, nomesDosTipos) {
  const tipo = nomesDosTipos.get(item.tipo) || 'Relatório';
  const empresa = item.empresa || '';
  const titulo = item.titulo || empresa || 'Relatório de research';
  const contexto = [
    item.ticker ? `<a class="ac-rep-ticker" href="${esc(linkEmpresa(item.ticker))}" title="Ver a empresa no Prisma">${esc(item.ticker)}</a>` : '',
    empresa && !titulo.toLocaleLowerCase('pt-BR').includes(empresa.toLocaleLowerCase('pt-BR')) ? `<span>${esc(empresa)}</span>` : '',
    item.setor ? `<span>${esc(item.setor)}</span>` : '',
  ].filter(Boolean);
  return `<li class="ac-rep-item" data-chave="${esc(item.chave || `${item.casa}|${item.data}|${titulo}`)}">
    <div class="ac-rep-item-conteudo">
      <div class="ac-rep-item-meta"><span class="ac-rep-casa">${esc(item.casa || 'Casa não informada')}</span>
        ${item.data ? `<time datetime="${esc(item.data)}">${esc(fmt.data(item.data))}</time>` : '<span>Sem data</span>'}
        <span class="ac-rep-tipo">${esc(tipo)}</span></div>
      <h3>${esc(titulo)}</h3>
      ${contexto.length ? `<div class="ac-rep-contexto">${contexto.join('')}</div>` : ''}
    </div>
    <button type="button" class="btn btn-p ac-rep-abrir" data-relatorio="${indice}"${item.chave ? '' : ' disabled'} aria-label="${esc(`Abrir no Drive: ${titulo}`)}">Abrir no Drive${iconeExterno()}</button>
  </li>`;
}

function formulario() {
  return `<form class="cartao ac-rep-form" role="search" aria-label="Pesquisar relatórios">
    <div class="ac-rep-busca-linha">
      <label class="ac-rep-campo ac-rep-busca">Empresa, ticker ou tema
        <span class="ac-rep-entrada-busca"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
          <input class="entrada" type="search" name="busca" value="${esc(pesquisa.busca)}" placeholder="Ex.: Cosan, CSAN3 ou bancos" maxlength="180" autocomplete="off" enterkeyhint="search">
        </span>
      </label>
      <button type="submit" class="btn btn-primario ac-rep-pesquisar">Pesquisar</button>
    </div>
    <div class="ac-rep-filtros">
      <label class="ac-rep-campo">Setor<select class="entrada" name="setor" disabled>${opcoes([], pesquisa.setor, 'Todos os setores')}</select></label>
      <label class="ac-rep-campo">Casa de análise<select class="entrada" name="casa" disabled>${opcoes([], pesquisa.casa, 'Todas as casas')}</select></label>
      <label class="ac-rep-campo">Tipo de relatório<select class="entrada" name="tipo">${opcoes(TIPOS, pesquisa.tipo, 'Todos os tipos')}</select></label>
    </div>
    <div class="ac-rep-form-rodape">
      <details class="ac-rep-periodo"${pesquisa.de || pesquisa.ate ? ' open' : ''}>
        <summary>Período <span data-periodo-resumo>${pesquisa.de || pesquisa.ate ? 'definido' : 'opcional'}</span></summary>
        <div class="ac-rep-datas">
          <label class="ac-rep-campo">Publicado de<input class="entrada" type="date" name="de" value="${esc(pesquisa.de)}"></label>
          <label class="ac-rep-campo">Até<input class="entrada" type="date" name="ate" value="${esc(pesquisa.ate)}"></label>
        </div>
      </details>
      <button type="button" class="btn btn-p btn-fantasma ac-rep-limpar" data-limpar${temFiltros() ? '' : ' hidden'}>Limpar filtros</button>
    </div>
    <p class="ac-rep-validacao" role="status" data-validacao hidden></p>
  </form>`;
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Relatórios</h1><span class="rotulo">biblioteca de research das casas</span>',

  async montar(raiz) {
    let encerrada = false;
    let requisicao = 0;
    let espera = null;
    let resultado = null;
    let assinaturaDosFiltros = '';
    const eventos = new AbortController();

    raiz.innerHTML = `<section class="ac-rep-pagina">
      <header class="ac-rep-intro"><div><h2>Relatórios de research</h2><p>Pesquise por empresa, setor ou tema e acesse os documentos originais.</p></div><p class="ac-rep-acervo" data-acervo></p></header>
      ${formulario()}
      <section class="cartao ac-rep-resultados" aria-label="Resultados da pesquisa" aria-busy="true">
        <header class="ac-rep-resultados-cabeca"><h3 data-contador role="status" aria-live="polite">Carregando relatórios…</h3><span data-ordem hidden>Mais recentes primeiro</span></header>
        <div data-resultados></div>
        <nav class="ac-rep-paginacao" aria-label="Páginas de relatórios" data-paginacao hidden></nav>
      </section>
      <p class="ac-recado ac-rep-nota">Os originais são abertos no Drive, conforme as permissões da sua conta Google.</p>
    </section>`;

    const $ = (seletor) => raiz.querySelector(seletor);
    const form = $('form');
    const campo = (nome) => form.elements.namedItem(nome);
    const resultados = $('[data-resultados]');
    const paginacao = $('[data-paginacao]');
    const contador = $('[data-contador]');
    const painel = $('.ac-rep-resultados');

    const atualizarFormulario = () => {
      $('[data-limpar]').hidden = !temFiltros();
      $('[data-periodo-resumo]').textContent = pesquisa.de || pesquisa.ate ? 'definido' : 'opcional';
      campo('de').max = pesquisa.ate || '';
      campo('ate').min = pesquisa.de || '';
    };

    const validarPeriodo = () => {
      const invalido = pesquisa.de && pesquisa.ate && pesquisa.de > pesquisa.ate;
      $('[data-validacao]').hidden = !invalido;
      $('[data-validacao]').textContent = invalido ? 'A data final deve ser igual ou posterior à data inicial.' : '';
      campo('ate').setCustomValidity(invalido ? 'Revise o período da pesquisa.' : '');
      return !invalido;
    };

    const atualizarFiltros = (filtros) => {
      if (!filtros) return;
      const assinatura = JSON.stringify(filtros);
      if (assinatura === assinaturaDosFiltros) return;
      assinaturaDosFiltros = assinatura;
      campo('setor').innerHTML = opcoes(filtros.setores || [], pesquisa.setor, 'Todos os setores');
      campo('casa').innerHTML = opcoes(filtros.casas || [], pesquisa.casa, 'Todas as casas');
      campo('tipo').innerHTML = opcoes(filtros.tipos?.length ? filtros.tipos : TIPOS, pesquisa.tipo, 'Todos os tipos');
      campo('setor').disabled = false;
      campo('casa').disabled = false;
    };

    const atualizarAcervo = (acervo) => {
      if (!acervo) return;
      const partes = [];
      if (Number.isFinite(acervo.total)) partes.push(`${fmt.numero(acervo.total, 0)} documentos no acervo`);
      if (acervo.ultimaData) partes.push(`Último relatório de ${fmt.data(acervo.ultimaData)}`);
      $('[data-acervo]').textContent = partes.join(' · ');
      if (acervo.atualizadoEm) {
        const data = new Date(acervo.atualizadoEm);
        if (Number.isFinite(data.getTime())) $('[data-acervo]').title = `Acervo sincronizado em ${data.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}`;
      }
    };

    const desenhar = (dados) => {
      resultado = dados;
      const itens = Array.isArray(dados.itens) ? dados.itens : [];
      const total = Number.isFinite(dados.total) ? Math.max(0, dados.total) : itens.length;
      const pagina = Math.max(1, Number(dados.pagina) || 1);
      const porPagina = Math.max(1, Number(dados.porPagina) || POR_PAGINA);
      const paginas = Math.max(1, Number(dados.paginas) || Math.ceil(total / porPagina));
      pesquisa.pagina = pagina;
      contador.textContent = `${fmt.numero(total, 0)} ${total === 1 ? 'relatório encontrado' : 'relatórios encontrados'}`;
      $('[data-ordem]').hidden = !itens.length;
      atualizarFiltros(dados.filtros);
      atualizarAcervo(dados.acervo);

      if (!itens.length) {
        resultados.innerHTML = estadoVazio({
          titulo: temFiltros() ? 'Nenhum relatório nesta pesquisa' : 'Nenhum relatório disponível',
          texto: temFiltros() ? 'Tente outro nome, ticker ou tema, ou remova um dos filtros.' : 'Os documentos aparecerão aqui quando o acervo for sincronizado.',
          acao: temFiltros() ? '<button type="button" class="btn" data-limpar>Limpar filtros</button>' : '',
        });
        paginacao.hidden = true;
        return;
      }

      const nomesDosTipos = new Map([...(dados.filtros?.tipos || TIPOS)].map((tipo) => [tipo.id, tipo.nome]));
      // Lista pequena (uma página): o que continua na nova pesquisa desliza até o lugar novo (FLIP)
      // e o que chegou acende, em vez de a lista inteira trocar de uma vez.
      guardarPosicoes('research', resultados.querySelectorAll('.ac-rep-item'));
      resultados.innerHTML = `<ol class="ac-rep-lista">${itens.map((item, indice) => linhaDoRelatorio(item, indice, nomesDosTipos)).join('')}</ol>`;
      if (itens.length <= 30) flip('research', resultados.querySelectorAll('.ac-rep-item'), undefined, { validade: 60000 });
      paginacao.hidden = paginas < 2;
      paginacao.innerHTML = `<span class="ac-rep-intervalo">${fmt.numero((pagina - 1) * porPagina + 1, 0)} a ${fmt.numero(Math.min(pagina * porPagina, total), 0)} de ${fmt.numero(total, 0)}</span>
        <div class="ac-rep-paginas"><button type="button" class="btn btn-p" data-pagina="${pagina - 1}"${pagina <= 1 ? ' disabled' : ''}>Anterior</button>
          <span>Página ${fmt.numero(pagina, 0)} de ${fmt.numero(paginas, 0)}</span>
          <button type="button" class="btn btn-p" data-pagina="${pagina + 1}"${pagina >= paginas ? ' disabled' : ''}>Próxima</button></div>`;
    };

    const carregar = async ({ forcar = false, voltarAoTopo = false } = {}) => {
      clearTimeout(espera);
      if (!validarPeriodo()) return;
      const numero = ++requisicao;
      painel.setAttribute('aria-busy', 'true');
      contador.textContent = 'Pesquisando relatórios…';
      $('[data-ordem]').hidden = true;
      paginacao.hidden = true;
      resultados.innerHTML = '<div class="ac-rep-carregando" aria-hidden="true"><div class="esqueleto"></div><div class="esqueleto"></div><div class="esqueleto"></div></div>';
      try {
        const dados = await pegarAtivo({ relatorios: 1, ...pesquisa, busca: pesquisa.busca.trim(), porPagina: POR_PAGINA }, { forcar });
        if (encerrada || numero !== requisicao || !raiz.isConnected) return;
        desenhar(dados);
        if (voltarAoTopo) painel.scrollIntoView({ block: 'start' });
      } catch (erro) {
        if (encerrada || numero !== requisicao || !raiz.isConnected) return;
        resultado = null;
        contador.textContent = 'Pesquisa indisponível';
        resultados.innerHTML = estadoVazio({ titulo: 'Não foi possível carregar os relatórios', texto: erro.message || 'Tente novamente em instantes.', acao: '<button type="button" class="btn" data-recarregar>Tentar novamente</button>' });
      } finally {
        if (!encerrada && numero === requisicao) painel.setAttribute('aria-busy', 'false');
      }
    };

    const alterar = (nome, valor, aguardar = false) => {
      pesquisa[nome] = valor;
      pesquisa.pagina = 1;
      // Invalida já ao digitar: uma consulta anterior não pode chegar durante o debounce.
      ++requisicao;
      clearTimeout(espera);
      atualizarFormulario();
      if (!validarPeriodo()) {
        painel.setAttribute('aria-busy', 'false');
        contador.textContent = 'Revise o período da pesquisa';
        $('[data-ordem]').hidden = true;
        paginacao.hidden = true;
        resultado = null;
        resultados.innerHTML = estadoVazio({ titulo: 'Período inválido', texto: 'Ajuste as datas para pesquisar os relatórios.' });
        return;
      }
      if (aguardar) espera = setTimeout(() => carregar(), 300);
      else carregar();
    };

    const limpar = () => {
      pesquisa = { busca: '', setor: '', casa: '', tipo: '', de: '', ate: '', pagina: 1 };
      for (const nome of ['busca', 'setor', 'casa', 'tipo', 'de', 'ate']) campo(nome).value = '';
      ++requisicao;
      clearTimeout(espera);
      atualizarFormulario();
      carregar();
      campo('busca').focus();
    };

    form.addEventListener('submit', (evento) => {
      evento.preventDefault();
      pesquisa.busca = campo('busca').value;
      pesquisa.pagina = 1;
      atualizarFormulario();
      carregar();
    }, { signal: eventos.signal });
    campo('busca').addEventListener('input', (evento) => {
      if (!evento.isComposing) alterar('busca', evento.target.value, true);
    }, { signal: eventos.signal });
    campo('busca').addEventListener('compositionend', (evento) => alterar('busca', evento.target.value, true), { signal: eventos.signal });
    for (const nome of ['setor', 'casa', 'tipo', 'de', 'ate']) {
      campo(nome).addEventListener('change', () => alterar(nome, campo(nome).value), { signal: eventos.signal });
    }
    raiz.addEventListener('click', async (evento) => {
      const botao = evento.target.closest('button');
      if (!botao || !raiz.contains(botao) || botao.disabled) return;
      if (botao.hasAttribute('data-limpar')) return limpar();
      if (botao.hasAttribute('data-recarregar')) return carregar({ forcar: true });
      if (botao.hasAttribute('data-pagina')) {
        pesquisa.pagina = Number(botao.dataset.pagina);
        return carregar({ voltarAoTopo: true });
      }
      if (!botao.hasAttribute('data-relatorio')) return;
      const item = resultado?.itens?.[Number(botao.dataset.relatorio)];
      if (!item?.chave) return;
      botao.disabled = true;
      botao.textContent = 'Abrindo…';
      try {
        await abrirRelatorio(item.chave);
      } catch (erro) {
        if (!encerrada) toast(erro.message || 'Não foi possível abrir o relatório.', 'erro');
      } finally {
        if (botao.isConnected) {
          botao.disabled = false;
          botao.innerHTML = `Abrir no Drive${iconeExterno()}`;
        }
      }
    }, { signal: eventos.signal });

    atualizarFormulario();
    await carregar();
    return () => { encerrada = true; ++requisicao; clearTimeout(espera); eventos.abort(); };
  },
};
