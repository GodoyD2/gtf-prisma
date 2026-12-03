/**
 * Trading Floor: a sala do dia, do e-mail do Zoom para o site (03/12/2026).
 *
 * Roda no Google Apps Script da conta da BW (Google Workspace) que recebe os e-mails do Zoom do webinar
 * "Trading Floor - Sala ao Vivo". A cada 10 minutos procura os e-mails novos, tira deles o ID do webinar, o início e o
 * link de INSCRIÇÃO (…/webinar/register/WN_…) e manda só isso para /api/sala do site. O link de entrada pessoal
 * (…/w/<id>?tk=…) nunca sai da caixa: nada aqui lê, guarda ou envia esse link.
 *
 * Instalar (uma vez): script.google.com → Novo projeto → colar este arquivo → Configurações do projeto →
 * Propriedades do script: SALA_URL = https://<site>/api/sala e SALA_SEGREDO = o SALA_WEBHOOK_SECRET da Vercel →
 * rodar instalar() e aceitar as permissões (ler o Gmail e acessar a internet).
 */

var BUSCA = 'from:zoom.us subject:"Trading Floor" newer_than:3d -label:trading-floor-enviada';
var ROTULO = 'trading-floor-enviada';
var MESES = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };

/** Cria o gatilho de 10 em 10 minutos (e roda uma vez já). */
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'verificar') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('verificar').timeBased().everyMinutes(10).create();
  verificar();
}

/** Procura os e-mails do Zoom ainda não enviados e manda a sala de cada um para o site. */
function verificar() {
  var p = PropertiesService.getScriptProperties();
  var url = p.getProperty('SALA_URL'), segredo = p.getProperty('SALA_SEGREDO');
  if (!url || !segredo) throw new Error('Falta SALA_URL ou SALA_SEGREDO nas propriedades do script.');
  var rotulo = GmailApp.getUserLabelByName(ROTULO) || GmailApp.createLabel(ROTULO);
  GmailApp.search(BUSCA, 0, 20).forEach(function (fio) {
    var enviado = false;
    fio.getMessages().forEach(function (m) {
      var sala = lerLembrete({ assunto: m.getSubject(), texto: m.getPlainBody(), html: m.getBody(), recebido: m.getDate() });
      if (!sala) return;
      var r = UrlFetchApp.fetch(url, {
        method: 'post', contentType: 'application/json', payload: JSON.stringify(sala),
        headers: { Authorization: 'Bearer ' + segredo }, muteHttpExceptions: true,
      });
      if (r.getResponseCode() === 200) enviado = true;
      else console.error('sala: ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
    });
    if (enviado) fio.addLabel(rotulo);
  });
}

/**
 * Lê um e-mail do Zoom e devolve { webinar, inicio, inscricao } ou null. Pura (sem Gmail), para o teste em Node.
 * - webinar: o ID do webinar ("ID do webinar: 858 1128 3813", ou o número do link /w/ ou /j/).
 * - inicio: data e hora do texto ("3 dez. 2026 08:00", "Dec 3, 2026 08:00 AM"), no horário de São Paulo (UTC-3);
 *   sem data no texto, o dia em que o e-mail chegou, às 8h.
 * - inscricao: o link …/webinar/register/WN_…, sem nada depois do código.
 */
function lerLembrete(e) {
  var tudo = [e.assunto || '', e.texto || '', e.html || ''].join('\n');
  if (!/trading\s*floor/i.test(tudo)) return null;

  var ins = /https:\/\/([a-z0-9-]+\.)?zoom\.us\/webinar\/register\/(WN_[A-Za-z0-9_-]{6,})/i.exec(tudo);
  if (!ins) return null;
  var inscricao = 'https://' + (ins[1] || '').toLowerCase() + 'zoom.us/webinar/register/' + ins[2];

  var texto = (e.texto || '') + '\n' + String(e.html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  var id = /(?:ID d[oa] (?:webinar|reuni[aã]o)|Webinar ID|Meeting ID)\s*:?\s*([\d ]{9,15}\d)/i.exec(texto);
  var webinar = id ? id[1].replace(/\D/g, '') : '';
  if (!webinar) { var w = /zoom\.us\/[wj]\/(\d{9,12})/i.exec(tudo); webinar = w ? w[1] : ''; }
  if (!/^\d{9,12}$/.test(webinar)) return null;

  return { webinar: webinar, inicio: inicioDe(texto, e.recebido), inscricao: inscricao };
}

function inicioDe(texto, recebido) {
  var d, m, a, h = 8, min = 0, ampm = '';
  var pt = /(\d{1,2})(?:\s+de)?\s+([a-zç]{3})[a-zç]*\.?(?:\s+de)?\s+(\d{4})[,\s]+(?:às\s+)?(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(texto);
  var en = /([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})[,\s]+(?:at\s+)?(\d{1,2}):(\d{2})\s*(AM|PM)?/.exec(texto);
  if (pt && MESES[pt[2].toLowerCase()]) { d = +pt[1]; m = MESES[pt[2].toLowerCase()]; a = +pt[3]; h = +pt[4]; min = +pt[5]; ampm = pt[6] || ''; }
  else if (en && MESES[en[1].toLowerCase()]) { m = MESES[en[1].toLowerCase()]; d = +en[2]; a = +en[3]; h = +en[4]; min = +en[5]; ampm = en[6] || ''; }
  else {
    var r = new Date(recebido || Date.now());
    var sp = new Date(r.getTime() - 3 * 3600 * 1000); // o dia em São Paulo
    a = sp.getUTCFullYear(); m = sp.getUTCMonth() + 1; d = sp.getUTCDate();
  }
  if (/PM/i.test(ampm) && h < 12) h += 12;
  if (/AM/i.test(ampm) && h === 12) h = 0;
  return new Date(Date.UTC(a, m - 1, d, h + 3, min)).toISOString(); // São Paulo é UTC-3 o ano todo desde 2019
}
