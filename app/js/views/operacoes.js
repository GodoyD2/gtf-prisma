// Operações: o placar de trading da carteira.
//
// Preço médio e resultado de cada posição aberta, resultado de cada operação
// encerrada, taxa de acerto e o saldo em conta. É o que o cliente pede toda semana
// e a corretora não entrega. Critério: custo médio ponderado, o mesmo da razão.

import { operacoesDeTrading } from '../engine.js';
import { moeda, pct, numero, quantidade, data as fmtData, classeSinal } from '../fmt.js';
import { esc, toast, estadoVazio } from '../ui.js';

// Código de opção: 4 do papel + letra da série + strike. Ação e ETF nunca têm letra na 5ª posição.
const EH_OPCAO = /^[A-Z0-9]{4}[A-X]\d{2,3}$/;
export const NOMES_ESPECIAIS = { CAIXA: 'Saldo em conta', CDI: 'Caixinha CDI', BTC: 'Bitcoin' };

const sinal = (v) => `<span class="${classeSinal(v)}">${moeda(v)}</span>`;
const sinalPct = (v) => `<span class="${classeSinal(v)}">${pct(v, 1)}</span>`;

function textoWhatsApp(carteira, c, ops, abertas, saldo) {
  const linhas = [
    `*${carteira.nome}* · ${fmtData(new Date().toISOString().slice(0, 10))}`,
    '',
    `Patrimônio: ${moeda(c.patrimonio)}`,
    `Resultado realizado: ${moeda(ops.realizado)}`,
    `Resultado em aberto: ${moeda(abertas.reduce((t, p) => t + p.naoRealizado, 0))}`,
    ops.taxaAcerto === null ? '' : `Acerto: ${ops.acertos} de ${ops.encerradas.length} operações (${pct(ops.taxaAcerto, 0, false)})`,
    saldo === null ? '' : `Saldo em conta: ${moeda(saldo)}`,
    '',
    '*Posições*',
    ...abertas.map((p) => `${p.ticker}: ${quantidade(p.qtd)} · PM ${moeda(p.pm)} · ${pct(p.naoRealizadoPct, 1)}`),
  ];
  return linhas.filter((l, i) => l !== '' || linhas[i - 1] !== '').join('\n');
}

