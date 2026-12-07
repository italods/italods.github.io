// Cópia de segurança do Sistema Veneza
// Toda semana (domingo, 23h) pede ao sistema
// uma cópia do banco e guarda na pasta
// "Cópias do Sistema Veneza" do Drive.
// Ficam as 12 últimas (3 meses).
//
// Projeto SEPARADO, com permissão só para a
// pasta que ele cria (veja appsscript.json).
// Troque COLE_AQUI_A_SENHA abaixo pela senha
// da linha "var SENHA" do script dos cupons.

var COPIA_SENHA_PROPRIA = "COLE_AQUI_A_SENHA";

var COPIA_ENDERECO =
  "https://ywpdngjtqostisqoehzi" +
  ".supabase.co" +
  "/functions/v1/copia";
var COPIA_PASTA =
  "Cópias do Sistema Veneza";
var COPIA_GUARDAR = 12;

function copiaSenha() {
  if (COPIA_SENHA_PROPRIA
      .indexOf("COLE_AQUI") < 0) {
    return COPIA_SENHA_PROPRIA;
  }
  if (typeof SENHA != "undefined" &&
      String(SENHA).indexOf("COLE_AQUI") < 0) {
    return SENHA;
  }
  throw new Error("Falta a senha: cole este " +
    "arquivo no mesmo projeto dos cupons, " +
    "ou preencha COPIA_SENHA_PROPRIA.");
}

// Só mexe na pasta que ele mesmo criou
// (permissão "drive.file" no appsscript.json).
// Usa a API do Drive direto, porque o DriveApp
// exige acesso ao Drive inteiro.
var DRIVE = "https://www.googleapis.com/drive/v3/files";

function drive(metodo, url, corpo) {
  var op = {
    method: metodo,
    headers: { Authorization: "Bearer " +
      ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };
  if (corpo) {
    op.contentType = "application/json";
    op.payload = JSON.stringify(corpo);
  }
  var r = UrlFetchApp.fetch(url, op);
  if (r.getResponseCode() >= 400) {
    throw new Error("Drive (" +
      r.getResponseCode() + "): " +
      r.getContentText().slice(0, 200));
  }
  var t = r.getContentText();
  return t ? JSON.parse(t) : {};
}

function copiaPasta() {
  var props =
    PropertiesService.getScriptProperties();
  var id = props.getProperty("pasta");
  if (id) {
    try {
      var f = drive("get", DRIVE + "/" + id +
        "?fields=id,trashed");
      if (!f.trashed) return id;
    } catch (e) { /* apagada: cria outra */ }
  }
  var nova = drive("post", DRIVE, {
    name: COPIA_PASTA,
    mimeType:
      "application/vnd.google-apps.folder"
  });
  props.setProperty("pasta", nova.id);
  return nova.id;
}

function enviarArquivo(pastaId, nome, blob) {
  var fronteira = "copiaveneza" + Date.now();
  var meta = JSON.stringify({
    name: nome, parents: [pastaId] });
  var inicio = "--" + fronteira + "\r\n" +
    "Content-Type: application/json; " +
    "charset=UTF-8\r\n\r\n" + meta +
    "\r\n--" + fronteira + "\r\n" +
    "Content-Type: application/gzip\r\n\r\n";
  var fim = "\r\n--" + fronteira + "--";
  var bytes = Utilities.newBlob(inicio)
    .getBytes()
    .concat(blob.getBytes())
    .concat(Utilities.newBlob(fim).getBytes());
  var r = UrlFetchApp.fetch(
    "https://www.googleapis.com/upload/" +
    "drive/v3/files?uploadType=multipart", {
    method: "post",
    contentType: "multipart/related; " +
      "boundary=" + fronteira,
    payload: bytes,
    headers: { Authorization: "Bearer " +
      ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (r.getResponseCode() >= 400) {
    throw new Error("Drive (" +
      r.getResponseCode() + "): " +
      r.getContentText().slice(0, 200));
  }
}

function instalarCopia() {
  var ts = ScriptApp.getProjectTriggers();
  for (var i = 0; i < ts.length; i++) {
    if (ts[i].getHandlerFunction() ==
        "fazerCopia") {
      ScriptApp.deleteTrigger(ts[i]);
    }
  }
  ScriptApp.newTrigger("fazerCopia")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(23).create();
  Logger.log("1. Domingo 23h ligado.");
  fazerCopia();
  Logger.log("Pronto: cópia semanal ligada.");
}

function fazerCopia() {
  var senha = copiaSenha();
  Logger.log("2. Pedindo a cópia...");
  var r = UrlFetchApp.fetch(COPIA_ENDERECO, {
    method: "post",
    contentType: "application/json",
    headers: { "x-cron": senha },
    payload: "{}",
    muteHttpExceptions: true
  });
  var cod = r.getResponseCode();
  if (cod >= 400) {
    throw new Error("O sistema recusou (" +
      cod + "): " +
      r.getContentText().slice(0, 200));
  }
  var blob = r.getBlob();
  Logger.log("3. Cópia recebida: " +
    Math.round(blob.getBytes().length
      / 1024) + " KB");
  var pasta = copiaPasta();
  var dia = Utilities.formatDate(new Date(),
    "America/Fortaleza", "yyyy-MM-dd");
  var nome = "copia-sistema-veneza-" + dia +
    ".json.gz";
  enviarArquivo(pasta, nome, blob);
  Logger.log("4. Guardada no Drive: " +
    COPIA_PASTA + "/" + nome);
  var lista = drive("get", DRIVE + "?q=" +
    encodeURIComponent("'" + pasta +
      "' in parents and trashed=false") +
    "&orderBy=createdTime%20desc" +
    "&fields=files(id)&pageSize=100");
  var arqs = lista.files || [];
  for (var n = COPIA_GUARDAR;
       n < arqs.length; n++) {
    drive("patch", DRIVE + "/" + arqs[n].id,
      { trashed: true });
  }
}
