// Testes do reconhecimento de produtos pela foto da prateleira. Rodar com: node --test tests/
// Cadastro INVENTADO (marcas de exemplo).
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../sistema/js/prateleira.js");

const cadastro = [
  { codigo: 1, descricao: "LEITE PO CAMPONESA INTEGRAL 200G", ean: "07896000000011", preco_centavos: 849 },
  { codigo: 2, descricao: "LEITE PO CAMPONESA INTEGRAL 1KG", ean: "07896000000028", preco_centavos: 4100 },
  { codigo: 3, descricao: "LEITE UHT ITALAC INTEGRAL 1L", ean: "7896000000035", preco_centavos: 599 },
  { codigo: 4, descricao: "BISCOITO MARIA EXEMPLO 400G", ean: "", preco_centavos: 450 },
  { codigo: 5, descricao: "BISCOITO RECHEADO EXEMPLO CHOCOLATE 130G", ean: "7896000000059", preco_centavos: 250 },
  { codigo: 6, descricao: "ARROZ BONITAO BRANCO 5KG", ean: "7898000000016", preco_centavos: 2599 },
  { codigo: 7, descricao: "ARROZ BONITAO PARBOILIZADO 5KG", ean: "7898000000023", preco_centavos: 2400 },
  { codigo: 8, descricao: "FEIJAO CARIOCA EXEMPLO 1KG", ean: "7898000000030", preco_centavos: 799 }
];
const ix = P.indice(cadastro);

test("normaliza acentos, unidades e pontuação", () => {
  assert.equal(P.normalizar("Feijão  Carioca 1 kg"), "FEIJAO CARIOCA 1KG");
  assert.equal(P.normalizar("Leite em pó 200 gr"), "LEITE EM PO 200G");
  assert.equal(P.normalizar("Óleo 1,5 Lt."), "OLEO 1.5L");
  assert.deepEqual(P.palavras("Arroz de 5 KG c/ desconto"), ["ARROZ", "5KG", "DESCONTO"]);
});

test("código de barras acha o produto (com ou sem zeros na frente)", () => {
  const r = P.sugerir(ix, { codigos: ["7896000000011", "0007898000000016", "123"] });
  assert.deepEqual(r.map((x) => x.codigo).sort(), [1, 6]);
  assert.equal(r[0].motivo, "código de barras");
  assert.equal(r[0].pontos, 1);
});

test("etiqueta lida pela foto: duas linhas, peso certo e preço que confere", () => {
  const r = P.sugerir(ix, { texto: "LEITE PO CAMPONESA\nINTEGRAL 200G\nR$ 8,49\nARROZ BONITAO PARBOILIZADO 5 KG" });
  const cods = r.map((x) => x.codigo);
  assert.ok(cods.includes(1), "achou o leite 200g");
  assert.ok(!cods.includes(2) || r.find((x) => x.codigo === 2).pontos < r.find((x) => x.codigo === 1).pontos, "1kg fica atrás");
  assert.ok(cods.includes(7), "achou o arroz parboilizado");
  assert.equal(r.find((x) => x.codigo === 1).motivo, "texto e preço");
  assert.ok(!cods.includes(3), "não confunde com o leite UHT");
});

test("aceita uma letra errada da leitura e ignora palavra solta", () => {
  const r = P.sugerir(ix, { texto: "BISC0ITO RECHEADO EXEMPL0 CHOCOLATE 130G" });
  assert.equal(r[0].codigo, 5);
  assert.deepEqual(P.sugerir(ix, { texto: "LEITE\nARROZ" }), []);
  assert.equal(P.quase("CAMPONESA", "CAMPONEZA"), true);
  assert.equal(P.quase("CAMPONESA", "CAMPANEZA"), false);
});
