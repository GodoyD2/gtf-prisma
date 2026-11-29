// Ajustes: fontes de dados, backup e preferências.

import * as store from '../store.js';
import * as api from '../api.js';
import { listarBenchmarks, GRUPOS } from '../benchmarks.js';
import { esc, icone, toast, confirmar, baixarArquivo, escolherArquivo, delegar, $ } from '../ui.js';
import { hoje, fracaoParaCampo } from '../fmt.js';
import { invalidarContexto } from '../main.js';
import { visualAtual, definirVisual } from '../visual.js';
import { cascaLigada, definirEscolhaDaCasca } from '../casca-bandeira.js';

function bloco(titulo, subtitulo, corpo) {
  return `<div class="cartao">
    <div class="cartao-cabeca"><div><h3>${esc(titulo)}</h3>
      ${subtitulo ? `<div class="rotulo">${esc(subtitulo)}</div>` : ''}</div></div>
    <div class="cartao-corpo">${corpo}</div>
  </div>`;
}

function estado(situacao, texto) {
  return `<span class="linha-flex" style="gap:7px;font-size:13px">
    <span class="ponto ${situacao}"></span>${esc(texto)}</span>`;
}

export default {
  precisaCarteira: false,

  titulo: () => `<h1>Ajustes</h1><span class="rotulo">Prisma Interno · GTF Capital</span>`,

  acoes: () => `<button class="btn btn-fantasma btn-icone" data-acao="tema" title="Alternar tema">${icone('tema')}</button>`,

  async montar(raiz) {
    const ambiente = await api.ambiente();
    const metas = store.pref('metas') || {};
    const padrao = store.pref('benchmarksPadrao') || ['ibov', 'cdi'];
    const carteiras = store.carteiras();
    const totalTransacoes = store.tudo().transacoes.length;

    const visual = visualAtual();
    /*
     * Só administrador vê fontes, benchmarks padrão, backup e a zona de perigo.
     *
     * São ações sobre a base INTEIRA. O servidor já ignora a gravação de quem não
     * pode editar, mas um login de leitura via "Apagar tudo" e "Importar backup"
     * na tela (02/10/2026), e botão que não faz nada, ou que assusta, não é
     * controle de acesso. `meuAcesso()` é null no modo local, sem login: aí vale tudo.
     */
    const acesso = store.meuAcesso();
    const admin = !acesso || !!acesso.admin;
    raiz.innerHTML = `
      ${bloco('Aparência', 'só a roupa do painel: números e documentos de cliente não mudam', `
        <div class="linha-flex" style="gap:14px;flex-wrap:wrap;margin-bottom:12px">
          <span class="rotulo">Interface</span>
          <div class="segmento" role="radiogroup" aria-label="Interface do painel" data-casca-seletor>
            <button type="button" role="radio" data-casca="nova" aria-checked="${cascaLigada()}"
              class="${cascaLigada() ? 'ativo' : ''}">Nova</button>
            <button type="button" role="radio" data-casca="atual" aria-checked="${!cascaLigada()}"
              class="${cascaLigada() ? '' : 'ativo'}">Visual anterior</button>
          </div>
          <span class="mudo-2" style="font-size:11.5px">vale para este navegador e recarrega a página; o padrão é a Nova</span>
        </div>
        <div class="linha-flex" style="gap:14px;flex-wrap:wrap${cascaLigada() ? ';display:none' : ''}">
          <span class="rotulo">Visual</span>
          <div class="segmento" role="radiogroup" aria-label="Visual do painel" data-visual-seletor>
            <button type="button" role="radio" data-visual="classico" aria-checked="${visual === 'classico'}"
              class="${visual === 'classico' ? 'ativo' : ''}">Clássico</button>
            <button type="button" role="radio" data-visual="novo" aria-checked="${visual === 'novo'}"
              class="${visual === 'novo' ? 'ativo' : ''}">Novo</button>
          </div>
          <span class="mudo-2" style="font-size:11.5px">vale para este navegador; o padrão é o Clássico</span>
        </div>`)}

      ${admin ? bloco('Fontes de dados', 'de onde vem cada número', `
        <div class="empilha" style="gap:16px">
          <div class="entre" style="align-items:flex-start;gap:20px;flex-wrap:wrap">
            <div class="empilha" style="gap:6px;min-width:230px">
              <span class="rotulo">Cotação e proventos</span>
              ${estado(ambiente.brapiToken ? 'ok' : 'erro', ambiente.brapiToken ? 'brapi.dev conectada' : 'sem token da brapi')}
              <span class="mudo-2" style="font-size:11.5px">preço do dia, busca de ativos e proventos anunciados</span>
            </div>
            <div class="empilha" style="gap:6px;min-width:230px">
              <span class="rotulo">Histórico longo</span>
              ${estado(ambiente.cotahist ? 'ok' : 'alerta', ambiente.cotahist ? 'COTAHIST importado' : 'COTAHIST não importado')}
              <span class="mudo-2" style="font-size:11.5px">série oficial da B3, fechamento de todos os pregões</span>
            </div>
            <div class="empilha" style="gap:6px;min-width:230px">
              <span class="rotulo">Benchmarks macro</span>
              ${estado('ok', 'Banco Central (SGS)')}
              <span class="mudo-2" style="font-size:11.5px">CDI, Selic, IPCA, IGP-M, poupança e dólar</span>
            </div>
          </div>

          ${!ambiente.brapiToken ? `
          <div class="filete">${icone('alerta')}<span>
            Sem token, as cotações não carregam. Pegue o seu em <b>brapi.dev/dashboard</b>, abra o arquivo
            <code>.env.local</code> na raiz do projeto, preencha <code>BRAPI_TOKEN=</code> e reinicie o servidor.
            O token fica só no servidor: o navegador nunca vê.</span></div>` : ''}

          ${!ambiente.cotahist ? `
          <div class="filete info">${icone('info')}<span>
            O plano gratuito da brapi entrega 3 meses de histórico. Para anos, rode no terminal
            <code>npm run cotahist</code>. Baixa a série oficial da B3, é gratuita e sem limite.
            Depois recarregue esta página.</span></div>` : ''}

          <div class="linha-flex">
            <button class="btn btn-p" data-limpar-cache>Limpar cache de cotações</button>
            <span class="mudo-2" style="font-size:11.5px">força buscar tudo de novo na próxima atualização</span>
          </div>
        </div>`) : ''}

      ${admin ? bloco('Benchmarks', 'quais aparecem por padrão em carteira nova', `
        <form id="form-padrao" class="empilha" style="gap:14px">
          ${GRUPOS.map((grupo) => {
            const doGrupo = listarBenchmarks().filter((b) => b.grupo === grupo);
            return `<div>
              <div class="rotulo" style="margin-bottom:8px">${esc(grupo)}</div>
              <div class="pilulas">
                ${doGrupo.map((b) => `
                  <label class="pilula ${padrao.includes(b.id) ? 'ativa' : ''}" style="--cor:${b.cor}"
                         title="${esc(b.nome)}${b.nota ? ` · ${b.nota}` : ''}">
                    <input type="checkbox" name="bench" value="${b.id}" ${padrao.includes(b.id) ? 'checked' : ''} hidden>
                    <span class="marca-cor"></span>${esc(b.curto)}
                  </label>`).join('')}
              </div>
            </div>`;
          }).join('')}

          <div class="grade g-3" style="gap:12px;border-top:1px solid var(--linha-suave);padding-top:14px">
            <div class="campo"><label>IPCA + (% a.a.)</label>
              <input class="entrada num" name="metaIpca" value="${fracaoParaCampo(metas.metaIpca, 0.06)}"></div>
            <div class="campo"><label>CDI + (% a.a.)</label>
              <input class="entrada num" name="metaCdi" value="${fracaoParaCampo(metas.metaCdi, 0.02)}"></div>
            <div class="campo"><label>% do CDI</label>
              <input class="entrada num" name="metaPctCdi" value="${fracaoParaCampo(metas.metaPctCdi, 1.1)}"></div>
          </div>

          <div><button class="btn btn-primario btn-p" type="submit">Salvar preferências</button></div>
        </form>`) : ''}

      ${admin ? bloco('Base de dados', `${carteiras.length} carteiras · ${totalTransacoes} transações`, `
        <div class="empilha" style="gap:14px">
          <div class="chave-valor">
            <div><span>Onde está gravada</span><span>${esc({
              arquivo: 'arquivo local (data/db.json)',
              supabase: 'Supabase',
              leitura: 'repositório, somente leitura',
              navegador: 'navegador (localStorage)',
            }[ambiente.persistencia] || ambiente.persistencia)}</span></div>
          </div>
          ${ambiente.persistencia === 'leitura' ? `
            <div class="filete info">${icone('info')}<span>
              Este é o painel publicado: a base vem do repositório e não aceita edição aqui.
              Para publicar carteira nova, rode o importador na máquina e dê push na branch main.</span></div>` : ''}
          ${ambiente.persistencia === 'navegador' ? `
            <div class="filete">${icone('alerta')}<span>
              A base está no navegador. Limpar dados do site apaga tudo. Exporte um backup de vez em quando,
              ou configure o Supabase para a base ficar no servidor.</span></div>` : ''}
          <div class="linha-flex" style="flex-wrap:wrap">
            <button class="btn btn-p" data-exportar>${icone('baixar')} Exportar backup</button>
            <button class="btn btn-p" data-importar>${icone('subir')} Importar backup</button>
          </div>
        </div>`) : ''}

      ${admin ? bloco('Zona de perigo', 'não tem desfazer', `
        <div class="entre" style="gap:16px;flex-wrap:wrap">
          <span class="mudo" style="font-size:13px">Apagar todas as carteiras e transações deste Prisma Interno.</span>
          <button class="btn btn-perigo btn-p" data-apagar-tudo>Apagar tudo</button>
        </div>`) : ''}

      <div class="cartao">
        <div class="cartao-corpo" style="display:flex;gap:16px;align-items:flex-start">
          <svg style="width:34px;height:34px;color:var(--brand-vivo);flex-shrink:0"><use href="#i-prisma"/></svg>
          <div class="empilha" style="gap:6px">
            <b style="font-size:13.5px;letter-spacing:0.1em">PRISMA INTERNO</b>
            <span class="mudo" style="font-size:12.5px;line-height:1.65;max-width:640px">
              Um prisma separa o que chega inteiro. É o que este painel faz com o retorno das carteiras da GTF:
              quanto veio de preço, quanto veio de provento, quanto veio de câmbio, e quanto sobra depois de
              descontar o benchmark. Cotação pela brapi.dev, histórico pela série oficial da B3, proventos pelo
              Fundamentus, indicadores macro pelo Banco Central. Rentabilidade time-weighted, que é o que permite
              comparar com benchmark sem que aporte e resgate distorçam.
            </span>
          </div>
        </div>
      </div>`;

    // ------------------------------------------------------------------ ações
    delegar(raiz, 'click', '[data-casca-seletor] button', (ev, botao) => {
      const quer = botao.dataset.casca;
      if ((quer === 'nova') === cascaLigada()) return;
      // A Nova é o padrão: escolhê-la apaga a escolha em vez de gravar 'nova'.
      definirEscolhaDaCasca(quer === 'nova' ? 'auto' : 'atual');
    });

    delegar(raiz, 'click', '[data-visual-seletor] button', (ev, botao) => {
      const escolhido = definirVisual(botao.dataset.visual);
      raiz.querySelectorAll('[data-visual-seletor] button').forEach((b) => {
        const ligado = b.dataset.visual === escolhido;
        b.classList.toggle('ativo', ligado);
        b.setAttribute('aria-checked', String(ligado));
      });
    });

    delegar(raiz, 'change', 'input[type=checkbox]', (ev, campo) => {
      campo.closest('.pilula')?.classList.toggle('ativa', campo.checked);
    });

    $('#form-padrao', raiz)?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const form = ev.target;
      const marcados = [...form.querySelectorAll('input[name=bench]:checked')].map((i) => i.value);
      const lerPct = (nome, valorPadrao) => {
        const lido = Number(String(form[nome].value).replace(',', '.'));
        return Number.isFinite(lido) ? lido / 100 : valorPadrao;
      };
      store.pref('benchmarksPadrao', marcados.length ? marcados : ['ibov', 'cdi']);
      store.pref('metas', {
        metaIpca: lerPct('metaIpca', 0.06),
        metaCdi: lerPct('metaCdi', 0.02),
        metaPctCdi: lerPct('metaPctCdi', 1.1),
      });
      invalidarContexto();
      toast('Preferências salvas.', 'ok', 2200);
    });

    raiz.querySelector('[data-limpar-cache]')?.addEventListener('click', () => {
      api.limparCacheCotacoes();
      invalidarContexto();
      toast('Cache limpo. As próximas cotações vêm direto da fonte.', 'ok', 2600);
    });

    raiz.querySelector('[data-exportar]')?.addEventListener('click', () => {
      baixarArquivo(`prisma-backup-${hoje()}.json`, store.exportar());
      toast('Backup exportado.', 'ok', 2200);
    });

    raiz.querySelector('[data-importar]')?.addEventListener('click', async () => {
      const arquivo = await escolherArquivo('.json');
      if (!arquivo) return;
      const substituir = await confirmar(
        'Substituir tudo pelo backup? "Cancelar" mescla: mantém o que já existe e acrescenta o que falta.',
        { titulo: 'Importar backup', textoOk: 'Substituir tudo', perigo: true },
      );
      try {
        const resultado = await store.importar(arquivo.texto, { substituir });
        invalidarContexto();
        toast(`Importado: ${resultado.carteiras} carteiras, ${resultado.transacoes} transações.`, 'ok', 3200);
        setTimeout(() => location.reload(), 900);
      } catch (erro) {
        toast(`Arquivo inválido: ${erro.message}`, 'erro');
      }
    });

    raiz.querySelector('[data-apagar-tudo]')?.addEventListener('click', async () => {
      const certeza = await confirmar(
        `Apagar ${carteiras.length} carteiras e ${totalTransacoes} transações. Exporte um backup antes se tiver dúvida.`,
        { textoOk: 'Apagar tudo' },
      );
      if (!certeza) return;
      await store.limparTudo();
      await store.garantirGravado();
      invalidarContexto();
      toast('Base zerada.', 'ok', 2200);
      location.hash = '#/carteiras';
      location.reload();
    });

    return [];
  },
};
