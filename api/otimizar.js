// Otimização de peso da carteira simulada.
//
// Exige login pelo mesmo caminho de /api/simular: o domínio de produção da
// Vercel é público, e a otimização revela o que a casa está estudando.

import { carregarEnv, tokenDoCabecalho, usuarioDoToken, autenticacaoConfigurada, barrarArea } from './_core.js';
import { baseDisponivel } from './_simulador.js';
import { otimizar } from './_otimizador.js';

carregarEnv();

const OBJETIVOS = new Set(['sharpe', 'variancia', 'retorno']);

export default async function handler(req, res) {
  const barrado = await barrarArea({ token: tokenDoCabecalho(req.headers), area: 'simulador', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return res.status(barrado.status).json(barrado.body);

  if (!baseDisponivel()) {
    return res.status(503).json({ erro: 'Base histórica do simulador não encontrada.' });
  }

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });

  const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const pesos = (corpo.pesos || []).filter((p) => p?.ticker);

  if (pesos.length < 2) {
    return res.status(400).json({ erro: 'Otimizar peso precisa de pelo menos dois ativos.' });
  }
  if (corpo.objetivo && !OBJETIVOS.has(corpo.objetivo)) {
    return res.status(400).json({ erro: 'Objetivo desconhecido.' });
  }

  try {
    return res.status(200).json(
      otimizar({
        tickers: pesos.map((p) => String(p.ticker).toUpperCase()),
        pesosAtuais: pesos.map((p) => Number(p.peso) || 0),
        // Peso travado: a otimização não mexe nele, só no que sobra.
        fixos: Array.isArray(corpo.fixos) && corpo.fixos.length === pesos.length
          ? corpo.fixos.map((x) => (x == null || x === '' ? null : Number(x)))
          : null,
        de: corpo.de,
        ate: corpo.ate,
        objetivo: corpo.objetivo || 'sharpe',
        piso: Number(corpo.piso) || 0,
        teto: corpo.teto == null ? 100 : Number(corpo.teto),
        rebalanceamento: corpo.rebalanceamento || 'mensal',
      }),
    );
  } catch (erro) {
    return res.status(400).json({ erro: erro.message });
  }
}
