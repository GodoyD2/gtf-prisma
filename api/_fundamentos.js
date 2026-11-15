// Demonstrações da CVM prontas para a tela, por prefixo de ticker.
//
// O arquivo vem de `scripts/fundamentos.mjs`. Aqui só se escolhe o recorte e
// se derivam as margens, que são razão entre linhas do mesmo período e por
// isso nunca misturam plano de contas diferente.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let base = null;
let carimbo = null;

/*
 * Local lê o arquivo; produção lê o bundle. Ver a nota em `_sellside.js`.
 *
 * Com o `server.js` de pé, a rodada diária reescreve o arquivo e a base guardada
 * no primeiro carregamento ficava para sempre: o universo recarregava (ele confere
 * o carimbo) e os fundamentos não, e a mesma resposta misturava dias. Aqui vale
 * a mesma conferência de data e tamanho do `criarLeitor` de `_ativo-servico.js`;
 * um `stat` por consulta é barato. Em produção cada deploy é processo novo.
 */
async function carregar() {
  const arquivo = path.join(RAIZ, 'cache', 'fundamentos.json');
  let st = null;
  try { st = fs.statSync(arquivo); } catch { /* produção: sem cache/ */ }
  if (st) {
    const atual = `${st.mtimeMs}|${st.size}`;
    if (base && carimbo === atual) return base;
    try {
      const lido = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      base = lido;
      carimbo = atual;
    } catch { /* gravação no meio: fica o que já estava */ }
  } else if (!base) {
    try { base = (await import('./_ativo-fundamentos.js')).fundamentos; } catch { base = null; }
  }
  if (!base) base = { empresas: {} };
  return base;
}

const razao = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0 ? a / b : null);
const numero = (v) => (Number.isFinite(v) ? v : null);

/*
 * Fluxo é o que acontece AO LONGO do período e se soma no tempo; foto é o
 * saldo numa data. A diferença decide tudo no trimestral: fluxo acumulado no
 * ITR é isolado por subtração e o 4T sai do anual menos os três; foto não se
 * subtrai nunca, e o 4T herda o balanço de 31/12 da DFP.
 *
 * `receita` aqui é a da tela (a de venda, ou a margem financeira do banco, ou
 * a de seguros), e `receitaBruta` é a intermediação bruta do banco.
 */
const FLUXOS = [
  'receita', 'receitaBruta', 'lucroBruto', 'custo', 'despesasVendas', 'despesasGerais', 'ebit',
  'resultadoFinanceiro', 'receitasFinanceiras', 'despesasFinanceiras', 'lucroAntesIr', 'irCsll',
  'resultadoDescontinuado', 'lucroLiquido', 'lucroControladores', 'lucroNaoControladores',
  'depreciacaoAmortizacao', 'jcp', 'dividendos', 'lucrosRetidos',
  'caixaOperacional', 'caixaInvestimento', 'caixaFinanciamento', 'capex', 'dividendosPagos',
];
const FOTOS = [
  'ativoTotal', 'ativoCirculante', 'caixa', 'aplicacoesCurto', 'contasReceber', 'estoques',
  'ativoNaoCirculante', 'investimentos', 'imobilizado', 'intangivel',
  'passivoCirculante', 'passivoNaoCirculante', 'fornecedores', 'dividaCurto', 'dividaLongo',
  'patrimonioLiquido', 'naoControladores', 'reservasLucro', 'capitalSocial',
  'propriedadesInvestimento', 'lucrosAcumulados',
  // O PL da demonstração individual, só para comparar (banco: BRGAAP contra o IFRS do consolidado).
  'patrimonioIndividual',
];
// Somados de texto livre do DFC pelo coletor: número nosso, não linha publicada.
const ESTIMAVEIS = ['capex', 'dividendosPagos'];
/*
 * Campos que são saída de caixa ou retenção POR CONSTRUÇÃO, e o que dizer
 * quando a subtração os deixa positivos.
 *
 * Capex e dividendo pago são somas de linhas de texto livre, e a redação
 * casada muda entre os ITRs do mesmo ano: a Equatorial escreveu o capex numa
 * linha no 1T25 (-2.008,8) e em duas no 6M, das quais só uma casava (-93,0), e
 * o 2T isolado saía com capex de +1.915,8 e FCF de R$ 2,8 bi sobre caixa
 * operacional de R$ 0,9 bi. O ABC Brasil trocou "JCP pagos/provisionados" por
 * "JCP provisionados" zerado, e o 3T24 saiu com +188,5 de dividendo "pago".
 * Eram 161 trimestres com capex positivo e 96 com dividendo pago positivo. A
 * depreciação é o mesmo caso com linha fixa: a Rumo publicou o 9M25 maior em
 * módulo que a DFP, e o 4T derivado tinha depreciação positiva. Positivo
 * depois de isolar ou derivar é o acumulado que ENCOLHEU, e isso não é
 * trimestre: vira nulo, com o porquê em `motivosDescarte`.
 */
