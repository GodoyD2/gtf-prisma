import { carregarEnv, estadoDoAmbiente } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  res.status(200).json(estadoDoAmbiente());
}
