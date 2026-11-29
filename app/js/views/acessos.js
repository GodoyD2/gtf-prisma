// Acessos: o administrador decide, login por login, o que cada um vê e pode mudar.
//
// A regra é gravada no servidor (api/_permissoes.js) e conferida em cada endpoint.
// Esta tela só edita a lista: esconder ou mostrar menu é consequência, não controle.

import { cabecalho } from '../auth.js';
import { esc, toast, abrirModal, fecharModal, delegar, estadoVazio } from '../ui.js';
import { data as fmtData } from '../fmt.js';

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
    areas,
  };
}

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Acessos</h1><span class="rotulo">quem entra no Prisma Interno e o que pode fazer</span>',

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

    const desenhar = () => {
      const emails = [...new Set([...dados.usuarios.map((u) => u.email), ...Object.keys(perm.usuarios)])].sort();
      const porEmail = new Map(dados.usuarios.map((u) => [u.email, u]));
      const linhas = emails.map((e) => {
        const fixo = dados.adminsFixos.includes(e);
        const propria = perm.usuarios[e];
        const r = fixo ? { admin: true } : (propria || perm.padrao);
        const u = porEmail.get(e);
        return `<tr data-email="${esc(e)}" style="cursor:pointer">
          <td class="txt"><b>${esc(e)}</b>${e === dados.eu ? ' <span class="mudo-2">(você)</span>' : ''}${u ? '' : ' <span class="mudo-2" title="regra gravada para um login que não existe mais no Supabase">sem login</span>'}</td>
          <td class="txt">${resumo(r, dados.areas)}</td>
          <td class="txt mudo-2">${fixo ? 'fixo' : propria ? 'própria' : 'padrão'}</td>
          <td>${u?.ultimoAcesso ? fmtData(u.ultimoAcesso.slice(0, 10)) : '–'}</td>
        </tr>`;
      }).join('');
      raiz.innerHTML = `<div class="grade">
        <div class="cartao">
          <div class="cartao-cabeca"><div><h3>Regra padrão</h3><span class="rotulo">para quem não tem regra própria</span></div>
            <button class="btn btn-p" data-padrao>Editar</button></div>
          <div class="cartao-corpo">${resumo(perm.padrao, dados.areas)}</div>
        </div>
        <div class="cartao">
          <div class="cartao-cabeca"><div><h3>Logins</h3><span class="rotulo">${emails.length} contas · clique para editar</span></div></div>
          <div class="tabela-envolve"><table class="tabela">
            <thead><tr><th class="txt">Login</th><th class="txt">Acesso</th><th class="txt">Regra</th><th>Último acesso</th></tr></thead>
            <tbody>${linhas}</tbody>
          </table></div>
          <div class="cartao-corpo mudo-2" style="font-size:12px">
            As contas vêm do login do Prisma Interno (Supabase). A regra é conferida no servidor a cada ação:
            o que a pessoa não pode ver não sai do servidor, e alteração sem permissão é ignorada.
          </div>
        </div>
      </div>`;
    };

    desenhar();
    const limpar = [
      delegar(raiz, 'click', 'tr[data-email]', (ev, el) => editar(el.dataset.email)),
      delegar(raiz, 'click', '[data-padrao]', () => editar(null)),
    ];
    return () => limpar.forEach((f) => f && f());
  },
};
