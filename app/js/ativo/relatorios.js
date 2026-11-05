import { cabecalho } from '../auth.js';

// Navegar para uma API não envia o Bearer do login. Primeiro resolvemos o
// destino com autenticação; o Drive aplica também o acesso da conta Google.
export async function abrirRelatorio(chave) {
  const aba = window.open('about:blank', '_blank');
  if (!aba) throw new Error('Permita abrir uma nova aba para acessar o relatório.');
  aba.opener = null;
  aba.document.title = 'Abrindo relatório';
  aba.document.body.textContent = 'Abrindo relatório…';
  const caminho = `/api/relatorio-sellside?chave=${encodeURIComponent(chave)}`;
  try {
    const headers = await cabecalho();
    const r = await fetch(`${caminho}&formato=json`, { headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || 'Não foi possível abrir o relatório.');
    if (d.tipo === 'drive') {
      const url = new URL(d.url);
      if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') throw new Error('Destino do relatório inválido.');
      aba.location.replace(url.href);
      return;
    }
    if (d.tipo !== 'arquivo') throw new Error('Relatório indisponível.');
    const pdf = await fetch(caminho, { headers });
    if (!pdf.ok) throw new Error((await pdf.json().catch(() => ({}))).erro || 'Não foi possível ler o PDF.');
    const url = URL.createObjectURL(await pdf.blob());
    aba.location.replace(url);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (erro) {
    aba.close();
    throw erro;
  }
}
