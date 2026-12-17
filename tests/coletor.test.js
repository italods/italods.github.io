// Testes do coletor de código de barras. Produtos inventados. Rodar com: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../sistema/js/coletor.js");
const P = require("../sistema/js/prateleira.js");

const ix = P.indice([
  { codigo: 101, descricao: "SHAMPOO TESTE 200ML", ean: "7891234567890", preco_centavos: 1490 },
  { codigo: 102, descricao: "ARROZ TESTE 5KG", ean: "07890000000012", preco_centavos: 2590 },
  { codigo: 7, descricao: "BANANA KG", ean: "", preco_centavos: 590 }
]);

test("acha pelo código de barras (com ou sem zeros) e pelo código do Diamante", () => {
  assert.equal(C.achar(ix, "7891234567890").codigo, 101);
  assert.equal(C.achar(ix, "7890000000012").codigo, 102);
  assert.equal(C.achar(ix, " 0007890000000012 ").codigo, 102);
  assert.equal(C.achar(ix, "7").codigo, 7);
  assert.equal(C.achar(ix, "7899999000017"), null);
  assert.equal(C.achar(ix, ""), null);
});

test("bipar soma na mesma linha, que sobe para o topo; desconhecido fica pelo código", () => {
  let c = C.novaColeta("  Balanço perfumaria ", "balanco", "soma", new Date(2026, 11, 7, 10, 12));
  assert.equal(c.nome, "Balanço perfumaria");
  c = C.adicionar(c, "7891234567890", C.achar(ix, "7891234567890")).coleta;
  c = C.adicionar(c, "7890000000012", C.achar(ix, "7890000000012"), 2).coleta;
  c = C.adicionar(c, "7899999000017", null).coleta;
  const r = C.adicionar(c, "7891234567890", C.achar(ix, "7891234567890"));
  c = r.coleta;
  assert.equal(r.item.qtd, 2);
  assert.deepEqual(c.itens.map((i) => i.codigo), [101, null, 102]);
  assert.deepEqual(C.resumo(c), { produtos: 3, unidades: 5, desconhecidos: 1, semFoto: 1 });
  c = C.anotar(c, "e7899999000017", { foto: "data:..." });
  assert.equal(C.resumo(c).semFoto, 0);
  c = C.mudarQtd(c, "c102", 0.5);
  assert.equal(c.itens[2].qtd, 0.5);
  c = C.mudarQtd(c, "c102", 0);
  assert.equal(c.itens.length, 2);
  c = C.remover(c, "e7899999000017");
  assert.deepEqual(c.itens.map((i) => i.codigo), [101]);
});

test("quantidade digitada", () => {
  assert.equal(C.lerQtd("3"), 3);
  assert.equal(C.lerQtd("1,5"), 1.5);
  assert.equal(C.lerQtd("0,250"), 0.25);
  assert.equal(C.lerQtd("1.200"), 1200);
  assert.equal(C.lerQtd("0"), null);
  assert.equal(C.lerQtd("abc"), null);
  assert.equal(C.qtdTexto(1.5), "1,5");
});

test("arquivo TXT no formato do coletor do Diamante e nome do arquivo", () => {
  let c = C.novaColeta("Balanço perfumaria", "balanco", "soma", new Date(2026, 11, 7, 10, 12));
  c = C.adicionar(c, "7891234567890", C.achar(ix, "7891234567890"), 70).coleta;
  c = C.adicionar(c, "7", C.achar(ix, "7"), 1.25).coleta;        // sem código de barras: código do Diamante
  c = C.adicionar(c, "07890000000012", C.achar(ix, "07890000000012"), 7).coleta;
  c = C.adicionar(c, "7899999000017", null, 3).coleta;            // fora do cadastro: vai pelo código bipado
  assert.equal(C.txt(c),
    "07891234567890;70,0000\r\n" +
    "00000000000007;1,2500\r\n" +
    "07890000000012;7,0000\r\n" +
    "07899999000017;3,0000\r\n");
  assert.equal(C.txt(C.novaColeta("vazia")), "");
  assert.equal(C.nomeArquivo(c, new Date(2026, 10, 15, 15, 3, 19)), "balanco-perfumaria-15112026_150319.txt");
  assert.equal(C.nomeArquivo({ nome: "Bala" }, new Date(2026, 0, 2, 8, 5, 9)), "bala-02012026_080509.txt");
  const b = C.paraBanco(c);
  assert.equal(b.produtos, 4);
  assert.equal(b.unidades, 81.25);
  assert.ok(!("foto" in b.itens[0]));
  assert.ok(!("drive_pedido" in b));
  const d = C.paraBanco(c, { drive: true, quando: new Date(2026, 10, 15, 15, 3, 19) });
  assert.equal(d.drive_pedido, true);
  assert.equal(d.arquivo_nome, "balanco-perfumaria-15112026_150319.txt");
  assert.equal(d.arquivo_texto, C.txt(c));
});

