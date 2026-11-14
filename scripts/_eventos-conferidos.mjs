// Eventos societários conferidos à mão: o que a lista da B3 não traz (ou traz errado) na base de
// 2020 em diante (cache/simulador-eventos.json). Usado por scripts/simulador-eventos.mjs, que funde
// a tabela na base a cada rodada (e sem coletar nada com --so-conferidos), e pelo
// scripts/historico-precos.mjs, que lê a base e não infere evento onde a tabela diz que o salto é
// mercado.
//
// Por que existe (conferência de 14/11/2026, contra o histórico longo de preço): a lista do proxy
// de empresas listadas da B3 só traz, para a maioria das empresas, os eventos de 2025 em diante e
// alguns antigos soltos. Faltavam as bonificações do Bradesco de 2020 e 2021, as da Itaúsa de 2021 a
// 2024, a de 10% do Itaú em março de 2025, os desdobramentos de BDR da troca de paridade de outubro
// de 2020 e os grupamentos de várias micro caps. Cada um virava queda falsa no preço ajustado: nos
// retornos do universo, no gráfico curto do site e do Prisma, no simulador e nos múltiplos no tempo.
//
// Critério para entrar, o mesmo da tabela de sucessões: evento conferido um a um, com o salto do
// preço no dia (descontado o mercado e o provento do mesmo dia) e um documento (fato relevante,
// aviso aos acionistas, formulário de referência da CVM, ata) ou, no BDR, o evento da empresa lá
// fora. Fator e data vêm do documento; o preço só confirma a data ex. Onde o formulário de
// referência traz um fator "quebrado" porque a assembleia cancelou ações em tesouraria no mesmo ato
// (Bradesco 2021, Itaúsa 2022, Odontoprev 2022), vale a proporção anunciada.
//
// Convenção da base: `dt` é o último pregão na escala antiga (a data com) e `razao` é o preço
// depois sobre o preço antes (bonificação de 10%: 1/1,1; grupamento 10:1: 10).
//
// Inferência que a tabela recusa (NAO_SAO_EVENTOS): salto que o histórico longo tomava por evento e
// é mercado. Pequeno fator perto de comunicado de evento parecia bonificação ou grupamento, mas era
// o rali especulativo da Gafisa em janeiro de 2023, o pedido de proteção contra credores da Oi, o
// colapso da Ambipar em outubro de 2025, o dividendo de R$ 57,92 da CEB, oscilação de um centavo em
// papel de centavos.

