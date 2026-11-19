// Quantidade de ações no tempo: a série que corrige o valor de mercado do passado.
//
// Valor de mercado de uma data = valor de hoje × preço ajustado na data / preço ajustado de hoje ×
// ações na data / ações de hoje (`razaoDeAcoes` em api/_indicadores.js). Desdobramento e bonificação
// já entram pelo preço ajustado; esta série traz o resto: emissão, recompra e fusão. Sem ela, a
// quantidade de hoje valia para o passado inteiro, e das 186 empresas líquidas 80 mudaram mais de 10%
// só desde 2020 (Cosan com 0,47 vez as ações de hoje até 2025, Vale com 1,26 até 2020).
//
// Uma função, duas leituras: o universo (scripts/universo.mjs: cartão de 5 anos, Valuation e Sistema de
// valor) com o preço de 2020 em diante, e o histórico longo (scripts/historico-balancos.mjs, múltiplos
// mês a mês desde 2011) com o preço desde 1995. De 2020 em diante as duas dão o mesmo número.
//
// Fontes, todas da CVM: a composição do capital do ITR e da DFP (total menos tesouraria; o arquivo só
// existe nos zips de 2020 em diante) e, antes, o capital integralizado do formulário de referência. A
// contagem de hoje é a da B3, a mesma do valor de mercado de hoje.
//
// Conferido em 15/11/2026 contra as ações implícitas no LPA básico da DFP (lucro do controlador ÷ LPA,
// na base de ações da publicação): ano a ano dentro de 20% em 91,8% dos anos antes de 2020 e 93,9% de
// 2020 em diante, contra 86,2% e 92,5% da versão anterior desta série (a do aviso da tela).

import path from 'node:path';
import { execFileSync } from 'node:child_process';

const somaDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const chaveCnpj = (v) => String(v || '').replace(/\D/g, '').padStart(14, '0');

