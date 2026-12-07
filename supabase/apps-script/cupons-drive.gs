// Cupons Veneza: manda os cupons do Drive
// para o Sistema Veneza.
// Fica em script.google.com, na conta da loja.
// A cada 5 min pergunta ao sistema se é hora
// (19h-23h59 ou depois do botão "Buscar no
// Drive agora") e manda os PDFs ainda não lidos.
// Linhas curtas de propósito: colar pelo celular
// quebrava as linhas compridas.
// No repositório a SENHA fica sem o valor real.

var PASTA_ID =
  "1fma2nwOge_m3ePOs7GQZDyk8JSS73aek";

var ENDERECO =
  "https://ywpdngjtqostisqoehzi" +
  ".supabase.co" +
  "/functions/v1/cupons-drive";

var SENHA = "COLE_AQUI_A_SENHA";

var CAIXAS = [
  { id: "caixa1", curto: "Caixa 1",
    terminal: "1" },
  { id: "caixa2", curto: "Caixa 2",
    terminal: "3" }
];

// Rode esta uma vez
function instalar() {
  var ts = ScriptApp.getProjectTriggers();
  for (var i = 0; i < ts.length; i++) {
    ScriptApp.deleteTrigger(ts[i]);
  }
  ScriptApp.newTrigger("verificar")
    .timeBased().everyMinutes(5).create();
  if (typeof fazerCopia == "function") {
    ScriptApp.newTrigger("fazerCopia")
      .timeBased()
      .onWeekDay(ScriptApp.WeekDay.SUNDAY)
      .atHour(23).create();
  }
  verificar();
  Logger.log("Pronto: envio ligado.");
}

function chamar(corpo) {
  corpo.caixas = CAIXAS;
  var r = UrlFetchApp.fetch(ENDERECO, {
    method: "post",
    contentType: "application/json",
    headers: { "x-cron": SENHA },
    payload: JSON.stringify(corpo),
    muteHttpExceptions: true
  });
  var j = {};
  try {
    j = JSON.parse(r.getContentText());
  } catch (e) {
    j = {};
  }
  var cod = r.getResponseCode();
  if (cod >= 400 || j.erro) {
    throw new Error(j.erro || ("Erro " + cod));
  }
  return j;
}

function verificar() {
  var dia = 24 * 3600 * 1000;
  var desde = new Date(Date.now() - 40 * dia);
  var lista = [];
  var pasta = DriveApp.getFolderById(PASTA_ID);
  var arqs = pasta.getFilesByType(MimeType.PDF);
  while (arqs.hasNext()) {
    var f = arqs.next();
    if (f.getLastUpdated() > desde) {
      lista.push({
        id: f.getId(),
        nome: f.getName(),
        modificado:
          f.getLastUpdated().toISOString(),
        tamanho: f.getSize()
      });
    }
  }
  var r = chamar({
    acao: "verificar", arquivos: lista
  });
  if (!r.rodar) return;
  var pedir = r.pedir || [];
  for (var k = 0; k < pedir.length; k++) {
    var a = DriveApp.getFileById(pedir[k]);
    var bytes = a.getBlob().getBytes();
    chamar({
      acao: "pdf",
      arquivo_id: pedir[k],
      nome: a.getName(),
      modificado:
        a.getLastUpdated().toISOString(),
      pdf: Utilities.base64Encode(bytes)
    });
  }
}

// ---------- Cópia de segurança ----------
// Toda semana (domingo, 23h) pede ao sistema
// uma cópia do banco e guarda na pasta
// "Cópias do Sistema Veneza" do Drive.
// Ficam as 12 últimas (3 meses).
// Para ligar: cole este bloco no fim do
// script e rode instalarCopia uma vez.

var ENDERECO_COPIA =
  "https://ywpdngjtqostisqoehzi" +
  ".supabase.co" +
  "/functions/v1/copia";
var PASTA_COPIAS =
  "Cópias do Sistema Veneza";
var GUARDAR = 12;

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
  fazerCopia();
  Logger.log("Pronto: cópia semanal ligada.");
}

function fazerCopia() {
  var r = UrlFetchApp.fetch(ENDERECO_COPIA, {
    method: "post",
    contentType: "application/json",
    headers: { "x-cron": SENHA },
    payload: "{}",
    muteHttpExceptions: true
  });
  if (r.getResponseCode() >= 400) {
    throw new Error("Cópia falhou: " +
      r.getContentText().slice(0, 200));
  }
  var it = DriveApp.getFoldersByName(
    PASTA_COPIAS);
  var pasta = it.hasNext() ? it.next() :
    DriveApp.createFolder(PASTA_COPIAS);
  var dia = Utilities.formatDate(new Date(),
    "America/Fortaleza", "yyyy-MM-dd");
  var nome = "copia-sistema-veneza-" + dia +
    ".json.gz";
  pasta.createFile(
    r.getBlob().setName(nome));
  var arqs = [];
  var fs = pasta.getFiles();
  while (fs.hasNext()) arqs.push(fs.next());
  arqs.sort(function (a, b) {
    return b.getDateCreated() -
      a.getDateCreated();
  });
  for (var k = GUARDAR; k < arqs.length; k++) {
    arqs[k].setTrashed(true);
  }
  Logger.log("Cópia salva: " + nome);
}
