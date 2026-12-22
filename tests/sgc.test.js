// Testes das vendas antigas do SGC (sistema anterior ao Diamante). Rodar com: node --test tests/
// Produtos e valores INVENTADOS, no mesmo formato do "Relatorio de Itens Vendidos Por Vendedor" do SGC.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../sistema/js/sgc.js");

function cab(ini, fim) {
  return ["S G C - 2025", "SUPERMERCADO EXEMPLO EMISSAO 18/09/2026 s 11:49:07 PAG N§001",
    "Relatorio de Itens Vendidos Por Vendedor", "Periodo Solicitado.: " + ini + " a " + fim,
    "+-------------+-----------------------------------+----+----------+----------+----------+",
    "| Codigo | Descricao |Unid| Qtd |Val. Medio|Val. Total|",
    "+-------------+-----------------------------------+----+----------+----------+----------+"].join("\n");
}

test("números do SGC: quantidade com ponto decimal, valores com vírgula", () => {
  assert.equal(S.quantidade("14.500"), 14.5);
  assert.equal(S.quantidade("2.000"), 2);
  assert.equal(S.quantidade("1.234.500"), 1234.5);
  assert.equal(S.quantidade("1.234,5"), 1234.5);
  assert.equal(S.centavos("147,18"), 14718);
  assert.equal(S.centavos("1.234,56"), 123456);
  assert.equal(S.centavos("0,05"), 5);
  assert.equal(S.centavos("abc"), null);
});

test("lê o relatório de um mês, soma o mesmo código em duas unidades", () => {
  const t = cab("01/08/2026", "31/08/2026") + "\n" +
    "|7890000000017|BOLO EXEMPLO CHOCOLATE 400G |UND | 14.500| 10,15| 147,18|\n" +
    "|7890000000024|SABAO EXEMPLO 1KG |UND | 3.000| 4,60| 13,80|\n" +
    "| 1234|QUEIJO EXEMPLO KG |KG | 2.350| 40,00| 94,00|\n" +
    "|7890000000024|SABAO EXEMPLO 1KG |FD | 1.000| 1.020,00| 1.020,00|\n" +
    "+-------------+-----------------------------------+----+----------+----------+----------+";
  const r = S.lerRelatorio(t);
  assert.equal(r.ehSgc, true);
  assert.equal(r.meses.length, 1);
  const m = r.meses[0];
  assert.equal(m.mes, "2026-08-01");
  assert.equal(m.itens.length, 3);
  const sabao = m.itens.find((i) => i.codigo === "7890000000024");
  assert.equal(sabao.quantidade, 4);
  assert.equal(sabao.total_centavos, 103380);
  assert.equal(sabao.unidade, "UND/FD");
  assert.equal(m.vendido, 14718 + 103380 + 9400);
  assert.deepEqual(r.naoLidas, []);
});

test("PDF com vários meses; período parcial fica de fora; cabeçalho repetido na página 2 não duplica", () => {
  const t = cab("01/10/2025", "31/10/2025") + "\n|7890000000017|BOLO |UND | 2.000| 1,00| 2,00|\n" +
    cab("01/10/2025", "31/10/2025") + "\n|7890000000024|SABAO |UND | 1.000| 1,00| 1,00|\n" +
    cab("01/02/2024", "29/02/2024") + "\n|7890000000017|BOLO |UND | 5.000| 1,00| 5,00|\n" +
    cab("01/09/2026", "22/09/2026") + "\n|7890000000017|BOLO |UND | 9.000| 1,00| 9,00|\n";
  const r = S.lerRelatorio(t);
  assert.deepEqual(r.meses.map((m) => [m.mes, m.itens.length]), [["2025-10-01", 2], ["2024-02-01", 1]]);
  assert.deepEqual(r.ignorados, [{ periodo: "2026-09-01 a 2026-09-22", motivo: "não é um mês inteiro", itens: 1 }]);
});

test("texto que não é do SGC e linhas que não deram", () => {
  assert.equal(S.lerRelatorio("Fechamento de turno\nqualquer coisa").ehSgc, false);
  const r = S.lerRelatorio(cab("01/08/2026", "31/08/2026") + "\n|7890000000017|BOLO|UND|xx|1,00|2,00|");
  assert.equal(r.meses.length, 0);
  assert.equal(r.naoLidas.length, 1);
});

