// Testes do inventário rotativo. Produtos e números inventados. Rodar com: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../sistema/js/mapa.js");
const I = require("../sistema/js/inventario.js");

test("resultado: bateu, diferente com valor pelo custo ou pelo preço, não achou, falta contar", () => {
  const r = I.resultado([
    { codigo: 1, estoque_sistema: 6, contado: 6, custo_centavos: 1000 },
    { codigo: 2, estoque_sistema: 12, contado: 9, custo_centavos: 2590 },             // −3 × 25,90
    { codigo: 3, estoque_sistema: -4, contado: 20, custo_centavos: null, preco_centavos: 700 }, // +24 pelo preço
    { codigo: 4, estoque_sistema: 1.5, contado: 1.25, custo_centavos: 1000 },          // KG: −0,25
    { codigo: 5, estoque_sistema: 3, nao_achou: true },
    { codigo: 6, estoque_sistema: 3, contado: null }
  ]);
  assert.equal(r.total, 6);
  assert.equal(r.contados, 5);
  assert.deepEqual(r.bateram.map((x) => x.codigo), [1]);
  assert.deepEqual(r.diferentes.map((x) => [x.codigo, x.diferenca, x.valor]), [[2, -3, -7770], [4, -0.25, -250], [3, 24, 16800]]);
  assert.equal(r.falta, 8020);
  assert.equal(r.sobra, 16800);
  assert.equal(r.peloPreco, true);
  assert.deepEqual(r.naoAchou.map((x) => x.codigo), [5]);
  assert.deepEqual(r.faltam.map((x) => x.codigo), [6]);
});

test("lugar, progresso, nome sugerido e arquivo de ajuste", () => {
  assert.equal(I.lugarTexto("G1-a", 3, 2, M), "G1 · lado da parede · M3 P2");
  assert.equal(I.lugarTexto("G1-a", 3, 0, M), "G1 · lado da parede · M3 Base");
  assert.equal(I.lugarTexto("G1-p", null, null, M), "G1 · ponta");
  assert.equal(I.lugarTexto(null), "sem lugar no mapa");
  assert.deepEqual(I.progresso([{ contado: 1 }, { nao_achou: true }, { contado: null }, {}]), { total: 4, contados: 2, pct: 50 });
  assert.equal(I.nomeSugerido("lugar", "G1-a", 1, 4, M), "G1 · lado da parede · M1–4");
  assert.equal(I.nomeSugerido("escolher"), "Produtos escolhidos");
  assert.equal(I.nomeSugerido("negativo"), "Estoque negativo");
  assert.equal(I.txtAjuste([{ codigo: 7, contado: 2.5, produtos: { ean: "789000" } }, { codigo: 8, contado: 3 }, { codigo: 9, nao_achou: true }]),
    "789000;2,5\r\n8;3\r\n");
});

test("usuário do funcionário: sugestão, validação e e-mail interno", () => {
  assert.equal(I.usuarioSugerido("Éverton Souza"), "everton");
  assert.equal(I.usuarioSugerido("Jô Lima"), "jo.lima");
  assert.equal(I.usuarioValido("everton"), true);
  assert.equal(I.usuarioValido("Everton"), false);
  assert.equal(I.usuarioValido("ev"), false);
  assert.equal(I.usuarioValido("ana maria"), false);
  assert.equal(I.loginParaEmail(" Everton "), "everton@func.italods.com.br");
  assert.equal(I.loginParaEmail("dono@exemplo.com"), "dono@exemplo.com");
  assert.equal(I.usuarioDoEmail("everton@func.italods.com.br"), "everton");
  assert.equal(I.usuarioDoEmail("alguem@exemplo.com"), "alguem@exemplo.com");
});
