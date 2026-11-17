// Meu Prisma (research/meu-prisma.js): o endereço e a chave pública ("anon") do projeto Supabase SEPARADO do
// da casa, onde fica a carteira de quem visita o site, cada uma na linha da própria pessoa (RLS por
// auth.uid() na tabela meu_prisma_carteiras). A chave anon é pública por desenho, quem protege os dados é o
// RLS; mesmo assim mora na Vercel (vercel env add MEUPRISMA_SUPABASE_URL / MEUPRISMA_SUPABASE_ANON), não no
// código. Sem as duas, devolve {} e a página segue sem login, guardando no navegador.
//
// Esta rota entrega a chave a qualquer visitante, então só sai a que é pública de fato: a `sb_publishable_`
// ou um JWT com papel `anon`. A secreta (`sb_secret_`) ou a `service_role` passam por cima do RLS e dariam a
// qualquer um a carteira de todo mundo; coladas por engano na variável, a página fica sem login e a rota diz
// só que a chave não é a pública, sem mostrar nada dela.
function chavePublica(k) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(k)) return true;
  const partes = k.split('.');
  if (partes.length !== 3) return false;
  try { return JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'))?.role === 'anon'; } catch { return false; }
}

export default function handler(req, res) {
  const url = (process.env.MEUPRISMA_SUPABASE_URL || '').trim();
  const anon = (process.env.MEUPRISMA_SUPABASE_ANON || '').trim();
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
  if (!url || !anon) return res.status(200).json({});
  if (!chavePublica(anon)) return res.status(200).json({ semLogin: 'a chave cadastrada não é a pública' });
  res.status(200).json({ url: url.replace(/\/+$/, ''), anon });
}