const SAIDAS = {
  capex: 'soma de texto livre mudou de redação entre ITRs: o acumulado encolheu',
  dividendosPagos: 'soma de texto livre mudou de redação entre ITRs: o acumulado encolheu',
  depreciacaoAmortizacao: 'depreciação isolada saiu positiva: o acumulado encolheu entre demonstrações',
};

/** Anula o campo e diz por quê, sem apagar o que já estava descartado. */
function descartar(p, campo, motivo) {
  p[campo] = null;
  p.descartados = [...new Set([...(p.descartados || []), campo])];
  p.motivosDescarte = { ...(p.motivosDescarte || {}), [campo]: motivo };
}

/*
 * Positivo de arredondamento não é redação trocada.
 *
 * A WEG publicou dividendo pago de -1.805,4 no 3M25 e -1.804,8 no 6M25: o 2T
 * isolado dava +0,6 e virava nulo, e como a isolação do 3T e a derivação do 4T
 * subtraem a SOMA dos trimestres já isolados, o nulo derrubava em cascata o 3T
 * (-1.346,6, pago em agosto) e o 4T (-2.225,1). Eram 26 positivos de até 0,5%
 * do acumulado que tiravam R$ 7,7 bi de dividendo pago do histórico de 15
 * empresas (Cemig, Suzano, Copel, ISA Energia, Ultrapar). Até R$ 10 mil ou 0,5%
 * do acumulado anterior, o trimestre vira zero, anotado em `corrigidos` com o
 * motivo em `motivosCorrecao`; acima disso é o acumulado que encolheu de verdade.
 */
const tolerancaDeArredondamento = (acumuladoAnterior) => Math.max(1e4, 0.005 * Math.abs(acumuladoAnterior || 0));

/** Saída de caixa que a subtração deixou positiva não é trimestre (ver `SAIDAS`). */
function conferirSaidas(p, acumuladosAnteriores = {}) {
  for (const [campo, motivo] of Object.entries(SAIDAS)) {
    if (!Number.isFinite(p[campo]) || p[campo] <= 0) continue;
    const anterior = acumuladosAnteriores[campo];
    if (Number.isFinite(anterior) && p[campo] <= tolerancaDeArredondamento(anterior)) {
      p[campo] = 0;
      p.corrigidos = [...new Set([...(p.corrigidos || []), campo])];
      p.motivosCorrecao = { ...(p.motivosCorrecao || {}), [campo]: 'arredondamento entre ITRs: o acumulado variou menos que 0,5%' };
      continue;
    }
    descartar(p, campo, motivo);
  }
}

/*
 * Receita negativa e custo positivo num trimestre de indústria não são trimestre.
 *
 * São o acumulado que encolheu: a DFP (ou o ITR seguinte) reclassificou uma
 * operação que o ITR anterior tinha dentro. A Vamos de 2024 dava receita de
 * -R$ 885 mi e custo de +R$ 1.378 mi no 4T; a Oi, receita de -R$ 3,3 bi no 4T24,
 * que entrava na base de doze meses (receita de R$ 228 mi e margem bruta de
 * -830%, puxando a mediana de Telecom); a Amazonas Energia, custo de +65,6 mi e
 * lucro bruto maior que a receita. Só no plano industrial: no banco o resultado
 * da intermediação de um trimestre pode ser negativo de verdade.
 */
