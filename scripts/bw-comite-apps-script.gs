/**
 * Prisma · Comitê BW
 *
 * Cole este arquivo UMA vez em script.google.com (Novo projeto), logado na conta da Brazil Wealth,
 * e rode a função `instalar` (o Google pede autorização de Drive, Documentos e Apresentações).
 *
 * O que ele faz, sozinho, de 15 em 15 minutos:
 *  - procura as anotações do Gemini e a transcrição das reuniões do Comitê dos últimos dias
 *    (documento do Google com "Gemini", "Anotações", "Transcrição" ou "Transcript" no nome e, no
 *    nome ou no texto, o Comitê);
 *  - copia o TEXTO de cada uma, com todas as abas, para a pasta "Prisma · Comitê BW" do Drive
 *    pessoal do Arthur (`AAAA-MM-DD anotacoes.txt`, `AAAA-MM-DD transcricao.txt`, com a data da
 *    reunião). A pasta é sincronizada no Mac do Prisma, que gera a carta a partir dela;
 *  - copia também, como texto, a apresentação do Comitê do mês, se houver
 *    (`AAAA-MM-DD apresentacao.txt`).
 *
 * Cada versão de documento é copiada uma vez. Nada aqui apaga, move ou altera documento original.
 */

const PASTA_ID = '1JtsBizBSpfM_wU7Rf5H_ygprrldMPZsW'; // "Prisma · Comitê BW", compartilhada com esta conta
const DIAS_PARA_TRAS = 10;

function instalar() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  DriveApp.getFolderById(PASTA_ID); // sem a pasta compartilhada com esta conta, para aqui com o erro
  ScriptApp.newTrigger('verificar').timeBased().everyMinutes(15).create();
  verificar();
}

function verificar() {
  const pasta = DriveApp.getFolderById(PASTA_ID);
  const props = PropertiesService.getScriptProperties();
  const feitos = JSON.parse(props.getProperty('feitos') || '{}');
  const desde = new Date(Date.now() - DIAS_PARA_TRAS * 86400000).toISOString();
  const q = `mimeType = 'application/vnd.google-apps.document' and modifiedDate > '${desde}' and trashed = false`
    + ` and (title contains 'Gemini' or title contains 'Anota' or title contains 'Transcri' or title contains 'Notes')`;
  const docs = DriveApp.searchFiles(q);
  const datas = {};
  while (docs.hasNext()) {
    const f = docs.next();
    const nome = f.getName();
    const versao = f.getId() + '@' + f.getLastUpdated().getTime();
    if (feitos[versao]) continue;
    const texto = textoDoDocumento_(f.getId());
    if (texto.length < 500) continue; // o Gemini ainda está escrevendo
    if (!doComite_(nome, texto)) { feitos[versao] = 'fora'; continue; }
    const data = dataDe_(nome, f.getDateCreated());
    const tipo = /transcri/i.test(nome) ? 'transcricao' : 'anotacoes';
    gravar_(pasta, `${data} ${tipo}.txt`, `${nome}\n${f.getUrl()}\n\n${texto}`);
    feitos[versao] = data;
    datas[data] = true;
  }
  Object.keys(datas).forEach(d => apresentacao_(pasta, d));
  props.setProperty('feitos', JSON.stringify(feitos));
}

// Reunião do Comitê: o nome diz, ou o texto fala do Comitê e de carta, alocação ou score.
function doComite_(nome, texto) {
  const sem = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/comit/.test(sem(nome))) return true;
  const t = sem(texto);
  return /comite/.test(t) && /(carta macro|carta|aloca|score)/.test(t);
}

// Texto de todas as abas (as anotações do Gemini trazem a transcrição numa aba própria).
function textoDoDocumento_(id) {
  const doc = DocumentApp.openById(id);
  const partes = [];
  const ler = tabs => tabs.forEach(t => {
    try { partes.push(`## ${t.getTitle()}\n${t.asDocumentTab().getBody().getText()}`); } catch (e) {}
    try { ler(t.getChildTabs()); } catch (e) {}
  });
  try { ler(doc.getTabs()); } catch (e) {}
  if (!partes.length) partes.push(doc.getBody().getText());
  return partes.join('\n\n').trim();
}

function apresentacao_(pasta, data) {
  const desde = new Date(Date.now() - 20 * 86400000).toISOString();
  const it = DriveApp.searchFiles(`mimeType = 'application/vnd.google-apps.presentation' and trashed = false and modifiedDate > '${desde}' and (title contains 'Comit' or title contains 'comit')`);
  let melhor = null;
  while (it.hasNext()) {
    const f = it.next();
    if (!melhor || f.getLastUpdated() > melhor.getLastUpdated()) melhor = f;
  }
  if (!melhor) return;
  const linhas = [];
  SlidesApp.openById(melhor.getId()).getSlides().forEach((s, i) => {
    const partes = [];
    s.getShapes().forEach(sh => { try { const t = sh.getText().asString().trim(); if (t) partes.push(t); } catch (e) {} });
    s.getTables().forEach(tb => {
      for (let r = 0; r < tb.getNumRows(); r++) {
        const cel = [];
        for (let c = 0; c < tb.getNumColumns(); c++) { try { cel.push(tb.getCell(r, c).getText().asString().trim()); } catch (e) {} }
        partes.push(cel.join(' | '));
      }
    });
    if (partes.length) linhas.push(`--- Slide ${i + 1}\n${partes.join('\n')}`);
  });
  gravar_(pasta, `${data} apresentacao.txt`, `${melhor.getName()}\n${melhor.getUrl()}\n\n${linhas.join('\n\n')}`);
}

function dataDe_(nome, criado) {
  const m = nome.match(/(\d{4})[\/-](\d{2})[\/-](\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return Utilities.formatDate(criado, 'America/Sao_Paulo', 'yyyy-MM-dd');
}

function gravar_(pasta, nome, conteudo) {
  const it = pasta.getFilesByName(nome);
  if (it.hasNext()) it.next().setContent(conteudo);
  else pasta.createFile(nome, conteudo, MimeType.PLAIN_TEXT);
}
