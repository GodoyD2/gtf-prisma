import { carregarEnv, chamarBrapi } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  const params = { ...req.query };
  const caminho = params.path;
  delete params.path;
  const r = await chamarBrapi(caminho, params);
  res.status(r.status).json(r.body);
}
