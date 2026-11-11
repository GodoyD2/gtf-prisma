// Linha grande do sx_base (acervo e catálogo de research, ~4,5 MB cada) lida com cache no servidor.
//
// Antes, passado um minuto, a próxima requisição esperava o download inteiro de novo, e quem abria a
// Início ou o Estudo pagava por isso. Agora: sem cópia, espera a leitura; com cópia velha, responde
// com ela e renova por trás, e a renovação pergunta primeiro só o hash (`payload->>hashConteudo`,
// gravado pelo sincronizador) para não baixar o que não mudou.

const VALIDADE = 60 * 1000;

export function linhaRenovavel(id, { transformar = (x) => x, aceitar = (x) => Array.isArray(x?.itens) && x.itens.length > 0 } = {}) {
  let valor = null;
  let hash = null;
  let conferidoEm = 0;
  let emCurso = null;

  const cabecalho = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` });
  const base = () => `${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.${encodeURIComponent(id)}`;

  async function renovar() {
    try {
      if (valor && hash) {
        const r = await fetch(`${base()}&select=h:payload->>hashConteudo`, { headers: cabecalho(), signal: AbortSignal.timeout(8000) });
        if (r.ok && (await r.json())[0]?.h === hash) return valor;
      }
      const r = await fetch(`${base()}&select=payload`, { headers: cabecalho(), signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`${id} indisponível`);
      const recebido = (await r.json())[0]?.payload;
      if (aceitar(recebido)) { valor = transformar(recebido); hash = recebido.hashConteudo || null; }
    } catch { /* Falha transitória: a última leitura válida continua valendo. */ }
    finally { conferidoEm = Date.now(); emCurso = null; }
    return valor;
  }

  return async function ler() {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
    if (Date.now() - conferidoEm < VALIDADE) return valor;
    if (!emCurso) emCurso = renovar();
    // Com cópia na mão, não faz ninguém esperar a renovação.
    return valor ?? emCurso;
  };
}
