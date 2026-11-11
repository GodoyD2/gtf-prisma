// Consulta somente no servidor. Cache curto, renovado por trás, com fallback para a última leitura válida
// (ver `_nuvem-renovavel.js`).
import { linhaRenovavel } from './_nuvem-renovavel.js';

export const acervoNuvem = linhaRenovavel('research:acervo');