function csvDoZip(zip, nome) {
  try { return execFileSync('unzip', ['-p', zip, nome], { maxBuffer: 1 << 27, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1'); } catch { return null; }
}
function tabela(texto) {
  const [cab, ...linhas] = texto.split(/\r?\n/);
  const i = Object.fromEntries(cab.split(';').map((n, k) => [n, k]));
  return { i, linhas: linhas.map((l) => l.split(';')).filter((c) => c.length > 4) };
}

/*
 * Contagem do formulário de referência conferida à mão, como a ANTECESSOR_COM_OUTRO_CNPJ: cnpj → data de
 * aprovação → null (a linha sai) ou { total, diluicao }. `total` vai na escala de ações da DATA DE APROVAÇÃO,
 * e a data que não está no formulário entra como linha nova (o aumento de capital da Oi de 2014).
 * `diluicao` marca o salto de mais de 10 vezes contra o ponto anterior que aconteceu de verdade: a regra geral
 * (ver `acoesNoTempo`) descarta o formulário mais velho que fica a mais de dez vezes do seguinte, como a Rumo
 * Logística de 2015, e com uma diluição real isso jogava fora todo o passado da empresa.
 */
export const FORMULARIO_CONFERIDO = {
  /*
   * Eneva (ENEV3, a MPX Energia até 2013). Conferido em 18/11/2026 pelo valor de mercado de cada época: a série
   * dava de 8 a 30 vezes as ações de hoje de 2009 a 2015, quando eram menos de 2%, e a Eneva saía com 84% do
   * Ibovespa em 2013 no P/L do índice. O número de 2015 levava a escala do milhar e, dali para trás, tudo.
   */
  '04423567000121': {
    // Capital emitido, subscrito e integralizado com a quantidade igual ao valor em reais (1.458.659.593 nas
    // duas colunas): erro de preenchimento. O formulário seguinte, de 01/08/2014, tem 840.106.107 ações.
    '2013-10-30': null,
    // 161.769.820 ações já na escala do grupamento de 100 para 1 de 12/05/2016 (o formulário de 2015 saiu
    // depois dele), com a data de aprovação do aumento de capital da recuperação judicial: na escala da época,
    // 16.176.982.000. De 840 milhões para 16,2 bilhões, a diluição de 19 vezes que aconteceu; em 03/10/2016,
    // depois do grupamento e de mais um aumento, 239.128.430.
    '2015-11-05': { total: 16176982000, diluicao: true },
  },
  /*
   * As de 19/11/2026 saíram da varredura das 215 empresas do histórico contra as ações implícitas no LPA da DFP
   * (lucro do controlador ÷ LPA básico) e contra o P/VP de cada mês. O LPA não decide sozinho: ele também vem
   * errado (mil vezes em um ano, ou a metade das ações da MPX em 2013 e 2014, contra o formulário).
   *
   * Technos (TECN3). O "capital integralizado" de 10/05/2012 traz só a emissão daquela data (268.565 ações de
   * opções exercidas, R$ 874 mil), não o total. Na escala do milhar viravam 268,6 milhões, e a série dava 4,5
   * vezes as ações de hoje até abril de 2013, quando eram 1,3 (o LPA de 2011 e 2012 dá 77 milhões de ações).
   */
  '09295063000197': { '2012-05-10': null },
  /*
   * Usiminas (USIM5). 1.013.786.190 ações já com o desdobramento de 2 para 1 de 28/09/2010 e a aprovação de
   * 27/09/2010: na escala da véspera, 506.893.095. A troca para a data ex não passava porque o aumento de capital
   * de 2016 (24%) afasta o ponto seguinte, e a série saía com o dobro das ações de 2010 a 2016 (o LPA de 2013 e
   * de 2015 confere a metade).
   */
  '60894730000105': { '2010-09-27': { total: 506893095 } },
  /*
   * Trisul (TRIS3). 146.117.538 ações já com o desdobramento de 2 para 1 de 30/04/2018 e a aprovação de
   * 27/04/2018: na escala da véspera, 73.058.769. O caso da Usiminas, com o aumento de capital de 2019 no meio; a
   * série dava o dobro de abril de 2018 a setembro de 2019 (o LPA de 2018 e de 2019 confere).
   */
  '08811643000127': { '2018-04-27': { total: 73058769 } },
  /*
   * Oi (OIBR3). O aumento de capital de maio de 2014 (a oferta e os ativos da Portugal Telecom, R$ 13,96
   * bilhões) não está em formulário nenhum com a data: o de 2014 só traz a contagem de 25/02/2015, depois do
   * grupamento de 10 para 1 de 22/12/2014 (858.472.010). Na escala da época, 8.584.720.100, contra 1.797.086.404
   * antes (R$ 2,06 por ação nova, o preço da oferta). Sem a linha, de maio de 2014 a fevereiro de 2015 a série
   * ficava com um quinto das ações; com ela, a média de 2014 bate com a do LPA (0,0195 contra 0,0191 vez as
   * ações de hoje). Data da liquidação da oferta.
   */
  '76535764000143': { '2014-05-05': { total: 8584720100 } },
};

/*
 * A mesma conferência na composição do capital do ITR e da DFP: cnpj → data de referência → null (o trimestre
 * sai) ou { diluicao: true }, o salto contra o trimestre anterior que aconteceu de verdade: o trimestre de antes
 * fica na escala em que veio, sem a escolha de unidade ou milhar pela continuidade (ver `acoesNoTempo`).
 */
export const COMPOSICAO_CONFERIDA = {
  /*
   * BTG Pactual (BPAC11). O ITR de jun/2021 já traz as ações do desdobramento de 4 para 1 de 01/07/2021
   * (11.476.985.724), e o de set/2021 lança a contagem antiga (2.712.706.972) como tesouraria. A série dava 4
   * vezes as ações de hoje em julho, agosto e setembro de 2021 (P/VP de 17,6, contra 4).
   */
  '30306294000145': { '2021-06-30': null, '2021-09-30': null },
  /*
   * Infracommerce (IFCM3). ITR de jun/2026 com 2.410.393.229 ações, entre 130.861.748 em mar/2026 (antes do
   * grupamento de 5 para 1 de 30/06/2026) e 27.896.164 em set/2026: o trimestre saía com um décimo.
   */
  '38456921000136': { '2026-06-30': null },
  /*
   * IMC (MEAL3). Do ITR de dez/2025 em diante a companhia preenche as ordinárias com 10 e depois 100 vezes a
   * contagem e as preferenciais, que ela não tem, com 10 vezes (5,73 e 31,5 bilhões contra 286.676.540, a
   * contagem da B3). Pela continuidade o erro descia a série inteira na escala do milhar, e a IMC saía com 2%
   * das ações de hoje desde 2015 (P/VP de 0,005). Os trimestres seguintes, se vierem iguais, caem pela âncora
   * da B3 (ver `acoesNoTempo`).
   */
  '17314329000120': { '2025-12-31': null, '2026-03-31': null, '2026-06-30': null, '2026-09-30': null },
  /*
   * Sequoia (SEQL3). A conversão de dívida da recuperação judicial levou as ações de 11.984.556 (dez/2025) a
   * 6.249.033.484 (mar/2026), 521 vezes, e a continuidade lia o salto como unidade contra milhar: tudo antes de
   * 2026 saía mil vezes acima (P/VP de 53 mil em 2021). O formulário confere a escala dos dois lados (35.361.107
   * em 14/03/2025, 6.370.488.672 em 25/06/2026), e a B3 de hoje também (42.840.688, depois do grupamento de 150
   * para 1 de 03/11/2026). Desde 2020 as ações se multiplicaram por dez mil: em 2021 eram 0,01% das de hoje.
   */
  '01599101000193': { '2026-03-31': { diluicao: true } },
};

/**
 * Aplica uma tabela conferida (FORMULARIO_CONFERIDO ou COMPOSICAO_CONFERIDA) ao mapa da CVM (cnpj → data →
 * { total, ref, v } no formulário, { total, tesouro, v } na composição). null tira a data; o objeto troca
 * `total` e `tesouro` quando os traz e marca a diluição; data que não existe entra, se vier com `total`.
 */
export function aplicarConferido(mapa, conferido = FORMULARIO_CONFERIDO) {
  for (const [cnpj, porData] of Object.entries(conferido || {})) {
    for (const [data, x] of Object.entries(porData)) {
      const m = mapa.get(cnpj) || (x?.total > 0 ? mapa.set(cnpj, new Map()).get(cnpj) : null);
      if (!m) continue;
      if (x === null) { m.delete(data); continue; }
      const atual = m.get(data);
      if (!atual && !(x.total > 0)) continue;
      m.set(data, {
        ...(atual || { ref: data, v: 0, tesouro: 0 }),
        ...(x.total > 0 ? { total: x.total } : {}),
        ...(x.tesouro >= 0 ? { tesouro: x.tesouro } : {}),
        diluicao: !!x.diluicao,
        conferido: true,
      });
    }
  }
  return mapa;
}

/**
 * As contagens da CVM, lidas uma vez por rodada (uns 3 segundos com os zips em `cache`):
 * `composicao` cnpj → data → { total, tesouro } e `formulario` cnpj → aprovação → { total, ref }.
 * Zip ausente é ano sem contagem, não erro.
 */
export function contagensDaCvm({ cache, desde = 2010, ate = new Date().getFullYear(), conferido = FORMULARIO_CONFERIDO, composicaoConferida = COMPOSICAO_CONFERIDA } = {}) {
  const composicao = new Map();
  for (const doc of ['dfp', 'itr']) for (let a = 2020; a <= ate; a++) {
    const t = csvDoZip(path.join(cache, `cvm_${doc}_${a}.zip`), `${doc}_cia_aberta_composicao_capital_${a}.csv`);
    if (!t) continue;
    const { i, linhas } = tabela(t);
    for (const c of linhas) {
      const total = Number(c[i.QT_ACAO_TOTAL_CAP_INTEGR]);
      if (!(total > 0)) continue;
      const k = chaveCnpj(c[i.CNPJ_CIA]);
      const m = composicao.get(k) || composicao.set(k, new Map()).get(k);
      const v = Number(c[i.VERSAO]) || 1;
      const atual = m.get(c[i.DT_REFER]);
      if (!atual || v >= atual.v) m.set(c[i.DT_REFER], { v, total, tesouro: Number(c[i.QT_ACAO_TOTAL_TESOURO]) || 0 });
    }
  }
  const formulario = new Map();
  for (let a = desde; a <= ate; a++) {
    const t = csvDoZip(path.join(cache, `cvm_fre_${a}.zip`), `fre_cia_aberta_capital_social_${a}.csv`);
    if (!t) continue;
    const { i, linhas } = tabela(t);
    for (const c of linhas) {
      if (c[i.Tipo_Capital] !== 'Capital Integralizado') continue;
      const data = c[i.Data_Autorizacao_Aprovacao];
      const total = Number(c[i.Quantidade_Total_Acoes]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !(total > 0)) continue;
      const k = chaveCnpj(c[i.CNPJ_Companhia]);
      const m = formulario.get(k) || formulario.set(k, new Map()).get(k);
      const ref = c[i.Data_Referencia];
      const v = Number(c[i.Versao]) || 1;
      const atual = m.get(data);
      if (!atual || ref > atual.ref || (ref === atual.ref && v >= atual.v)) m.set(data, { total, ref, v });
    }
  }
  return { composicao: aplicarConferido(composicao, composicaoConferida), formulario: aplicarConferido(formulario, conferido) };
}

/*
 * Sucessão que troca de CNPJ. O preço emenda no antecessor (scripts/_sucessoes.mjs), mas antes da
 * emenda a contagem do CNPJ de hoje não é a da empresa listada: a Natura Cosméticos era subsidiária
 * integral da holding Natura &Co de 2019 a 2025 (920 milhões de ações contra 1,38 bilhão da listada, e
 * o P/L histórico saía 32% abaixo), a União Pet era um veículo antes de receber a Petz, e a TIM S.A.
 * dava 17,8 vezes as ações de hoje antes de incorporar a TIM Participações. `de` e `ate` são o primeiro
 * e o último pregão do antecessor na série (o `h` de cache/historico-precos.json); fora deles vale o CNPJ
 * de hoje. `fator` é o da emenda do preço (SUCESSOES_LONGAS): o preço da AMBV4 entra multiplicado por
 * 0,2, então a contagem da Companhia de Bebidas entra dividida por ele. Sucessão por troca de nome
 * (Eletrobras, Odontoprev, CCR, Arezzo) fica no mesmo CNPJ e não entra aqui.
 */
export const ANTECESSOR_COM_OUTRO_CNPJ = {
  AUAU3: { cnpj: '18328118000109', ate: '2026-01-02' }, // Pet Center (PETZ3) -> União Pet
  NATU3: { cnpj: '32785497000197', de: '2019-12-18', ate: '2025-07-01' }, // Natura &Co Holding (NTCO3) -> Natura Cosméticos
  TIMS3: { cnpj: '02558115000121', ate: '2020-10-09' }, // TIM Participações (TIMP3) -> TIM S.A.
  ABEV3: { cnpj: '02808708000107', ate: '2013-11-08', fator: 0.2 }, // Companhia de Bebidas das Américas (AMBV4) -> Ambev S.A.
  RAIL3: { cnpj: '71550388000142', ate: '2017-03-10' }, // Rumo Logística (RUMO3) -> Rumo S.A.
};

/*
 * Pontos do formulário em ordem de aprovação. Mudança de contagem que é o fator de um evento do preço
 * (desdobramento, grupamento, bonificação) entre 30 dias antes e 400 dias depois da aprovação passa a
 * valer na data ex: o BB aprovou o desdobramento em abril de 2023 e ele entrou no preço em abril de
 * 2024. `ate` limita a procura de data ex por continuidade (ver `acoesNoTempo`) ao período em que o
 * formulário daquele ano ainda podia ser reapresentado.
 */
function formularioComDataEx(formulario, eventos) {
  const saida = [];
  let previo = null;
  for (const [aprovacao, x] of [...(formulario || new Map()).entries()].sort()) {
    let data = aprovacao;
    let movido = false;
    if (previo) {
      const q = x.total / previo;
      const ev = eventos.find((e) => e.ex >= somaDias(aprovacao, -30) && e.ex <= somaDias(aprovacao, 400) && Math.abs(Math.log(e.q / q)) < 0.03);
      if (ev) { data = ev.ex; movido = true; }
    }
    previo = x.total;
    saida.push({ data, aprovacao, n: x.total, formulario: true, movido, diluicao: !!x.diluicao, ate: somaDias(aprovacao > x.ref ? aprovacao : x.ref, 548) });
  }
  return saida;
}

/**
 * [[data, ações na data / ações de hoje], ...], degrau a partir de cada data, na escala de ações de
 * hoje (desdobramento e bonificação neutros); null sem composição do capital.
 *
 * @param cnpj      da empresa (14 algarismos)
 * @param preco     { d, b, c }: datas, preço bruto e preço ajustado por evento do papel principal; a
 *                  razão c/b em cada data é o que leva a contagem bruta da CVM à escala de hoje
 * @param acoesHoje contagem da B3 de hoje (todas as classes), a do valor de mercado de hoje
 * @param cvm       saída de `contagensDaCvm`
 * @param ref       data do preço de hoje
 * @param antecessor entrada de `ANTECESSOR_COM_OUTRO_CNPJ` do papel principal, ou null
 */
export function acoesNoTempo({ cnpj, preco, acoesHoje, cvm, ref, antecessor = null } = {}) {
  if (!cnpj || !cvm || !preco?.d?.length || !(acoesHoje > 0)) return null;
  const { d, b, c } = preco;
  const positivo = (k) => b[k] > 0 && c[k] > 0;
  // Razão ajustado/bruto no primeiro pregão desde a data (até 20 dias depois).
  const fatorEm = (data) => {
    let lo = 0; let hi = d.length - 1; let k = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (d[m] >= data) { k = m; hi = m - 1; } else lo = m + 1; }
    for (; k >= 0 && k < d.length && d[k] <= somaDias(data, 20); k++) if (positivo(k)) return c[k] / b[k];
    return null;
  };
  // Eventos do preço: onde a razão ajustado/bruto muda de patamar (data ex e fator de quantidade).
  const eventos = [];
  let anterior = null;
  for (let k = 0; k < d.length; k++) {
    if (!positivo(k)) continue;
    const f = c[k] / b[k];
    if (anterior && Math.abs(Math.log(f / anterior)) > 0.01) eventos.push({ ex: d[k], q: f / anterior });
    anterior = f;
  }

  const pontosDo = (doc) => {
    const comp = [...(cvm.composicao.get(doc) || new Map()).entries()].sort();
    // Antecessor que sumiu antes de 2020 (Rumo Logística, Companhia de Bebidas): só o formulário.
    if (!comp.length) return formularioComDataEx(cvm.formulario.get(doc), eventos);
    const primeira = comp[0][0];
    const ultima = comp[comp.length - 1][0];
    return [
      ...comp.map(([data, x]) => ({ data, n: x.total - x.tesouro, total: x.total, diluicao: !!x.diluicao })),
      // Formulário antes da primeira composição e depois da última: o capital que mudou depois do
      // último ITR (a Gafisa aumentou o capital em 30/09/2026 com o ITR de março ainda como último).
      ...formularioComDataEx(cvm.formulario.get(doc), eventos).filter((p) => p.data < primeira || p.aprovacao > ultima),
    ];
  };
  const porData = (p, q) => (p.data < q.data ? -1 : p.data > q.data ? 1 : 0);
  let crus = pontosDo(cnpj);
  if (antecessor?.cnpj && antecessor.ate) {
    const de = antecessor.de || '0000-00-00';
    const troca = antecessor.fator > 0 ? 1 / antecessor.fator : 1;
    const antes = crus.filter((p) => p.data < de);
    const deles = pontosDo(antecessor.cnpj).filter((p) => p.data >= de && p.data <= antecessor.ate).map((p) => ({ ...p, n: p.n * troca })).sort(porData);
    const depois = crus.filter((p) => p.data > antecessor.ate).sort(porData);
    // Cada trecho vale desde o primeiro pregão dele: a fusão fecha antes da estreia do papel novo.
    const desde = (lista, inicio) => {
      const primeiro = d.find((dt, k) => dt >= inicio && positivo(k));
      if (lista.length && primeiro && lista[0].data > primeiro) lista.unshift({ ...lista[0], data: primeiro, formulario: false });
      return lista;
    };
    crus = [...antes, ...(antecessor.de ? desde(deles, de) : deles), ...desde(depois, somaDias(antecessor.ate, 1))];
  }
  if (!crus.some((p) => !p.formulario)) return null;
  // Contagem de antes da estreia na bolsa não é valor de mercado de ninguém (a Smart Fit antes do IPO).
  const estreia = d.find((_, k) => positivo(k));
  crus = crus.filter((p) => estreia && p.data >= estreia).sort(porData);
  /*
   * Âncora da B3: o trimestre mais novo da composição com o total igual ao da B3 de hoje (0,2%, na escala de
   * hoje) diz que o capital não mudou desde ele, e trimestre posterior a mais de 3 vezes dela é erro de
   * preenchimento. Sem isso, um trimestre errado no fim da série decide a escala de todos os de antes (a IMC,
   * COMPOSICAO_CONFERIDA). Se a B3 atrasar um aumento de capital, a série fica com a contagem dela até ela
   * atualizar, que é a mesma do valor de mercado de hoje.
   */
  {
    const totalHoje = acoesHoje / (fatorEm(ref) || 1);
    const naEscalaDeHoje = (p) => { const f = p.formulario || !(p.total > 0) ? null : fatorEm(p.data); return f ? p.total / f / totalHoje : null; };
    let ancora = -1;
    crus.forEach((p, k) => { const r = naEscalaDeHoje(p); if (r && Math.abs(Math.log(r)) < 0.002) ancora = k; });
    if (ancora >= 0) crus = crus.filter((p, k) => { const r = k > ancora ? naEscalaDeHoje(p) : null; return !r || Math.abs(Math.log(r)) <= Math.log(3); });
  }

  /*
   * Escala, do ponto mais novo para o mais velho, pela continuidade com o seguinte; o primeiro da fila
   * responde à contagem da B3 de hoje. A CVM troca unidade por milhar no meio da série (71 saltos de
   * mil vezes entre trimestres seguidos nas 186 líquidas), e escolher cada ponto contra a contagem de
   * hoje falha em quem diluiu mais de 30 vezes: a Azevedo & Travassos saía mil vezes acima de 2020 a 2023.
   */
  const fRef = fatorEm(ref) || 1;
  let alvo = acoesHoje / fRef;
  const melhorEm = (n, dt, escalas = [1, 1000, 1 / 1000]) => {
    const f = fatorEm(dt);
    if (!f) return null;
    let m = null;
    for (const s of escalas) {
      const aj = (n * s) / f;
      const dist = Math.abs(Math.log(aj / alvo));
      if (!m || dist < m.dist - 1e-9) m = { data: dt, aj, dist };
    }
    return m;
  };
  const pontos = [];
  // O ponto mais novo já aceito (o que deu o `alvo`) é uma diluição conferida (FORMULARIO_CONFERIDO ou COMPOSICAO_CONFERIDA)?
  let saltoReal = false;
  for (let k = crus.length - 1; k >= 0; k--) {
    const p = crus[k];
    // Logo antes de uma diluição conferida, a continuidade enganaria: a Sequoia diluiu 521 vezes num trimestre, e
    // o milhar parecia mais perto do ponto seguinte do que a contagem que veio, que era a certa.
    const escalas = saltoReal ? [1] : undefined;
    let melhor = melhorEm(p.n, p.data, escalas);
    if (!melhor) continue;
    /*
     * Formulário com a contagem de depois de um desdobramento e a data de aprovação de antes (a
     * Odontoprev repete a aprovação de 2010 com as ações do desdobramento de 2012): vale a data ex,
     * mas só quando ela faz a contagem bater com o ponto seguinte, quase exato (a bonificação anual
     * do Bradesco) ou com melhora grande (a Odontoprev). Sem essa trava, o aumento de capital de 2,1
     * vezes da Vulcabras em 2013 virava o grupamento de 4 para 1 de 2016.
     */
    if (p.formulario && !p.movido && melhor.dist > 0.03) {
      const daAprovacao = melhor.dist;
      for (const e of eventos) {
        if (!(e.ex > p.data && e.ex <= p.ate)) continue;
        const m = melhorEm(p.n, e.ex, escalas);
        if (m && m.dist < melhor.dist && ((m.dist < 0.02 && daAprovacao - m.dist > 0.05) || (m.dist < 0.1 && daAprovacao - m.dist > 0.2))) melhor = m;
      }
    }
    /*
     * Formulário que nem com escala e data ex chega a dez vezes do ponto seguinte não é contagem em que
     * se confie: a Rumo Logística de 2015 trazia as ações de depois do grupamento de 10 para 1 com a
     * data de antes, e o aumento de capital de 4,5 vezes de 2016 no meio. Fica o ponto seguinte. A exceção é
     * o ponto logo antes de uma diluição conferida à mão (FORMULARIO_CONFERIDO: a Eneva de 2015, 19 vezes; e
     * COMPOSICAO_CONFERIDA: a Sequoia de 2026, 521 vezes).
     */
    if (p.formulario && melhor.dist > Math.log(10) && !saltoReal) continue;
    pontos.unshift({ data: melhor.data, aj: melhor.aj, dataOriginal: p.data, formulario: !!p.formulario });
    alvo = melhor.aj;
    saltoReal = !!p.diluicao;
  }
  const ordem = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  pontos.sort((p, q) => ordem(p.data, q.data) || ordem(p.dataOriginal, q.dataOriginal));
  // Dois pontos na mesma data: fica o de informação mais nova.
  for (let k = pontos.length - 2; k >= 0; k--) if (pontos[k].data === pontos[k + 1].data) pontos.splice(k, 1);
  if (!pontos.length) return null;
  /*
   * A B3 de hoje a mais de 10% do último ponto da CVM é capital que mudou depois dele, e hoje vira o
   * último degrau (em 15/11/2026 a contagem da B3 era 11 vezes a do ITR de setembro na Paranapanema e 4
   * vezes na Viveo). O passado sai certo de um jeito ou de outro, porque é preço vezes contagem da CVM;
   * só o ponto de hoje depende da B3. Até 10% é diferença de definição (tesouraria, classe), e a razão
   * fica contra o último ponto da CVM, que é a mesma régua do passado.
   */
  const ultimoAj = pontos[pontos.length - 1].aj;
  const hojeAj = acoesHoje / fRef;
  const mudouDepois = Math.abs(Math.log(hojeAj / ultimoAj)) > Math.log(1.1);
  if (mudouDepois && ref > pontos[pontos.length - 1].data) pontos.push({ data: ref, aj: hojeAj });
  const base = mudouDepois ? hojeAj : ultimoAj;
  for (const p of pontos) p.r = p.aj / base;

  const fora = new Set();
  const lnr = (x, y) => Math.log(x / y);
  /*
   * Patamar de dois ou três trimestres que se desfaz: a Automob digitou as ações de jun e set/2025 cem
   * vezes acima (3.788.605.704 contra 37.886.057), fora da escala de unidade e milhar, e a série ficava
   * dez vezes abaixo por seis meses. Os pontos de antes e de depois concordam (2%), e o patamar todo se
   * afasta deles mais de 15% para o mesmo lado: emissão que se desfaz meses depois não existe. Só na
   * composição do capital: no formulário, o vizinho é que pode estar errado (a Marfrig aparece com a
   * aprovação de 2012 e a contagem de anos depois, e o ponto certo de 2013 virava o "patamar").
   */
  for (const largura of [2, 3]) {
    for (let k = 1; k + largura < pontos.length; k++) {
      const ant = pontos[k - 1];
      const prox = pontos[k + largura];
      const meio = pontos.slice(k, k + largura);
      if ([ant, prox, ...meio].some((p) => p.formulario)) continue;
      if (Math.abs(lnr(prox.r, ant.r)) >= 0.02) continue;
      const desvios = meio.map((p) => lnr(p.r, ant.r));
      if (desvios.every((x) => x > Math.log(1.15)) || desvios.every((x) => x < -Math.log(1.15))) for (const p of meio) fora.add(p);
    }
  }
  const eventoPerto = (data, salto, tol) => eventos.some((e) => Math.abs((Date.parse(e.ex) - Date.parse(data)) / 864e5) <= 400
    && (Math.abs(Math.log(e.q) - salto) < tol || Math.abs(Math.log(e.q) + salto) < tol));
  for (let k = 0; k < pontos.length - 1; k++) {
    const p = pontos[k];
    const prox = pontos[k + 1];
    const ant = pontos[k - 1];
    /*
     * Pico que se desfaz no ponto seguinte. Acima de 15% é ruído (emissão que se desfaz no trimestre
     * seguinte não existe; o BB de 2015 dez vezes abaixo no formulário); de 3% para cima, quando é o
     * fator de um evento do preço: a bonificação que já está na contagem e ainda não no preço (o
     * Bradesco em todo 31 de março, 10% acima; a Romi em 2022, 2023 e 2024).
     */
    if (ant && Math.abs(lnr(prox.r, ant.r)) < 0.02) {
      const pico = lnr(p.r, ant.r);
      if (Math.abs(pico) > Math.log(1.15) || (Math.abs(pico) > Math.log(1.03) && eventoPerto(p.data, pico, 0.02))) { fora.add(p); continue; }
    }
    if (ant && Math.abs(lnr(p.r, ant.r)) > Math.log(1.15) && Math.abs(lnr(prox.r, ant.r)) < 0.05) { fora.add(p); continue; }
    // Salto que é o fator de um evento do preço até 400 dias dali: a contagem andou antes do preço (a
    // Magalu no ITR de set/2020, já com o desdobramento de out/2020 na contagem e ainda não no preço).
    const salto = lnr(prox.r, p.r);
    if (Math.abs(salto) >= 0.1 && eventoPerto(p.data, salto, 0.05)) fora.add(p);
  }
  const saida = [];
  for (const p of pontos) {
    // Sem faixa estreita: a Azevedo & Travassos tinha 0,0024 vez as ações de hoje em 2019 e a Sequoia, 0,0001 em
    // 2021, e as duas são verdade.
    if (fora.has(p) || !(p.r > 1e-5 && p.r < 1e3)) continue;
    const anteriorR = saida[saida.length - 1]?.[1];
    if (anteriorR == null || Math.abs(Math.log(p.r / anteriorR)) > 0.001) saida.push([p.data, Number(p.r.toPrecision(4))]);
  }
  return saida.length ? saida : null;
}
