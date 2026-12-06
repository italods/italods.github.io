// Testes do mapa da loja (planta e contas). Rodar com: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../sistema/js/mapa.js");

test("cada gôndola tem duas faces e a ponta; ids únicos e no formato do banco", () => {
  const l = M.locais(), ids = l.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  ids.forEach((id) => assert.match(id, /^[A-Z0-9]{1,6}(-[abp])?$/));
  assert.ok(ids.includes("G1-a") && ids.includes("G1-b") && ids.includes("G1-p"));
  assert.equal(M.local("G1-a").nome, "G1 · lado da parede");
  assert.equal(M.local("G5-b").nome, "G5 · lado do horti");
  assert.ok(!ids.includes("QUA"));   // quarto, banheiro e escada não guardam produtos
  assert.equal(M.retangulos().length, l.length);
});

test("tudo dentro da loja e sem gôndolas encavaladas", () => {
  const r = M.retangulos();
  r.forEach((q) => {
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= M.LARGURA && q.y + q.h <= M.FUNDO, q.id + " fora da loja");
  });
  const g = r.filter((q) => /^G[1-5]-/.test(q.id));
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    const a = g[i], b = g[j];
    const cruza = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    assert.ok(!cruza, a.id + " cruza " + b.id);
  }
  // corredores da planta: 1,70 m entre G1 e G2
  const g1 = M.PECAS.find((p) => p.id === "G1"), g2 = M.PECAS.find((p) => p.id === "G2");
  assert.ok(Math.abs(g2.x - (g1.x + g1.w) - 170) <= 5);
});

test("vendas por lugar e nível da cor", () => {
  const r = M.vendasPorLocal(
    [{ codigo: 1, local: "G1-a" }, { codigo: 2, local: "G1-a" }, { codigo: 1, local: "G1-p" }, { codigo: 3, local: "H1" }],
    [{ codigo: 1, total_centavos: 1000, lucro_centavos: 300 }, { codigo: 3, total_centavos: 500, lucro_centavos: null }]);
  assert.deepEqual(r["G1-a"], { produtos: 2, vendidos: 1, total: 1000, lucro: 300 });
  assert.deepEqual(r["H1"], { produtos: 1, vendidos: 1, total: 500, lucro: 0 });
  assert.equal(M.nivel(0, 1000), 0);
  assert.equal(M.nivel(1, 1000), 1);
  assert.equal(M.nivel(500, 1000), 2);
  assert.equal(M.nivel(1000, 1000), 4);
});

test("SVG em pé e deitado, com o lugar selecionado e a cor", () => {
  const s = M.svg({ niveis: { "G2-b": 3 }, selecionado: "G2-b" });
  assert.match(s, /^<svg class="mapa-svg"/);
  assert.match(s, /class="mapa-local nivel-3 selecionado" data-local="G2-b"/);
  assert.match(s, /RUA · ENTRADA/);
  assert.equal((s.match(/data-local=/g) || []).length, M.locais().length);
  assert.match(M.svg({ deitado: true }), /ENTRADA/);
});
