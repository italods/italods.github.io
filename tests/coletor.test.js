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

test("arquivo TXT provisório e nome do arquivo", () => {
  let c = C.novaColeta("Balanço perfumaria", "balanco", "soma", new Date(2026, 11, 7, 10, 12));
  c = C.adicionar(c, "7891234567890", C.achar(ix, "7891234567890"), 3).coleta;
  c = C.adicionar(c, "7", C.achar(ix, "7"), 1.25).coleta;
  assert.equal(C.txt(c), "7891234567890;3\r\n7;1,25\r\n");
  assert.equal(C.nomeArquivo(c), "BALANCO-PERFUMARIA-07-12.txt");
  const b = C.paraBanco(c);
  assert.equal(b.produtos, 2);
  assert.equal(b.unidades, 4.25);
  assert.ok(!("foto" in b.itens[0]));
});