const CONFERIDOS_LISTA = [
  // ---- Bancos e holdings
  { papeis: ['BBDC3', 'BBDC4'], dt: '2020-04-13', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'AGE 10/03/2020 (fato relevante 07/02/2020), ex 14/04/2020' },
  { papeis: ['BBDC3', 'BBDC4'], dt: '2021-04-16', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'fato relevante 03/02/2021 ("bonificação de 10%"), AGE 10/03/2021, ex 19/04/2021' },
  { papeis: ['ITSA3', 'ITSA4'], dt: '2021-12-20', razao: 1 / 1.05, descricao: 'bonificação 5%', prova: 'conselho 13/12/2021, ex 21/12/2021' },
  { papeis: ['ITSA3', 'ITSA4'], dt: '2022-11-10', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'conselho 07/11/2022 ("bonificação de 10%"), ex 11/11/2022' },
  { papeis: ['ITSA3', 'ITSA4'], dt: '2023-11-27', razao: 1 / 1.05, descricao: 'bonificação 5%', prova: 'conselho 22/11/2023, data-base 27/11/2023' },
  { papeis: ['ITSA3', 'ITSA4'], dt: '2024-12-02', razao: 1 / 1.05, descricao: 'bonificação 5%', prova: 'conselho 11/11/2024, data-base 02/12/2024, ex 03/12/2024' },
  { papeis: ['ITUB3', 'ITUB4'], dt: '2025-03-17', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'fato relevante 05/02/2025, data-base 17/03/2025, ex 18/03/2025' },

  // ---- Energia
  // Cemig: assembleia aprova bonificação e dividendo juntos e os dois saem ex no pregão seguinte; o
  // dividendo no mesmo dia escondia o salto da reconciliação pelo preço. Fator do formulário de
  // referência (ações antes e depois, iguais nas duas classes).
  { papeis: ['CMIG3', 'CMIG4'], dt: '2020-07-31', razao: 487614213 / 507670289, descricao: 'bonificação 4,11%', prova: 'AGO/E 31/07/2020, ex 03/08/2020 com o dividendo' },
  { papeis: ['CMIG3', 'CMIG4'], dt: '2021-04-30', razao: 507670289 / 566036634, descricao: 'bonificação 11,5%', prova: 'AGO/E 30/04/2021, ex 03/05/2021 com o dividendo' },
  { papeis: ['CMIG3', 'CMIG4'], dt: '2022-04-29', razao: 1 / 1.3, descricao: 'bonificação 30%', prova: 'AGO/E 29/04/2022, ex 02/05/2022 com o dividendo' },
  { papeis: ['ALUP4', 'ALUP11'], dt: '2023-04-17', razao: 1 / 1.04, descricao: 'bonificação 4%', prova: 'AGO/E 17/04/2023, ex 18/04/2023 com o dividendo' },
  { papeis: ['ALUP4', 'ALUP11'], dt: '2024-04-19', razao: 1 / 1.04, descricao: 'bonificação 4%', prova: 'AGO/E 19/04/2024, ex 22/04/2024 com o dividendo' },

  // ---- Indústria, consumo e saúde
  { papeis: ['GGBR3', 'GGBR4'], dt: '2023-03-14', razao: 1 / 1.05, descricao: 'bonificação 5%', prova: 'conselho 28/02/2023 ("bonificação de 5%"), ex 15/03/2023' },
  { papeis: ['LREN3'], dt: '2021-11-04', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'formulário de referência, ex 05/11/2021' },
  { papeis: ['UNIP3', 'UNIP6'], dt: '2022-04-20', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'AGO 20/04/2022, ex 22/04/2022 com o dividendo' },
  { papeis: ['SLCE3'], dt: '2021-12-30', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'AGE 30/12/2021, ex 03/01/2022 (leilão de frações em fevereiro)' },
  { papeis: ['SLCE3'], dt: '2023-05-08', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'AGO/E 27/04/2023, ex 09/05/2023' },
  { papeis: ['ROMI3'], dt: '2020-10-28', razao: 6 / 7, descricao: 'bonificação 16,67%', prova: 'uma nova para cada seis, conselho 23/10/2020, ex 29/10/2020' },
  { papeis: ['ROMI3'], dt: '2022-09-30', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'conselho 20/09/2022, data com 30/09/2022, ex 03/10/2022' },
  { papeis: ['ROMI3'], dt: '2023-04-03', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'AGE 28/03/2023, data-base 03/04/2023, ex 04/04/2023' },
  { papeis: ['RADL3'], dt: '2023-05-19', razao: 1 / 1.04, descricao: 'bonificação 4%', prova: 'AGO/E 19/04/2023, ex 22/05/2023' },
  { papeis: ['DXCO3'], dt: '2021-12-14', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'aprovação 09/12/2021, ex 15/12/2021 com o dividendo' },
  { papeis: ['DXCO3'], dt: '2022-12-20', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'aprovação 15/12/2022, ex 21/12/2022' },
  { papeis: ['SAUD3'], dt: '2022-04-04', razao: 1 / 1.1, descricao: 'desdobramento 10%', prova: 'Odontoprev: uma nova para cada dez depois de cancelar 14.507.698 em tesouraria, AGO/E 04/04/2022, ex 05/04/2022' },
  { papeis: ['KEPL3'], dt: '2022-05-05', razao: 1 / 3, descricao: 'desdobramento 3:1', prova: 'AGE 05/05/2022, ex 06/05/2022' },
  { papeis: ['CASH3'], dt: '2021-09-09', razao: 1 / 6, descricao: 'desdobramento 6:1', prova: 'AGE 03/09/2021, ex 10/09/2021' },
  { papeis: ['SHUL4'], dt: '2021-04-15', razao: 1 / 2, descricao: 'bonificação 100%', prova: 'AGO/E 15/04/2021, ex 16/04/2021' },
  { papeis: ['KLBN3', 'KLBN4', 'KLBN11'], dt: '2024-05-06', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'AGO/E 16/04/2024, data-base 06/05/2024, ex 07/05/2024' },
  { papeis: ['POMO3', 'POMO4'], dt: '2024-03-07', razao: 1 / 1.2, descricao: 'bonificação 20%', prova: 'conselho 22/02/2024, data-base 07/03/2024, ex 08/03/2024' },
  { papeis: ['VITT3'], dt: '2024-04-12', razao: 1 / 1.1, descricao: 'bonificação 10%', prova: 'conselho 28/03/2024, ex 15/04/2024' },
  // Antes do começo da base (não mexe nela): o histórico longo achava esta bonificação pelo preço
  // em 28/05/2020, cinco meses depois e já com o leilão das frações pago.
  { papeis: ['RENT3'], dt: '2019-12-20', razao: 1 / 1.05, descricao: 'bonificação 5%', prova: 'conselho 12/12/2019, data-base 20/12/2019, ex 23/12/2019' },

  // ---- Micro caps: grupamentos
  { papeis: ['GFSA3'], dt: '2022-09-22', razao: 9, descricao: 'grupamento 9:1', prova: 'AGE 10/08/2022, negociação grupada desde 23/09/2022' },
  { papeis: ['OIBR3'], dt: '2023-01-06', razao: 10, descricao: 'grupamento 10:1', prova: 'AGE 18/11/2022, ex 09/01/2023' },
  { papeis: ['OIBR3'], dt: '2024-06-14', razao: 10, descricao: 'grupamento 10:1', prova: 'AGE 10/05/2024, negociação grupada desde 17/06/2024' },
  { papeis: ['IFCM3'], dt: '2025-07-30', razao: 20, descricao: 'grupamento 20:1', prova: 'AGE 30/06/2025, ex 31/07/2025' },
  { papeis: ['IFCM3'], dt: '2025-11-06', razao: 20, descricao: 'grupamento 20:1', prova: 'AGE 07/10/2025 (a ata diz 20 para 1; o edital propunha 10), ex 07/11/2025' },
  { papeis: ['SEQL3'], dt: '2024-05-29', razao: 20, descricao: 'grupamento 20:1', prova: 'AGO/E 29/04/2024, ex 31/05/2024' },
  { papeis: ['SHOW3'], dt: '2025-05-27', razao: 10, descricao: 'grupamento 10:1', prova: 'fato relevante 21/03/2025, ex 28/05/2025' },
  { papeis: ['RCSL4'], dt: '2022-06-24', razao: 2, descricao: 'grupamento 2:1', prova: 'AGE 24/06/2022, ex 27/06/2022' },
  { papeis: ['RCSL4'], dt: '2023-07-07', razao: 2, descricao: 'grupamento 2:1', prova: 'AGE 07/06/2023, data com 07/07/2023' },
  { papeis: ['RCSL4'], dt: '2024-05-29', razao: 4, descricao: 'grupamento 4:1', prova: 'AGO/E 29/04/2024, data-base 29/05/2024' },

  // ---- BDR, ETF e FII
  // Troca de paridade de 22/10/2020 (abertura dos BDRs ao varejo) e o desdobramento da empresa lá
  // fora. Fator pelo salto do papel num dia calmo e pela paridade de hoje (NVDC34: 48 BDRs por ação,
  // eram 4).
  { papeis: ['AAPL34'], dt: '2020-08-28', razao: 1 / 4, descricao: 'desdobramento 4:1', prova: 'Apple 4:1 em 31/08/2020' },
  { papeis: ['TSLA34'], dt: '2020-08-28', razao: 1 / 5, descricao: 'desdobramento 5:1', prova: 'Tesla 5:1 em 31/08/2020' },
  { papeis: ['TSLA34'], dt: '2020-10-21', razao: 1 / 8, descricao: 'desdobramento 8:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['NVDC34'], dt: '2020-10-21', razao: 1 / 12, descricao: 'desdobramento 12:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['NVDC34'], dt: '2021-07-19', razao: 1 / 4, descricao: 'desdobramento 4:1', prova: 'Nvidia 4:1 em 20/07/2021' },
  { papeis: ['GOGL34', 'GOGL35'], dt: '2020-10-21', razao: 1 / 6, descricao: 'desdobramento 6:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['NFLX34'], dt: '2020-10-21', razao: 1 / 50, descricao: 'desdobramento 50:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['WALM34'], dt: '2020-10-21', razao: 1 / 4, descricao: 'desdobramento 4:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['AVGO34'], dt: '2020-10-21', razao: 1 / 7, descricao: 'desdobramento 7:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['UNHH34'], dt: '2020-10-21', razao: 1 / 7, descricao: 'desdobramento 7:1', prova: 'troca de paridade do BDR, 22/10/2020' },
  { papeis: ['BKNG34'], dt: '2020-10-28', razao: 1 / 7, descricao: 'desdobramento 7:1', prova: 'troca de paridade do BDR (25 para 175 por ação), 29/10/2020' },
  { papeis: ['AMZO34'], dt: '2020-11-06', razao: 1 / 80, descricao: 'desdobramento 80:1', prova: 'troca de paridade do BDR, 09/11/2020' },
  { papeis: ['A1NE34'], dt: '2021-11-16', razao: 1 / 4, descricao: 'desdobramento 4:1', prova: 'Arista 4:1 em 18/11/2021' },
  { papeis: ['F1TN34'], dt: '2022-06-21', razao: 1 / 5, descricao: 'desdobramento 5:1', prova: 'Fortinet 5:1 em 23/06/2022' },
  { papeis: ['P2AN34'], dt: '2022-09-13', razao: 1 / 3, descricao: 'desdobramento 3:1', prova: 'Palo Alto 3:1 em 14/09/2022' },
  { papeis: ['AVGO34'], dt: '2022-11-18', razao: 1 / 2, descricao: 'desdobramento 2:1', prova: 'paridade do BDR, data com 18/11/2022' },
  { papeis: ['SPXS11'], dt: '2023-10-20', razao: 1 / 10, descricao: 'desdobramento 10:1', prova: 'desdobramento de cotas, ex 23/10/2023' },
  { papeis: ['BSOX39'], dt: '2024-03-06', razao: 1 / 3, descricao: 'desdobramento 3:1', prova: 'iShares SOXX 3:1 em 07/03/2024' },
  { papeis: ['L1RC34'], dt: '2024-10-02', razao: 1 / 10, descricao: 'desdobramento 10:1', prova: 'Lam Research 10:1 em 03/10/2024' },
  { papeis: ['K1LA34'], dt: '2026-06-11', razao: 1 / 10, descricao: 'desdobramento 10:1', prova: 'KLA 10:1 em 12/06/2026' },
];

