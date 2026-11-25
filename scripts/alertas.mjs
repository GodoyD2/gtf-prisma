// Alertas da Minha Carteira, em MODO DE CONFERÊNCIA: calcula e imprime em JSON, não envia nada.
//
//   node scripts/alertas.mjs                          as carteiras guardadas nas contas (precisa de
//                                                     MEUPRISMA_SUPABASE_URL e MEUPRISMA_SUPABASE_SERVICE no .env.local)
//   node scripts/alertas.mjs --carteira=copia.json    uma carteira de arquivo (a cópia que a Minha Carteira baixa)
//   node scripts/alertas.mjs --papeis=PETR4,ITUB4     uma lista de papéis
//   --anterior=guia.json     o Guia de antes ({ T: { rec, alvo } }); sem ele vale a foto guardada em
//                            cache/alertas-guia.json (e, sem foto, não há alerta de mudança)
//   --guardar                grava a foto do Guia de hoje para a próxima conferência
//
// Lê o pacote do dia (research/dados.js) e o lado pago (api/_site-pago.js), os dois gerados pelo site-dados.mjs.
// Só LÊ o Supabase do público (as carteiras); nunca grava nele. A saída identifica a conta pelo id, sem e-mail.
// O envio fica de fora: falta escolher o provedor de e-mail (decisão do dono).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { chaveDeServico } from '../api/_assinaturas.js';
import { papeisDaCarteira, alertasDoDia, fotoDoGuia } from './_alertas.mjs';

carregarEnv();
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (nome) => (process.argv.find((a) => a.startsWith(`--${nome}=`)) || '').slice(nome.length + 3) || null;
const tem = (nome) => process.argv.includes(`--${nome}`);
const lerJson = (f) => JSON.parse(fs.readFileSync(path.resolve(f), 'utf8'));

function pacoteDoDia() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(RAIZ, 'research/dados.js'), 'utf8'), ctx);
  return JSON.parse(JSON.stringify(ctx.window.PRISMA));
}

async function carteirasDasContas() {
  const url = String(process.env.MEUPRISMA_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const chave = String(process.env.MEUPRISMA_SUPABASE_SERVICE || '').trim();
  if (!url || !chaveDeServico(chave)) return null;
  const todas = [];
  for (let de = 0; ; de += 1000) {
    const r = await fetch(`${url}/rest/v1/meu_prisma_carteiras?select=user_id,dados&order=user_id`, { headers: { apikey: chave, Authorization: `Bearer ${chave}`, Range: `${de}-${de + 999}` }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`leitura das carteiras: ${r.status}`);
    const linhas = await r.json();
    todas.push(...linhas);
    if (linhas.length < 1000) break;
  }
  return todas.map((l) => ({ conta: l.user_id, papeis: papeisDaCarteira(l.dados) }));
}

const P = pacoteDoDia();
const pago = (await import(pathToFileURL(path.join(RAIZ, 'api/_site-pago.js')).href)).default;
// O Guia de hoje: o lado pago e, com o pacote completo (cobrança desligada), o próprio pacote.
const guiaAgora = fotoDoGuia({ ...Object.fromEntries(Object.entries(P.empresas || {}).filter(([, e]) => e?.guia).map(([t, e]) => [t, e.guia])), ...(pago?.guia || {}) });
const FOTO = path.join(RAIZ, 'cache/alertas-guia.json');
let guiaAntes = null;
if (arg('anterior')) guiaAntes = lerJson(arg('anterior'));
else if (fs.existsSync(FOTO)) guiaAntes = lerJson(FOTO).guia || null;

let carteiras;
if (arg('papeis')) carteiras = [{ conta: 'lista', papeis: arg('papeis').split(',').map((t) => t.trim().toUpperCase()).filter(Boolean) }];
else if (arg('carteira')) carteiras = [{ conta: path.basename(arg('carteira')), papeis: papeisDaCarteira(lerJson(arg('carteira'))) }];
else {
  carteiras = await carteirasDasContas();
  if (!carteiras) {
    console.error('Sem MEUPRISMA_SUPABASE_URL e MEUPRISMA_SUPABASE_SERVICE no .env.local não dá para ler as carteiras das contas. Use --carteira=<arquivo> ou --papeis=<lista>.');
    process.exit(2);
  }
}

const saida = {
  conferencia: true,
  dia: P.dataPregao, proximoPregao: P.proximoPregao, pacoteDe: P.geradoEm,
  guia: { papeis: Object.keys(guiaAgora).length, comparadoCom: guiaAntes ? (arg('anterior') || 'cache/alertas-guia.json') : null },
  carteiras: carteiras.map((c) => {
    const alertas = alertasDoDia({ papeis: c.papeis, guiaAntes, guiaAgora, empresas: P.empresas, proventos: P.proventos, dia: P.dataPregao, proximoPregao: P.proximoPregao });
    return { conta: c.conta, papeis: c.papeis.length, alertas };
  }),
};
saida.resumo = { carteiras: saida.carteiras.length, comAlerta: saida.carteiras.filter((c) => c.alertas.length).length, alertas: saida.carteiras.reduce((s, c) => s + c.alertas.length, 0) };
if (tem('guardar')) fs.writeFileSync(FOTO, JSON.stringify({ em: new Date().toISOString(), dia: P.dataPregao, guia: guiaAgora }));
console.log(JSON.stringify(saida, null, 2));