function conferirResultado(p, motivo) {
  if ((p.plano || 'industrial') !== 'industrial') return false;
  const invertido = (Number.isFinite(p.receita) && p.receita < 0) || (Number.isFinite(p.custo) && p.custo > 0);
  if (!invertido) return false;
  for (const campo of ['receita', 'custo', 'lucroBruto']) if (p[campo] !== null && p[campo] !== undefined) descartar(p, campo, motivo);
  return true;
}
// O que decide se o RESULTADO do trimestre é conta nossa (ver `isolarTrimestres`).
const RESULTADO = ['receita', 'lucroLiquido', 'ebit'];
// As linhas da DRE entre os fluxos: o bloco que some junto quando a demonstração do resultado vem em branco.
const DRE = FLUXOS.slice(0, FLUXOS.indexOf('lucroNaoControladores') + 1);
// A última linha da DRE, que reclassificação entre as de cima não muda.
const LUCRO_FINAL = ['lucroLiquido', 'lucroControladores', 'lucroNaoControladores'];

/** Meses entre duas datas ISO de fim de mês: 2026-03-31 a 2026-06-30 dá 3. */
function mesesEntre(de, ate) {
  return (Number(ate.slice(0, 4)) * 12 + Number(ate.slice(5, 7))) - (Number(de.slice(0, 4)) * 12 + Number(de.slice(5, 7)));
}

/*
 * EBITDA é EBIT mais depreciação, com a MESMA âncora de `_multiplos.js`.
 *
 * Sem `valorAdicionado`, DVA vazia é indistinguível de empresa que não
 * deprecia, e o EBITDA sairia igual ao EBIT. As duas contas precisam dar o
 * mesmo número, senão a tela mostra um EBITDA no histórico e outro no múltiplo.
 */
function ebitdaDe(p) {
  if (!p || !Number.isFinite(p.ebit)) return null;
  if (!Number.isFinite(p.depreciacaoAmortizacao) || !p.valorAdicionado) return null;
  // A depreciação é negativa por construção (o coletor e `consultarFundamentos`
  // normalizam o sinal). Positiva aqui é resto de subtração errada, e o
  // `Math.abs` de antes a somava como se fosse depreciação.
  if (p.depreciacaoAmortizacao > 0) return null;
  return p.ebit - p.depreciacaoAmortizacao;
}

/*
 * Tudo que é razão ou soma entre linhas do MESMO período, calculado depois de
 * o período estar pronto (isolado ou derivado), nunca antes.
 *
 * Dívida líquida aqui é só a conta: se ela vale para uma financeira quem
 * decide é o módulo de indicadores, que sabe o setor. Caixa ou aplicação
 * ausente conta como zero (é assim que `_multiplos.js` já faz), mas sem
 * nenhuma linha de empréstimo não há dívida para calcular.
 */