/** Por papel: { dt, razao, descricao, prova }, em ordem de data. */
export const CONFERIDOS = {};
for (const { papeis, ...ev } of CONFERIDOS_LISTA) {
  for (const t of papeis) (CONFERIDOS[t] ||= []).push({ ...ev, razao: Number(ev.razao.toFixed(8)) });
}
for (const lista of Object.values(CONFERIDOS)) lista.sort((a, b) => (a.dt < b.dt ? -1 : 1));

/**
 * Evento da lista da B3 que o preço não mostra: sai da base. O BTAG11 (Fiagro) negocia entre
 * R$ 76 e R$ 118 de 2022 a 2026 e não tem salto de 7 vezes em lugar nenhum; aplicado, o grupamento
 * fabricava uma queda de 86% em 10/02/2025.
 */
export const DESCARTADOS = {
  BTAG11: [{ dt: '2025-02-07', descricao: 'grupamento 7:1', motivo: 'o preço não mostra (R$ 83 para R$ 100, sem salto de 7 vezes)' }],
};

/**
 * Salto que é mercado, não evento: o histórico longo não infere evento nestas datas (`data` é a do
 * relatório, o último pregão antes do salto), e a fórmula de referência abaixo não entra (AURA33:
 * BDR, sem comunicado de bonificação e sem salto no preço).
 */