export default {
  precisaCarteira: true,
  titulo: (ctx) => `<h1>${esc(ctx.carteira.nome)}</h1><span class="rotulo">Operações</span>`,
  acoes: () => '<button class="btn" data-whatsapp>Copiar resumo</button>',

  async montar(raiz, ctx) {
    const { carteira, transacoes, consolidado: c } = ctx;
    const excluir = carteira.rendaFixa || [];
    const ops = operacoesDeTrading(transacoes, { excluir });
    const caixa = c.abertas.find((p) => p.ticker === 'CAIXA');
    const saldo = carteira.caixaAutomatico ? (caixa?.valorMercado || 0) : null;
    const abertas = c.abertas.filter((p) => p.ticker !== 'CAIXA' && !excluir.includes(p.ticker));
    const rendaFixa = c.abertas.filter((p) => excluir.includes(p.ticker));
    const custos = transacoes.filter((t) => t.ticker === 'CAIXA' && t.tipo === 'venda' && !t.par);
    const aberto = abertas.reduce((t, p) => t + p.naoRealizado, 0);

    if (!abertas.length && !ops.encerradas.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Sem operações', texto: 'Lance compras e vendas na aba Transações.' })}</div>`;
      return () => {};
    }

    const linhaAberta = (p) => `<tr>
      <td class="txt"><b>${esc(p.ticker)}</b> <span class="mudo-2">${esc(NOMES_ESPECIAIS[p.ticker] || p.nome || '')}${EH_OPCAO.test(p.ticker) ? ' opção' : ''}</span></td>
      <td>${quantidade(p.qtd)}</td>
      <td>${moeda(p.pm)}</td>
      <td title="${p.atualizadoEm ? `preço de ${fmtData(p.atualizadoEm)}` : 'sem cotação: marcado pelo preço médio'}">${p.temPreco ? moeda(p.preco) : '–'}</td>
      <td>${moeda(p.valorMercado)}</td>
      <td>${sinal(p.naoRealizado)}</td>
      <td>${sinalPct(p.naoRealizadoPct)}</td>
    </tr>`;

    raiz.innerHTML = `<div class="grade">
      <div class="cartao"><div class="faixa-kpi">
        <div class="kpi"><span class="kpi-rotulo">Realizado</span><span class="kpi-valor">${sinal(ops.realizado)}</span>
          <span class="kpi-nota">${ops.encerradas.length} ${ops.encerradas.length === 1 ? 'venda' : 'vendas'}</span></div>
        <div class="kpi"><span class="kpi-rotulo">Em aberto</span><span class="kpi-valor">${sinal(aberto)}</span>
          <span class="kpi-nota">${abertas.length} ${abertas.length === 1 ? 'posição' : 'posições'}</span></div>
        <div class="kpi"><span class="kpi-rotulo">Taxa de acerto</span><span class="kpi-valor">${ops.taxaAcerto === null ? '–' : pct(ops.taxaAcerto, 0, false)}</span>
          <span class="kpi-nota">${ops.acertos} de ${ops.encerradas.length}</span></div>
        <div class="kpi"><span class="kpi-rotulo">Ganho e perda médios</span>
          <span class="kpi-valor" style="font-size:15px">${ops.ganhoMedio === null ? '–' : sinal(ops.ganhoMedio)} / ${ops.perdaMedia === null ? '–' : sinal(ops.perdaMedia)}</span>
          <span class="kpi-nota">por operação encerrada</span></div>
        ${saldo === null ? '' : `<div class="kpi"><span class="kpi-rotulo">Saldo em conta</span><span class="kpi-valor">${moeda(saldo)}</span>
          <span class="kpi-nota">calculado pelas operações</span></div>`}
      </div></div>

      <div class="cartao">
        <div class="cartao-cabeca"><h3>Posições abertas</h3><span class="rotulo">preço médio ponderado, marcado pelo último fechamento</span></div>
        <div class="tabela-envolve"><table class="tabela">
          <thead><tr><th class="txt">Papel</th><th>Quantidade</th><th>Preço médio</th><th>Preço</th><th>Valor</th><th>Resultado</th><th>%</th></tr></thead>
          <tbody>${abertas.map(linhaAberta).join('')}${rendaFixa.map(linhaAberta).join('')}</tbody>
        </table></div>
        ${rendaFixa.length ? `<div class="cartao-corpo mudo-2" style="font-size:11.5px;padding-top:0">${rendaFixa.map((p) => esc(p.ticker)).join(', ')} é caixa aplicado: aparece na lista, mas fica fora do placar.</div>` : ''}
      </div>

      <div class="cartao">
        <div class="cartao-cabeca"><h3>Operações encerradas</h3><span class="rotulo">cada venda, contra o preço médio da posição</span></div>
        <div class="tabela-envolve"><table class="tabela">
          <thead><tr><th class="txt">Papel</th><th>Abertura</th><th>Encerramento</th><th>Dias</th><th>Quantidade</th><th>PM compra</th><th>PM venda</th><th>Resultado</th><th>%</th></tr></thead>
          <tbody>${ops.encerradas.map((o) => `<tr>
            <td class="txt"><b>${esc(o.ticker)}</b>${EH_OPCAO.test(o.ticker) ? ' <span class="mudo-2">opção</span>' : ''}${o.zerou ? '' : ' <span class="mudo-2" title="a posição continuou aberta depois desta venda">parcial</span>'}</td>
            <td>${fmtData(o.abertura)}</td><td>${fmtData(o.encerramento)}</td><td>${numero(o.dias, 0)}</td><td>${quantidade(o.qtd)}</td>
            <td>${moeda(o.pmCompra)}</td><td>${moeda(o.pmVenda)}</td>
            <td>${sinal(o.resultado)}</td><td>${sinalPct(o.retorno)}</td>
          </tr>`).join('') || '<tr><td class="txt mudo-2" colspan="9">Nenhuma operação encerrada ainda.</td></tr>'}</tbody>
        </table></div>
      </div>

      ${custos.length ? `<div class="cartao">
        <div class="cartao-cabeca"><h3>Custos e ajustes do saldo</h3><span class="rotulo">${moeda(custos.reduce((t, x) => t + (Number(x.qtd) || 0), 0))} no total</span></div>
        <div class="tabela-envolve"><table class="tabela">
          <thead><tr><th>Data</th><th class="txt">Descrição</th><th>Valor</th></tr></thead>
          <tbody>${custos.map((x) => `<tr><td>${fmtData(x.dt)}</td><td class="txt">${esc(x.obs || '')}</td><td>${sinal(-(Number(x.qtd) || 0))}</td></tr>`).join('')}</tbody>
        </table></div>
      </div>` : ''}
    </div>`;

    const botao = document.querySelector('[data-whatsapp]');
    const copiar = async () => {
      try { await navigator.clipboard.writeText(textoWhatsApp(carteira, c, ops, abertas, saldo)); toast('Resumo copiado.', 'ok', 2000); }
      catch { toast('Não consegui copiar.', 'erro'); }
    };
    botao?.addEventListener('click', copiar);
    return () => botao?.removeEventListener('click', copiar);
  },
};
