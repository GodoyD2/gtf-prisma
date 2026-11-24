import { carregarEnv, cotacoesDaB3, cotacoesLaFora, cotacoesIntradiarias } from './_core.js';

carregarEnv();

// Reserva da brapi para o preço do dia. Público como o /api/brapi: só devolve cotação de bolsa.
export default async function handler(req, res) {
  // `site=1`: o site público consulta de 5 em 5 minutos. O cache da Vercel (s-maxage) faz a mesma lista
  // ir à B3 no máximo uma vez a cada 4 minutos, não importa quantos visitantes estejam na página.
  res.setHeader('Cache-Control', req.query?.site ? 'public, max-age=60, s-maxage=240, stale-while-revalidate=60' : 'public, max-age=30');
  // `intradiario=PETR4&intervalo=5m` (ou 60m; `lafora=1` para a ação lá fora): as velas de 5 min e de 1 h do gráfico
  // do modo Pro (cotacoesIntradiarias, no _core.js). Erro não fica no cache da Vercel.
  if (req.query?.intradiario) {
    const r = await cotacoesIntradiarias(req.query.intradiario, req.query.intervalo, { laFora: req.query.lafora === '1' });
    res.setHeader('Cache-Control', r.erro ? 'no-store' : 'public, max-age=60, s-maxage=120, stale-while-revalidate=120');
    res.status(r.erro ? r.status || 502 : 200).json(r.erro ? { erro: r.erro } : r);
    return;
  }
  // `fora=MU`: a ação lá fora de um BDR, para a vela de hoje no gráfico avançado (cotacoesLaFora, no _core.js).
  if (req.query?.fora) { res.status(200).json(await cotacoesLaFora(req.query.fora)); return; }
  res.status(200).json(await cotacoesDaB3(req.query?.tickers));
}