export const NAO_SAO_EVENTOS = {
  GFSA3: [{ data: '2023-01-02', motivo: 'rali especulativo de dez/2022 a jan/2023' }, { data: '2023-01-04', motivo: 'rali especulativo de dez/2022 a jan/2023' }],
  OIBR3: [{ data: '2023-02-01', motivo: 'pedido de proteção contra credores em 02/02/2023' }, { data: '2025-11-14', motivo: 'oscilação de um centavo (R$ 0,20 a R$ 0,10)' }],
  AMBP3: [{ data: '2025-10-03', motivo: 'colapso depois do pedido de recuperação' }, { data: '2025-10-17', motivo: 'colapso depois do pedido de recuperação' }, { data: '2025-10-23', motivo: 'colapso depois do pedido de recuperação' }],
  CEBR3: [{ data: '2021-10-11', motivo: 'dividendo de R$ 57,92 com data 14/10/2021' }],
  RCSL4: [{ data: '2026-08-06', motivo: 'queda de mercado; o comunicado de 19/08/2026 é de grupamento' }],
  SEQL3: [{ data: '2024-08-06', motivo: 'rali especulativo depois do grupamento' }, { data: '2026-05-29', motivo: 'oscilação de quatro centavos' }, { data: '2026-11-06', motivo: 'rali especulativo depois do grupamento' }],
  IFCM3: [{ data: '2026-08-04', motivo: 'rali especulativo depois do grupamento' }],
};
export const FRE_DESCARTADOS = {
  AURA33: [{ aprovacao: '2021-02-26', motivo: 'BDR: sem comunicado de bonificação e sem salto no preço' }],
};

