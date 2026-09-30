// Catálogo das empresas listadas na B3, com o que liga um nome a um ticker e
// a um código da CVM. Grava cache/empresas-b3.json.
//
//   npm run empresas
//
// Serve a duas coisas ao mesmo tempo:
//
// 1. **Resolver nome em ticker.** Metade das casas nomeia o relatório pela
//    empresa ("Klabin", "Petrobras (PN)", "Cyrela") e não pelo papel. Sem uma
//    tabela oficial, resolver isso vira adivinhação, e adivinhar ticker num
//    documento de research produz consenso montado sobre a empresa errada.
//
// 2. **Ligar ticker a código CVM.** As demonstrações financeiras abertas da CVM
//    são chaveadas por CNPJ e CD_CVM, nunca por ticker. Este catálogo é a
//    única ponte gratuita entre os dois mundos.
//
// A fonte é o mesmo proxy de empresas listadas que o simulador-setores.mjs usa.
// Ele devolve codeCVM, CNPJ, razão social e nome de pregão para cada emissor.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'empresas-b3.json');
const PROXY = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function chamar(rota, params, tentativas = 3) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(`${PROXY}/${rota}/${b64(params)}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
        signal: AbortSignal.timeout(25000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let j = await r.json();
      if (typeof j === 'string') j = JSON.parse(j);
      return j;
    } catch (erro) {
      if (i === tentativas - 1) return null;
      await dormir(800 * (i + 1));
    }
  }
  return null;
}

/*
 * Como uma casa escreve o nome não é como a B3 escreve.
 *
 * "Petrobras (PN)" no arquivo, "PETROLEO BRASILEIRO S.A. PETROBRAS" no
 * cadastro. A chave de busca tira acento, forma societária, classe de ação e
 * pontuação, para que os dois virem "petrobras". O que sobra ambíguo fica
 * ambíguo de propósito: dois emissores com a mesma chave não resolvem nenhum.
 */
export function chaveDeNome(bruto) {
  return String(bruto || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\((?:on|pn|pna|pnb|unt|units?)\)/g, ' ')
    .replace(/\b(s\.?\/?a\.?|s\.?a\.?s|ltda|holding|participacoes|part|cia|companhia|do brasil|brasil|brazil|group|grupo|corp|inc|the)\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Nome de empresa para prefixo de ticker, ou null quando não dá para ter
 * certeza. Tenta o nome inteiro e depois o começo; nunca o palpite.
 */
export function resolverEmpresa(catalogo, nome) {
  const chave = chaveDeNome(nome);
  if (!chave) return null;
  if (catalogo.nomes?.[chave]) return catalogo.nomes[chave];
  if (catalogo.comecos?.[chave]) return catalogo.comecos[chave];
  return null;
}

async function principal() {
  console.log('');
  console.log('  Catálogo de empresas listadas na B3');

  const TAMANHO = 100;
  const primeira = await chamar('GetInitialCompanies', { language: 'pt-br', pageNumber: 1, pageSize: TAMANHO });
  if (!primeira?.results?.length) {
    console.error('\n  A B3 não devolveu o catálogo. Tente de novo mais tarde.\n');
    process.exit(1);
  }
  const paginas = primeira.page.totalPages;

  const empresas = [];
  const junta = (lista) => {
    for (const c of lista || []) {
      if (!c.issuingCompany) continue;
      empresas.push({
        prefixo: String(c.issuingCompany).trim().toUpperCase(),
        codeCVM: c.codeCVM ? String(c.codeCVM).trim() : null,
        cnpj: c.cnpj ? String(c.cnpj).replace(/\D/g, '') : null,
        razao: (c.companyName || '').trim(),
        pregao: (c.tradingName || '').trim(),
        segmento: (c.segment || '').trim(),
      });
    }
  };
  junta(primeira.results);

  for (let p = 2; p <= paginas; p++) {
    const j = await chamar('GetInitialCompanies', { language: 'pt-br', pageNumber: p, pageSize: TAMANHO });
    junta(j?.results);
    process.stdout.write(`\r  página ${p}/${paginas}, ${empresas.length} emissores`);
    await dormir(150);
  }
  process.stdout.write('\n');

  /*
   * Índice de nome para prefixo, recusando o ambíguo.
   *
   * Razão social e nome de pregão entram os dois, porque as casas usam ora um
   * ora outro. Quando duas empresas diferentes produzem a mesma chave, a
   * entrada é marcada como ambígua e deixa de resolver: é melhor o relatório
   * cair na lista de pendências do que ser atribuído ao emissor errado.
   */
  const porNome = new Map();
  for (const e of empresas) {
    for (const nome of [e.razao, e.pregao]) {
      const chave = chaveDeNome(nome);
      if (chave.length < 3) continue;
      const atual = porNome.get(chave);
      if (!atual) porNome.set(chave, e.prefixo);
      else if (atual !== e.prefixo) porNome.set(chave, null);   // ambíguo
    }
  }

  const nomes = {};
  let ambiguos = 0;
  for (const [chave, prefixo] of porNome) {
    if (prefixo) nomes[chave] = prefixo; else ambiguos++;
  }

  /*
   * Índice por começo do nome, porque a casa abrevia e o cadastro não.
   *
   * O relatório diz "Cyrela"; a B3 diz "CYRELA BRAZIL REALTY S.A. EMPREEND E
   * PART". Aqui cada nome do catálogo também é registrado pelas suas primeiras
   * uma, duas e três palavras. A trava é a mesma de sempre: começo que serve a
   * dois emissores diferentes não resolve nenhum. É isso que impede "banco" de
   * virar Banco do Brasil por sorte de ordenação.
   */
  const porComeco = new Map();
  for (const [chave, prefixo] of porNome) {
    if (!prefixo) continue;
    const palavras = chave.split(' ');
    for (let n = 1; n <= Math.min(3, palavras.length); n++) {
      const inicio = palavras.slice(0, n).join(' ');
      // Duas letras já servem: "B3" é o nome da empresa, não uma abreviação.
      // Quem protege contra colisão é a trava de unicidade abaixo, não o tamanho.
      if (inicio.length < 2) continue;
      const atual = porComeco.get(inicio);
      if (atual === undefined) porComeco.set(inicio, prefixo);
      else if (atual !== prefixo) porComeco.set(inicio, null);
    }
  }

  const comecos = {};
  for (const [inicio, prefixo] of porComeco) {
    // O que já resolve pelo nome inteiro não precisa entrar de novo.
    if (prefixo && !nomes[inicio]) comecos[inicio] = prefixo;
  }

  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3, proxy de empresas listadas',
    empresas,
    nomes,
    comecos,
  }));

  const comCvm = empresas.filter((e) => e.codeCVM).length;
  console.log(`  ${empresas.length} emissores · ${comCvm} com código CVM`);
  console.log(`  ${Object.keys(nomes).length} nomes exatos · ${Object.keys(comecos).length} por começo · ${ambiguos} ambíguos descartados`);
  console.log(`  Gravado em ${path.relative(RAIZ, SAIDA)}`);
  console.log('');
}

// Importado pelo sellside.mjs só pelas funções; a coleta roda quando chamado direto.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
