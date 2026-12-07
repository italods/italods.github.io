// Testes da lista de compras / reposição. Rodar com: node --test tests/
// Dados INVENTADOS.
const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../sistema/js/compras.js");

const vendas = [
  // 300 un no mês de 30 dias = 10/dia; custo 300 centavos/un
  { codigo: 1, descricao: "ARROZ 1KG", unidade: "UN", quantidade: 300, total_centavos: 150000, lucro_centavos: 60000, classe: "A" },
  // 30 kg no mês = 1 kg/dia; sem custo
  { codigo: 2, descricao: "FEIJAO KG", unidade: "KG", quantidade: 30, total_centavos: 24000, lucro_centavos: null, classe: "B" },
  // vende pouco e tem muito: não entra
  { codigo: 3, descricao: "SAL", unidade: "UN", quantidade: 3, total_centavos: 600, lucro_centavos: 200, classe: "C" },
  // acabou
  { codigo: 4, descricao: "CAFE 250G", unidade: "UN", quantidade: 75, total_centavos: 105000, lucro_centavos: 15000, classe: "A" },
  // não está no cadastro: usa o estoque da curva
  { codigo: 5, descricao: "OLEO", unidade: "UN", quantidade: 60, total_centavos: 48000, lucro_centavos: null, classe: "A", estoque: 8 },
  // devolução (quantidade 0): ignora
  { codigo: 6, descricao: "X", unidade: "UN", quantidade: 0, total_centavos: 0, lucro_centavos: null }
];
const produtos = [
  { codigo: 1, descricao: "ARROZ 1KG", unidade: "UN", estoque: 70, estoque_em: "2026-12-04T15:58:51Z" },
  { codigo: 2, descricao: "FEIJAO KG", unidade: "KG", estoque: 3.2, estoque_em: "2026-12-04T15:58:51Z" },
  { codigo: 3, descricao: "SAL", unidade: "UN", estoque: 50, estoque_em: "2026-12-04T15:58:51Z" },
  { codigo: 4, descricao: "CAFE 250G", unidade: "UN", estoque: -2, estoque_em: "2026-12-04T15:58:51Z" },
  { codigo: 9, descricao: "NUNCA VENDE", unidade: "UN", estoque: -5, estoque_em: "2026-12-04T15:58:51Z" }
];

test("vai acabar: dias de estoque e quanto comprar para a cobertura", () => {
  const r = K.calcular({ mes: "2026-11-01", vendas, produtos, cobertura: 15, hoje: "2026-12-06" });
  assert.equal(r.diasMes, 30);
  assert.equal(r.estoqueEm, "2026-12-04T15:58:51Z");
  assert.deepEqual(r.acabando.map((x) => x.codigo), [2, 5, 1], "o que acaba primeiro vem antes");
  const [feijao, oleo, arroz] = r.acabando;
  // feijão: 3,2 kg − 2 dias × 1 kg = 1,2 kg → dura 1,2 dia; comprar 15 − 1,2 = 13,8 → 14 kg (meio em meio)
  assert.ok(Math.abs(feijao.dias - 1.2) < 1e-9);
  assert.equal(feijao.comprar, 14);
  assert.equal(feijao.custo_centavos, null, "sem custo no Diamante");
  // arroz: 70 − 20 = 50 → 5 dias; comprar 150 − 50 = 100 un; custo (150000−60000)/300 = 300 × 100
  assert.equal(arroz.dias, 5);
  assert.equal(arroz.comprar, 100);
  assert.equal(arroz.custo_centavos, 30000);
  // óleo fora do cadastro: estoque da curva (8), sem descontar dias; 2/dia × 15 = 30 − 8 = 22
  assert.equal(oleo.comprar, 22);
  assert.equal(r.zerados.length, 1);
  assert.equal(r.zerados[0].codigo, 4);
  assert.equal(r.zerados[0].comprar, 38, "2,5/dia × 15 = 37,5 → 38");
  assert.equal(r.zerados[0].custo_centavos, Math.round(1200 * 38));
});

test("cobertura maior pede mais e inclui mais produtos", () => {
  const r7 = K.calcular({ mes: "2026-11-01", vendas, produtos, cobertura: 7, hoje: "2026-12-06" });
  assert.deepEqual(r7.acabando.map((x) => x.codigo), [2, 5, 1]);
  assert.equal(r7.acabando[2].comprar, 20);
  const r60 = K.calcular({ mes: "2026-11-01", vendas, produtos, cobertura: 60, hoje: "2026-12-06" });
  assert.ok(r60.acabando.some((x) => x.codigo === 3) === false, "sal: 50 un dão para 500 dias");
});

test("estoque negativo, arredondamento, textos e WhatsApp", () => {
  assert.deepEqual(K.negativos(produtos).map((x) => x.codigo), [9, 4]);
  assert.equal(K.arredondarCompra(13.2, "KG"), 13.5);
  assert.equal(K.arredondarCompra(13.5, "KG"), 13.5);
  assert.equal(K.arredondarCompra(2.0000000001, "UN"), 2);
  assert.equal(K.arredondarCompra(-3, "UN"), 0);
  assert.equal(K.diasDoMes("2027-02-01"), 28);
  assert.equal(K.diasEntre("2026-12-04T23:00:00Z", "2026-12-06"), 2);
  assert.equal(K.textoDias(0), "já deve ter acabado");
  assert.equal(K.textoDias(0.4), "acaba hoje");
  assert.equal(K.textoDias(1.7), "dura 1 dia");
  assert.equal(K.quantidade(13.5, "KG"), "13,5 kg");
  const r = K.calcular({ mes: "2026-11-01", vendas, produtos, cobertura: 15, hoje: "2026-12-06" });
  const t = K.textoWhatsApp(r.acabando, { subtitulo: "Para 15 dias", limite: 2 });
  assert.match(t, /^\*Lista de compras — Supermercado Veneza\*\nPara 15 dias\n\n• FEIJAO KG: \*14 kg\*\n• OLEO: \*22 un\*\n… e mais 1 produtos/);
  assert.doesNotMatch(t, /Custo estimado/, "os dois primeiros não têm custo");
  assert.match(K.textoWhatsApp(r.acabando), /Custo estimado: R\$ 300,00 \(sem 2 produtos sem custo no Diamante\)/);
});
