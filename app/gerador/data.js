/* =============================================================================
 *  THE LINK · CARTEIRAS — AÇÕES RECOMENDADAS + PARÂMETROS  (EDITE AQUI)
 * =============================================================================
 *  Esta é a lista que MUDA toda semana/quinzena/mês.
 *
 *  ★ RANKING POR ORDEM: dentro de cada setor, a ORDEM das ações = preferência.
 *    A primeira ação do setor é a #1 (maior preferência). Na interface (aba
 *    "Ações Recomendadas") você arrasta as ações para cima/baixo para reordenar.
 *
 *  O SETOR e o SEGMENTO vêm da classificação B3 (classification.js) pelo ticker
 *  — os campos setor/segmento abaixo são só cache (fallback p/ papéis fora da
 *  classificação, como ELET3).
 *
 *  Campos: ticker · name · turnaround(true/false) · thesis
 *
 *  REGRA DOS 25%: por SETOR + SEGMENTO juntos. A preferência de setor+segmento
 *  é definida na interface (também arrastável) e guia as Top Picks automáticas.
 * ===========================================================================*/
window.THELINK_DATA = {
  defaultParams: {
    maxGroup:      25,  // % máx. por SETOR + SEGMENTO
    maxStock:      15,  // % máx. por AÇÃO
    minSectors:     5,  // nº mínimo de SETORES distintos
    maxTurnaround: 25,  // % máx. somado em TURN AROUND
  },
  recommended: [
    // Lista agora vive no Supabase (nuvem) — edite pela aba "Ações Recomendadas".
    // Este arquivo não semeia mais ações; deixe vazio.
  ],
};
