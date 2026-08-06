import { carregarEnv, lerHistoricoLocal } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  res.status(200).json(lerHistoricoLocal(req.query?.tickers || ''));
}