function derivar(p, { trimestral }) {
  const ebitda = ebitdaDe(p);
  const temDivida = Number.isFinite(p.dividaCurto) || Number.isFinite(p.dividaLongo);
  const dividaBruta = temDivida ? (p.dividaCurto || 0) + (p.dividaLongo || 0) : null;
  const fcf = Number.isFinite(p.caixaOperacional) && Number.isFinite(p.capex) ? p.caixaOperacional + p.capex : null;
  // Margem sobre receita negativa ou zero é número sem leitura (banco com margem financeira negativa no trimestre).
  const receita = Number.isFinite(p.receita) && p.receita > 0 ? p.receita : null;
  p.margemBruta = razao(p.lucroBruto, receita);
  p.margemOperacional = razao(p.ebit, receita);
  p.margemLiquida = razao(p.lucroLiquido, receita);
  p.ebitda = ebitda;
  p.margemEbitda = razao(ebitda, receita);
  /*
   * O EBIT da tela é a conta 3.05 da CVM ("resultado antes do resultado
   * financeiro"), que inclui outras receitas e despesas operacionais,
   * equivalência patrimonial e impairment. O Fundamentus e o Status Invest usam
   * lucro bruto menos despesas com vendas e gerais e administrativas: a Vale de
   * 2025 tem R$ 6,0 bi negativos de "outras" no 4T que um conta e o outro não, e
   * o EV/EBITDA dela sai 7,1 aqui contra 4,2 lá. Os dois números estão certos
   * pela própria definição; este fica ao lado, com o nome dele, para comparar.
   * Só com as três linhas: sem uma delas não é a mesma conta.
   */
  p.ebitOperacional = Number.isFinite(p.lucroBruto) && Number.isFinite(p.despesasVendas) && Number.isFinite(p.despesasGerais)
    ? p.lucroBruto + p.despesasVendas + p.despesasGerais : null;
  p.dividaBruta = dividaBruta;
  p.dividaLiquida = temDivida ? dividaBruta - (p.caixa || 0) - (p.aplicacoesCurto || 0) : null;
  p.capitalDeGiro = Number.isFinite(p.ativoCirculante) && Number.isFinite(p.passivoCirculante)
    ? p.ativoCirculante - p.passivoCirculante : null;
  // Fluxo de caixa livre só existe se o capex existe: sem ele seria o operacional com outro nome.
  p.fcf = fcf;
  // ROE de um trimestre isolado mede três meses de lucro contra o patrimônio de um instante.
  p.roe = trimestral ? null : razao(p.lucroLiquido, p.patrimonioLiquido);
  p.estimados = ESTIMAVEIS.filter((c) => Number.isFinite(p[c])).concat(Number.isFinite(fcf) ? ['fcf'] : []);
  return p;
}

/*
 * A CVM não publica ITR do quarto trimestre.
 *
 * O ano fecha com a DFP, e o 4T é o anual menos os três trimestres já
 * publicados. Sem derivar, a série trimestral tem um buraco todo dezembro e
 * quem compara 4T contra 3T não tem o que comparar. O balanço de 31/12 vem
 * direto da DFP, porque é foto e não se subtrai. Fica marcado como derivado:
 * é conta nossa, não número que a companhia publicou com esse nome.
 */
/*
 * Empresa que publica só o acumulado precisa ser normalizada.
 *
 * 28 das 626 companhias não trazem o trimestre isolado no ITR, só o acumulado
 * do ano. Sem tratar, o 3T dessas aparece somando nove meses ao lado do 3T de
 * quem publica três, e a comparação entre trimestres vira ficção. Aqui o vão
 * maior que um trimestre é reduzido subtraindo o que já foi publicado no
 * mesmo ano.
 *
 * E o DFC e a DVA vêm SEMPRE acumulados no ITR, de todo mundo. Por isso a
 * marca `derivado` do período passou a olhar só o resultado (receita, lucro,
 * EBIT): antes, isolar o caixa operacional marcava o 2T e o 3T de todas as
 * empresas como "derivado", e a tela carimbava "der." com a explicação do
 * quarto trimestre em trimestre publicado. Campo a campo, o que foi isolado
 * por subtração fica em `derivados`.
 *
 * Os trimestres subtraídos são os que caem DENTRO da janela acumulada, e têm
 * de ser todos: vão de 9 meses exige os dois anteriores. Antes bastava haver
 * algum trimestre no mesmo ano civil, e uma companhia sem o 2T na base tinha
 * o 3T calculado como nove meses menos três, seis meses com cara de três.
 * Faltando um, o campo vira nulo.
 */
