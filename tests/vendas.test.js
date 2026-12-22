// Testes da "Curva ABC de Produtos - Vendas" do Diamante (vendas do mês). Rodar com: node --test tests/
// Produtos e valores INVENTADOS, no mesmo formato da planilha (colunas espalhadas, cabeçalho da loja em cima).
const test = require("node:test");
const assert = require("node:assert/strict");
const V = require("../sistema/js/vendas.js");

function linha(cod, ean, nome, q, un, total, lucro, fx, est) {
  const l = [];
  l[2] = cod; l[3] = ean; l[7] = nome; l[12] = q; l[14] = un; l[18] = total; l[20] = lucro; l[22] = 0.1; l[24] = fx; l[25] = 1; l[27] = est;
  return l;
}
function planilha(itens, extra) {
  const cab = []; cab[2] = "CodProd"; cab[3] = "Cod.Barra"; cab[7] = "Nome Produto"; cab[12] = "Quant."; cab[14] = "Un";
  cab[18] = "Total"; cab[20] = "Lucro%"; cab[22] = "%"; cab[24] = "Fx"; cab[25] = "Acum."; cab[27] = "Est.Atual";
  const per = []; per[1] = (extra && extra.periodo) || "Data Inicial : 01/11/2026 Data Final : 30/11/2026\n Lucro Bruto ( Custo Liquido ) ";
  const tot = []; tot[10] = "Total :"; tot[19] = (extra && extra.total) || 0; tot[21] = 25;
  return [[, , , , , , "LOJA EXEMPLO LTDA"], [], [, , , , , "Curva ABC de Produtos - Vendas"], per, [], cab]
    .concat(itens, [[], tot, [, , , , , , , , , , , , , 999]]);
}

test("lê a curva ABC: mês, valores em centavos, lucro pela % e sem custo", () => {
  const r = V.lerCurvaABC(planilha([
    linha(10, "07890000000011", "ARROZ EXEMPLO 5KG", 20, "UN", 500, 20, "A", 12),
    linha(11, "00000000000002", "FRANGO EXEMPLO", 12.3456, "Kg", 150.5, 25.5, "B", -3.25),
    linha(12, "07890000000028", "BALA EXEMPLO", 3, "UN", 1.5, 100, "C", 0)
  ], { total: 652 }));
  assert.equal(r.mes, "2026-11-01");
  assert.equal(r.periodo.mesInteiro, true);
  assert.deepEqual(r.avisos, []);
  assert.deepEqual(r.ignoradas, []);
  assert.equal(r.itens.length, 3);
  assert.deepEqual(r.itens[0], { codigo: 10, descricao: "ARROZ EXEMPLO 5KG", unidade: "UN", quantidade: 20, total_centavos: 50000,
    lucro_centavos: 10000, classe: "A", estoque: 12 });
  assert.equal(r.itens[1].lucro_centavos, 3838);   // 15050 × 25,5% = 3837,75
  assert.equal(r.itens[1].estoque, -3.25);
  assert.equal(r.itens[2].lucro_centavos, null);   // 100% = sem custo no Diamante
});

test("mesmo produto em duas unidades vira uma linha só", () => {
  const r = V.lerCurvaABC(planilha([
    linha(20, "1", "DOCE EXEMPLO", 10, "UN", 100, 20, "A", 5),
    linha(20, "1", "DOCE EXEMPLO", 2.5, "Kg", 50, 10, "B", 5),
    linha(20, "1", "DOCE EXEMPLO", 4, "UN", 40, 100, "C", 5)
  ], { total: 190 }));
  assert.equal(r.itens.length, 1);
  assert.equal(r.itens[0].total_centavos, 19000);
  assert.equal(r.itens[0].lucro_centavos, 2000 + 500);
  assert.equal(r.itens[0].quantidade, 14);
  assert.equal(r.avisos[0], "1 produto aparece em mais de uma linha (ex.: UN e KG); os valores foram somados numa linha só: " +
    "20 – DOCE EXEMPLO (UN e KG e UN).");
  const d = V.lerCurvaABC(planilha([
    linha(30, "1", "PAO FRANCES", 3, "KG", 30, 20, "A", 5),
    linha(30, "1", "PAO FRANCES", 1, "KG", 10, 20, "A", 5)
  ], { total: 40 }));
  assert.match(d.avisos[0], /30 – PAO FRANCES \(2 linhas em KG\)/);
});

test("avisa período que não é o mês inteiro e total que não bate", () => {
  const r = V.lerCurvaABC(planilha([linha(1, "", "X", 1, "UN", 10, 10, "A", 1)],
    { periodo: "Data Inicial : 01/11/2026 Data Final : 15/11/2026", total: 999 }));
  assert.equal(r.mes, "2026-11-01");
  assert.equal(r.avisos.length, 2);
  assert.match(r.avisos[0], /não é um mês inteiro/);
  assert.match(r.avisos[1], /não bate/);
});

test("corrige os acentos do Diamante e recusa outro relatório", () => {
  const r = V.lerCurvaABC(planilha([linha(1, "", "FEIJAO DONA DÒ 1KG", 1, "UN", 10, 10, "A", 1)], { total: 10 }));
  assert.equal(r.itens[0].descricao, "FEIJAO DONA DÊ 1KG");
  assert.throws(() => V.lerCurvaABC([["Código", "Descrição", "Preço"]]), /Curva ABC/);
});

test("resumo e listas da tela", () => {
  const itens = [
    { codigo: 1, total_centavos: 10000, lucro_centavos: 3000, classe: "A" },
    { codigo: 2, total_centavos: 5000, lucro_centavos: 250, classe: "A" },
    { codigo: 3, total_centavos: 2000, lucro_centavos: -100, classe: "B" },
    { codigo: 4, total_centavos: 1000, lucro_centavos: null, classe: "C" }
  ];
  const s = V.resumo(itens);
  assert.equal(s.vendido, 18000);
  assert.equal(s.lucro, 3150);
  assert.equal(s.comCusto, 17000);
  assert.equal(Math.round(s.margem * 100), 1853);
  assert.equal(s.semCusto, 1);
  assert.equal(s.prejuizo, 1);
  assert.equal(s.margemBaixa, 1);
  assert.deepEqual(s.classes.A, { n: 2, valor: 15000 });
  assert.deepEqual(V.lista(itens, "vendidos").map((x) => x.codigo), [1, 2, 3, 4]);
  assert.deepEqual(V.lista(itens, "lucro", 2).map((x) => x.codigo), [1, 2]);
  assert.deepEqual(V.lista(itens, "margem").map((x) => x.codigo), [3, 2]);
  assert.deepEqual(V.lista(itens, "semcusto").map((x) => x.codigo), [4]);
  assert.equal(V.nomeMes("2026-11-01"), "novembro de 2026");
  assert.equal(V.quantidadeBR(12.3456, "KG"), "12,346 kg");
  assert.equal(V.quantidadeBR(4028, "UN"), "4.028 un");
});
