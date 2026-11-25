// Simulação de carteira por peso.
//
// GET  -> catálogo de papéis e limites da base, para a tela montar os campos.
// POST -> roda o backtest e devolve as curvas já em base 100.
//
// Exige login pelo mesmo caminho de /api/data: o domínio de produção da Vercel
// é público, e a simulação revela quais papéis a casa está estudando.

import { carregarEnv, tokenDoCabecalho, usuarioDoToken, autenticacaoConfigurada, barrarArea } from './_core.js';
import { usuarioDoSite } from './_conta-site.js';
import {
  baseDisponivel, calendario, catalogo, catalogoDeFundos, curvaCdi, curvaDeFundo, indicesDeReferencia, simular,
} from './_simulador.js';

carregarEnv();

const BENCHMARKS = new Set(['BOVA11', 'DIVO11', 'SMAL11', 'IVVB11', 'PIBB11', 'XFIX11']);

/** Recorta a curva no eixo comum e devolve base 100 para tudo partir junto. */
function reindexar(curva, datas) {
  const porData = new Map(curva.map((p) => [p.dt, p.valor]));
  const base = porData.get(datas[0]) ?? curva[0]?.valor ?? 1;

  let ultimo = 100;
  return datas.map((dt) => {
    const valor = porData.get(dt);
    if (valor != null && base > 0) ultimo = (valor / base) * 100;
    return Number(ultimo.toFixed(3));
  });
}

/*
 * Login do Prisma interno (área simulador) ou, desde 24/11/2026, a conta do site público (decisão do dono: o Simulador
 * entra no site atrás da conta grátis). Só esta rota aceita o token do site; as demais seguem só com o login interno.
 */
export async function autorizado(req, deps = {}) {
  const configurada = deps.autenticacaoConfigurada || autenticacaoConfigurada;
  const barrar = deps.barrarArea || barrarArea;
  const doSite = deps.usuarioDoSite || usuarioDoSite;
  if (!configurada()) return true;
  const token = tokenDoCabecalho(req.headers);
  if (!token) return false;
  if (!(await barrar({ token, area: 'simulador', usuarioDoToken, autenticacaoConfigurada: configurada }))) return true;
  return Boolean(await doSite(token, deps));
}

export default async function handler(req, res) {
  if (!(await autorizado(req))) {
    return res.status(401).json({ erro: 'Faça login para usar o simulador.', precisaLogin: true });
  }

  if (!baseDisponivel()) {
    return res.status(503).json({
      erro: 'Base histórica do simulador não encontrada. Rode npm run cotahist:simulador.',
    });
  }

  const datasDaBase = calendario();

  if (req.method === 'GET') {
    return res.status(200).json({
      ativos: catalogo(),
      fundos: catalogoDeFundos(),
      indices: indicesDeReferencia(),
      primeiro: datasDaBase[0],
      ultimo: datasDaBase[datasDaBase.length - 1],
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });

  const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

  try {
    const principal = simular({
      pesos: corpo.pesos,
      de: corpo.de,
      ate: corpo.ate,
      rebalanceamento: corpo.rebalanceamento || 'mensal',
      comProventos: corpo.comProventos !== false,
    });

    // Tudo é recortado no eixo da carteira principal: série que começasse em
    // outra data faria a comparação visual mentir.
    const datas = principal.curva.map((p) => p.dt);
    const series = [
      {
        chave: 'principal',
        nome: corpo.nome || 'Carteira',
        tipo: 'carteira',
        indice: reindexar(principal.curva, datas),
      },
    ];

    for (const outra of corpo.outrasCarteiras || []) {
      try {
        const r = simular({
          pesos: outra.pesos,
          de: principal.de,
          ate: principal.ate,
          rebalanceamento: corpo.rebalanceamento || 'mensal',
          comProventos: corpo.comProventos !== false,
        });
        series.push({
          chave: `carteira:${outra.nome}`,
          nome: outra.nome,
          tipo: 'carteira',
          indice: reindexar(r.curva, datas),
        });
      } catch {
        // Carteira com papel fora do período não derruba a simulação inteira.
      }
    }

    for (const alvo of corpo.comparar || []) {
      if (typeof alvo === 'string' && alvo.startsWith('fundo:')) {
        const cnpj = alvo.slice(6);
        const curva = curvaDeFundo(cnpj);

        // A cota já é retorno total, líquida de taxa: entra na comparação como
        // está, sem somar provento nem descontar nada.
        if (curva) {
          series.push({
            chave: alvo,
            nome: corpo.nomesDeFundos?.[cnpj] || cnpj,
            tipo: 'fundo',
            indice: reindexar(curva, datas),
          });
        }
        continue;
      }

      if (alvo === 'CDI') {
        series.push({
          chave: 'CDI',
          nome: 'CDI',
          tipo: 'cdi',
          indice: reindexar(curvaCdi(principal.de, principal.ate), datas),
        });
        continue;
      }
      try {
        const r = simular({
          pesos: [{ ticker: alvo, peso: 100 }],
          de: principal.de,
          ate: principal.ate,
          rebalanceamento: 'nunca',
          comProventos: corpo.comProventos !== false,
        });
        series.push({
          chave: alvo,
          nome: alvo,
          tipo: BENCHMARKS.has(alvo) ? 'benchmark' : 'ativo',
          indice: reindexar(r.curva, datas),
        });
      } catch {
        // Papel sem histórico no período sai da comparação em silêncio.
      }
    }

    return res.status(200).json({
      datas,
      series,
      // Sempre presente: é a taxa livre de risco do Sharpe, mesmo quando o CDI
      // não foi escolhido para aparecer no gráfico.
      cdi: reindexar(curvaCdi(principal.de, principal.ate), datas),
      contribuicoes: principal.contribuicoes,
      proventos: principal.proventos,
      avisos: principal.avisos,
      periodo: { de: principal.de, ate: principal.ate },
    });
  } catch (erro) {
    return res.status(400).json({ erro: erro.message });
  }
}
