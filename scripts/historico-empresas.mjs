// Perfil de cada empresa para a página da ação do site público: quem é, desde quando, o que faz e quem
// manda. Só dado oficial da CVM, sem texto escrito por modelo (decisão do dono, 15/11/2026).
//
//   node scripts/historico-empresas.mjs            usa os zips de cache/ quando têm menos de 6 dias
//   node scripts/historico-empresas.mjs --baixar   baixa de novo o FCA e o FRE do ano
//
// Fontes (dados abertos da CVM):
//   FCA (formulário cadastral)   nome, data de constituição, setor e descrição da atividade, espécie de
//                                controle, site, encerramento do exercício
//   FRE (formulário de referência) posição acionária (só o primeiro nível: quem tem ação da própria
//                                companhia, não os sócios dos sócios), ações em circulação (free float),
//                                número de acionistas e de empregados
//
// Saída: historico/empresas/<PREFIXO>.json, uma por empresa do universo com CNPJ (BDR fica de fora: o
// emissor não entrega FRE). A pasta é gitignored e sobe com o deploy pela GERADOS_PASTAS (`historico`).
//
// Armadilhas medidas em 15/11/2026:
//   - Os CSV vêm em Latin-1 e separados por ponto e vírgula; o texto da atividade pode ter ";" dentro de
//     aspas? Não tem: a CVM troca, mas o parser respeita aspas por garantia.
//   - O mesmo documento aparece em várias versões (reapresentação): vale a maior versão da data mais nova.
//   - A posição acionária lista também os sócios dos sócios (Elie Horn dentro da Cyrela, dentro da Cury).
//     Linha com `Acionista_Relacionado` preenchido é desse segundo nível e fica de fora.
//   - "Ações Tesouraria" e "Outros" são linhas da tabela, não acionistas: entram com rótulo próprio.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'historico', 'empresas');
const CACHE = path.join(RAIZ, 'cache');
const baixar = process.argv.includes('--baixar');
const ANO = new Date().getFullYear();

