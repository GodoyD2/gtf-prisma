# Fontes de dados do site público e licença de uso

Registro de cada série que o site público (prismabythelink.vercel.app) mostra, de onde vem e o que falta confirmar
para uso comercial. **Nenhuma licença comercial foi confirmada ainda: é pendência do Arthur antes de abrir as
assinaturas.** Coluna "Situação": `oficial` é dado público de órgão de governo (uso livre com citação da fonte);
`termos` é fonte privada cujos termos de uso precisam ser lidos e aceitos (ou contratados) antes da venda.

## Páginas novas (branch melhorias-plataforma, desde 24/11/2026)

| página | série | fonte | situação |
| --- | --- | --- | --- |
| Juros | Selic meta | BCB, SGS 432 | oficial |
| Juros | DI futuro por vencimento (último negócio) | B3, endpoint público de cotação (`cotacao.b3.com.br`) | termos (B3: market data, uso comercial exige contrato de difusão) |
| Juros | ETTJ pré, IPCA+ e inflação implícita | ANBIMA, curva zero diária (arquivo guardado em `dados/bw-anbima/`) | termos (ANBIMA: conferir os termos de uso dos dados públicos para redistribuição) |
| Juros | Tesouro Direto, taxas e preços | Tesouro Nacional, Tesouro Transparente | oficial |
| Juros | Treasuries 1 mês a 30 anos | U.S. Department of the Treasury, Daily Treasury Par Yield Curve | oficial (governo dos EUA) |
| Juros | Spread 10 anos menos 2 anos, juro real (TIPS), inflação implícita dos EUA | FRED (St. Louis Fed), séries T10Y2Y, DFII10, T5YIE, T10YIE | oficial (o FRED pede citação; séries de terceiros dentro dele têm termos próprios) |
| Juros | Fed Funds efetiva | Federal Reserve Bank of New York | oficial |
| Economia | IPCA, núcleos, serviços, livres, monitorados, difusão, IGP-M | BCB, SGS (433, 13522, 4466, 11426, 11427, 16122, 10844, 11428, 4449, 21379, 189) | oficial (o IGP-M é da FGV, publicado pelo BCB: termos) |
| Economia | IPCA-15, PIB, PNAD | IBGE, SIDRA | oficial |
| Economia | Focus | BCB, Sistema de Expectativas | oficial |
| Economia | IBC-Br, crédito, fiscal, externo, reservas | BCB, SGS | oficial |
| Economia | EUA: CPI, PCE, payroll, desemprego, PIB | FRED (BLS, BEA) | oficial |
| Mercados | Índices globais (Dow, Nasdaq, Russell, Euro Stoxx 50, DAX, FTSE, Nikkei, Hang Seng, Xangai) | Yahoo Finance, gráfico diário | termos (Yahoo: uso pessoal; redistribuição comercial não autorizada sem contrato. Os índices em si são marcas de S&P Dow Jones, Nasdaq, FTSE Russell, STOXX, Deutsche Börse, Nikkei, Hang Seng, SSE) |
| Mercados | Futuros dos EUA (S&P 500, Nasdaq-100, Dow Jones, Russell 2000, Treasury de 10 anos), primeiro vencimento | Yahoo Finance, gráfico diário (dados da CME e da CBOT) | termos (Yahoo como acima; dado de bolsa da CME tem licença própria para redistribuição) |
| Mercados | Câmbio contra o real e DXY | Yahoo Finance (pares e DX-Y.NYB, este da ICE); PTAX do BCB (SGS 1) como referência oficial | Yahoo: termos; PTAX: oficial |
| Mercados | Commodities (Brent, WTI, gás, ouro, prata, cobre, minério, soja, milho, café, açúcar) | Yahoo Finance, contratos futuros contínuos (primeiro vencimento, sem ajuste de rolagem) | termos (Yahoo; os preços são de CME/NYMEX/COMEX/ICE/SGX) |
| Mercados | VIX | Yahoo Finance (^VIX, da Cboe) | termos (Cboe) |
| ETFs | ETFs de renda fixa e FI-Infra: série diária (fora do COTAHIST) | Yahoo Finance, `<CÓDIGO>11.SA`; lista pelas listas ETF-RF e FI-INFRA da B3 | termos (Yahoo e B3) |
| Logos | Ícones de empresas, fundos e moedas (`scripts/logos.mjs`) | icons.brapi.dev, Financial Modeling Prep, CoinGecko, site da gestora ou da administradora (endereço do cadastro da CVM) e favicons do Google | termos (as marcas são dos donos; conferir os termos de cada serviço) |
| Prêmio de ADR e BDR | ADRs brasileiras (PBR, VALE, ITUB...), dólar BRL=X e ação lá fora dos BDRs | Yahoo Finance; ações e BDRs da B3 | termos (Yahoo e B3) |
| Índices da B3 | IFIX, SMLL, IDIV, IBrX 100, IMOB, IFNC, UTIL, IMAT, ICON: fechamento diário e carteira teórica | B3, `indexStatisticsProxy` e `indexProxy/GetPortfolioDay` | termos (B3: índices são marca da B3; difusão comercial de índice exige licença) |

