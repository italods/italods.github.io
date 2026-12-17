// Coletor Veneza: leva os arquivos do coletor
// do Sistema Veneza para a pasta do Drive
// (o Google Drive do computador traz para o PC
// e o retaguarda do Diamante importa de lá).
//
// Fica no MESMO projeto dos cupons (usa a
// SENHA de lá). Cole este arquivo como
// "coletor.gs" e rode instalarColetor uma vez.
// A cada minuto pergunta ao sistema se há
// coleta para o Drive e grava o .txt na pasta
// "Coletor Veneza" (criada sozinha na raiz do
// Drive). Para usar outra pasta, cole o id dela
// em COLETOR_PASTA_ID.
// Linhas curtas de propósito (colar pelo
// celular quebrava as compridas).

var COLETOR_PASTA_ID = "";
var COLETOR_PASTA = "Coletor Veneza";

var COLETOR_RPC =
  "https://ywpdngjtqostisqoehzi" +
  ".supabase.co/rest/v1/rpc/";

// Chave pública (anon), a mesma do site.
var COLETOR_CHAVE =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9" +
  ".eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl" +
  "3cGRuZ2p0cW9zdGlzcW9laHppIiwicm9sZSI" +
  "6ImFub24iLCJpYXQiOjE3OTMyMzA4OTksImV" +
  "4cCI6MjEwODgwNjg5OX0.e3eqA44Ze_Nj1wk" +
  "xhqC7RGbGbk9-GmpJsCZLZuKU9qI";

// Rode esta uma vez
function instalarColetor() {
  var ts = ScriptApp.getProjectTriggers();
  for (var i = 0; i < ts.length; i++) {
    if (ts[i].getHandlerFunction() ==
        "enviarColetas") {
      ScriptApp.deleteTrigger(ts[i]);
    }
  }
  ScriptApp.newTrigger("enviarColetas")
    .timeBased().everyMinutes(1).create();
  Logger.log("1. A cada minuto: ligado.");
  enviarColetas();
  Logger.log("Pronto: pasta " +
    coletorPasta().getName());
}

function coletorSenha() {
  if (typeof SENHA == "undefined" ||
      String(SENHA).indexOf("COLE_AQUI") >= 0) {
    throw new Error("Falta a senha: cole " +
      "este arquivo no projeto dos cupons.");
  }
  return SENHA;
}

function coletorChamar(funcao, corpo) {
  var r = UrlFetchApp.fetch(
    COLETOR_RPC + funcao, {
    method: "post",
    contentType: "application/json",
    headers: {
      apikey: COLETOR_CHAVE,
      Authorization: "Bearer " + COLETOR_CHAVE
    },
    payload: JSON.stringify(corpo),
    muteHttpExceptions: true
  });
  var cod = r.getResponseCode();
  var t = r.getContentText();
  if (cod >= 400) {
    throw new Error("Sistema (" + cod +
      "): " + t.slice(0, 200));
  }
  return t ? JSON.parse(t) : null;
}

function coletorPasta() {
  if (COLETOR_PASTA_ID) {
    return DriveApp
      .getFolderById(COLETOR_PASTA_ID);
  }
  var props =
    PropertiesService.getScriptProperties();
  var id = props.getProperty("coletorPasta");
  if (id) {
    try {
      var p = DriveApp.getFolderById(id);
      if (!p.isTrashed()) return p;
    } catch (e) { /* apagada: acha/cria */ }
  }
  var it = DriveApp.getRootFolder()
    .getFoldersByName(COLETOR_PASTA);
  var pasta = it.hasNext() ? it.next() :
    DriveApp.createFolder(COLETOR_PASTA);
  props.setProperty("coletorPasta",
    pasta.getId());
  return pasta;
}

function enviarColetas() {
  var senha = coletorSenha();
  var lista = coletorChamar(
    "coletor_drive_pendentes",
    { senha: senha }) || [];
  if (!lista.length) return;
  var pasta = coletorPasta();
  for (var i = 0; i < lista.length; i++) {
    var c = lista[i];
    // Já gravou e não confirmou? Usa o mesmo.
    var ja = pasta.getFilesByName(c.arquivo);
    var arq = ja.hasNext() ? ja.next() :
      pasta.createFile(Utilities.newBlob(
        c.texto, "text/plain", c.arquivo));
    coletorChamar("coletor_drive_feito", {
      senha: senha, coleta: c.id,
      arquivo_drive: arq.getId()
    });
    Logger.log("No Drive: " + c.arquivo);
  }
}
