import { carregarEnv, cotacoesDaB3 } from './_core.js';

carregarEnv();

// Reserva da brapi para o preço do dia. Público como o /api/brapi: só devolve cotação de bolsa.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'public, max-age=30');
  res.status(200).json(await cotacoesDaB3(req.query?.tickers));
}