## Já no ar antes desta branch (para o mesmo levantamento)

| série | fonte | situação |
| --- | --- | --- |
| Cotações, COTAHIST, eventos, proventos da B3, aluguel, opções | B3 | termos |
| Proventos de FII (complemento) | Fundamentus | termos |
| Proventos de FII e Fiagro (avisos) | FundosNet (B3) | termos |
| Balanços, IPE, FRE, FCA, informes de fundos | CVM, dados abertos | oficial |
| BDR: balanço lá fora | SEC (data.sec.gov) | oficial |
| BDR: ações, tabela trimestral, consenso | Nasdaq (api.nasdaq.com, Zacks) | termos |
| BDR: paridade | CBOE (fechamento atrasado) | termos |
| BDR: múltiplo mês a mês de antes de 2020 (preço e desdobramentos da ação lá fora) | Yahoo Finance; balanços da SEC | termos (Yahoo); oficial (SEC) |
| BDR: trimestres de quem só entrega o balanço anual à SEC (20-F: TSMC, ASML, Nu, Alibaba...) | Yahoo Finance (fundamentals-timeseries), conferido pelos exercícios da SEC | termos |
| Bancos lá fora, velas lá fora, ETFs americanos | Yahoo Finance | termos |
| Mapas do S&P 500 e Nasdaq-100 | State Street (SPY), Nasdaq, CNBC (cotação no navegador) | termos |
| Criptomoedas | CoinGecko, Yahoo Finance, Binance | termos |
| Bancos emissores (`historico/rendafixa/bancos.json`) | Banco Central, IF.data (API Olinda), só os números; o nível de cada banco é do Research e não sai | dado público |
| Administradores e controladores (`historico/insiders/`) | CVM, dados abertos: valores mobiliários negociados e detidos (art. 11 da Resolução CVM 44), posição consolidada por grupo | dado público |
| Fundos de ações (`historico/fundos/`) | CVM, informe diário e cadastro (dados abertos) | dado público |
| Manchetes | RSS dos veículos (só título, veículo e link) | termos |
| Textos de abertura, fechamento e panorama | redação pelo Claude sobre os dados acima | |

## Código portado no gráfico avançado

Os indicadores de estrutura do gráfico avançado (swings, BOS, CHoCH, OB e FVG) têm a lógica portada de
smart-money-concepts (github.com/joshyattridge/smart-money-concepts, licença MIT, Copyright (c) 2020 NeuralNine), reescrita
em JavaScript; o texto da licença está em `research/vendor/LICENSE-smart-money-concepts.txt`.

## Fontes das ideias do OpenBB (branch openbb-ideias, desde 30/11/2026)

As ideias e parte das contas vêm do OpenBB (github.com/OpenBB-finance/OpenBB, Apache License 2.0), reescritas em JavaScript;
o OpenBB não é instalado nem chamado. Onde a conta segue a de lá, o arquivo diz qual e cita a licença.


| página | série | fonte | situação |
| --- | --- | --- | --- |
| ETFs, composição | dez maiores posições, setores e classes de ativo dos ETFs americanos | Yahoo Finance (quoteSummary, dado da Morningstar) | termos (Yahoo e Morningstar) |
| Rotação dos setores | índices da B3, preços e proventos das ações, ações americanas dos BDRs e S&P 500 | B3 e Yahoo Finance (arquivos que o site já usa) | termos (B3 e Yahoo) |
| Criptomoedas, derivativos | DVOL, funding, futuros e opções de BTC e ETH | Deribit, API pública sem chave | termos (Deribit: redistribuição comercial a conferir) |
| Posições em futuros | COT, relatório legado, só futuros | CFTC, API Socrata pública | oficial (governo dos EUA) |
| BDR, vendidos a descoberto | short interest quinzenal consolidado | FINRA, API pública (consolidatedShortInterest) | termos (FINRA: conferir o uso comercial) |
| Risco de cada posição | preços e índices que o site já usa | B3 | termos (B3) |
| Economia global | indicador composto antecedente (CLI) | OCDE, sdmx.oecd.org | oficial (OCDE, citar a fonte) |
| Economia global | World Economic Outlook | FMI, api.imf.org | oficial (FMI, citar a fonte; conferir o uso comercial) |
| Economia global | ajuste dos futuros do VIX e fechamento do VIX | Cboe, CSVs públicos | termos (Cboe) |
| Economia global | navios por dia em estreitos e canais | FMI e Universidade de Oxford, PortWatch (ArcGIS) | termos (PortWatch: citar a fonte; conferir o uso comercial) |
| BDR, SEC | Formulário 4, 13F e receita por segmento do 10-K | SEC EDGAR (www.sec.gov e data.sec.gov) | oficial (governo dos EUA) |
| Banco Central na página do banco | balanço, resultado, capital e crédito por conglomerado | Banco Central, IF.data (API Olinda) | oficial (BCB, citar a fonte) |