function isolarTrimestres(trimestrais) {
  const saida = [];
  for (const p of [...trimestrais].sort((a, b) => (a.fim < b.fim ? -1 : 1))) {
    const isolado = { ...p };
    const derivados = [];
    const acumulados = {};

    for (const campo of FLUXOS) {
      // O vão de CADA campo decide: a DRE vem isolada, a DVA vem acumulada.
      const vao = p.vaos?.[campo];
      if (!Number.isFinite(p[campo]) || !vao || vao <= 3) continue;
      const anteriores = saida.filter((q) => q.fim < p.fim && mesesEntre(q.fim, p.fim) < vao);
      const completos = anteriores.length * 3 === vao - 3;
      /*
       * Consolidado menos individual não é trimestre de nada. A TIM entregou o
       * consolidado de 2024 zerado e o individual preenchido; qualquer mistura
       * de forma entre o acumulado e o que se subtrai dele sai nula.
       */
      const mesmaForma = anteriores.every((q) => q.consolidado === p.consolidado);
      const soma = anteriores.reduce((t, x) => t + (Number.isFinite(x[campo]) ? x[campo] : NaN), 0);
      isolado[campo] = completos && mesmaForma && Number.isFinite(soma) ? p[campo] - soma : null;
      if (Number.isFinite(soma)) acumulados[campo] = soma;
      /*
       * O mesmo vale para a FONTE do dividendo pago (controladora ou
       * consolidado, ver o coletor): o Santander abriu o DFC individual no 1T25
       * e não no 6M, e o 2T25 saía -2.590,0, o consolidado do 6M menos o
       * individual do 1T. Base trocada no meio do ano sai nula, com o porquê.
       */
      if (campo === 'dividendosPagos' && Number.isFinite(isolado[campo]) && anteriores.some((q) => fonteDoDividendo(q) !== fonteDoDividendo(p))) {
        descartar(isolado, campo, 'fonte do dividendo pago mudou entre ITRs (controladora num, consolidado noutro)');
      }
      derivados.push(campo);
    }
    conferirSaidas(isolado, acumulados);
    conferirResultado(isolado, 'receita negativa ou custo positivo no trimestre: o acumulado encolheu entre ITRs (reclassificação ou redação trocada)');

    if (derivados.length) {
      isolado.derivados = derivados;
      if (derivados.some((c) => RESULTADO.includes(c))) isolado.derivado = true;
    }
    saida.push(isolado);
  }
  return saida;
}

const fonteDoDividendo = (p) => p?.fontes?.dividendosPagos ?? null;
const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/*
 * Operação descontinuada material na DFP, que os ITRs do ano não mostram.
 *
 * O coletor troca os trimestres do ano pelos REAPRESENTADOS no ITR seguinte
 * quando vê isso, mas o comparativo só existe depois que o ITR seguinte sai: o
 * 3T25 da Motiva só é reapresentado no ITR do 3T26. Até lá o 4T25 é a DFP (sem
 * os aeroportos) menos 1T e 2T reapresentados (sem) e o 3T original (com), e
 * sai pequeno demais, com o 3T grande demais na mesma medida. A SOMA dos dois é
 * exata (a DFP menos o 6M reapresentado), e é por isso que os doze meses que os
 * contêm continuam certos; o que não vale é ler o 3T ou o 4T sozinhos. Os dois
 * saem com `perimetroMisto` e a nota. Mesmos cortes do coletor: 2% do lucro,
 * 0,5% da receita ou R$ 1 mi, e menos da metade da descontinuada no 9M.
 */
function descontinuadaMaterial(ano) {
  const d = Math.abs(ano.resultadoDescontinuado || 0);
  if (!d) return false;
  return d >= Math.max(1e6, 0.02 * Math.abs(ano.lucroLiquido || 0)) || (Number.isFinite(ano.receita) && d >= 0.005 * Math.abs(ano.receita));
}