test("itens do pdf.js viram linhas", () => {
  const it = (s, x, y) => ({ str: s, transform: [1, 0, 0, 1, x, y] });
  assert.equal(S.textoDeItensPdf([it("| 10,00|", 200, 700), it("|789|BOLO|UND", 10, 701), it("Periodo", 10, 760)]),
    "Periodo\n|789|BOLO|UND | 10,00|");
});

test("chave de ligação: código de barras sem zeros, 8 dígitos ou mais", () => {
  assert.equal(S.chave("07891010031633"), "7891010031633");
  assert.equal(S.chave("7891010031633"), "7891010031633");
  assert.equal(S.chave("00000000001013"), null);
  assert.equal(S.chave("1234"), null);
  assert.equal(S.chave(null), null);
});

test("histórico mês a mês: SGC + Diamante, o Diamante vale no mesmo mês, mês sem venda = 0", () => {
  const h = S.historico({
    chave: "7890000000017",
    meses_sgc: ["2026-07-01", "2026-08-01", "2026-09-01"], meses_diamante: ["2026-09-01", "2026-10-01", "2026-11-01"],
    sgc: [{ mes: "2026-07-01", q: 3, t: 300 }, { mes: "2026-09-01", q: 99, t: 9900 }],
    diamante: [{ mes: "2026-09-01", q: 2, t: 200 }],
  });
  assert.deepEqual(h.meses.map((m) => [m.mes, m.fonte, m.quantidade]),
    [["2026-07-01", "sgc", 3], ["2026-08-01", "sgc", 0], ["2026-09-01", "diamante", 2], ["2026-10-01", "diamante", 0], ["2026-11-01", "diamante", 0]]);
  assert.equal(h.ultimaVenda, "2026-09-01");
  assert.equal(h.mediaSgc, 1.5);
  assert.equal(h.situacao.tipo, "vendendo");
});

test("situação: vendia no SGC, sem venda, sem código de barras", () => {
  const base = { meses_sgc: ["2026-07-01", "2026-08-01"], meses_diamante: ["2026-11-01"] };
  let h = S.historico(Object.assign({ chave: "7890000000017", sgc: [{ mes: "2026-07-01", q: 4, t: 400 }] }, base));
  assert.equal(h.situacao.tipo, "vendia");
  assert.equal(h.situacao.texto, "Vendia no SGC: última venda jul/26, vendeu em 1 de 2 meses (média 2 por mês)");
  h = S.historico(Object.assign({ chave: "7890000000017" }, base));
  assert.equal(h.situacao.texto, "Sem venda no SGC (jul/26 a ago/26) nem no Diamante");
  h = S.historico(Object.assign({ chave: null }, base));
  assert.equal(h.situacao.tipo, "sem_codigo");
  assert.equal(S.nomeMes("2026-08-01"), "ago/26");
});

test("planilha do comparativo: um produto por linha, um mês por coluna", () => {
  const csv = S.comparativoCsv({
    meses_sgc: ["2026-08-01", "2026-09-01"], meses_diamante: ["2026-11-01"],
    produtos: [[10, "7890000000017", "BOLO; EXEMPLO", "UN", 5, 1050, { "2026-08": 2.5 }, { "2026-11": 4 }],
               [11, null, "QUEIJO", "KG", 1.5, 4000, {}, {}]],
    so_sgc: [["7890000000099", "VELHO", "UND", { "2026-09": 1 }]],
  });
  const l = csv.replace("\ufeff", "").trim().split("\r\n");
  assert.equal(l[0], "Código;Código de barras;Descrição;Unid.;Estoque;Preço;ago/26 (SGC);set/26 (SGC);nov/26;Média SGC por mês;Última venda;Situação");
  assert.equal(l[1], '10;7890000000017;"BOLO; EXEMPLO";UN;5;10,5;2,5;0;4;1,25;nov/26;Vendendo no Diamante');
  assert.equal(l[2], "11;;QUEIJO;KG;1,5;40;0;0;0;0;;Sem código de barras: não dá para achar no SGC");
  assert.equal(l[3], ";7890000000099;VELHO;UND;;;0;1;0;0,5;set/26;Só no SGC (não achado no cadastro do Diamante)");
});

test("a função sgc-vendas usa a mesma cópia do sgc.js", () => {
  const raiz = path.join(__dirname, "..");
  assert.equal(fs.readFileSync(path.join(raiz, "supabase/functions/sgc-vendas/sgc.js"), "utf8"),
    fs.readFileSync(path.join(raiz, "sistema/js/sgc.js"), "utf8"));
});
