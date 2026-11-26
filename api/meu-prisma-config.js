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

// Login aberto a todos desde 26/11/2026 (o app do Google foi publicado; pedido do dono). Até então ele estava em
// teste e a configuração só saía com `?teste=1`. MEUPRISMA_LOGIN_ABERTO=0 na Vercel volta a fechar, e aí só
// quem pede `?teste=1` (a página aberta uma vez com `?login=1`) recebe.
// A Minha Carteira só EXIGE a conta com a cobrança ligada (PRISMA_COBRANCA=1); com ela desligada a conta é
// convite. MEUPRISMA_EXIGIR_CONTA=1 exige sempre, =0 nunca.
export default function handler(req, res) {
  const url = (process.env.MEUPRISMA_SUPABASE_URL || '').trim();
  const anon = (process.env.MEUPRISMA_SUPABASE_ANON || '').trim();
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
  if (!url || !anon) return res.status(200).json({});
  let teste = false;
  try { teste = new URL(req.url || '/', 'http://local').searchParams.get('teste') === '1'; } catch { teste = false; }
  if (process.env.MEUPRISMA_LOGIN_ABERTO === '0' && !teste) return res.status(200).json({ semLogin: 'login em teste' });
  if (!chavePublica(anon)) return res.status(200).json({ semLogin: 'a chave cadastrada não é a pública' });
  // A Minha Carteira pede a conta (grátis) para abrir com a cobrança ligada (decisão do dono de 25/11/2026: "o login
  // deve ser necessário", que vale junto com as assinaturas). Com o login aberto a todos e a cobrança desligada,
  // exigir a conta trancaria a Minha Carteira de quem já a usa sem conta: aí ela só convida.
  const exigir = process.env.MEUPRISMA_EXIGIR_CONTA === '1' || (process.env.MEUPRISMA_EXIGIR_CONTA !== '0' && process.env.PRISMA_COBRANCA === '1');
  res.status(200).json({ url: url.replace(/\/+$/, ''), anon, ...(exigir ? { exigirConta: true } : {}) });
}