function completarQuartoTrimestre(trimestrais, anuais) {
  const saida = [...trimestrais];
  for (const ano of anuais) {
    if (saida.some((p) => p.fim === ano.fim)) continue;
    // Exercício de doze meses: o primeiro ano de uma companhia ou a troca de
    // data de encerramento dão uma DFP mais curta, e dela menos três
    // trimestres sai um número sem nome.
    if (Number.isFinite(ano.mesesDoFluxo) && ano.mesesDoFluxo !== 12) continue;
    // Os três trimestres do MESMO exercício, contados para trás a partir do
    // fim dele: vale para quem fecha o ano fora de dezembro.
    const doAno = trimestrais.filter((p) => p.fim < ano.fim && mesesEntre(p.fim, ano.fim) < 12);
    if (doAno.length !== 3) continue;
    // Anual consolidado menos trimestres individuais (ou o inverso) não é o 4T de nada.
    if (doAno.some((p) => p.consolidado !== ano.consolidado)) continue;
    const ultimo = doAno.reduce((a, b) => (a.fim > b.fim ? a : b));
    const inicio = new Date(`${ultimo.fim}T00:00:00Z`);
    inicio.setUTCDate(inicio.getUTCDate() + 1);

    const quarto = {
      fim: ano.fim,
      inicio: inicio.toISOString().slice(0, 10),
      tipo: 'ITR',
      plano: ano.plano,
      mesesDoFluxo: 3,
      vaos: {},
      consolidado: ano.consolidado,
      derivado: true,
      descartados: [],
      motivosDescarte: {},
      fontes: ano.fontes,
      // Âncora anti-vazio do EBITDA, não número de tela: vem do anual como está.
      valorAdicionado: ano.valorAdicionado,
    };
    /*
     * Campo descartado no anual ou num dos três trimestres não tem como ser
     * subtraído, e o 4T diz de onde veio o nulo. Antes ele herdava o motivo
     * inteiro de qualquer trimestre (a WEG saía com "mudou de redação entre
     * ITRs" no 4T por causa do 2T), sem dizer que o problema era do 2T.
     */
    const herdar = (campo, origem, motivo) => {
      quarto.descartados.push(campo);
      quarto.motivosDescarte[campo] = `${origem}: ${motivo || 'linha descartada'}`;
    };
    // Balanço é foto de 31/12: vem do anual, não se subtrai.
    for (const campo of FOTOS) {
      quarto[campo] = ano[campo] ?? null;
      if ((ano.descartados || []).includes(campo)) herdar(campo, 'DFP', ano.motivosDescarte?.[campo]);
    }
    let completo = true;
    const derivados = [];
    const acumulados = {};
    for (const campo of FLUXOS) {
      if (!Number.isFinite(ano[campo])) {
        quarto[campo] = null;
        if ((ano.descartados || []).includes(campo)) herdar(campo, 'DFP', ano.motivosDescarte?.[campo]);
        continue;
      }
      const falta = doAno.find((p) => !Number.isFinite(p[campo]));
      if (falta) {
        quarto[campo] = null;
        completo = false;
        if ((falta.descartados || []).includes(campo)) herdar(campo, `trimestre de ${dataBr(falta.fim)}`, falta.motivosDescarte?.[campo]);
        continue;
      }
      const soma = doAno.reduce((t, p) => t + p[campo], 0);
      quarto[campo] = ano[campo] - soma;
      acumulados[campo] = soma;
      derivados.push(campo);
    }
    if (!completo && !Number.isFinite(quarto.lucroLiquido)) continue;
    if (Number.isFinite(quarto.dividendosPagos) && [ano, ...doAno].some((p) => fonteDoDividendo(p) !== fonteDoDividendo(ano))) {
      descartar(quarto, 'dividendosPagos', 'fonte do dividendo pago mudou entre ITRs e DFP (controladora num, consolidado noutro)');
    }
    quarto.derivados = derivados;
    conferirSaidas(quarto, acumulados);
    /*
     * Receita do 4T negativa com a do ano positiva (ou custo positivo com o do
     * ano negativo) é a DFP em outro perímetro que os ITRs, e aí não é só a
     * receita que está errada: custo, despesas, EBIT, resultado financeiro e IR
     * do 4T são a mesma subtração entre perímetros. Essas linhas saem, com o
     * porquê, em vez de somar um trimestre que não existiu. O LUCRO fica:
     * reclassificação (IFRS 5, ou apresentação trocada) muda as linhas acima dele
     * e não ele, e a DFP menos os três ITRs continua dando o lucro do 4T. A Oi
     * perdia o lucro de doze meses inteiro por isso. O coletor já troca pelos
     * reapresentados quando pode.
     */
    const industrial = (ano.plano || 'industrial') === 'industrial';
    const sinalTrocado = industrial && ((ano.receita > 0 && quarto.receita < 0) || (ano.custo < 0 && quarto.custo > 0));
    if (sinalTrocado) {
      for (const campo of DRE) {
        if (LUCRO_FINAL.includes(campo) || quarto[campo] === null) continue;
        descartar(quarto, campo, 'DFP reapresentada: perímetro diferente dos ITRs (receita ou custo do 4T com sinal oposto ao do ano)');
      }
    } else {
      conferirResultado(quarto, 'receita negativa ou custo positivo no 4T: a DFP reclassificou o que os ITRs tinham');
    }
    if (descontinuadaMaterial(ano)) {
      const originais = doAno.filter((p) => !p.reapresentado);
      const noveMeses = doAno.reduce((t, p) => t + (Number.isFinite(p.resultadoDescontinuado) ? p.resultadoDescontinuado : 0), 0);
      if (originais.length && Math.abs(noveMeses) < 0.5 * Math.abs(ano.resultadoDescontinuado)) {
        const nota = `A DFP de ${ano.fim.slice(0, 4)} tirou uma operação descontinuada que o ITR original de ${originais.map((p) => dataBr(p.fim)).join(', ')} ainda tinha dentro: esse trimestre e o 4T estão em perímetros diferentes, e só a soma dos dois fecha.`;
        for (const p of [...originais, quarto]) { p.perimetroMisto = true; p.notaPerimetro = nota; }
      }
    }
    if (!quarto.descartados.length) delete quarto.descartados;
    if (!Object.keys(quarto.motivosDescarte).length) delete quarto.motivosDescarte;
    saida.push(derivar(quarto, { trimestral: true }));
  }
  return saida.sort((a, b) => (a.fim < b.fim ? -1 : 1));
}