const dias = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
export const FONTE_CONFERIDO = 'conferido';

/**
 * A lista da B3 é uma janela que anda: evento antigo some da resposta quando a empresa ganha evento
 * novo. Entre agosto e novembro de 2026 a coleta perdeu assim sete eventos que a própria B3 tinha
 * listado (BSOX39 3:1 de 2024 saiu quando entrou o de 2026; IFCM3, SPXS11, RCSL4, SHOW3 e OIBR3 do
 * mesmo jeito), e cada um voltava a ser queda ou salto falso. O que a rodada anterior tinha da B3
 * fica, para papel ainda na base, salvo o mesmo evento numa data nova da B3 (até 30 dias) ou o que
 * a tabela de descartes manda tirar. Devolve as séries e quantos ficaram.
 */
export function manterDaRodadaAnterior(series, anteriores, naBase) {
  const saida = { ...series };
  const mantidos = [];
  for (const [t, lista] of Object.entries(anteriores || {})) {
    if (naBase && !naBase.has(t)) continue;
    const atuais = saida[t] || [];
    const chaves = new Set(atuais.map((e) => `${e.dt}|${e.descricao}`));
    const ficam = (lista || []).filter((e) => e.fonte !== FONTE_CONFERIDO
      && !chaves.has(`${e.dt}|${e.descricao}`)
      && !atuais.some((x) => x.descricao === e.descricao && dias(x.dt, e.dt) <= 30)
      && !(DESCARTADOS[t] || []).some((d) => d.dt === e.dt && d.descricao === e.descricao));
    if (!ficam.length) continue;
    saida[t] = [...atuais, ...ficam].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
    for (const e of ficam) mantidos.push(`${t} ${e.dt} ${e.descricao}`);
  }
  return { series: saida, mantidos };
}

/**
 * Funde a tabela nas séries da lista da B3 (`{ TICKER: [{dt, razao, descricao}] }`). Idempotente: o
 * que veio de uma rodada anterior com a marca `fonte: 'conferido'` sai antes. Evento que a B3 passou
 * a listar (ela traz algo até 10 dias da data) não entra de novo: vale o da B3, e o aviso diz se o
 * fator for outro. Devolve as séries novas e o que fez.
 */
export function aplicarConferidos(series) {
  const saida = {};
  for (const [t, lista] of Object.entries(series || {})) saida[t] = (lista || []).filter((e) => e.fonte !== FONTE_CONFERIDO);
  const aplicados = [];
  const jaNaLista = [];
  const descartados = [];
  for (const [t, regras] of Object.entries(DESCARTADOS)) {
    if (!saida[t]) continue;
    for (const r of regras) {
      const antes = saida[t].length;
      saida[t] = saida[t].filter((e) => !(e.dt === r.dt && e.descricao === r.descricao));
      if (saida[t].length < antes) descartados.push(`${t} ${r.dt} ${r.descricao}`);
    }
    if (!saida[t].length) delete saida[t];
  }
  for (const [t, lista] of Object.entries(CONFERIDOS)) {
    for (const ev of lista) {
      const perto = (saida[t] || []).filter((e) => e.fonte !== FONTE_CONFERIDO && dias(e.dt, ev.dt) <= 10);
      if (perto.length) {
        const fator = perto.reduce((f, e) => f * Number(e.razao), 1);
        jaNaLista.push(`${t} ${ev.dt} ${ev.descricao}${Math.abs(Math.log(fator / ev.razao)) > 0.03 ? ` (a B3 traz fator ${fator.toFixed(4)}: conferir)` : ''}`);
        continue;
      }
      (saida[t] ||= []).push({ dt: ev.dt, razao: ev.razao, descricao: ev.descricao, fonte: FONTE_CONFERIDO });
      aplicados.push(`${t} ${ev.dt} ${ev.descricao}`);
    }
    if (saida[t]) saida[t].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
  }
  return { series: saida, aplicados, jaNaLista, descartados };
}
