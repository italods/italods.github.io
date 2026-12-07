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
// (permissão "drive.file" no appsscript.json)
function copiaPasta() {
  var props =
    PropertiesService.getScriptProperties();
  var id = props.getProperty("pasta");
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (e) { /* apagada: cria outra */ }
  }
  var p = DriveApp.createFolder(COPIA_PASTA);
  props.setProperty("pasta", p.getId());
  return p;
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
  pasta.createFile(blob.setName(nome));
  Logger.log("4. Guardada no Drive: " +
    COPIA_PASTA + "/" + nome);
  var arqs = [];
  var fs = pasta.getFiles();
  while (fs.hasNext()) arqs.push(fs.next());
  arqs.sort(function (a, b) {
    return b.getDateCreated() -
      a.getDateCreated();
  });
  for (var k = COPIA_GUARDAR;
       k < arqs.length; k++) {
    arqs[k].setTrashed(true);
  }
}
