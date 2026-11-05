// Rotas da tela de Regras (#/bw-regras), na mesma Function da BW: ler as vigentes com o histórico,
// gravar uma versão nova e SIMULAR uma alteração antes de gravar, rodando o motor da proposta com
// as regras do rascunho e com as vigentes, lado a lado. A área é a `bw` (barrada antes de chegar
// aqui); quem edita é qualquer login com acesso à área, decisão do dono em 05/11/2026.

import { regrasVigentes, regrasPadrao, gravarRegras, historicoDasRegras, conferirRegras, diferencas, esquecerRegras, aplicarCaminho } from './_bw-regras.js';
import { lerRegistro } from './_bw-registros.js';
import { CASO_SINTETICO_01 } from './_bwp-exemplo.js';
import { nomeDoAchado } from '../app/js/bwp-linguagem.js';

const erro = (status, message) => Object.assign(new Error(message), { status });

/** O motor por dentro, posição a posição: é o "ver o motor funcionando" da tela. */
export function rastroDaAnalise(p, a) {
  if (!a) return null;
  const porAid = (lista) => Object.fromEntries((lista || []).map((x) => [x.aid, x]));
  const trib = porAid(a.tributacao.porAid); const liq = porAid(a.liquidez.porAid); const prod = porAid(a.produtos.porAid);
  const achados = (aid) => a.gatilhos.filter((g) => (g.aids || []).includes(aid)).map((g) => `${g.id} ${nomeDoAchado(g.id)}`);
  return {
    posicoes: p.posicoes.map((x) => ({
      aid: x.aid, nome: x.descricao, tipo: x.subclasse, classe: x.classe, valor: x.valor,
      tributacao: trib[x.aid]?.regime, liquidez: liq[x.aid]?.bucket, emissor: prod[x.aid]?.tier ?? null,
      universo: prod[x.aid]?.card ? `${prod[x.aid].card}: ${prod[x.aid].adere}${prod[x.aid].substituto ? ` → ${prod[x.aid].substituto}` : ''}` : null,
      achados: achados(x.aid),
    })),
    classes: a.alocacao.classes.map((c) => ({ classe: c.classe, pct: c.pct, min: c.min, alvo: c.alvo, max: c.max, desvio: c.desvio })),
    gatilhos: a.gatilhos.map((g) => ({ id: g.id, nome: nomeDoAchado(g.id), sev: g.sev, aids: g.aids, formula: g.formula })),
    dor: a.dor.primaria ? { id: a.dor.primaria.id, nome: nomeDoAchado(a.dor.primaria.id), valor: a.dor.primaria.magnitude } : null,
    custos: { total: a.custos.total, pct: a.custos.pctTotal, taxaBw: a.custos.taxaBwAnual },
    liquidez: { imediata: a.liquidez.pctImediata, reserva: a.liquidez.reservaMinPct },
    semCompra: a.semCompra, vigencias: a.vigencias.map((v) => ({ id: v.id, ate: v.vigenciaAte, situacao: v.situacao })),
  };
}

/** O que muda na análise de uma proposta entre as regras vigentes e as do rascunho. */
function comparar(antes, depois) {
  const chave = (g) => `${g.id}|${(g.aids || []).join(',')}`;
  const a = new Set(antes.gatilhos.map(chave)); const b = new Set(depois.gatilhos.map(chave));
  return {
    entram: depois.gatilhos.filter((g) => !a.has(chave(g))),
    saem: antes.gatilhos.filter((g) => !b.has(chave(g))),
    classes: depois.classes.filter((c, i) => c.desvio !== antes.classes[i].desvio || c.min !== antes.classes[i].min || c.max !== antes.classes[i].max).map((c, i) => ({ classe: c.classe, antes: antes.classes.find((x) => x.classe === c.classe), depois: c })),
    posicoes: depois.posicoes.filter((x) => { const y = antes.posicoes.find((z) => z.aid === x.aid); return JSON.stringify(y) !== JSON.stringify(x); }).map((x) => ({ depois: x, antes: antes.posicoes.find((z) => z.aid === x.aid) })),
    custos: { antes: antes.custos, depois: depois.custos },
    dor: { antes: antes.dor, depois: depois.dor },
    semCompra: { antes: antes.semCompra, depois: depois.semCompra },
  };
}

export async function executarRegras({ method, acao, body, query, usuario }) {
  if (method === 'GET' && acao === 'regras') {
    const regras = await regrasVigentes();
    return { status: 200, body: { regras, conferencia: conferirRegras(regras), historico: await historicoDasRegras(), padrao: regrasPadrao() } };
  }
  if (method === 'GET' && acao === 'regras-versao') {
    const r = await lerRegistro(`bw:regras:v${Number(query.v)}`);
    if (!r) throw erro(404, 'Versão não encontrada.');
    return { status: 200, body: r.payload };
  }
  if (method === 'PUT' && acao === 'regras') {
    const r = await gravarRegras({ regras: body.regras, versaoLida: Number(body.versaoLida) || 0, por: usuario?.email || null, motivo: body.motivo });
    return { status: 200, body: r };
  }
  // Mudanças pedidas ao Carlos: conferidas de novo aqui, uma a uma, sobre as regras vigentes.
  if (method === 'POST' && acao === 'regras-aplicar') {
    esquecerRegras();
    let regras = await regrasVigentes();
    const versaoLida = regras.versao || 0;
    const feitas = [];
    for (const a of body.acoes || []) {
      const x = aplicarCaminho(regras, a.campo, a.valor);
      if (x.recusa) throw erro(400, `Alteração recusada: ${x.recusa}.`);
      regras = x.regras; feitas.push(x.descricao);
    }
    if (!feitas.length) throw erro(400, 'Nenhuma alteração.');
    const r = await gravarRegras({ regras, versaoLida, por: usuario?.email || null, motivo: `Pedido ao Carlos: ${feitas.join('; ')}`.slice(0, 300) });
    return { status: 200, body: { ...r, aplicadas: feitas.length } };
  }
  if (method === 'POST' && acao === 'regras-simular') {
    const { analisar, cartaVigente } = await import('./_bwp.js');
    const { seloDoBloco1 } = await import('./_bwp-analise.js');
    const conf = conferirRegras(body.regras || {});
    if (conf.problemas.length) return { status: 200, body: { conferencia: conf } };
    let p = structuredClone(CASO_SINTETICO_01);
    delete p._aviso;
    if (body.proposta) {
      const reg = await lerRegistro(`bw:proposta:${String(body.proposta).replace(/[^a-z0-9-]/g, '')}`);
      if (!reg) throw erro(404, 'Proposta não encontrada.');
      if (!reg.payload.selo || seloDoBloco1(reg.payload).status !== 'FECHA') throw erro(409, 'Essa proposta ainda não tem a carteira conferida: simule com outra ou com o caso de teste.');
      p = reg.payload;
    }
    const carta = await cartaVigente();
    esquecerRegras();
    const vigentes = await regrasVigentes();
    const antes = rastroDaAnalise(p, await analisar(p, carta, vigentes));
    const depois = rastroDaAnalise(p, await analisar(p, carta, body.regras));
    return { status: 200, body: { conferencia: conf, mudancas: diferencas(vigentes, { ...body.regras, versao: vigentes.versao, atualizadoEm: vigentes.atualizadoEm, atualizadoPor: vigentes.atualizadoPor }), comparacao: comparar(antes, depois), rastro: depois, cliente: p.bloco0?.cliente } };
  }
  return null;
}
