/* Fotos da manchete. Os temas vêm do catálogo da redação. Cada álbum corresponde
 * aos arquivos em fotos/rodizio e aos respectivos créditos em creditos-fotograficos.html. */
(function (raiz) {
  'use strict';
  const FS = raiz.FotosSite;
  if (!FS) return;
  const volumes = {
    'aviacao': 5,
    'b3': 4,
    'banco-brasil': 2,
    'banco-central': 2,
    'cafe': 3,
    'campo': 3,
    'carga': 6,
    'celulose': 1,
    'china': 2,
    'chips': 3,
    'congresso': 5,
    'construcao': 4,
    'dolar': 3,
    'emprego': 1,
    'escritorios': 10,
    'euro': 3,
    'fabrica': 6,
    'fed': 3,
    'financeiro': 10,
    'gado': 2,
    'governo': 6,
    'itaipu': 3,
    'justica': 4,
    'manhattan': 7,
    'metal': 2,
    'mina': 4,
    'moedas': 1,
    'nasdaq': 2,
    'pagamentos': 1,
    'paulista': 15,
    'plataforma': 6,
    'refinaria': 2,
    'russia': 1,
    'saude': 2,
    'servidores': 7,
    'supermercado': 2,
    'toquio': 7,
    'trabalho': 5,
    'transmissao': 3,
    'trilhos': 2,
    'vento': 3,
    'wall': 2,
    'washington': 3
  };
  const albuns = {};
  for (const [nome, n] of Object.entries(volumes)) {
    albuns[nome] = Array.from({ length:n }, (_, i) => 'rodizio/' + nome + '-' + String(i + 1).padStart(2, '0'));
  }
  const temas = new Map();
  function associar(ids, grupos, apoio = '') {
    const chaves = ids.split(' ');
    const fotos = grupos.split(' ').flatMap(g => albuns[g] || []);
    for (const id of chaves) temas.set(id, { fotos, apoio: [...chaves, ...apoio.split(' ')] });
  }
  associar('bolsa bolsa-alta bolsa-queda', 'b3 financeiro', 'sao-paulo mercados');
  associar('mercados tempestade', 'financeiro manhattan', 'bolsa');
  associar('wall-street wall-street-placa', 'manhattan nasdaq wall', 'mercados');
  associar('fed', 'fed', 'dolar wall-street');
  associar('casa-branca eleicoes-eua', 'washington', 'dolar');
  associar('dolar dolar-nota cambio', 'dolar', 'real mercados');
  associar('copom', 'banco-central moedas', 'real brasilia balancos');
  associar('real impostos proventos', 'moedas', 'balancos bancos');
  associar('pagamentos', 'pagamentos moedas', 'bancos');
  associar('bancos bancos-predio', 'escritorios paulista banco-brasil', 'pagamentos corporativo');
  associar('balancos negocios corporativo', 'escritorios financeiro trabalho', 'sao-paulo');
  associar('sao-paulo sao-paulo-noite', 'paulista', 'bancos-predio');
  associar('brasilia tres-poderes', 'governo congresso', 'copom');
  associar('congresso', 'congresso', 'brasilia tres-poderes');
  associar('justica', 'justica', 'brasilia');
  associar('petroleo plataforma', 'plataforma refinaria', 'petroleiro gas');
  associar('petroleiro gas combustivel', 'refinaria plataforma', 'petroleo');
  associar('minerio mineracao', 'mina', 'ferrovia industria');
  associar('siderurgia', 'metal', 'minerio industria');
  associar('energia', 'transmissao itaipu', 'hidreletrica eolica');
  associar('hidreletrica', 'itaipu', 'energia');
  associar('eolica', 'vento', 'energia');
  associar('agro colheita soja', 'campo', 'atividade');
  associar('cafe', 'cafe', 'agro colheita');
  associar('gado', 'gado', 'agro');
  associar('conteineres', 'carga', 'atividade');
  associar('ferrovia', 'trilhos', 'conteineres');
  associar('saude', 'saude', 'corporativo');
  associar('celulose', 'celulose', 'industria');
  associar('atividade', 'carga paulista', 'industria');
  associar('industria', 'fabrica', 'atividade');
  associar('chips datacenter telecom', 'chips servidores', 'corporativo');
  associar('inflacao supermercado varejo', 'supermercado', 'pagamentos real');
  associar('construcao', 'construcao', 'sao-paulo');
  associar('emprego', 'emprego trabalho escritorios', 'atividade');
  associar('aviacao', 'aviacao', 'industria');
  associar('china china-noite', 'china', 'mercados');
  associar('japao', 'toquio', 'mercados');
  associar('europa', 'euro', 'mercados');
  associar('russia', 'russia', 'mercados');

  const catalogo = new Set(FS.IDS);
  const acervo = new Set([...catalogo, ...Object.values(albuns).flat()]);
  const gerais = ['bolsa', 'sao-paulo', 'corporativo', 'balancos', 'bancos-predio'];
  const expandir = ids => [...new Set(ids.filter(id => catalogo.has(id)).flatMap(id => [id, ...(temas.get(id)?.fotos || [])]))];
  const chave = 'prisma.fotos.recentes.v1';
  let recentes = [];
  try {
    const dados = JSON.parse(raiz.localStorage.getItem(chave));
    if (Array.isArray(dados)) recentes = dados.filter(id => acervo.has(id)).slice(-96);
  } catch { /* Em navegação restrita, o histórico fica só em memória. */ }

  function escolher(opcoes, usadas = new Set()) {
    const ids = opcoes.filter(id => catalogo.has(id));
    const principal = ids[0] || 'bolsa';
    const grupo = temas.get(principal);
    // Uma tela de alta nunca substitui a de queda, nem o inverso.
    const evitar = id => (id === 'bolsa-alta' || id === 'bolsa-queda') && id !== principal;
    const primarias = expandir([principal]);
    const apoio = expandir(grupo?.apoio || ids.slice(1, 3)).filter(id => !evitar(id));
    const neutras = expandir(gerais);
    const livres = lista => lista.filter(id => !usadas.has(id));
    const sortear = lista => lista[Math.floor(Math.random() * lista.length)];
    function buscar(lista, intervalo) {
      const vagas = livres(lista);
      const ineditas = vagas.filter(id => !recentes.includes(id));
      if (ineditas.length) return sortear(ineditas);
      return recentes.slice(0, -intervalo).find(id => vagas.includes(id));
    }
    // Esgota as imagens específicas antes de abrir para temas relacionados.
    // Uma pauta recorrente de acervo pequeno pode recorrer à fotografia financeira.
    const foto = buscar(primarias, 24) || buscar(apoio, 24) || buscar(primarias, 12) || buscar(apoio, 12)
      || buscar(neutras, 12) || recentes.find(id => neutras.includes(id) && !usadas.has(id)) || 'bolsa';
    recentes = [...recentes.filter(id => id !== foto), foto].slice(-96);
    try { raiz.localStorage.setItem(chave, JSON.stringify(recentes)); } catch { /* memória */ }
    return foto;
  }

  function ligar(slides) {
    const imgs = slides.map(s => s.querySelector('.hn-arte img'));
    if (imgs.some(img => !img) || raiz.navigator?.connection?.saveData) return;
    const n = imgs.length;
    const vistos = new Set([0]);
    const pendentes = new Set();
    const renovar = new Set();
    let atual = 0;
    let ativo = true;
    async function preparar(k) {
      const img = imgs[k];
      const usadas = new Set([...imgs.map(el => el.dataset.foto), ...pendentes]);
      const foto = escolher(img.dataset.temas.split(' '), usadas);
      pendentes.add(foto);
      const nova = new raiz.Image();
      nova.fetchPriority = 'low';
      nova.src = '/research/fotos/' + foto + '.jpg';
      try {
        // O slide que acabou de sair ainda fica visível durante a transição de 550 ms.
        await Promise.all([nova.decode(), new Promise(resolve => setTimeout(resolve, 600))]);
        if (!ativo || k === atual || !img.isConnected || !img.closest('[inert]')) return;
        img.src = nova.src;
        img.dataset.foto = foto;
      } catch { /* Rede lenta ou imagem indisponível: conserva a foto anterior. */ }
      finally { pendentes.delete(foto); }
    }
    return {
      mostrar(k) {
        const avanco = k === (atual + 1) % n;
        atual = k;
        vistos.add(k);
        if (!avanco) return;
        if (vistos.size === n && k === n - 1) {
          vistos.clear();
          imgs.forEach((_, i) => renovar.add(i));
        }
        const proxima = (k + 1) % n;
        if (renovar.delete(proxima)) preparar(proxima);
      },
      desligar() { ativo = false; }
    };
  }
  raiz.PrismaRodizio = { escolher, ligar, albuns, expandir };
})(typeof globalThis !== 'undefined' ? globalThis : window);
