/*
 * Supermercado Veneza — manda os cupons do Diamante da pasta do Drive para o Sistema Veneza.
 *
 * Fica em script.google.com, na conta Google da loja (a dona da pasta). A cada 5 minutos ele
 * pergunta ao sistema se é hora (das 19h às 23h59, ou logo depois do botão "Buscar no Drive agora")
 * e manda só os PDFs que o sistema ainda não leu. Ele só lê a pasta: não apaga nem muda nada.
 *
 * Instalar: colar tudo, trocar a SENHA (o Claude manda o arquivo já com ela), salvar,
 * escolher a função "instalar" e clicar em Executar. Na primeira vez o Google pede autorização.
 * NUNCA colocar a senha verdadeira neste arquivo do repositório (ele é público).
 */
var PASTA_ID = "1fma2nwOge_m3ePOs7GQZDyk8JSS73aek";
var ENDERECO = "https://ywpdngjtqostisqoehzi.supabase.co/functions/v1/cupons-drive";
var SENHA = "COLE_AQUI_A_SENHA";
// Caixas do sistema e o terminal do Diamante de cada um (igual ao sistema/config.js)
var CAIXAS = [
  { id: "caixa1", curto: "Caixa 1", terminal: "1" },
  { id: "caixa2", curto: "Caixa 2", terminal: "3" }
];

// Rode esta uma vez: liga a verificação a cada 5 minutos e já faz a primeira
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("verificar").timeBased().everyMinutes(5).create();
  verificar();
  Logger.log("Pronto: o envio automático dos cupons está ligado.");
}

function chamar(corpo) {
  corpo.caixas = CAIXAS;
  var r = UrlFetchApp.fetch(ENDERECO, {
    method: "post", contentType: "application/json", headers: { "x-cron": SENHA },
    payload: JSON.stringify(corpo), muteHttpExceptions: true
  });
  var j = {};
  try { j = JSON.parse(r.getContentText()); } catch (e) { j = {}; }
  if (r.getResponseCode() >= 400 || j.erro) throw new Error(j.erro || ("O sistema respondeu " + r.getResponseCode()));
  return j;
}

function verificar() {
  var desde = new Date(Date.now() - 40 * 24 * 3600 * 1000);
  var lista = [];
  var arquivos = DriveApp.getFolderById(PASTA_ID).getFilesByType(MimeType.PDF);
  while (arquivos.hasNext()) {
    var f = arquivos.next();
    if (f.getLastUpdated() > desde) {
      lista.push({ id: f.getId(), nome: f.getName(), modificado: f.getLastUpdated().toISOString(), tamanho: f.getSize() });
    }
  }
  var r = chamar({ acao: "verificar", arquivos: lista });
  if (!r.rodar) return;
  (r.pedir || []).forEach(function (id) {
    var arq = DriveApp.getFileById(id);
    chamar({
      acao: "pdf", arquivo_id: id, nome: arq.getName(), modificado: arq.getLastUpdated().toISOString(),
      pdf: Utilities.base64Encode(arq.getBlob().getBytes())
    });
  });
}
