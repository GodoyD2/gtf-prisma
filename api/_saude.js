// Saúde dos dados e a tela Hoje (prévia da casca nova). SOMENTE LEITURA.
//
// Nada aqui grava, publica ou dispara tarefa: lê o cabeçalho dos arquivos de
// cache/ (todo coletor grava `geradoEm` no começo), a cauda dos logs das tarefas
// agendadas em ~/Library/Logs/prisma-*.log e o painel macro já montado. Em
// produção não há cache/ nem log: cada fonte sai como "sem leitura" em vez de
// "em dia", porque silêncio não é saúde.
//
//   /api/hoje    qualquer login: os seis números de mercado (dado público do
//                painel macro). Administrador recebe também o resumo da saúde,
//                as pendências e a contagem de logins.
//   /api/saude   só administrador: a lista completa de fontes e tarefas.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { acessoDe, lerPermissoes, listarUsuariosDoAuth } from './_permissoes.js';
import { lerPainel } from './_bw.js';
import { CARTOES } from './_bwp-cartoes.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const LOGS = process.env.PRISMA_LOGS || path.join(os.homedir(), 'Library', 'Logs');
const FUSO = 'America/Sao_Paulo';
/** Limiar de juro real que a casa acompanha (o mesmo `limiar.juroreal` do catálogo da carta). */
const LIMIAR_JURO_REAL = 8;
/** Depois do vencimento o cartão de universo ainda vale 45 dias como preliminar (api/_bw-regras.js). */
const CARENCIA_DO_CARTAO = 45;
const FERIADOS_FIXOS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);

// ------------------------------------------------------------------ datas

const fmtData = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hour12: false });

/** Instante (ISO ou Date) na data e hora de Brasília: { data: 'AAAA-MM-DD', hora: '07h03' }. */
function local(instante) {
  const d = instante instanceof Date ? instante : new Date(instante);
  if (Number.isNaN(d.getTime())) return null;
  return { data: fmtData.format(d), hora: fmtHora.format(d).replace(':', 'h') };
}
const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const dias = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
const ehUtil = (iso) => {
  const dia = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return dia !== 0 && dia !== 6 && !FERIADOS_FIXOS.has(iso.slice(5));
};
const somar = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Pregões inteiros entre a data do dado e hoje (o de hoje não conta: ainda não fechou). */
function pregoesDesde(iso, hoje) {
  let n = 0;
  for (let d = somar(iso, 1); d < hoje; d = somar(d, 1)) if (ehUtil(d)) n += 1;
  return n;
}
function primeiroUtilDoMes(ano, mes) {
  let d = `${ano}-${String(mes).padStart(2, '0')}-01`;
  while (!ehUtil(d)) d = somar(d, 1);
  return d;
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// ---------------------------------------------------------------- arquivos

/** `geradoEm` do começo do arquivo, sem ler os megabytes que vêm depois. */
function cabecalho(nome) {
  const arquivo = path.join(CACHE, nome);
  try {
    const st = fs.statSync(arquivo);
    const fd = fs.openSync(arquivo, 'r');
    const buf = Buffer.alloc(600);
    const lidos = fs.readSync(fd, buf, 0, 600, 0);
    fs.closeSync(fd);
    const inicio = buf.toString('utf8', 0, lidos);
    const gerado = inicio.match(/"geradoEm"\s*:\s*"([^"]+)"/)?.[1] || null;
    return { existe: true, quando: local(gerado || st.mtime), dataPreco: inicio.match(/"dataPreco"\s*:\s*"(\d{4}-\d{2}-\d{2})"/)?.[1] || null };
  } catch {
    return { existe: false, quando: null, dataPreco: null };
  }
}

