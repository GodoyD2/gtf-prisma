// Formatação pt-BR. Tudo que vira texto na tela passa por aqui.

const moedaCheia = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const moedaZero = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const decimal2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const decimal0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

export function moeda(valor, semCentavos = false) {
  if (!Number.isFinite(valor)) return '–';
  return (semCentavos ? moedaZero : moedaCheia).format(valor);
}

export function moedaCurta(valor) {
  if (!Number.isFinite(valor)) return '–';
  const absoluto = Math.abs(valor);
  const sinal = valor < 0 ? '-' : '';
  if (absoluto >= 1e9) return `${sinal}R$ ${decimal2.format(absoluto / 1e9)} bi`;
  if (absoluto >= 1e6) return `${sinal}R$ ${decimal2.format(absoluto / 1e6)} mi`;
  if (absoluto >= 1e4) return `${sinal}R$ ${decimal0.format(absoluto / 1e3)} mil`;
  return moedaZero.format(valor);
}

export function numero(valor, casas = 2) {
  if (!Number.isFinite(valor)) return '–';
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(valor);
}

// Quantidade: inteira quando é inteira, até 6 casas quando fracionária (FII, ETF).
export function quantidade(valor) {
  if (!Number.isFinite(valor)) return '–';
  return Number.isInteger(valor)
    ? decimal0.format(valor)
    : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 }).format(valor);
}

// pct recebe fração (0,1920 = 19,20%).
export function pct(valor, casas = 2, comSinal = true) {
  if (!Number.isFinite(valor)) return '–';
  const texto = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(valor * 100);
  const prefixo = comSinal && valor > 0 ? '+' : '';
  return `${prefixo}${texto}%`;
}

// Já vem em pontos percentuais (19,2 = 19,2%).
export function pontos(valor, casas = 2, comSinal = true) {
  if (!Number.isFinite(valor)) return '–';
  return `${comSinal && valor > 0 ? '+' : ''}${numero(valor, casas)}%`;
}

export function sinalMoeda(valor, semCentavos = false) {
  if (!Number.isFinite(valor)) return '–';
  return `${valor > 0 ? '+' : ''}${moeda(valor, semCentavos)}`;
}

export function classeSinal(valor, neutroZero = true) {
  if (!Number.isFinite(valor) || (neutroZero && Math.abs(valor) < 1e-9)) return 'mudo';
  return valor > 0 ? 'alta' : 'baixa';
}

// ------------------------------------------------------------------- datas

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MESES_CURTOS = MESES;

export function data(iso) {
  if (!iso) return '–';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return d ? `${d}/${m}/${a}` : '–';
}

export function dataCurta(iso) {
  if (!iso) return '–';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return d ? `${d}/${m}/${a.slice(2)}` : '–';
}

export function mesAno(iso) {
  if (!iso) return '–';
  const [a, m] = String(iso).slice(0, 10).split('-');
  return `${MESES[Number(m) - 1]}/${a.slice(2)}`;
}

export function mesAnoLongo(iso) {
  if (!iso) return '–';
  const [a, m] = String(iso).slice(0, 10).split('-');
  return `${MESES[Number(m) - 1]}/${a}`;
}

export function hoje() {
  const agora = new Date();
  const fuso = agora.getTimezoneOffset() * 60000;
  return new Date(agora - fuso).toISOString().slice(0, 10);
}

export function horaAgora() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function diasEntre(isoA, isoB) {
  return Math.round((Date.parse(`${isoB}T00:00:00Z`) - Date.parse(`${isoA}T00:00:00Z`)) / 86400000);
}

export function somaDias(iso, dias) {
  const base = new Date(`${iso}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

// Fração para o texto de um campo editável: 0,06 -> "6". Sem o arredondamento,
// 1.1 * 100 vira 110,00000000000001 na tela.
export function fracaoParaCampo(valor, padrao = 0) {
  const bruto = Number.isFinite(valor) ? valor : padrao;
  return String(Number((bruto * 100).toFixed(4))).replace('.', ',');
}

// ------------------------------------------------------------------ entrada

// Aceita "1.234,56", "1234.56", "1,5" e "R$ 12,30".
export function lerNumero(texto) {
  if (typeof texto === 'number') return texto;
  if (!texto) return NaN;
  let limpo = String(texto).replace(/[R$\s%]/g, '').trim();
  if (!limpo) return NaN;
  const temVirgula = limpo.includes(',');
  const temPonto = limpo.includes('.');
  if (temVirgula && temPonto) limpo = limpo.replace(/\./g, '').replace(',', '.');
  else if (temVirgula) limpo = limpo.replace(',', '.');
  else if (temPonto && /\.\d{3}(\D|$)/.test(limpo)) limpo = limpo.replace(/\./g, '');
  const valor = Number(limpo);
  return Number.isFinite(valor) ? valor : NaN;
}

export function lerData(texto) {
  if (!texto) return null;
  const bruto = String(texto).trim();
  let casa = bruto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (casa) return `${casa[1]}-${casa[2]}-${casa[3]}`;
  casa = bruto.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (!casa) return null;
  const dia = casa[1].padStart(2, '0');
  const mes = casa[2].padStart(2, '0');
  let ano = casa[3];
  if (ano.length === 2) ano = Number(ano) > 70 ? `19${ano}` : `20${ano}`;
  return `${ano}-${mes}-${dia}`;
}

export function normalizarTicker(texto) {
  return String(texto || '').trim().toUpperCase().replace(/[^A-Z0-9.^-]/g, '');
}
