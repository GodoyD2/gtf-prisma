// Saúde dos dados (prévia da casca nova): cada fonte, o estado dela e o comando que a refaz.
// Só leitura. O servidor lê o cabeçalho dos arquivos de cache/ e a cauda dos logs das tarefas
// agendadas (api/_saude.js); aqui só se desenha o que ele devolveu.

import { esc, estadoVazio } from '../ui.js';
import { cabecalho } from '../auth.js';

const COR = { ok: 'var(--alta)', aviso: 'var(--aviso)', erro: 'var(--baixa)', semLeitura: 'var(--txt-3)' };
const ROTULO = { ok: 'em dia', aviso: 'atenção', erro: 'com problema', semLeitura: 'sem leitura' };
const PESO = { erro: 0, aviso: 1, semLeitura: 2, ok: 3 };

function linhaDaFonte(f) {
  return `<li class="sd-fonte">
    <i style="background:${COR[f.estado] || COR.semLeitura}"></i>
    <span class="sd-nome"><b>${esc(f.nome)}</b><small>${esc(f.detalhe || '')}</small></span>
    <span class="sd-estado"><b class="sd-${f.estado}">${esc(f.texto)}</b><small>${ROTULO[f.estado] || ''}</small></span>
    ${f.comando ? `<code class="sd-comando">${esc(f.comando)}</code>` : '<span></span>'}
  </li>`;
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Saúde dos dados</h1><span class="rotulo">cada fonte, até onde ela vai e o que falhou</span>',
  acoes: () => '<button class="btn" type="button" data-sd-reler>Ler de novo</button>',

  async montar(raiz) {
    const desenhar = async () => {
      raiz.innerHTML = '<div class="hj-bloco esqueleto" style="height:420px"></div>';
      let s;
      try {
        const r = await fetch('/api/saude', { headers: await cabecalho() });
        const corpo = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(corpo.erro || `HTTP ${r.status}`);
        s = corpo;
      } catch (erro) {
        if (!raiz.isConnected) return;
        raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Saúde dos dados indisponível', texto: `Não consegui ler o estado das fontes (${esc(erro.message)}). A leitura depende do cache e dos logs desta máquina.` })}</div>`;
        return;
      }
      if (!raiz.isConnected) return;
      const fontes = [...s.fontes].sort((a, b) => PESO[a.estado] - PESO[b.estado]);
      const conta = (estado) => s.fontes.filter((f) => f.estado === estado).length;
      const lido = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(s.lidoEm));
      raiz.innerHTML = `<div class="sd">
        <section class="sd-faixa" aria-label="Resumo">
          <div><small>Fontes</small><b>${s.fontes.length}</b><span>lidas em ${esc(lido)}</span></div>
          <div><small>Em dia</small><b class="alta">${conta('ok')}</b><span>sem nada a fazer</span></div>
          <div><small>Atenção</small><b${conta('aviso') ? ' style="color:var(--aviso)"' : ''}>${conta('aviso')}</b><span>atrasada ou com falha recente</span></div>
          <div><small>Com problema</small><b${conta('erro') ? ' class="baixa"' : ''}>${conta('erro')}</b><span>parada ou falhando</span></div>
        </section>
        <section class="hj-bloco" aria-labelledby="sd-fontes-t">
          <div class="hj-cab hj-justa"><h2 id="sd-fontes-t">Fontes</h2><span class="hj-nota">o que está pior vem primeiro</span></div>
          <ul class="hj-linhas">${fontes.map(linhaDaFonte).join('')}</ul>
        </section>
        ${s.tarefas?.length ? `<section class="hj-bloco" aria-labelledby="sd-tarefas-t">
          <div class="hj-cab hj-justa"><h2 id="sd-tarefas-t">Tarefas agendadas</h2><span class="hj-nota">do log desta máquina</span></div>
          <ul class="hj-linhas">${s.tarefas.map((t) => `<li class="sd-fonte sd-tarefa">
            <i style="background:${COR[t.estado]}"></i>
            <span class="sd-nome"><b>${esc(t.nome)}</b><small>${esc(t.texto)}</small></span>
            <span class="sd-log">${(t.linhas || []).map((l) => `<code>${esc(l)}</code>`).join('')}</span>
          </li>`).join('')}</ul>
        </section>` : ''}
        ${s.pendencias?.length ? `<section class="hj-bloco" aria-labelledby="sd-pend-t">
          <div class="hj-cab hj-justa"><h2 id="sd-pend-t">Precisa de você</h2><span class="hj-nota">as mesmas pendências da tela Hoje</span></div>
          <ul class="hj-linhas">${s.pendencias.map((p) => `<li class="hj-pend"><i style="background:${p.cor === 'erro' ? COR.erro : p.cor === 'aviso' ? COR.aviso : COR.semLeitura}"></i>
            <span class="hj-pend-txt"><b>${esc(p.titulo)}</b><span>${esc(p.detalhe)}</span></span></li>`).join('')}</ul>
        </section>` : ''}
      </div>`;
    };
    const reler = (ev) => { if (ev.target.closest('[data-sd-reler]')) desenhar(); };
    document.getElementById('topo-acoes')?.addEventListener('click', reler);
    await desenhar();
    return () => document.getElementById('topo-acoes')?.removeEventListener('click', reler);
  },
};
