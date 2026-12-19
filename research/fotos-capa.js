/* Fotos das capas do site (research/fotos/): o catálogo, a escolha pelo texto e a regra de não repetir.
 *
 * Pedido do dono, 20/11/2026: "seja mais criativo nas fotos das matérias". Até ali eram 13 fotos, uma por tema,
 * escolhidas por palavra do título; a maioria dos dias caía na "bolsa", e a home mostrava a mesma tela de
 * cotações em duas ou três matérias seguidas (o panorama da estreia da Anthropic e a abertura de segunda, as duas
 * com ela). Passaram a 54, e quem escolhe é quem escreve o texto. Em 07/12/2026 o dono reprovou a foto da
 * abertura (a nota de 10 reais com a moeda de 1) e pediu fotos bem melhores: sete fotos fracas foram trocadas e o
 * catálogo foi a 74, com temas que antes caíam no genérico (renováveis, saneamento, rodovias, telecom, café, soja,
 * Rússia, Argentina, eleição americana, Natal, dia de pânico):
 * - A redação (scripts/site-textos.mjs e scripts/site-panorama.mjs) devolve `fotos`, três ids deste catálogo, da
 *   que mais combina com o fato principal para a menos. O prompt leva o catálogo inteiro (`textoDoCatalogo`), com
 *   o que cada foto mostra e quando usar.
 * - Post sem `fotos` (os de antes desta versão e o texto automático, quando a redação falha) sai pelas palavras
 *   do próprio texto (`porTexto`): o assunto mais específico primeiro (petróleo, Fed, IA, STF...), na ordem em
 *   que aparece, e só depois o genérico (bolsa, dólar). A foto da bolsa do fechamento segue o dia: velas
 *   vermelhas na queda de 0,5% ou mais, verdes na alta.
 * - A manchete usa esses temas nos álbuns de rodizio.js. As demais capas mantêm a seleção editorial
 *   da primeira foto livre (`escolher`).
 *
 * As fotos são do Unsplash (licença de uso livre, inclusive comercial, sem atribuição obrigatória), baixadas em
 * 1600 x 840 (o recorte 1200 x 630 da capa, em dobro), com o id de cada uma em `unsplash`. Foto nova tem de se
 * ler com a legenda no canto de baixo à esquerda, por cima do degradê escuro: entra aqui E em research/fotos/,
 * com o mesmo nome (tests/fotos-capa.test.mjs confere os dois lados).
 *
 * Arquivo sem `import` nem `export` de propósito: o site o carrega como script comum antes do app.js
 * (window.FotosSite) e os scripts de Node o importam só pelo efeito (globalThis.FotosSite).
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);

  // [id, id da foto no Unsplash, o que mostra, quando usar, grupo]. O grupo é de onde sai a alternativa quando a
  // foto já está em outra matéria da home.
  const CATALOGO = [
    ['bolsa', '1649003515353-c58a239cf662', 'tela de cotações com gráfico de velas e os índices de Nova York', 'bolsa em geral, dia sem fato que se destaque', 'bolsa'],
    ['bolsa-queda', '1611974789855-9c2a0a7236a3', 'gráfico de velas vermelhas despencando', 'queda forte da bolsa', 'bolsa'],
    ['bolsa-alta', '1745270917233-65e776a47547', 'gráfico de velas verdes subindo', 'alta forte da bolsa', 'bolsa'],
    ['mercados', '1773266110858-acb9b6c43b15', 'telão com as cotações das bolsas do mundo, à noite', 'mercados globais, bolsas pelo mundo, dia cheio de números', 'bolsa'],
    ['tempestade', '1597952681778-21b365d312ca', 'tempestade com raio sobre uma cidade', 'pânico, turbulência, aversão a risco, crise que derruba tudo', 'risco'],
    ['wall-street', '1534469650761-fce6cc26ac0d', 'fachada da Bolsa de Nova York com bandeiras dos EUA', 'Wall Street, bolsas americanas, S&P 500, Nasdaq', 'nova-york'],
    ['wall-street-placa', '1623524713064-257294b0e34b', 'placa de Wall Street com a Bolsa de Nova York ao fundo', 'Wall Street, Nova York, estreia de empresa na bolsa americana', 'nova-york'],
    ['fed', '1579758270512-789b1b701bf0', 'selo do Federal Reserve numa cédula de dólar', 'Fed, juros americanos, Treasuries, inflação nos EUA', 'dolar'],
    ['dolar', '1568581357391-c71a1675ef93', 'pilha de notas de 100 dólares', 'dólar, câmbio', 'dolar'],
    ['dolar-nota', '1781743450373-817612486f6c', 'nota de 100 dólares com Benjamin Franklin', 'dólar no mundo, moeda americana forte ou fraca', 'dolar'],
    ['cambio', '1580519542036-c47de6196ba5', 'notas de vários países misturadas', 'câmbio no mundo, moedas emergentes, guerra cambial', 'dolar'],
    ['casa-branca', '1719947691028-0be6e2dccddd', 'Casa Branca, em Washington', 'governo dos EUA, Trump, tarifas e decisões de Washington', 'eua'],
    ['eleicoes-eua', '1782998307726-f93ec14eda24', 'cabines de votação nos EUA', 'eleições americanas, democratas e republicanos', 'eua'],
    ['chips', '1782155789607-1f3a0d3f949b', 'chip sobre placa de circuito', 'inteligência artificial, semicondutores, Nvidia, big techs', 'tecnologia'],
    ['datacenter', '1762163516269-3c143e04175c', 'racks de servidores com luzes num data center', 'IA, nuvem, investimento das big techs, empresas de tecnologia', 'tecnologia'],
    ['ouro', '1610375461246-83df859d849d', 'barras de ouro empilhadas', 'ouro, proteção, metais preciosos', 'metais'],
    ['bitcoin', '1623227413711-25ee4388dae3', 'moeda de bitcoin', 'criptomoedas', 'metais'],
    ['petroleo', '1516199423456-1f1e91b06f25', 'cavalo de pau de poço de petróleo ao pôr do sol', 'preço do petróleo', 'petroleo'],
    ['petroleiro', '1518527989017-5baca7a58d3c', 'navio petroleiro visto de cima, no mar', 'petróleo e geopolítica: Irã, Oriente Médio, Opep, rotas de navios', 'petroleo'],
    ['plataforma', '1786374228080-72d31024e7b5', 'plataforma de petróleo no mar ao entardecer', 'Petrobras, pré-sal, produção de petróleo, PRIO', 'petroleo'],
    ['combustivel', '1695561324569-5e47c76dc0a3', 'posto de combustível à noite', 'gasolina, diesel, preço dos combustíveis', 'petroleo'],
    ['gas', '1784914179849-8f96de95b2fd', 'navio de gás natural liquefeito (GNL)', 'gás natural, GNL, gasodutos, Compass', 'petroleo'],
    ['minerio', '1517089152318-42ec560349c0', 'mina a céu aberto vista de cima', 'minério de ferro, Vale', 'mineracao'],
    ['mineracao', '1709489662983-3674d790b224', 'caminhão numa mina de terra vermelha', 'mineração, minério de ferro, Vale', 'mineracao'],
    ['siderurgia', '1765810542186-c6becc0687b1', 'siderúrgica com alto-forno ao pôr do sol', 'aço, siderurgia, CSN, Usiminas, Gerdau', 'mineracao'],
    ['china', '1545893835-abaa50cbe628', 'Xangai refletida no rio', 'China, economia chinesa', 'asia'],
    ['china-noite', '1474181487882-5abf3f0ba6c2', 'Xangai iluminada à noite', 'China, Pequim, bolsas da Ásia', 'asia'],
    ['japao', '1513407030348-c983a97b98d8', 'Tóquio com a Torre de Tóquio', 'Japão, Banco do Japão, iene, Nikkei', 'asia'],
    ['europa', '1783252713739-057c8c72c671', 'arranha-céus de Frankfurt, a cidade do Banco Central Europeu', 'Europa, BCE, euro, bolsas europeias', 'europa'],
    ['russia', '1568011507675-1bf8abf804cf', 'Catedral de São Basílio, em Moscou', 'Rússia, Ucrânia, guerra, sanções, Putin', 'europa'],
    ['argentina', '1638271264968-67f9ab160f8c', 'Casa Rosada, em Buenos Aires', 'Argentina, Milei, peso argentino, América Latina', 'latam'],
    ['copom', '1740592909924-d66965a9debb', 'leque de notas de 100 reais sobre fundo preto', 'Copom, Selic, Banco Central, Focus', 'brasil-moeda'],
    ['real', '1740592905449-23e0104cb74f', 'notas de 100 reais sobre fundo escuro', 'real, câmbio, dinheiro no Brasil', 'brasil-moeda'],
    ['sao-paulo', '1645918899630-85e2f3132a84', 'São Paulo com a Ponte Estaiada e o rio Pinheiros', 'economia brasileira, empresas, mercado local', 'financeiro'],
    ['sao-paulo-noite', '1662122849254-ee3cb9f6bfa8', 'São Paulo à noite, com a Ponte Estaiada iluminada', 'economia brasileira, mercado local, fechamento do dia', 'financeiro'],
    ['bancos', '1574123252716-a6e75a19c4e6', 'arranha-céus em preto e branco', 'bancos, mercado financeiro, crédito', 'financeiro'],
    ['bancos-predio', '1501167786227-4cba60f6d58f', 'fachada clássica de banco, com colunas', 'bancos, resultados dos bancos, sistema financeiro', 'financeiro'],
    ['brasilia', '1749092042994-618ea2d25c87', 'Congresso Nacional, em Brasília', 'Congresso, votações, fiscal, orçamento, Fazenda', 'politica'],
    ['congresso', '1610183487632-17d85fba5080', 'Congresso Nacional em preto e branco, com nuvens', 'votações na Câmara e no Senado, deputados, senadores', 'politica'],
    ['tres-poderes', '1670956021683-c50d4b718b0a', 'escultura Os Candangos na Praça dos Três Poderes', 'governo, Planalto, presidente, ministérios', 'politica'],
    ['justica', '1676181739859-08330dea8999', 'martelo de juiz', 'STF, Justiça, julgamentos, investigações, Polícia Federal', 'politica'],
    ['impostos', '1772588627488-cd80adbe891d', 'formulários de imposto e calculadora numa prancheta, fundo escuro', 'impostos, reforma tributária, arrecadação, Receita Federal', 'empresas'],
    ['inflacao', '1583258292688-d0213dc5a3a8', 'gôndolas de frutas no supermercado', 'inflação, IPCA, preço dos alimentos', 'consumo'],
    ['supermercado', '1670684684445-a4504dca0bbc', 'corredor de supermercado', 'inflação, consumo das famílias, varejo alimentar', 'consumo'],
    ['varejo', '1772760224872-db7c8f49404a', 'shopping moderno com escadas rolantes', 'varejo, vendas, consumo, shoppings', 'consumo'],
    ['natal', '1513884923967-4b182ef167ab', 'sacolas de compras de Natal', 'Natal, Black Friday, compras de fim de ano', 'consumo'],
    ['pagamentos', '1556740720-776b84291f8e', 'pagamento com cartão na maquininha', 'meios de pagamento, cartões, crédito ao consumo', 'consumo'],
    ['emprego', '1759272548449-7b689a81c8fb', 'trabalhadores de capacete numa obra', 'emprego, Caged, PNAD, payroll, salários', 'producao'],
    ['industria', '1716191299980-a6e8827ba10b', 'braço robótico numa fábrica', 'indústria, produção industrial, montadoras, WEG', 'producao'],
    ['carro-eletrico', '1593941707874-ef25b8b4a92b', 'carro elétrico carregando', 'carros elétricos, BYD, Tesla, baterias, lítio', 'producao'],
    ['construcao', '1575230167650-dce335edc7f4', 'guindastes de obra ao entardecer', 'construtoras, imobiliário, Minha Casa Minha Vida', 'producao'],
    ['atividade', '1590497008432-598f04441de8', 'porto com contêineres à noite', 'PIB, atividade econômica, comércio', 'comercio'],
    ['conteineres', '1494412519320-aa613dfb7738', 'pátio de contêineres visto de cima', 'comércio exterior, tarifas, exportações, balança comercial', 'comercio'],
    ['ferrovia', '1474487548417-781cb71495f3', 'trem de carga', 'logística, ferrovias, frete, Rumo', 'comercio'],
    ['rodovias', '1700463108327-635ce9346d55', 'viadutos de rodovia iluminados à noite, vistos de cima', 'rodovias, pedágios, concessões, Motiva, Ecorodovias', 'infra'],
    ['saneamento', '1705708551758-76b153fa536e', 'estação de tratamento de água vista de cima', 'saneamento, Sabesp, Copasa, Sanepar', 'infra'],
    ['telecom', '1533664488202-6af66d26c44a', 'torres de telecomunicação ao entardecer', 'telecomunicações, 5G, Vivo, TIM, banda larga', 'infra'],
    ['energia', '1610028290816-5d937a395a49', 'torres de transmissão ao pôr do sol', 'energia elétrica, Eletrobras, transmissoras, conta de luz', 'energia'],
    ['hidreletrica', '1705747894609-6a7d17a8cfb7', 'represa de hidrelétrica com as comportas abertas', 'reservatórios, chuvas, bandeira tarifária, geração de energia', 'energia'],
    ['solar', '1586366461834-d2d65d725a2e', 'usina solar vista de cima', 'energia solar, geração distribuída, renováveis', 'energia'],
    ['eolica', '1565085360602-de694f1d7650', 'turbinas eólicas ao pôr do sol', 'energia eólica, renováveis, transição energética', 'energia'],
    ['agro', '1788295876990-3c21b361100a', 'lavoura com silos', 'agronegócio', 'campo'],
    ['colheita', '1632723893457-47e3abc47526', 'colheitadeira na lavoura ao entardecer', 'safra, soja, milho, grãos', 'campo'],
    ['soja', '1624745726502-019e7fd68150', 'lavoura de soja', 'soja, exportação de grãos, China comprando do Brasil', 'campo'],
    ['cafe', '1677123617592-5c30e34f40e9', 'grãos de café maduros no pé', 'café, arábica, preço do café', 'campo'],
    ['gado', '1788157980088-f37fe2f4714f', 'gado nelore no pasto', 'frigoríficos, carne, arroba do boi, JBS, Minerva', 'campo'],
    ['cana', '1790858984949-37809b332a9e', 'cana-de-açúcar cortada', 'açúcar, etanol, Raízen, São Martinho', 'campo'],
    ['celulose', '1715443207866-4ae2f08b5662', 'plantação de eucalipto', 'celulose, papel, Suzano, Klabin', 'campo'],
    ['aviacao', '1778529658426-12062ad89ced', 'avião decolando ao pôr do sol', 'aéreas, Embraer, Azul, Gol, turismo', 'aviacao'],
    ['saude', '1516549655169-df83a0774514', 'centro cirúrgico de hospital', 'saúde, hospitais, planos de saúde, farmácias', 'saude'],
    ['balancos', '1504711434969-e33886168f5c', 'jornais de negócios empilhados', 'balanços, resultados do trimestre', 'empresas'],
    ['negocios', '1450101499163-c8848c66ca85', 'mão assinando um contrato', 'fusões, aquisições, acordos entre empresas', 'empresas'],
    ['corporativo', '1560179707-f14e90ef3623', 'prédios espelhados de escritórios contra o céu azul', 'empresas, governança, mudanças no comando, mercado corporativo', 'empresas'],
    ['proventos', '1579758258316-57081bac8ea8', 'moedas empilhadas, em close', 'dividendos, JCP, proventos', 'empresas'],
  ].map(([id, unsplash, mostra, usar, grupo]) => ({ id, unsplash, mostra, usar, grupo }));
  const IDS = CATALOGO.map((f) => f.id);
  const VALIDOS = new Set(IDS);
  const GRUPO = Object.fromEntries(CATALOGO.map((f) => [f.id, f.grupo]));

  /** O catálogo para o prompt da redação: uma linha por foto, "id: o que mostra (quando usar)". */
  const textoDoCatalogo = () => CATALOGO.map((f) => `${f.id}: ${f.mostra} (${f.usar})`).join('\n');

  /** As fotos que a redação devolveu: só ids do catálogo, sem repetição, no máximo três. */
  function validas(lista) {
    const fora = [];
    for (const id of Array.isArray(lista) ? lista : []) if (VALIDOS.has(id) && !fora.includes(id)) fora.push(id);
    return fora.slice(0, 3);
  }

  /** A foto da bolsa no fechamento segue o dia: velas vermelhas na queda de 0,5% ou mais, verdes na alta. */
  const bolsaDoDia = (d1) => (fin(d1) && d1 <= -0.005 ? 'bolsa-queda' : fin(d1) && d1 >= 0.005 ? 'bolsa-alta' : 'bolsa');
  const BOLSA = '__bolsa__';

  /*
   * Palavras do texto -> fotos, para o post sem `fotos`. Cada regra: [padrão sem caixa, padrão com caixa (siglas e
   * nomes que em minúscula são palavra comum: IA, Vale, Lula, STF), fotos, genérica]. A ordem só desempata duas
   * regras que casam na mesma posição (Banco Central é Copom antes de ser banco). O `\b` do JavaScript só conhece
   * letra sem acento: depois de "Irã" e "café" ele nunca casa, e o fim da palavra é `(?!\p{L})`, com a flag u.
   */
  const REGRAS = [
    [/banco central|gal[ií]polo|\bselic\b|\bcopom\b|boletim focus/i, /\bFocus\b/, ['copom', 'real']],
    [/federal reserve|\bfomc\b|powell|treasur|juros (?:americanos|nos eua)/i, /\bFed\b/, ['fed', 'dolar-nota']],
    [/intelig[êe]ncia artificial|nvidia|\bchips?\b|semicondutor|anthropic|openai|big techs?|tecnologia|data ?centers?/i, /\bIA\b|\bAI\b/, ['chips', 'datacenter']],
    [/wall street|nova york|\bnyse\b|s&p ?500|nasdaq|dow jones|bolsas? (?:americanas?|dos eua|de nova york)/i, /\bNY\b/, ['wall-street', 'wall-street-placa']],
    [/casa branca|\btrump\b|governo americano|washington|(?:congresso|senado) (?:americano|dos eua)/i, null, ['casa-branca']],
    [/elei[çc][ãa]o (?:americana|nos eua|dos eua)|elei[çc][õo]es (?:americanas|nos eua|dos eua|de meio de mandato)|midterms?|democratas|republicanos/i, null, ['eleicoes-eua', 'casa-branca']],
    [/turbul[êe]ncia|p[âa]nico|avers[ãa]o (?:a|ao) risco|sell-?off|derrocada|\bcrash\b|circuit breaker/i, null, ['tempestade']],
    [/mercados? (?:globais|internacionais)|bolsas? (?:globais|do mundo|internacionais)/i, null, ['mercados']],
    [/moedas? emergentes|moedas estrangeiras|guerra cambial|\bdxy\b/i, null, ['cambio', 'dolar-nota']],
    [/tarifas? (?:de importa|comercia|americana|de trump)|guerra comercial|exporta[çc]|importa[çc]|balan[çc]a comercial|\bportos?\b(?! seguro)/i, null, ['conteineres', 'atividade']],
    [/ferrovi|\bfrete\b|log[íi]stic/i, /\bRumo\b|\bRAIL3\b/, ['ferrovia', 'conteineres']],
    [/rodovi|ped[áa]gio/i, /\bCCR\b|\bMOTV3\b|\bECOR3\b/, ['rodovias']],
    [/saneamento|sabesp|esgoto|copasa|sanepar/i, /\bSBSP3\b|\bCSMG3\b|\bSAPR11\b/, ['saneamento']],
    [/telecom|telef[ôo]nica|\b5g\b|banda larga|fibra [óo]ptica/i, /\bTIM\b|\bVivo\b|\bVIVT3\b|\bTIMS3\b/, ['telecom']],
    [/\birã(?!\p{L})|\biran\b|israel|oriente m[ée]dio|ormuz|\bopep\b|petroleiro|\bnavios?\b/iu, null, ['petroleiro', 'petroleo']],
    [/petrobras|\bpetr[34]\b|pr[ée]-sal|\bprio3?\b|plataforma de petr/i, null, ['plataforma', 'petroleo']],
    [/petr[óo]leo|\bbrent\b|\bwti\b/i, null, ['petroleo', 'petroleiro', 'plataforma']],
    [/gasolina|diesel|combust[íi]ve/i, null, ['combustivel']],
    [/g[áa]s natural|\bgnl\b|gasoduto|comg[áa]s/i, null, ['gas', 'petroleiro']],
    [/min[ée]rio|minera[çc]|minerador/i, /\bVale\b|\bVALE3\b/, ['mineracao', 'minerio']],
    [/sider[úu]rg|\ba[çc]o\b|usiminas|gerdau/i, /\bCSN\b|\bCSNA3\b|\bGGBR4\b|\bUSIM5\b/, ['siderurgia']],
    [/\bouro\b/i, null, ['ouro']],
    [/bitcoin|cripto/i, null, ['bitcoin']],
    [/\bchina\b|chin[eê]s|chinesa|pequim|xangai|hong kong/i, null, ['china', 'china-noite']],
    [/jap[ãa]o|japon[eê]s|\biene\b|nikkei|t[óo]quio/i, null, ['japao']],
    [/europa|europeu|europeia|zona do euro|\beuro\b|alemanha|fran[çc]a|reino unido|londres|frankfurt/i, /\bBCE\b/, ['europa']],
    [/r[úu]ssia|\brussos?\b|\brussas?\b|ucr[âa]nia|moscou|kremlin|putin/i, null, ['russia', 'europa']],
    [/argentin|milei|buenos aires/i, null, ['argentina']],
    [/supremo|justi[çc]a|julgament|pol[íi]cia federal|investiga[çc]|pris[ãa]o|\bpres[oa]s?\b|den[úu]ncia|tribunal/i, /\bSTF\b|\bSTJ\b|\bTCU\b|\bPF\b/, ['justica']],
    [/planalto|presid[êe]ncia|governo federal|minist[ée]rio|ministr[oa]\b/i, /\bLula\b/, ['tres-poderes', 'brasilia']],
    [/congresso(?! americano| dos eua)|c[âa]mara dos deputados|senado(?! americano| dos eua)|deputad|senador/i, null, ['congresso', 'brasilia']],
    [/fiscal|arcabou[çc]o|or[çc]amento|elei[çc]|haddad|fazenda|d[íi]vida p[úu]blica|gastos p[úu]blicos/i, null, ['brasilia', 'tres-poderes', 'congresso']],
    [/impostos?|tribut[áa]ri|tributa[çc]|receita federal|arrecada/i, /\bIR(?![\p{L}\p{N}])|\bIOF\b/u, ['impostos']],
    [/infla[çc]/i, /\bIPCA|\bIGP|\bINPC\b|\bCPI\b|\bPCE\b/, ['inflacao', 'supermercado']],
    [/\bnatal(?:ino|ina)?\b|black friday|compras de fim de ano/i, null, ['natal', 'varejo']],
    [/varejo|varejista|vendas no|consumo|shopping/i, null, ['varejo', 'supermercado']],
    [/cart[ãa]o|cart[õo]es|maquininha|meios de pagamento|\bpix\b|cr[ée]dito|inadimpl/i, null, ['pagamentos']],
    [/\bbancos?\b|banc[áa]ri|seguradora|seguridade|previd[êe]ncia|\bseguros?\b|ita[úu]|bradesco|santander|banco do brasil|nubank|\bbtg\b/i, /\b(?:CXSE3|BBSE3|PSSA3|BBAS3)\b|\bITUB4\b|\bBBDC4\b|\bSANB11\b|\bBPAC11\b/, ['bancos', 'bancos-predio', 'sao-paulo']],
    [/payroll|desemprego|\bempregos?\b|sal[áa]rios?|mercado de trabalho/i, /\bCaged\b|\bPNAD/, ['emprego']],
    [/carros? el[ée]tric|ve[íi]culos? el[ée]tric|\bbyd\b|\btesla\b|l[íi]tio/i, null, ['carro-eletrico', 'industria']],
    [/ind[úu]stria|montadora|ve[íi]culos|\bweg\b|f[áa]bricas?\b/i, null, ['industria']],
    [/\b(?:MRVE3|MRV|CYRE3|DIRR3|CURY3|TEND3|EVEN3|EZTC3|Cyrela|Direcional)\b|constru[çt]|imobili[áa]ri|minha casa|incorporador/i, null, ['construcao']],
    [/energia solar|\bsolar(?:es)?\b|fotovolt/i, null, ['solar', 'eolica']],
    [/e[óo]lic|renov[áa]ve|energia limpa|transi[çc][ãa]o energ/i, null, ['eolica', 'solar']],
    [/energia el[ée]trica|eletrobras|\baxia\b|transmiss|distribuidora|conta de luz|\baneel\b|setor el[ée]trico/i, null, ['energia', 'hidreletrica']],
    [/hidrel[ée]tric|reservat[óo]rio|\bchuvas?\b|bandeira tarif|\bseca\b/i, null, ['hidreletrica', 'energia']],
    [/a[ée]reas?\b|avia[çc]|embraer|\bvoos?\b|aeroporto/i, /\bAzul\b|\bGol\b|\bEMBJ3\b|\bAZUL4\b/, ['aviacao']],
    [/sa[úu]de|hospita|hapvida|rede d.or|farm[áa]c|drogaria|medicament/i, null, ['saude']],
    [/frigor[íi]fic|\bcarnes?\b|\bboi\b|\bgado\b|arroba|minerva|marfrig/i, /\bJBS\b|\bBRF\b|\bMBRF3\b|\bBEEF3\b/, ['gado']],
    [/a[çc][úu]car|etanol|\bcana\b|ra[íi]zen|s[ãa]o martinho/i, null, ['cana']],
    [/celulose|suzano|klabin|eucalipto/i, null, ['celulose']],
    [/\bcaf[ée](?!\p{L})|cafeicul|ar[áa]bica|\brobusta\b/iu, null, ['cafe', 'colheita']],
    [/\bsoja\b/i, null, ['soja', 'colheita']],
    [/\bmilho\b|\bsafra\b|\bconab\b|gr[ãa]os|colheita|\btrigo\b/i, null, ['colheita', 'soja', 'agro']],
    [/\bagro|agr[íi]col|agropecu/i, null, ['agro', 'colheita']],
    [/fus[ãa]o|fus[õo]es|aquisi[çc]|incorpora[çc][ãa]o d|joint venture|oferta p[úu]blica de aquisi/i, /\bOPA\b/, ['negocios', 'corporativo']],
    [/atividade econ[ôo]mica|crescimento econ[ôo]mico|recess[ãa]o/i, /\bPIB\b|\bPMI\b|IBC-Br/, ['atividade', 'industria']],
    [/\bbalan[çc]os?\b|resultados? (?:do|trimestra)|lucro l[íi]quido|trimestre/i, /\b[1-4]T\d{2}\b/, ['balancos', 'corporativo']],
    [/dividendo|provento|data-com|juros sobre (?:o )?capital/i, /\bJCP\b/, ['proventos']],
    // Genéricas: só entram depois de todas as específicas, porque quase todo texto do site fala de bolsa e dólar.
    [/d[óo]lar|c[âa]mbio/i, null, ['dolar', 'dolar-nota', 'real'], true],
    [/\b(?:o|do|ao) real\b|moeda brasileira/i, null, ['real'], true],
    [/ibovespa|\bb3\b|\bbolsas?\b|a[çc][õo]es/i, null, [BOLSA], true],
  ];
  function posicao(re, s) { if (!re) return -1; const m = re.exec(s); return m ? m.index : -1; }

  /**
   * As fotos pelo texto, da mais específica para a mais geral. `textos` vem do mais importante para o menos (a
   * legenda da capa, o título, a linha fina); dentro de um texto, vale a ordem em que o assunto aparece.
   */
  function porTexto(textos, { ibovD1 = null } = {}) {
    const especificas = []; const genericas = [];
    (textos || []).forEach((s, ti) => {
      if (!s) return;
      // A instituição financeira também aparece sem a palavra “Banco” nas manchetes.
      if (/banco safra|safra (?:avalia|vê|eleva|corta|projeta|recomenda|reduz)|(?:diz|segundo|analistas? d[oa]) (?:o )?safra|seguridade|\b(?:CXSE3|BBSE3)\b/i.test(s)) {
        s = s.replace(/\bSafra\b/g, 'instituição financeira');
      }
      REGRAS.forEach(([ci, cs, fotos, generica], ri) => {
        const ps = [posicao(ci, s), posicao(cs, s)].filter((p) => p >= 0);
        if (!ps.length) return;
        (generica ? genericas : especificas).push({ ti, pos: Math.min(...ps), ri, fotos: fotos[0] === BOLSA ? [bolsaDoDia(ibovD1), 'bolsa'] : fotos });
      });
    });
    const ordem = (a, b) => a.ti - b.ti || a.pos - b.pos || a.ri - b.ri;
    const fora = [];
    for (const m of [...especificas.sort(ordem), ...genericas.sort(ordem)]) for (const id of m.fotos) if (!fora.includes(id)) fora.push(id);
    return fora;
  }

  /**
   * As opções de foto de um post, na ordem de preferência: as que a redação escolheu, as do texto, a do campo
   * antigo (`tema`, do panorama de antes desta versão) e a da bolsa.
   */
  function opcoes({ escolhidas = [], textos = [], legado = null, ibovD1 = null } = {}) {
    const fora = [];
    const por = (ids) => { for (const id of ids || []) if (VALIDOS.has(id) && !fora.includes(id)) fora.push(id); };
    por(validas(escolhidas));
    por(porTexto(textos, { ibovD1 }));
    por([legado, bolsaDoDia(ibovD1), 'bolsa']);
    return fora;
  }

  /**
   * A foto do post sem repetir as que já estão na home (`usadas`): a primeira opção livre; senão outra do grupo da
   * primeira opção; senão uma das gerais; tudo ocupado, a primeira opção mesmo.
   */
  function escolher(lista, usadas = new Set()) {
    const ops = (lista || []).filter((id) => VALIDOS.has(id));
    const livre = (id) => !usadas.has(id);
    const achou = ops.find(livre)
      || (ops.length ? IDS.find((id) => GRUPO[id] === GRUPO[ops[0]] && livre(id)) : null)
      || ['bolsa', 'sao-paulo', 'wall-street', 'bolsa-alta', 'bolsa-queda', 'mercados', 'sao-paulo-noite', 'corporativo'].find(livre);
    return achou || ops[0] || 'bolsa';
  }

  raiz.FotosSite = { CATALOGO, IDS, GRUPO, textoDoCatalogo, validas, bolsaDoDia, porTexto, opcoes, escolher };
})(typeof globalThis !== 'undefined' ? globalThis : window);