const chave = (cnpj) => String(cnpj || '').replace(/\D/g, '').padStart(14, '0');
const num = (s) => { const n = Number(String(s ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

function linhasCsv(texto) {
  const linhas = texto.split(/\r?\n/).filter(Boolean);
  const dividir = (l) => {
    const campos = []; let atual = ''; let aspas = false;
    for (const c of l) {
      if (c === '"') aspas = !aspas;
      else if (c === ';' && !aspas) { campos.push(atual); atual = ''; }
      else atual += c;
    }
    campos.push(atual);
    return campos;
  };
  const cab = dividir(linhas[0]);
  return linhas.slice(1).map((l) => Object.fromEntries(dividir(l).map((v, i) => [cab[i], v.trim()])));
}

/** O zip do ano corrente, com reserva no anterior (em janeiro o do ano novo ainda não tem nada). */
function zipDo(tipo, ano) {
  const nome = `cvm_${tipo.toLowerCase()}_${ano}.zip`;
  const arquivo = path.join(CACHE, nome);
  const idade = fs.existsSync(arquivo) ? (Date.now() - fs.statSync(arquivo).mtimeMs) / 86400000 : Infinity;
  if (baixar || idade > 6) {
    const url = `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/${tipo}/DADOS/${tipo.toLowerCase()}_cia_aberta_${ano}.zip`;
    try {
      execFileSync('curl', ['-sf', '-m', '300', '-o', `${arquivo}.parcial`, url]);
      fs.renameSync(`${arquivo}.parcial`, arquivo);
    } catch {
      fs.rmSync(`${arquivo}.parcial`, { force: true });
      if (!fs.existsSync(arquivo)) return null;
    }
  }
  return arquivo;
}

function lerDoZip(zip, membro) {
  try {
    const bruto = execFileSync('unzip', ['-p', zip, membro], { maxBuffer: 256 * 1024 * 1024 });
    return linhasCsv(bruto.toString('latin1'));
  } catch { return []; }
}

/** Uma linha por documento: a maior versão da data de referência mais nova, por CNPJ. */
function documentoMaisNovo(linhas) {
  const melhor = new Map();
  for (const l of linhas) {
    const k = chave(l.CNPJ_Companhia);
    const atual = melhor.get(k);
    const pos = `${l.Data_Referencia}|${String(l.Versao).padStart(4, '0')}`;
    if (!atual || pos > atual.pos) melhor.set(k, { pos, id: l.ID_Documento });
  }
  return melhor;
}

function carregar(tipo, membros) {
  const saida = {};
  for (const ano of [ANO, ANO - 1]) {
    const zip = zipDo(tipo, ano);
    if (!zip) continue;
    for (const m of membros) {
      const linhas = lerDoZip(zip, `${m}_${ano}.csv`);
      (saida[m] ||= []).push(...linhas);
    }
  }
  return saida;
}

function principal() {
  const universo = JSON.parse(fs.readFileSync(path.join(CACHE, 'universo.json'), 'utf8'));
  const empresas = Object.values(universo.empresas || {}).filter((e) => e.cnpj && e.tipo !== 'bdr' && !e.sucedidaPor);

  const fca = carregar('FCA', ['fca_cia_aberta_geral']);
  const fre = carregar('FRE', ['fre_cia_aberta_posicao_acionaria', 'fre_cia_aberta_distribuicao_capital', 'fre_cia_aberta_empregado_posicao_local']);

  const geral = fca.fca_cia_aberta_geral || [];
  const docGeral = documentoMaisNovo(geral);
  const posicao = fre.fre_cia_aberta_posicao_acionaria || [];
  const docFre = documentoMaisNovo(posicao);
  const doDoc = (linhas, doc) => {
    const por = new Map();
    for (const l of linhas) {
      const k = chave(l.CNPJ_Companhia);
      if (doc.get(k)?.id === l.ID_Documento) (por.get(k) || por.set(k, []).get(k)).push(l);
    }
    return por;
  };
  const geralPor = doDoc(geral, docGeral);
  const posicaoPor = doDoc(posicao, docFre);
  const distPor = doDoc(fre.fre_cia_aberta_distribuicao_capital || [], docFre);
  const emprPor = doDoc(fre.fre_cia_aberta_empregado_posicao_local || [], docFre);

  fs.mkdirSync(SAIDA, { recursive: true });
  let gravadas = 0; let semFca = 0; let semFre = 0;
  const geradoEm = new Date().toISOString();
  for (const e of empresas) {
    const k = chave(e.cnpj);
    const g = geralPor.get(k)?.[0];
    if (!g) semFca++;
    const pos = posicaoPor.get(k) || [];
    if (!pos.length) semFre++;
    if (!g && !pos.length) continue;

    const ROTULO = { 'ações tesouraria': 'Ações em tesouraria', outros: 'Outros' };
    const acionistas = pos.filter((l) => !l.Acionista_Relacionado)
      .map((l) => ({
        nome: ROTULO[l.Acionista.toLowerCase()] || l.Acionista,
        on: num(l.Percentual_Acao_Ordinaria_Circulacao),
        pn: num(l.Percentual_Acao_Preferencial_Circulacao),
        total: num(l.Percentual_Total_Acoes_Circulacao),
        controlador: l.Acionista_Controlador === 'S',
        grupo: !ROTULO[l.Acionista.toLowerCase()] ? null : l.Acionista.toLowerCase() === 'outros' ? 'outros' : 'tesouraria',
      }))
      .filter((a) => (a.total ?? 0) > 0)
      .sort((a, b) => (!!a.grupo - !!b.grupo) || (b.total - a.total));

    const d = distPor.get(k)?.[0];
    const empregados = (emprPor.get(k) || []).reduce((t, l) => t + ['Norte', 'Nordeste', 'Centro_Oeste', 'Sudeste', 'Sul', 'Exterior']
      .reduce((s, r) => s + (num(l[`Quantidade_${r}`]) || 0), 0), 0);

    const perfil = {
      geradoEm,
      prefixo: e.prefixo,
      razao: g?.Nome_Empresarial || null,
      fundacao: g?.Data_Constituicao || null,
      registroCvm: g?.Data_Registro_CVM || null,
      setorCvm: g?.Setor_Atividade || null,
      atividade: g?.Descricao_Atividade || null,
      controle: g?.Especie_Controle_Acionario || null,
      site: g?.Pagina_Web ? (/^https?:\/\//i.test(g.Pagina_Web) ? g.Pagina_Web : `https://${g.Pagina_Web}`) : null,
      encerramentoExercicio: g?.Dia_Encerramento_Exercicio_Social && g?.Mes_Encerramento_Exercicio_Social ? `${g.Dia_Encerramento_Exercicio_Social.padStart(2, '0')}/${g.Mes_Encerramento_Exercicio_Social.padStart(2, '0')}` : null,
      acionistas,
      // A Data_Referencia do FRE é o fim do exercício a que o formulário se refere (31/12/2026 em
      // novembro de 2026), não a data da posição: vale a última alteração informada.
      dataAcionistas: pos.map((l) => l.Data_Ultima_Alteracao).filter(Boolean).sort().pop() || null,
      freeFloat: d ? num(d.Percentual_Total_Acoes_Circulacao) : null,
      numeroAcionistas: d ? { pf: num(d.Quantidade_Acionistas_PF), pj: num(d.Quantidade_Acionistas_PJ), institucionais: num(d.Quantidade_Acionistas_Investidores_Institucionais) } : null,
      empregados: empregados > 0 ? empregados : null,
      fonte: 'CVM · Formulário Cadastral (FCA) e Formulário de Referência (FRE), dados abertos',
    };
    const destino = path.join(SAIDA, `${e.prefixo}.json`);
    fs.writeFileSync(`${destino}.tmp`, JSON.stringify(perfil));
    fs.renameSync(`${destino}.tmp`, destino);
    gravadas++;
  }
  console.log(`resumo: ${gravadas} perfis em historico/empresas/ · ${semFca} sem FCA · ${semFre} sem posição acionária no FRE`);
}

principal();