/*
 * A chave exata vem antes do ticker sem a classe.
 *
 * Tirar os dígitos finais transforma PETR4 em PETR, mas também RIS4 em RIS,
 * VE10 em VE e B100 em B: quatro prefixos que existem na base (Águas do Rio 4,
 * Vert-10, B100, Highline II) e voltavam como não encontrados. A classe é
 * um ou dois dígitos depois de um prefixo de quatro caracteres; o corte de
 * todos os dígitos só sobra como último recurso.
 */
function chaveDaEmpresa(empresas, alvo) {
  const t = String(alvo || '').toUpperCase().trim();
  const candidatos = [t];
  if (/^[A-Z0-9]{4}\d{1,2}$/.test(t)) candidatos.push(t.slice(0, 4));
  candidatos.push(t.replace(/\d+$/, ''));
  return candidatos.find((c) => c && empresas?.[c]) || candidatos[candidatos.length - 1];
}

/*
 * Demonstração entregue zerada não é demonstração.
 *
 * O coletor já troca o consolidado zerado pelo individual, mas sobra quem
 * entregou as DUAS formas em branco, e o arquivo publicado em produção pode
 * ser de antes da regra. Balanço com ativo total zero não é foto de nada, e
 * receita e lucro exatamente zero juntos não são resultado. O que estiver
 * zerado sai nulo, e período sem nada de pé some, listado em `anulados`: um
 * período zerado no meio do ano ainda seria subtraído do anual no 4T.
 */
function anularZerado(periodo) {
  const semBalanco = periodo.ativoTotal === 0;
  const semResultado = periodo.receita === 0 && periodo.lucroLiquido === 0;
  if (!semBalanco && !semResultado) return periodo;
  if (semBalanco && semResultado) return null;
  // Só o bloco em branco sai: DFC e DVA vêm de outro arquivo e podem estar de pé.
  const campos = semBalanco ? FOTOS : DRE;
  const motivo = semBalanco ? 'balanço entregue zerado (ativo total zero)' : 'resultado entregue zerado (receita e lucro zero)';
  for (const campo of campos) if (periodo[campo] !== null) descartar(periodo, campo, motivo);
  return periodo;
}

/*
 * `base` troca o arquivo lido: o histórico longo (scripts/historico-balancos.mjs) passa o
 * cache/historico-balancos.json, de 2010 em diante, pelas mesmas regras de trimestre e 4T.
 */
