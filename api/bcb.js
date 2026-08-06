import { carregarEnv, chamarBcb } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  const { serie, inicio, fim } = req.query || {};
  const r = await chamarBcb(serie, inicio, fim);
  res.status(r.status).json(r.body);
}
