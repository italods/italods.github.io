// Vendas do SGC: manda os relatórios de
// itens vendidos do SGC (sistema antigo)
// da pasta "Vendas-Mes-a-Mes" para o
// Sistema Veneza. Rode à mão (uma vez, ou
// de novo quando puser PDFs novos na pasta).
// Fica no MESMO projeto dos cupons: usa a
// SENHA de lá (cupons-drive.gs).
// Linhas curtas de propósito (celular).

var SGC_PASTA_ID =
  "1vGwZaddkKKLiLwgHCHJ7s3lwI5wXiJSj";

var SGC_ENDERECO =
  "https://ywpdngjtqostisqoehzi" +
  ".supabase.co" +
  "/functions/v1/sgc-vendas";

// Até 2 MB (os PDFs de um mês têm ~150 KB)
var SGC_MAX = 2 * 1024 * 1024;

function chamarSgc(corpo) {
  var r = UrlFetchApp.fetch(SGC_ENDERECO, {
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
    j = { erro: r.getContentText() };
  }
  if (r.getResponseCode() >= 400 || j.erro) {
    throw new Error(j.erro ||
      ("Erro " + r.getResponseCode()));
  }
  return j;
}

// Rode esta. Só manda o que ainda não foi lido.
function enviarVendasSGC() {
  enviarSgc_(false);
}

// Lê todos de novo (se eu pedir)
function refazerVendasSGC() {
  enviarSgc_(true);
}

function enviarSgc_(refazer) {
  var pasta = DriveApp.getFolderById(SGC_PASTA_ID);
  var arqs = pasta.getFilesByType(MimeType.PDF);
  var lista = [];
  while (arqs.hasNext()) {
    var f = arqs.next();
    if (f.getSize() > SGC_MAX) continue;
    lista.push({
      id: f.getId(),
      nome: f.getName(),
      modificado:
        f.getLastUpdated().toISOString(),
      tamanho: f.getSize()
    });
  }
  var r = chamarSgc({
    acao: "verificar", arquivos: lista,
    refazer: refazer
  });
  var pedir = r.pedir || [];
  Logger.log(lista.length + " PDFs na pasta, " +
    pedir.length + " para ler.");
  var inicio = Date.now();
  for (var k = 0; k < pedir.length; k++) {
    if (Date.now() - inicio > 300000) {
      Logger.log("Tempo acabando: rode de " +
        "novo para continuar.");
      return;
    }
    var a = DriveApp.getFileById(pedir[k]);
    try {
      var res = chamarSgc({
        acao: "pdf",
        arquivo_id: pedir[k],
        nome: a.getName(),
        modificado:
          a.getLastUpdated().toISOString(),
        pdf: Utilities.base64Encode(
          a.getBlob().getBytes())
      });
      Logger.log(a.getName() + ": " +
        res.situacao +
        (res.meses ? " (" + res.meses + ")" : ""));
    } catch (e) {
      Logger.log(a.getName() + ": ERRO " + e);
    }
  }
  Logger.log("Pronto.");
}
