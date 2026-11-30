/**
 * Prisma · Comitê BW
 *
 * Cole este arquivo UMA vez em script.google.com, logado na conta da Brazil Wealth,
 * e rode a função `instalar` (o Google pede autorização de Drive e Documentos).
 *
 * O que ele faz, sozinho, de 30 em 30 minutos:
 *  - procura as anotações do Gemini das reuniões do Comitê de Investimentos
 *    (documento com "Comitê" ou "Comite" no nome e "Gemini" ou "Anotações" ou "Notes");
 *  - copia o TEXTO de cada uma, uma vez só, para a pasta "Prisma · Comitê BW"
 *    (`AAAA-MM-DD comite.txt`, com a data da reunião);
 *  - copia também, como texto, a apresentação do Comitê do mês, se houver
 *    (`AAAA-MM-DD apresentacao.txt`).
 *
 * A pasta é compartilhada (leitor) com o e-mail pessoal abaixo. Nesse e-mail, adicione
 * a pasta ao "Meu Drive" (atalho) uma vez: é por ela que o Mac do Prisma lê.
 * Nada aqui apaga, move ou altera documento original.
 */

const PASTA = 'Prisma · Comitê BW';
const COMPARTILHAR_COM = 'arthurgodoybezerra@gmail.com';
const DIAS_PARA_TRAS = 10;

function instalar() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('verificar').timeBased().everyMinutes(30).create();
  pasta_();
  verificar();
}

function pasta_() {
  const it = DriveApp.getFoldersByName(PASTA);
  const p = it.hasNext() ? it.next() : DriveApp.createFolder(PASTA);
  const leitores = p.getViewers().map(u => u.getEmail()).concat(p.getEditors().map(u => u.getEmail()));
  if (leitores.indexOf(COMPARTILHAR_COM) < 0) p.addViewer(COMPARTILHAR_COM);
  return p;
}

function verificar() {
  const props = PropertiesService.getScriptProperties();
  const feitos = JSON.parse(props.getProperty('feitos') || '{}');
  const desde = new Date(Date.now() - DIAS_PARA_TRAS * 86400000).toISOString();
  const q = `mimeType = 'application/vnd.google-apps.document' and modifiedDate > '${desde}' and trashed = false`
    + ` and (title contains 'Comitê' or title contains 'Comite' or title contains 'comitê' or title contains 'comite')`;
  const docs = DriveApp.searchFiles(q);
  const pasta = pasta_();
  while (docs.hasNext()) {
    const f = docs.next();
    const nome = f.getName();
    if (!/gemini|anota|notes/i.test(nome)) continue;
    const versao = f.getId() + '@' + f.getLastUpdated().getTime();
    if (feitos[versao]) continue;
    const texto = DocumentApp.openById(f.getId()).getBody().getText();
    if (texto.length < 500) continue; // o Gemini ainda está escrevendo
    const data = dataDe_(nome, f.getDateCreated());
    gravar_(pasta, `${data} comite.txt`, `${nome}\n${f.getUrl()}\n\n${texto}`);
    feitos[versao] = data;
    apresentacao_(pasta, data);
  }
  props.setProperty('feitos', JSON.stringify(feitos));
}

function apresentacao_(pasta, data) {
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const d = new Date(data + 'T12:00:00');
  const alvos = [meses[d.getMonth()], meses[(d.getMonth() + 1) % 12]];
  const it = DriveApp.searchFiles(`mimeType = 'application/vnd.google-apps.presentation' and trashed = false and (title contains 'Comite' or title contains 'Comitê')`);
  let melhor = null;
  while (it.hasNext()) {
    const f = it.next();
    if (!alvos.some(m => f.getName().indexOf(m) >= 0)) continue;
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