export async function consultarFundamentos(alvo, { base: outraBase = null } = {}) {
  const b = outraBase || await carregar();
  const prefixo = chaveDaEmpresa(b.empresas, alvo);
  const e = b.empresas?.[prefixo];
  if (!e) return { prefixo, encontrado: false, geradoEm: b.geradoEm || null };
  const anulados = [];

  const periodos = e.periodos.map((p) => {
    /*
     * Receita sai num campo só para a tela, mas carrega de qual plano veio.
     *
     * Banco e seguradora não têm "receita de venda"; têm intermediação
     * financeira e prêmios. São grandezas diferentes e a tela precisa dizer
     * qual está mostrando, senão o eixo do gráfico mente sem parecer que mente.
     */
    /*
     * Para banco vale a receita LÍQUIDA, não a bruta.
     *
     * "Receitas da Intermediação Financeira" é antes das despesas de captação:
     * no Itaú de 2025 são R$ 387,1 bi contra R$ 138,9 bi de resultado bruto da
     * intermediação. Com a bruta no denominador, a margem do banco sai 11,8%
     * quando a leitura correta é 33,0%.
     */
    const receitaDe = ['receita', 'resultadoIntermediacao', 'receitaIntermediacao', 'receitaSeguros']
      .find((c) => p[c] !== undefined && p[c] !== null);
    /*
     * O vão da receita da tela é o da linha que ela usou. Sem isso o banco que
     * publica só o acumulado nunca tinha a receita isolada, porque o vão
     * procurado era o de "receita de venda", que banco não tem.
     */
    const vaos = { ...(p.vaos || {}) };
    vaos.receita = receitaDe ? (p.vaos?.[receitaDe] ?? null) : null;
    vaos.receitaBruta = p.vaos?.receitaIntermediacao ?? null;

    const periodo = {
      fim: p.fim, inicio: p.inicio, tipo: p.tipo, plano: p.plano || 'industrial',
      mesesDoFluxo: p.mesesDoFluxo ?? null,
      vaos,
      consolidado: p.consolidado !== false,
      // Linhas fixas que a companhia entregou zeradas ou que não somam o pai: saem nulas, e aqui fica o porquê.
      descartados: p.descartados || [],
      // Linhas regravadas pela identidade contábil (sinal trocado pela companhia), ver o coletor.
      corrigidos: p.corrigidos || [],
      // O porquê de cada linha descartada pelo coletor (identidade que não fecha, linha em branco).
      motivosDescarte: { ...(p.motivosDescarte || {}) },
      // De onde saiu o dividendo pago: DFC da controladora ou do consolidado (ver a isolação).
      fontes: p.fontes || {},
      // Linha preenchida por outra demonstração (o controlador pela DRE individual), com a origem.
      ...(p.origens ? { origens: p.origens } : {}),
      // Trimestre pelo comparativo reapresentado no ITR do ano seguinte (ver o coletor).
      ...(p.reapresentado ? { reapresentado: true } : {}),
      receita: receitaDe ? p[receitaDe] : null,
      // A bruta fica guardada: é o que o banco publica como "receita".
      receitaBruta: p.receitaIntermediacao ?? null,
      valorAdicionado: p.valorAdicionado ?? null,
    };
    for (const campo of FLUXOS) if (!(campo in periodo)) periodo[campo] = numero(p[campo]);
    for (const campo of FOTOS) periodo[campo] = numero(p[campo]);
    // Depreciação é retenção e sai negativa, como o coletor já grava; aqui vale para arquivo de antes da regra.
    if (Number.isFinite(periodo.depreciacaoAmortizacao)) periodo.depreciacaoAmortizacao = -Math.abs(periodo.depreciacaoAmortizacao);
    const conferido = anularZerado(periodo);
    if (!conferido) anulados.push({ fim: p.fim, tipo: p.tipo, motivo: 'demonstração entregue zerada (ativo, receita e lucro zero)' });
    return conferido;
  }).filter(Boolean);

  const anuais = periodos.filter((p) => p.tipo === 'DFP').map((p) => derivar(p, { trimestral: false }));
  const isolados = isolarTrimestres(periodos.filter((p) => p.tipo === 'ITR')).map((p) => derivar(p, { trimestral: true }));
  const trimestrais = completarQuartoTrimestre(isolados, anuais);

  return {
    prefixo,
    encontrado: true,
    geradoEm: b.geradoEm || null,
    razao: e.razao,
    cnpj: e.cnpj,
    anuais,
    trimestrais,
    anulados,
  };
}
