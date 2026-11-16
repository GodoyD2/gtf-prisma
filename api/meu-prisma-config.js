// Meu Prisma (research/meu-prisma.js): o endereço e a chave pública ("anon") do projeto Supabase SEPARADO do
// da casa, onde fica a carteira de quem visita o site, cada uma na linha da própria pessoa (RLS por
// auth.uid() na tabela meu_prisma_carteiras). A chave anon é pública por desenho, quem protege os dados é o
// RLS; mesmo assim mora na Vercel (vercel env add MEUPRISMA_SUPABASE_URL / MEUPRISMA_SUPABASE_ANON), não no
// código. Sem as duas, devolve {} e a página segue sem login, guardando no navegador.
export default function handler(req, res) {
  const url = process.env.MEUPRISMA_SUPABASE_URL || '';
  const anon = process.env.MEUPRISMA_SUPABASE_ANON || '';
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
  res.status(200).json(url && anon ? { url: url.replace(/\/+$/, ''), anon } : {});
}
