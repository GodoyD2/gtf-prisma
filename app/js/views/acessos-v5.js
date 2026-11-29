// Acessos: o administrador decide, login por login, o que cada um vê e pode mudar.
//
// A regra é gravada no servidor (api/_permissoes.js) e conferida em cada endpoint.
// Esta tela só edita a lista: esconder ou mostrar menu é consequência, não controle.

import { cabecalho } from '../auth.js';
import { esc, toast, abrirModal, fecharModal, delegar, estadoVazio } from '../ui.js';
import { perfilDe, verComo, DA_CASA } from '../casca.js';

async function pedir(metodo = 'GET', corpo = null) {
  const r = await fetch('/api/data?acao=acessos', {
    method: metodo,
    headers: { ...(await cabecalho()), ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
  return j;
}

const interruptor = (nome, ligado, rotulo, extra = '') =>
  `<label class="interruptor"><input type="checkbox" name="${nome}" ${ligado ? 'checked' : ''} ${extra}><span class="trilho"></span>${esc(rotulo)}</label>`;

/** Resumo de uma linha do que a regra permite, para a tabela. */
function resumo(r, areas) {
  if (r.bloqueado) return '<span style="color:var(--baixa)">Bloqueado</span>';
  if (r.admin) return '<b>Administrador</b> · tudo';
  const carteiras = r.carteiras === 'todas' ? 'todas as carteiras' : `${r.carteiras.length} ${r.carteiras.length === 1 ? 'carteira' : 'carteiras'}`;
  const modo = r.editar ? (r.criar ? 'edita e cria' : 'edita') : 'só leitura';
  const fora = Object.keys(areas).filter((a) => !r.areas?.[a]);
  return `${carteiras}, ${modo}${fora.length ? ` · sem ${fora.map((a) => esc(areas[a].split(' (')[0].toLowerCase())).join(', ')}` : ''}`;
}

function formulario(r, dados, { fixo = false, ehPadrao = false } = {}) {
  const lista = r.carteiras === 'todas' ? null : new Set(r.carteiras);
  return `<form id="f-acesso" class="empilha" style="gap:18px">
    ${fixo ? '<div class="ajuda">Administrador fixo do Prisma Interno: não pode ser restringido pela tela.</div>' : ''}
    ${ehPadrao ? '<div class="ajuda">Vale para todo login que não tem regra própria, inclusive quem entrar pela primeira vez.</div>' : `
    <div class="empilha" style="gap:10px">
      ${interruptor('bloqueado', r.bloqueado, 'Bloquear acesso ao Prisma Interno', fixo ? 'disabled' : '')}
      ${interruptor('admin', r.admin, 'Administrador (vê e edita tudo, gerencia acessos)', fixo ? 'disabled' : '')}
    </div>`}
    <div class="campo" data-regular>
      <label>Carteiras compartilhadas</label>
      <div class="empilha" style="gap:8px">
        <label class="interruptor"><input type="radio" name="escopo" value="todas" ${lista ? '' : 'checked'}><span class="trilho"></span>Todas, inclusive as criadas depois</label>
        <label class="interruptor"><input type="radio" name="escopo" value="algumas" ${lista ? 'checked' : ''}><span class="trilho"></span>Só as escolhidas</label>
        <div class="pilulas" data-lista style="${lista ? '' : 'display:none'};margin-top:4px">
          ${dados.carteiras.map((c) => `<label class="pilula ${lista?.has(c.id) ? 'ativa' : ''}" style="--cor:${esc(c.cor || 'var(--brand-vivo)')}">
            <input type="checkbox" name="carteira" value="${esc(c.id)}" ${lista?.has(c.id) ? 'checked' : ''} hidden>${esc(c.nome)}</label>`).join('')}
        </div>
      </div>
      <div class="ajuda">Carteira privada é de cada dono e não entra aqui.</div>
    </div>
    <div class="campo" data-regular>
      <label>Nas carteiras que vê</label>
      <div class="empilha" style="gap:8px">
        ${interruptor('editar', r.editar, 'Pode alterar (transações, nome, excluir)')}
        ${interruptor('criar', r.criar, 'Pode criar carteira compartilhada')}
      </div>
      <div class="ajuda">Sem "alterar", a carteira abre em modo leitura. Carteira privada própria sempre pode.</div>
    </div>
    <div class="campo" data-regular>
      <label>Entrada</label>
      <select class="entrada" name="perfil">
        <option value="" ${r.perfil ? '' : 'selected'}>Automática (cliente se tem carteira de entrada e não edita)</option>
        <option value="cliente" ${r.perfil === 'cliente' ? 'selected' : ''}>Cliente: entra direto na carteira, sem menu</option>
        <option value="equipe" ${r.perfil === 'equipe' ? 'selected' : ''}>Equipe: entra no Hoje, com as áreas liberadas</option>
      </select>
      <div class="ajuda">Muda só o desenho de entrada. O que a pessoa vê e altera continua nas regras abaixo.</div>
    </div>
    <div class="campo" data-regular>
      <label>Ao entrar no site</label>
      <select class="entrada" name="inicial">
        <option value="">Abrir como sempre (última carteira usada)</option>
        ${dados.carteiras.map((c) => `<option value="${esc(c.id)}" ${r.inicial === c.id ? 'selected' : ''}>Ir direto para ${esc(c.nome)}</option>`).join('')}
      </select>
      <div class="ajuda">Opcional. Vale quando a pessoa abre o endereço do Prisma Interno; link direto para outra tela continua abrindo a tela pedida.</div>
    </div>
    <div class="campo" data-regular>
      <label>Áreas da plataforma</label>
      <div class="empilha" style="gap:8px">
        ${Object.entries(dados.areas).map(([a, rot]) => interruptor(`area-${a}`, r.areas?.[a], rot)).join('')}
      </div>
    </div>
  </form>`;
}

function lerFormulario(f, anterior) {
  const escopo = f.querySelector('input[name=escopo]:checked')?.value;
  const areas = {};
  for (const el of f.querySelectorAll('input[name^="area-"]')) areas[el.name.slice(5)] = el.checked;
  return {
    ...anterior,
    bloqueado: f.bloqueado ? f.bloqueado.checked : false,
    admin: f.admin ? f.admin.checked : false,
    carteiras: escopo === 'todas' ? 'todas' : [...f.querySelectorAll('input[name=carteira]:checked')].map((i) => i.value),
    editar: f.editar.checked,
    criar: f.criar.checked,
    inicial: f.inicial?.value || null,
    perfil: f.perfil?.value || null,
    areas,
  };
}

const ROTULO_PERFIL = { admin: 'Administrador', cliente: 'Cliente', equipe: 'Equipe', bloqueado: 'Bloqueado' };
const AREA_CURTA = {
  carteiras: 'Carteiras', ativo: 'Ações', noticias: 'Notícias', gerador: 'Assessoria', simulador: 'Simulador', tradeIdeas: 'Trade Ideas', bw: 'Brazil Wealth',
  guia: 'Guia de Ações', guiaEditar: 'Guia (edita)', guiaPublicar: 'Guia (publica)',
};

/*
 * Carteiras em palavras, sem nome de carteira de cliente: as da casa pelo número, a de
 * entrada como "a carteira de entrada", e as outras contadas. Nome de carteira de
 * cliente costuma ser o nome do cliente, e esta tabela aparece em tela compartilhada.
 */
function textoCarteiras(r, carteiras) {
  if (r.bloqueado) return 'Nenhuma';
  if (r.admin || r.carteiras === 'todas') return 'Todas';
  const ids = new Set((r.carteiras || []).filter((id) => carteiras.some((c) => c.id === id)));
  const partes = [];
  if (r.inicial && ids.has(r.inicial) && !DA_CASA.includes(r.inicial)) { partes.push('a carteira de entrada'); ids.delete(r.inicial); }
  const casa = DA_CASA.filter((id) => ids.has(id));
  const outras = [...ids].filter((id) => !DA_CASA.includes(id)).length;
  if (casa.length === DA_CASA.length) partes.push(`as ${casa.length} da casa`);
  else if (casa.length) partes.push(casa.map((id) => carteiras.find((c) => c.id === id)?.nome || id).join(', '));
  if (outras) partes.push(`${outras} de cliente`);
  if (!partes.length) return 'Nenhuma';
  const t = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : partes[0];
  return t[0].toUpperCase() + t.slice(1);
}

function textoAreas(r, areas) {
  if (r.bloqueado) return 'Nenhuma';
  if (r.admin) return 'Todas';
  const lista = Object.keys(areas).filter((a) => r.areas?.[a]).map((a) => AREA_CURTA[a] || a);
  return lista.length ? lista.join(', ') : 'Nenhuma';
}

function textoPadrao(p, dados) {
  if (p.bloqueado) return 'Hoje ele não entra até alguém dar uma regra própria a ele.';
  const cart = p.carteiras === 'todas' ? 'todas as carteiras compartilhadas' : textoCarteiras(p, dados.carteiras).toLowerCase();
  const areas = Object.keys(dados.areas).filter((a) => a !== 'carteiras' && p.areas?.[a]).map((a) => AREA_CURTA[a]);
  const lista = areas.length > 1 ? `${areas.slice(0, -1).join(', ')} e ${areas.at(-1)}` : areas[0];
  return `Hoje ele vê ${cart}${lista ? `, ${lista}` : ''}${p.editar ? ', e altera o que vê' : ', só para ler'}.`;
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Acessos</h1><span class="rotulo">Quem entra, o que vê e por onde começa.</span>',
  acoes: () => '<button type="button" class="btn btn-primario" data-convidar>Convidar login</button>',

  async montar(raiz) {
    raiz.innerHTML = '<div class="cartao"><div class="cartao-corpo mudo-2">Carregando os logins...</div></div>';
    let dados;
    try { dados = await pedir(); } catch (e) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Sem acesso', texto: esc(e.message) })}</div>`;
      return () => {};
    }
    let perm = dados.permissoes;

    const salvar = async (novo) => {
      await pedir('PUT', novo);
      perm = { ...novo };
      toast('Acessos salvos. Valem a partir da próxima ação de cada pessoa.', 'ok', 3000);
      desenhar();
    };

    const editar = (email) => {
      const ehPadrao = email === null;
      const fixo = !ehPadrao && dados.adminsFixos.includes(email);
      const regra = ehPadrao ? perm.padrao : (perm.usuarios[email] || { ...perm.padrao, bloqueado: false, admin: false });
      const fundo = abrirModal({
        titulo: ehPadrao ? 'Regra padrão' : email,
        corpo: formulario(regra, dados, { fixo, ehPadrao }),
        pe: `${!ehPadrao && perm.usuarios[email] && !fixo ? '<div class="cresce"><button class="btn btn-p" data-voltar-padrao>Voltar ao padrão</button></div>' : ''}
             <button class="btn" data-cancelar>Cancelar</button>
             ${fixo ? '' : '<button class="btn btn-primario" data-salvar>Salvar</button>'}`,
      });
      const f = fundo.querySelector('#f-acesso');
      const sincronizar = () => {
        const especial = f.admin?.checked || f.bloqueado?.checked;
        for (const bloco of f.querySelectorAll('[data-regular]')) bloco.style.opacity = especial ? 0.35 : 1;
        f.querySelector('[data-lista]').style.display = f.querySelector('input[name=escopo]:checked')?.value === 'algumas' ? '' : 'none';
      };
      f.addEventListener('change', (ev) => {
        const pilula = ev.target.closest('.pilula');
        if (pilula) pilula.classList.toggle('ativa', ev.target.checked);
        sincronizar();
      });
      sincronizar();
      fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
      fundo.querySelector('[data-voltar-padrao]')?.addEventListener('click', async () => {
        const usuarios = { ...perm.usuarios };
        delete usuarios[email];
        try { await salvar({ ...perm, usuarios }); fecharModal(); } catch (e) { toast(e.message, 'erro'); }
      });
      fundo.querySelector('[data-salvar]')?.addEventListener('click', async () => {
        const nova = lerFormulario(f, regra);
        const novo = ehPadrao ? { ...perm, padrao: nova } : { ...perm, usuarios: { ...perm.usuarios, [email]: nova } };
        try { await salvar(novo); fecharModal(); } catch (e) { toast(e.message, 'erro'); }
      });
    };

    /** Regra que vale para o login: a do administrador fixo, a própria, ou o padrão. */
    const regraDe = (e) => (dados.adminsFixos.includes(e) ? { ...dados.padraoInicial, admin: true } : (perm.usuarios[e] || perm.padrao));

    const presets = [
      ['fechado', 'Fechado até liberar', (p) => ({ ...p, bloqueado: true })],
      ['leitura', 'Equipe, só leitura', () => ({ ...dados.padraoInicial, bloqueado: false, editar: false, criar: false, perfil: 'equipe' })],
      ['hoje', 'Como está hoje', () => ({ ...dados.padraoInicial, bloqueado: false })],
    ];
    const presetAtual = (p) => {
      if (p.bloqueado) return 'fechado';
      if (!p.editar && !p.criar) return 'leitura';
      const ini = dados.padraoInicial;
      // Área que nasceu depois de o padrão ser gravado não está nele, e o servidor a lê como a de fábrica.
      const igual = Object.keys(ini.areas).every((a) => (typeof p.areas?.[a] === 'boolean' ? p.areas[a] : ini.areas[a]) === ini.areas[a]);
      return p.carteiras === ini.carteiras && p.editar === ini.editar && p.criar === ini.criar && igual ? 'hoje' : null;
    };

    const desenhar = () => {
      const emails = [...new Set([...dados.usuarios.map((u) => u.email), ...Object.keys(perm.usuarios)])].sort();
      const porEmail = new Map(dados.usuarios.map((u) => [u.email, u]));
      const atual = presetAtual(perm.padrao);
      const linhas = emails.map((e) => {
        const r = regraDe(e);
        const perfil = r.bloqueado ? 'bloqueado' : perfilDe(r);
        const u = porEmail.get(e);
        return `<tr data-email="${esc(e)}">
          <td class="txt ax-login"><b>${esc(e)}</b>${e === dados.eu ? ' <span class="mudo-2">(você)</span>' : ''}${u ? '' : ' <span class="mudo-2" title="regra gravada para um login que ainda não entrou ou não existe mais no Supabase">sem login</span>'}</td>
          <td class="txt"><span class="ax-perfil ax-${perfil}">${ROTULO_PERFIL[perfil]}</span></td>
          <td class="txt">${esc(textoCarteiras(r, dados.carteiras))}</td>
          <td class="txt">${r.bloqueado ? '–' : r.admin || r.editar ? 'Sim' : 'Não'}</td>
          <td class="txt">${esc(textoAreas(r, dados.areas))}</td>
          <td class="ax-acao">${r.bloqueado ? '' : `<button type="button" class="btn" data-ver-como="${esc(e)}">Ver como</button>`}</td>
        </tr>`;
      }).join('');
      const tabela = emails.length
        ? `<div class="tabela-envolve"><table class="tabela sem-cartoes ax-tabela">
            <thead><tr><th class="txt">Login</th><th class="txt">Entrada</th><th class="txt">Carteiras</th><th class="txt">Edita</th><th class="txt">Áreas</th><th></th></tr></thead>
            <tbody>${linhas}</tbody></table></div>`
        : estadoVazio({
          titulo: 'Nenhum login nesta cópia',
          texto: 'As contas vêm do login do Prisma Interno (Supabase), que não está ligado aqui. Com ele ligado, cada conta aparece com a entrada, as carteiras e as áreas dela. Regra gravada pelo "Convidar login" também aparece, mesmo antes do primeiro acesso.',
        });
      raiz.innerHTML = `<div class="ax">
        <section class="ax-padrao">
          <div class="ax-padrao-txt"><b>Login novo, sem regra própria</b><span>${esc(textoPadrao(perm.padrao, dados))}</span></div>
          <div class="ax-seg" role="group" aria-label="Regra do login novo">
            ${presets.map(([id, rot]) => `<button type="button" data-preset="${id}" class="${atual === id ? 'on' : ''}" aria-pressed="${atual === id}">${rot}</button>`).join('')}
          </div>
          <button type="button" class="ax-editar" data-padrao>${atual ? 'Ajustar' : 'Regra própria · ajustar'}</button>
        </section>
        <section class="ax-quadro">${tabela}</section>
        <p class="ax-nota">A entrada é automática: cliente é o login com carteira de entrada e sem edição, administrador é quem é admin, os demais são equipe. Dá para trocar a entrada de um login na regra dele. A regra é conferida no servidor a cada ação; o desenho de entrada é só conforto.</p>
      </div>`;
    };

    const convidar = () => {
      const fundo = abrirModal({
        titulo: 'Convidar login',
        corpo: `<div class="empilha" style="gap:12px">
          <div class="campo"><label for="ax-email">E-mail</label><input class="entrada" id="ax-email" type="email" autocomplete="off" placeholder="nome@empresa.com.br"></div>
          <div class="ajuda">A regra fica gravada antes do primeiro acesso e vale quando a pessoa entrar. A conta em si é criada no login do Prisma Interno (Supabase).</div>
        </div>`,
        pe: '<button class="btn" data-cancelar>Cancelar</button><button class="btn btn-primario" data-seguir>Escolher o acesso</button>',
      });
      const campo = fundo.querySelector('#ax-email');
      campo.focus();
      fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
      fundo.querySelector('[data-seguir]').addEventListener('click', () => {
        const email = campo.value.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Escreva um e-mail completo.', 'alerta'); return; }
        fecharModal();
        editar(email);
      });
    };

    desenhar();
    document.querySelector('#topo-acoes [data-convidar]')?.addEventListener('click', convidar);
    const limpar = [
      delegar(raiz, 'click', '[data-ver-como]', (ev, el) => {
        ev.stopPropagation();
        const r = regraDe(el.dataset.verComo);
        const perfil = perfilDe(r);
        const entrada = r.inicial && dados.carteiras.some((c) => c.id === r.inicial) ? `#/${encodeURIComponent(r.inicial)}/resumo` : null;
        verComo(perfil, perfil === 'cliente' ? entrada : null);
      }),
      delegar(raiz, 'click', 'tr[data-email]', (ev, el) => { if (!ev.target.closest('[data-ver-como]')) editar(el.dataset.email); }),
      delegar(raiz, 'click', '[data-padrao]', () => editar(null)),
      delegar(raiz, 'click', '[data-preset]', async (ev, el) => {
        const preset = presets.find(([id]) => id === el.dataset.preset);
        if (!preset || presetAtual(perm.padrao) === preset[0]) return;
        try { await salvar({ ...perm, padrao: preset[2](perm.padrao) }); } catch (e) { toast(e.message, 'erro'); }
      }),
    ];
    return () => limpar.forEach((f) => f && f());
  },
};
