// Confere o pacote de acesso das APIs da Área do Investidor da B3: variáveis, token e mTLS.
// Uso: node scripts/b3-investidor-teste.mjs   (lê o .env.local; nunca imprime valor de variável)
import { carregarEnv } from '../api/_core.js';
import { configuracao, oQueFalta, conferirAcesso } from '../api/_b3-investidor.js';

carregarEnv();
const cfg = configuracao();
if (!cfg) {
  const falta = oQueFalta();
  console.log(falta.length ? `Conexão com a B3 desligada. Faltam no .env.local: ${falta.join(', ')}` : 'Variáveis presentes, mas B3_INV_TENANT ou B3_INV_HOST estão fora do formato.');
  process.exit(2);
}
try {
  const r = await conferirAcesso(cfg);
  console.log(r.ok ? `Acesso aceito pela B3 (${cfg.host}): ${r.mensagem || 'ok'}` : `A B3 recusou (${r.status}): ${r.mensagem || 'sem mensagem'}`);
  process.exit(r.ok ? 0 : 1);
} catch (e) {
  console.log(`Falhou: ${e.message}`);
  process.exit(1);
}