function cauda(arquivo, bytes = 96 * 1024) {
  try {
    const st = fs.statSync(arquivo);
    const fd = fs.openSync(arquivo, 'r');
    const tamanho = Math.min(bytes, st.size);
    const buf = Buffer.alloc(tamanho);
    fs.readSync(fd, buf, 0, tamanho, st.size - tamanho);
    fs.closeSync(fd);
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

const memoria = new Map();
/** JSON inteiro, relido só quando o arquivo muda. */
function lerJson(nome) {
  const arquivo = path.join(CACHE, nome);
  try {
    const st = fs.statSync(arquivo);
    const guardado = memoria.get(nome);
    if (guardado && guardado.mtime === st.mtimeMs) return guardado.valor;
    const valor = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    memoria.set(nome, { mtime: st.mtimeMs, valor });
    return valor;
  } catch {
    return null;
  }
}

/** Última data com preço na base das carteiras: a maior entre as últimas de cada série. */
function ultimaDataDoCotahist() {
  const arquivo = path.join(CACHE, 'cotahist.json');
  try {
    const st = fs.statSync(arquivo);
    const guardado = memoria.get('cotahist:ate');
    if (guardado && guardado.mtime === st.mtimeMs) return guardado.valor;
    const series = JSON.parse(fs.readFileSync(arquivo, 'utf8')).series || {};
    let ate = null;
    for (const s of Object.values(series)) {
      const d = s?.d?.[s.d.length - 1];
      if (d && (!ate || d > ate)) ate = d;
    }
    memoria.set('cotahist:ate', { mtime: st.mtimeMs, valor: ate });
    return ate;
  } catch {
    return null;
  }
}

// -------------------------------------------------------------------- logs

const RE_LINHA = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):\d{2} (.*)$/;

/** Rodadas da tarefa noturna (cotacoes-diarias.sh): cada "início" abre uma. */
function rodadasDeCotacoes() {
  const texto = cauda(path.join(LOGS, 'prisma-cotacoes.log'));
  if (texto === null) return null;
  const rodadas = [];
  for (const linha of texto.split('\n')) {
    const m = linha.match(RE_LINHA);
    if (!m) continue;
    const item = { data: m[1], hora: `${m[2]}h${m[3]}`, texto: m[4] };
    if (/^início/.test(item.texto) || !rodadas.length) rodadas.push({ data: item.data, hora: item.hora, linhas: [] });
    rodadas[rodadas.length - 1].linhas.push(item);
  }
  return rodadas;
}

/** Rodadas da sincronização do acervo (sellside-agendado.sh): início, motivo da falha, fim com código. */
function rodadasDoAcervo() {
  const texto = cauda(path.join(LOGS, 'prisma-sellside.log'));
  if (texto === null) return null;
  const rodadas = [];
  let atual = null;
  for (const linha of texto.split('\n')) {
    const m = linha.match(RE_LINHA);
    if (m && /^início/.test(m[4])) { atual = { data: m[1], hora: `${m[2]}h${m[3]}`, codigo: null, motivo: null }; rodadas.push(atual); continue; }
    if (!atual) continue;
    const falha = linha.match(/^Sincronização não concluída: (.*)$/);
    if (falha) atual.motivo = falha[1].trim();
    const fim = m && m[4].match(/^fim \(código (\d+)\)/);
    if (fim) { atual.codigo = Number(fim[1]); atual.fim = `${m[2]}h${m[3]}`; atual.dataFim = m[1]; }
  }
  // Rodada sem "fim" ainda está em curso (ou morreu sem escrever): não conta como falha nem como sucesso.
  return rodadas.filter((r) => r.codigo !== null);
}

function motivoEmPalavras(motivo) {
  if (!motivo) return 'sem motivo no log';
  if (/timeout/i.test(motivo)) return 'tempo esgotado';
  if (/fetch failed/i.test(motivo)) return 'falha de rede';
  return motivo.length > 80 ? `${motivo.slice(0, 77)}...` : motivo;
}

// ------------------------------------------------------------------ fontes

function idade(quando, hoje, { aviso, erro }) {
  if (!quando) return 'semLeitura';
  const n = pregoesDesde(quando.data, hoje);
  return n > erro ? 'erro' : n > aviso ? 'aviso' : 'ok';
}
const refeito = (quando) => (quando ? `${diaMes(quando.data)} às ${quando.hora}` : '');

export function lerSaude({ agora = new Date() } = {}) {
  const hoje = local(agora).data;
  const fontes = [];
  const pendencias = [];
  const fonte = (f) => { fontes.push(f); return f; };
  const semLeitura = (id, nome, comando) => fonte({ id, nome, estado: 'semLeitura', texto: 'sem leitura nesta máquina', comando });

  const rodadas = rodadasDeCotacoes();
  const ultima = rodadas?.[rodadas.length - 1] || null;
  const naUltima = (padrao) => ultima?.linhas.find((l) => padrao.test(l.texto)) || null;

  // 1. Cotações da B3 (base das carteiras)
  {
    const cab = cabecalho('cotahist.json');
    const ate = cab.existe ? ultimaDataDoCotahist() : null;
    const falhou = naUltima(/^ERRO no npm run cotahist$/);
    if (!ate) semLeitura('cotacoes', 'Cotações da B3', 'npm run cotahist');
    else {
      const atraso = pregoesDesde(ate, hoje);
      const estado = falhou || atraso > 3 ? 'erro' : atraso > 1 ? 'aviso' : 'ok';
      fonte({
        id: 'cotacoes', nome: 'Cotações da B3', estado, ate,
        texto: falhou ? `até ${diaMes(ate)}, a rodada de ${diaMes(falhou.data)} às ${falhou.hora} falhou`
          : atraso > 1 ? `até ${diaMes(ate)}, ${atraso} pregões de atraso` : `até ${diaMes(ate)}, em dia`,
        detalhe: `COTAHIST, base das carteiras. Arquivo refeito em ${refeito(cab.quando)}.`, comando: 'npm run cotahist',
      });
    }
  }

  // 2. Base de ações do estudo (simulador e tela de ações)
  {
    const cab = cabecalho('simulador-precos.json');
    const ate = cabecalho('universo.json').dataPreco;
    const falhou = naUltima(/^ERRO no npm run cotahist:simulador/);
    if (!cab.existe) semLeitura('estudo', 'Base de ações do estudo', 'npm run cotahist:simulador');
    else {
      const atraso = ate ? pregoesDesde(ate, hoje) : pregoesDesde(cab.quando.data, hoje);
      const estado = atraso > 3 ? 'erro' : falhou || atraso > 1 ? 'aviso' : 'ok';
      const base = ate ? `preços até ${diaMes(ate)}` : `refeita em ${refeito(cab.quando)}`;
      fonte({
        id: 'estudo', nome: 'Base de ações do estudo', estado, ate,
        texto: falhou ? `${base}, a rodada de ${diaMes(falhou.data)} às ${falhou.hora} falhou` : atraso > 1 ? `${base}, ${atraso} pregões de atraso` : `${base}, em dia`,
        detalhe: 'Simulador, tela de ações, universo e fichas.', comando: 'npm run cotahist:simulador',
      });
      if (falhou) {
        pendencias.push({
          cor: 'aviso', titulo: `Base de ações do estudo falhou na rodada de ${diaMes(falhou.data)}`,
          detalhe: `O coletor cotahist:simulador terminou com erro às ${falhou.hora}.${ate ? ` A base segue com preços até ${diaMes(ate)}.` : ''}`,
          acao: 'Ver saúde dos dados', href: '#/saude',
        });
      }
    }
  }

  // 3. Fundamentos da CVM
  {
    const cab = cabecalho('fundamentos.json');
    if (!cab.existe) semLeitura('fundamentos', 'Fundamentos da CVM', 'npm run fundamentos');
    else fonte({ id: 'fundamentos', nome: 'Fundamentos da CVM', estado: idade(cab.quando, hoje, { aviso: 3, erro: 10 }), texto: `refeitos em ${refeito(cab.quando)}`, detalhe: 'DFP e ITR das companhias abertas.', comando: 'npm run fundamentos' });
  }

  // 4. Acervo de research (tarefa das 7h)
  {
    const cab = cabecalho('sellside.json');
    const execs = rodadasDoAcervo();
    if (!execs?.length) {
      if (!cab.existe) semLeitura('research', 'Acervo de research', 'npm run sellside');
      else fonte({ id: 'research', nome: 'Acervo de research', estado: idade(cab.quando, hoje, { aviso: 2, erro: 5 }), texto: `índice refeito em ${refeito(cab.quando)}`, comando: 'npm run sellside' });
    } else {
      const fim = execs[execs.length - 1];
      let iSucesso = -1;
      for (let i = execs.length - 1; i >= 0; i--) if (execs[i].codigo === 0) { iSucesso = i; break; }
      const sucesso = iSucesso >= 0 ? execs[iSucesso] : null;
      const falhas = execs.slice(iSucesso + 1);
      if (!falhas.length) {
        fonte({ id: 'research', nome: 'Acervo de research', estado: 'ok', texto: `sincronizado em ${diaMes(fim.data)} às ${fim.fim || fim.hora}`, detalhe: 'Tarefa diária das 7h, lê o Drive e publica o índice.', comando: 'npm run sellside' });
      } else {
        const quando = fim.data === hoje ? `hoje às ${fim.fim || fim.hora}` : `em ${diaMes(fim.data)} às ${fim.fim || fim.hora}`;
        fonte({
          id: 'research', nome: 'Acervo de research', estado: 'erro', texto: `falhou ${quando}`,
          detalhe: `${falhas.length} ${falhas.length === 1 ? 'rodada seguida com erro' : 'rodadas seguidas com erro'} (${motivoEmPalavras(fim.motivo)}).${sucesso ? ` Último sucesso em ${diaMes(sucesso.data)}.` : ''}`,
          comando: 'npm run sellside',
        });
        const parado = sucesso ? dias(sucesso.data, hoje) : null;
        const intervalo = falhas.length === 1 ? `em ${diaMes(falhas[0].data)}` : `de ${diaMes(falhas[0].data)} a ${diaMes(fim.data)}`;
        pendencias.push({
          cor: 'erro',
          titulo: parado ? `Acervo de research não sincroniza há ${parado} ${parado === 1 ? 'dia' : 'dias'}` : 'Acervo de research não sincroniza',
          detalhe: `A tarefa das 7h terminou com erro ${intervalo} (${motivoEmPalavras(fim.motivo)}).${sucesso ? ` Último sucesso em ${diaMes(sucesso.data)}.` : ''}`,
          acao: 'Ver saúde dos dados', href: '#/saude',
        });
      }
    }
  }

  // 5. Cotas de fundos (coleta manual)
  {
    const cab = cabecalho('simulador-fundos.json');
    if (!cab.existe) semLeitura('fundos', 'Cotas de fundos', 'npm run fundos:simulador');
    else {
      const parada = dias(cab.quando.data, hoje);
      const estado = parada > 30 ? 'erro' : parada > 10 ? 'aviso' : 'ok';
      fonte({ id: 'fundos', nome: 'Cotas de fundos', estado, texto: estado === 'ok' ? `refeitas em ${refeito(cab.quando)}` : `parada desde ${diaMes(cab.quando.data)}`, detalhe: 'Informe diário da CVM, usado na comparação do simulador.', comando: 'npm run fundos:simulador' });
      if (estado !== 'ok') {
        pendencias.push({
          cor: estado, titulo: `Cotas de fundos paradas desde ${diaMes(cab.quando.data)}`,
          detalhe: `O simulador compara com cotas de ${parada} dias atrás. A coleta é manual: npm run fundos:simulador.`,
          acao: 'Ver saúde dos dados', href: '#/saude',
        });
      }
    }
  }

  // 6. Bitcoin
  {
    const serie = lerJson('cripto.json')?.series?.BTC?.d;
    const ate = serie?.[serie.length - 1] || null;
    if (!ate) semLeitura('bitcoin', 'Bitcoin', 'npm run cripto');
    else {
      const atraso = pregoesDesde(ate, hoje);
      const estado = atraso > 10 ? 'erro' : atraso > 2 ? 'aviso' : 'ok';
      fonte({ id: 'bitcoin', nome: 'Bitcoin', estado, ate, texto: estado === 'ok' ? `até ${diaMes(ate)}, em dia` : `sem atualização desde ${diaMes(ate)}`, detalhe: 'Fechamento diário em reais do Mercado Bitcoin.', comando: 'npm run cripto' });
      if (estado !== 'ok') {
        pendencias.push({
          cor: 'aviso', titulo: `Bitcoin sem atualização desde ${diaMes(ate)}`,
          detalhe: 'Posição em BTC segue marcada pela série anterior.', acao: 'Ver saúde dos dados', href: '#/saude',
        });
      }
    }
  }

  // 7. CDI
  {
    const d = lerJson('simulador-cdi.json')?.d;
    const ate = d?.[d.length - 1] || null;
    const aviso = naUltima(/^aviso: CDI não atualizou/);
    if (!ate) semLeitura('cdi', 'CDI', 'npm run cdi');
    else {
      const atraso = pregoesDesde(ate, hoje);
      fonte({ id: 'cdi', nome: 'CDI', estado: atraso > 5 ? 'erro' : aviso || atraso > 2 ? 'aviso' : 'ok', ate, texto: aviso ? `até ${diaMes(ate)}, não atualizou em ${diaMes(aviso.data)}` : `até ${diaMes(ate)}${atraso > 2 ? `, ${atraso} pregões de atraso` : ', em dia'}`, detalhe: 'Banco Central, SGS 12.', comando: 'npm run cdi' });
    }
  }

  // 8. Proventos
  {
    const cab = cabecalho('simulador-proventos.json');
    const aviso = naUltima(/^aviso: proventos não atualizaram/);
    if (!cab.existe) semLeitura('proventos', 'Proventos', 'npm run proventos');
    else fonte({ id: 'proventos', nome: 'Proventos', estado: aviso ? 'aviso' : idade(cab.quando, hoje, { aviso: 3, erro: 10 }), texto: aviso ? `não atualizaram em ${diaMes(aviso.data)}` : `refeitos em ${refeito(cab.quando)}`, detalhe: 'Fundamentus: valor, tipo e data de pagamento.', comando: 'npm run proventos' });
  }

  // 9. Cadastros da B3: eventos societários, quantidade de ações e setores (um por noite, o mais velho)
  {
    const partes = [['eventos', 'simulador-eventos.json'], ['ações', 'acoes.json'], ['setores', 'simulador-setores.json']]
      .map(([rotulo, arquivo]) => ({ rotulo, ...cabecalho(arquivo) })).filter((p) => p.existe);
    if (!partes.length) semLeitura('cadastros', 'Cadastros da B3', 'npm run eventos:simulador');
    else {
      const velho = partes.reduce((a, b) => (a.quando.data <= b.quando.data ? a : b));
      const parado = dias(velho.quando.data, hoje);
      fonte({
        id: 'cadastros', nome: 'Cadastros da B3', estado: parado > 35 ? 'erro' : parado > 21 ? 'aviso' : 'ok',
        texto: partes.map((p) => `${p.rotulo} de ${diaMes(p.quando.data)}`).join(', '),
        detalhe: 'Eventos societários, quantidade de ações e setores. A tarefa noturna refaz um por noite, o mais velho.', comando: 'npm run eventos:simulador',
      });
    }
  }

  // 10. Série externa (LFTS11)
  {
    const d = lerJson('series-externas.json')?.series?.LFTS11?.d;
    const ate = d?.[d.length - 1] || null;
    const aviso = naUltima(/^aviso: LFTS11 não atualizou/);
    if (!ate) semLeitura('externas', 'LFTS11 (Yahoo)', 'npm run externas');
    else {
      const atraso = pregoesDesde(ate, hoje);
      fonte({ id: 'externas', nome: 'LFTS11 (Yahoo)', estado: atraso > 5 ? 'erro' : aviso || atraso > 2 ? 'aviso' : 'ok', ate, texto: aviso ? `até ${diaMes(ate)}, o Yahoo recusou em ${diaMes(aviso.data)}` : `até ${diaMes(ate)}${atraso > 2 ? `, ${atraso} pregões de atraso` : ', em dia'}`, detalhe: 'Papel da B3 fora do COTAHIST.', comando: 'npm run externas' });
    }
  }

  // 11. Painel macro BW
  {
    const cab = cabecalho('bw-macro.json');
    const painel = cab.existe ? lerJson('bw-macro.json') : null;
    const naoPublicou = naUltima(/^aviso: painel macro BW não publicou/);
    if (!painel) semLeitura('macro', 'Painel macro BW', 'node scripts/bw-macro.mjs --publicar');
    else {
      const falhas = Array.isArray(painel.falhas) ? painel.falhas.length : 0;
      const velho = idade(cab.quando, hoje, { aviso: 2, erro: 5 });
      const estado = velho === 'erro' ? 'erro' : naoPublicou || falhas || velho === 'aviso' ? 'aviso' : 'ok';
      fonte({
        id: 'macro', nome: 'Painel macro BW', estado,
        texto: naoPublicou ? `gravado em ${refeito(cab.quando)}, não publicou` : falhas ? `refeito em ${refeito(cab.quando)}, ${falhas} ${falhas === 1 ? 'fonte falhou' : 'fontes falharam'}` : `refeito em ${refeito(cab.quando)}`,
        detalhe: 'BCB, IBGE, ANBIMA, Tesouro, B3, FRED e Yahoo.', comando: 'node scripts/bw-macro.mjs --publicar',
      });
      if (naoPublicou) {
        pendencias.push({
          cor: 'aviso', titulo: `Painel macro BW não publicou em ${diaMes(naoPublicou.data)}`,
          detalhe: `O arquivo local foi gravado em ${refeito(cab.quando)}, mas a publicação das ${naoPublicou.hora} falhou. Produção segue com o painel anterior.`,
          acao: 'Abrir o painel macro', href: '#/bw',
        });
      }
    }
  }

  // Cartões de universo da BW: vencidos valem como preliminar até o fim da carência.
  {
    const vencimentos = Object.entries(CARTOES).filter(([id, c]) => id !== 'macro-vigente' && c.vigenciaAte).map(([, c]) => c.vigenciaAte).sort();
    const primeiro = vencimentos[0];
    if (primeiro) {
      const limite = somar(primeiro, CARENCIA_DO_CARTAO);
      const falta = dias(hoje, limite);
      if (falta >= 0 && falta <= 30) {
        pendencias.push({ cor: 'aviso', titulo: `Cartões de universo da BW valem até ${diaMes(limite)}`, detalhe: 'Depois disso o motor suspende compra nas classes deles.', acao: 'Renovar em Regras', href: '#/bw-regras', area: 'bw' });
      } else if (falta < 0) {
        pendencias.push({ cor: 'erro', titulo: `Cartões de universo da BW venceram em ${diaMes(limite)}`, detalhe: 'O motor suspende compra nas classes deles até a renovação.', acao: 'Renovar em Regras', href: '#/bw-regras', area: 'bw' });
      }
    }
  }

  // Próximo giro das carteiras da casa: primeiro dia útil do mês seguinte.
  {
    const [ano, mes] = hoje.split('-').map(Number);
    let giro = primeiroUtilDoMes(ano, mes);
    if (giro <= hoje) giro = mes === 12 ? primeiroUtilDoMes(ano + 1, 1) : primeiroUtilDoMes(ano, mes + 1);
    pendencias.push({
      cor: 'neutro', titulo: `Rebalanceamento de ${MESES[Number(giro.slice(5, 7)) - 1]} em ${diaMes(giro)}`,
      detalhe: 'Registrar a composição nova na véspera, para a coleta da noite trazer os papéis que entram.',
      acao: 'Abrir as carteiras', href: '#/carteiras',
    });
  }

  // Tarefas agendadas: última rodada e última publicação em produção.
  const tarefas = [];
  if (rodadas?.length) {
    let publicado = null;
    for (let i = rodadas.length - 1; i >= 0 && !publicado; i--) {
      const l = [...rodadas[i].linhas].reverse().find((x) => /^publicado em produção com cotações até (\d{4}-\d{2}-\d{2})/.test(x.texto));
      if (l) publicado = { data: l.data, hora: l.hora, ate: l.texto.match(/até (\d{4}-\d{2}-\d{2})/)[1] };
    }
    const erroDeDeploy = naUltima(/^ERRO no deploy/);
    tarefas.push({
      id: 'noturna', nome: 'Tarefa noturna (21h30 e 23h30)', estado: ultima.linhas.some((l) => /^ERRO/.test(l.texto)) ? 'aviso' : 'ok',
      texto: `última rodada em ${diaMes(ultima.data)} às ${ultima.hora}`,
      linhas: ultima.linhas.filter((l) => /^(ERRO|aviso|BLOQUEADO)/.test(l.texto)).map((l) => `${l.hora} ${l.texto}`),
    });
    if (publicado) {
      tarefas.push({
        id: 'producao', nome: 'Publicação em produção', estado: erroDeDeploy ? 'erro' : 'ok',
        texto: erroDeDeploy ? `deploy falhou em ${diaMes(erroDeDeploy.data)} às ${erroDeDeploy.hora}` : `em ${diaMes(publicado.data)} às ${publicado.hora}, com cotações até ${diaMes(publicado.ate)}`,
      });
    }
  }

  const ordem = { erro: 0, aviso: 1, neutro: 2 };
  pendencias.sort((a, b) => ordem[a.cor] - ordem[b.cor]);
  return {
    lidoEm: agora.toISOString(),
    hoje,
    dadosAte: fontes.find((f) => f.id === 'cotacoes')?.ate || null,
    problemas: fontes.filter((f) => f.estado === 'erro' || f.estado === 'aviso').length,
    fontes,
    tarefas,
    pendencias,
  };
}

// ----------------------------------------------------------------- mercado

/** Os seis números do bloco Mercado. Dado público, tirado do painel macro já montado. */
export function mercadoDoPainel(m) {
  if (!m) return null;
  const fin = Number.isFinite;
  const ibov = m.bolsa?.ibovespa;
  // "Na semana" é o número que o painel macro já mostra (sete dias corridos antes da referência):
  // a tela Hoje e o painel não podem dar duas variações com o mesmo nome.
  const s = m.bolsa?.semana;
  const semana = s && fin(s.variacao) && s.ate?.data === ibov?.data ? { variacao: s.variacao, desde: s.de?.data || null } : null;
  const ptax = m.cambio?.ptax;
  const fimMes = m.cambio?.mes?.fimMesAnterior;
  const vertice = (anos) => m.juros?.curvaAtual?.vertices?.find((v) => Math.abs(v.anos - anos) < 1e-9);
  return {
    referencia: m.referencia || null,
    ibovespa: fin(ibov?.valor) ? { valor: ibov.valor, data: ibov.data, semana } : null,
    ptax: fin(ptax?.valor) ? { valor: ptax.valor, data: ptax.data, mes: fin(fimMes?.valor) && fimMes.valor > 0 ? { variacao: ptax.valor / fimMes.valor - 1, desde: fimMes.data } : null } : null,
    selic: fin(m.juros?.selic?.valor) ? { valor: m.juros.selic.valor, desde: m.juros.selic.desde || null } : null,
    pre1: fin(vertice(1)?.pre) ? { valor: vertice(1).pre, data: m.juros.curvaAtual.data } : null,
    real5: fin(vertice(5)?.ipca) ? { valor: vertice(5).ipca, data: m.juros.curvaAtual.data, limiar: LIMIAR_JURO_REAL } : null,
    ipca12: fin(m.inflacao?.ipca12?.valor) ? { valor: m.inflacao.ipca12.valor, data: m.inflacao.ipca12.data } : null,
  };
}

// ------------------------------------------------------------------- rotas

async function quemPede(token) {
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  if (autenticacaoConfigurada() && !usuario) return { erro: { status: 401, body: { erro: 'Faça login.', precisaLogin: true } } };
  return { acesso: await acessoDe(usuario) };
}

/** Contagem de logins para o bloco "Acessos e custos". Sem lista de logins, devolve null (nada de zero inventado). */
async function contarAcessos() {
  try {
    const [perm, usuarios] = await Promise.all([lerPermissoes(), listarUsuariosDoAuth()]);
    if (!Array.isArray(usuarios) || !usuarios.length) return null;
    const regras = Object.values(perm?.usuarios || {});
    return { logins: usuarios.length, comRegra: regras.length, clientes: regras.filter((r) => r && r.inicial).length };
  } catch {
    return null;
  }
}

// ------------------------------------------------------- saúde na nuvem

/** As tarefas que gravam batimento (scripts/saude.mjs) e quantos pregões cada uma tolera sem rodar. */
const BATIMENTOS = {
  cotacoes: { nome: 'Tarefa noturna (cotações e deploy)', aviso: 1, erro: 2 },
  sellside: { nome: 'Sincronização do research (7h)', aviso: 1, erro: 2 },
  // Roda dentro da tarefa noturna, só em noite com pregão novo; a busca nas fontes é semanal.
  agenda: { nome: 'Agenda (calendários oficiais, semanal)', aviso: 2, erro: 4 },
  // Todo dia à 0h40 (scripts/backup-noturno.sh): parado, o kit de recuperação envelhece sem ninguém ver.
  backup: { nome: 'Cópia de segurança (GitHub e Drive)', aviso: 1, erro: 2 },
};

/**
 * Sem cache/ e sem logs (Vercel), a saúde sai das linhas `saude:<job>` do sx_base, que as
 * tarefas agendadas gravam no fim de cada rodada ({ job, ok, inicio, fim, msg }). Só diz
 * quando cada tarefa rodou e se terminou bem; o detalhe por fonte continua só no Mac.
 * Sem Supabase ou com erro de leitura, devolve null e a tela não mostra o bloco.
 */
export async function saudeDaNuvem({ agora = new Date() } = {}) {
  const u = process.env.SUPABASE_URL;
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!u || !k) return null;
  let linhas;
  try {
    const r = await fetch(`${u}/rest/v1/sx_base?id=like.saude:*&select=id,payload,atualizado_em`, {
      headers: { apikey: k, Authorization: `Bearer ${k}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    linhas = await r.json();
  } catch {
    return null;
  }
  if (!Array.isArray(linhas) || !linhas.length) return null;
  const hoje = local(agora).data;
  const fontes = [];
  const pendencias = [];
  for (const l of linhas) {
    const p = l?.payload || {};
    const job = String(p.job || String(l.id || '').slice('saude:'.length));
    const regra = BATIMENTOS[job] || { nome: `Tarefa ${job}`, aviso: 1, erro: 2 };
    const quando = local(p.fim || l.atualizado_em);
    const atraso = quando ? pregoesDesde(quando.data, hoje) : Infinity;
    const estado = p.ok === false || atraso > regra.erro ? 'erro' : atraso > regra.aviso ? 'aviso' : 'ok';
    const texto = !quando ? 'sem batimento'
      : `${p.ok === false ? 'falhou' : 'rodou'} em ${diaMes(quando.data)} às ${quando.hora}${atraso > regra.aviso ? `, ${atraso} pregões sem rodar` : ''}`;
    fontes.push({ id: job, nome: regra.nome, estado, texto });
    if (estado !== 'ok') {
      const resumo = String(p.msg || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || '';
      pendencias.push({
        cor: estado, titulo: `${regra.nome}: ${texto}`,
        detalhe: resumo ? (resumo.length > 160 ? `${resumo.slice(0, 157)}...` : resumo) : 'O detalhe fica no log do Mac.',
        acao: 'Abrir as carteiras', href: '#/carteiras',
      });
    }
  }
  fontes.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return {
    saude: { hoje, dadosAte: null, problemas: fontes.filter((f) => f.estado !== 'ok').length, total: fontes.length, fontes, nuvem: true },
    pendencias,
  };
}

/**
 * `local` (PRISMA_RECURSOS_LOCAIS): lê cache/ e os logs desta máquina. Fora dela (Vercel),
 * a saúde vem dos batimentos no sx_base e o resto do corpo é o mesmo.
 */
export async function executarHoje({ token = null, local: lerDoDisco = true } = {}) {
  let quem;
  try { quem = await quemPede(token); } catch (e) { return { status: 502, body: { erro: e.message } }; }
  if (quem.erro) return quem.erro;
  let mercado = null;
  try { mercado = mercadoDoPainel(await lerPainel()); } catch { mercado = null; }
  // Pendências e saúde dos dados: só o dono (administrador fixo; local sem login conta como ele).
  const dono = !!(quem.acesso.fixo || quem.acesso.local);
  const corpo = { admin: !!quem.acesso.admin, dono, mercado };
  if (dono && !lerDoDisco) {
    const nuvem = await saudeDaNuvem();
    if (nuvem) { corpo.saude = nuvem.saude; corpo.pendencias = nuvem.pendencias; }
    corpo.acessos = await contarAcessos();
  } else if (dono) {
    const s = lerSaude();
    corpo.saude = { hoje: s.hoje, dadosAte: s.dadosAte, problemas: s.problemas, total: s.fontes.length, fontes: s.fontes.map(({ id, nome, estado, texto }) => ({ id, nome, estado, texto })) };
    corpo.pendencias = s.pendencias;
    corpo.acessos = await contarAcessos();
  }
  return { status: 200, body: corpo };
}

export async function executarSaude({ token = null } = {}) {
  let quem;
  try { quem = await quemPede(token); } catch (e) { return { status: 502, body: { erro: e.message } }; }
  if (quem.erro) return quem.erro;
  if (!(quem.acesso.fixo || quem.acesso.local)) return { status: 403, body: { erro: 'Só o dono do Prisma vê a saúde dos dados.' } };
  return { status: 200, body: lerSaude() };
}
