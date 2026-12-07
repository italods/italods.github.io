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

test("módulos e prateleiras: frente do lado (P1 em cima, base no chão, exceção por módulo)", () => {
  const an = { modulos: 12, prateleiras: 7, base: true, excecoes: { 12: 5 } };
  assert.equal(M.prateleirasDoModulo(an, 3), 7);
  assert.equal(M.prateleirasDoModulo(an, 12), 5);
  assert.ok(M.existe(an, 12, 0) && M.existe(an, 12, 5) && !M.existe(an, 12, 6) && !M.existe(an, 13, 1));
  assert.equal(M.nomePosicao(3, 0), "Módulo 3 · Base");
  assert.equal(M.nomePrateleira(2, true), "P2");
  const f = M.frente(an, [
    { codigo: 1, modulo: 3, prateleira: 2, total_centavos: 1000 },
    { codigo: 2, modulo: 3, prateleira: 2, total_centavos: null },
    { codigo: 3, modulo: 1, prateleira: 0, total_centavos: 250 },
    { codigo: 4, modulo: null, prateleira: null, total_centavos: 90 },
    { codigo: 5, modulo: 12, prateleira: 7, total_centavos: 10 }   // prateleira que deixou de existir: volta a "sem prateleira"
  ]);
  assert.deepEqual(f.linhas.map((l) => l.nome), ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "Base"]);
  assert.equal(f.linhas[0].celulas.length, 12);
  const c = f.linhas[1].celulas[2];
  assert.deepEqual([c.m, c.p, c.produtos, c.vendidos, c.total, c.nivel], [3, 2, 2, 1, 1000, 4]);
  assert.equal(f.linhas[7].celulas[0].nivel, 1);
  assert.equal(f.linhas[6].celulas[11].existe, false);   // módulo 12 só tem 5
  assert.deepEqual(f.semPosicao, { produtos: 2, total: 100 });
  assert.equal(M.frente({ modulos: 2, prateleiras: 3, base: false }, []).linhas.length, 3);
  assert.equal(M.frente({}, []).modulos, 0);
});

test("prateleira vizinha e exceções digitadas", () => {
  const an = { modulos: 12, prateleiras: 7, excecoes: { 12: 5 } };
  assert.deepEqual(M.vizinha(an, 3, 1, "cima"), null);
  assert.deepEqual(M.vizinha(an, 3, 7, "baixo"), { m: 3, p: 0 });
  assert.deepEqual(M.vizinha(an, 3, 0, "cima"), { m: 3, p: 7 });
  assert.deepEqual(M.vizinha(an, 1, 2, "esquerda"), null);
  assert.deepEqual(M.vizinha(an, 11, 7, "direita"), { m: 12, p: 5 });
  assert.deepEqual(M.vizinha(an, 11, 0, "direita"), { m: 12, p: 0 });
  assert.deepEqual(M.excecoesDe([{ modulo: "12", prateleiras: "5" }, { modulo: "13", prateleiras: "4" }, { modulo: "2", prateleiras: "7" }, { modulo: "", prateleiras: "" }], 12, 7), { 12: 5 });
});