test("quantidade com 4 casas sem erro de arredondamento", () => {
  assert.equal(C.qtd4(70), "70,0000");
  assert.equal(C.qtd4(0.1 + 0.2), "0,3000");
  assert.equal(C.qtd4(1.005), "1,0050");
  assert.equal(C.qtd4(12.345), "12,3450");
  assert.equal(C.codigo14({ ean: "78921481" }), "00000078921481");
  assert.equal(C.codigo14({ ean: "", codigo: 1202 }), "00000000001202");
});

test("mesmas linhas do exemplo do Diamante", () => {
  let c = C.novaColeta("bala");
  [["78921481", 70], ["7899320355258", 7], ["7896009765346", 15]].forEach(([e, q]) => { c = C.adicionar(c, e, null, q).coleta; });
  assert.equal(C.txt(c), "00000078921481;70,0000\r\n07899320355258;7,0000\r\n07896009765346;15,0000\r\n");
});

test("situação no Drive", () => {
  assert.equal(C.situacaoDrive({ drive_em: "2026-12-15T18:00:00Z", drive_pedido: true }), "no_drive");
  assert.equal(C.situacaoDrive({ drive_em: null, drive_pedido: true }), "indo");
  assert.equal(C.situacaoDrive({ drive_em: null, drive_pedido: false }), "fora");
});

// Script do Google (supabase/apps-script/coletor.gs) rodando com o Drive e o UrlFetch simulados
test("script do Drive: grava cada arquivo na pasta e confirma; não duplica se já gravou", () => {
  const fs = require("node:fs"), vm = require("node:vm");
  const src = fs.readFileSync(__dirname + "/../supabase/apps-script/coletor.gs", "utf8");
  const anon = fs.readFileSync(__dirname + "/../sistema/config.js", "utf8").match(/SUPABASE_ANON_KEY: "([^"]*)"/)[1];
  assert.ok(src.split("\n").every((l) => l.length <= 60), "linhas curtas para colar pelo celular");
  const chamadas = [], arquivos = { "bala-15112026_150319.txt": "IdJaExistente123" };
  let fila = [{ id: "c1", arquivo: "bala-15112026_150319.txt", texto: "x" }, { id: "c2", arquivo: "pao-15112026_150400.txt", texto: "00000000001202;5,0000\r\n" }];
  const pasta = {
    getName: () => "Coletor Veneza", getId: () => "PastaId", isTrashed: () => false,
    getFilesByName: (n) => { let dado = arquivos[n] ? [{ getId: () => arquivos[n] }] : []; return { hasNext: () => dado.length > 0, next: () => dado.shift() }; },
    createFile: (b) => { arquivos[b.nome] = "IdNovo" + b.nome.length + "abcdef"; return { getId: () => arquivos[b.nome] }; }
  };
  const props = {};
  const ctx = {
    SENHA: "s".repeat(64),
    Logger: { log: () => {} },
    Utilities: { newBlob: (texto, tipo, nome) => ({ texto, tipo, nome }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    DriveApp: { getRootFolder: () => ({ getFoldersByName: () => ({ hasNext: () => false }) }), createFolder: () => pasta, getFolderById: () => pasta },
    UrlFetchApp: { fetch: (url, op) => {
      const corpo = JSON.parse(op.payload), funcao = url.split("/rpc/")[1];
      chamadas.push({ funcao, corpo, h: op.headers });
      const r = funcao === "coletor_drive_pendentes" ? fila : true;
      if (funcao === "coletor_drive_pendentes") fila = [];
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(r) };
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  ctx.enviarColetas();
  assert.equal(chamadas[0].funcao, "coletor_drive_pendentes");
  assert.equal(chamadas[0].corpo.senha, ctx.SENHA);
  assert.equal(chamadas[0].h.apikey, anon);
  assert.deepEqual(chamadas.slice(1).map((c) => [c.funcao, c.corpo.coleta, c.corpo.arquivo_drive]), [
    ["coletor_drive_feito", "c1", "IdJaExistente123"],
    ["coletor_drive_feito", "c2", arquivos["pao-15112026_150400.txt"]]]);
  assert.equal(props.coletorPasta, "PastaId");
  ctx.enviarColetas();                    // fila vazia: só pergunta
  assert.equal(chamadas.length, 4);
});

test("teclado de números da tela", () => {
  const seq = (teclas) => teclas.reduce((a, k) => C.digitar(a, k), "");
  assert.equal(seq(["1", "2"]), "12");
  assert.equal(seq(["0", "5"]), "5");
  assert.equal(seq([",", "5"]), "0,5");
  assert.equal(seq(["1", ",", ",", "2", "5", "0", "9"]), "1,250");
  assert.equal(seq(["1", "2", "3", "4", "5", "6", "7"]), "123456");
  assert.equal(seq(["1", "2", "apagar"]), "1");
  assert.equal(seq(["1", "2", "limpar"]), "");
  assert.equal(seq(["x", "1"]), "1");
  assert.equal(C.lerQtd(seq(["1", ",", "5"])), 1.5);
});
