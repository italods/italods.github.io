// Testes do "Relatório de Vendas - Notas Fiscais" do Diamante (por forma de pagamento). Rodar com: node --test tests/
// Notas, clientes e valores INVENTADOS, no mesmo formato da planilha (colunas espalhadas, subtotal sem série).
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../sistema/js/notas.js");

const CAIXAS = [{ id: "caixa1", terminal: "1", serie: "1" }, { id: "caixa2", terminal: "3", serie: "3" }];

function forma(nome) { const l = []; l[0] = nome; l[3] = ""; l[7] = ""; l[20] = ""; return l; }
function nota(n, serie, cliente, nf, pg) { const l = []; l[3] = n; l[7] = serie; l[9] = "65"; l[12] = cliente; l[17] = nf; l[20] = pg; return l; }
function subtotal(soma, nf, pg) { const l = []; l[3] = soma; l[7] = ""; l[17] = nf; l[20] = pg; return l; }
function planilha(corpo, total, periodo) {
  const cab = []; cab[0] = "Forma Pagto"; cab[3] = "Nota"; cab[7] = "Sér."; cab[9] = "Mod."; cab[12] = "Cliente"; cab[17] = "Valor NF."; cab[20] = "Vl.Pgto";
  const per = []; per[2] = periodo || "Data Inicial : 01/12/2026 Data Final : 01/12/2026\nNatureza de operação : VENDA DE MERCADORIA\n";
  const tot = []; tot[3] = "Totais : ";
  const v = []; v[20] = total;
  return [[, , , , , "LOJA EXEMPLO LTDA"], [, , , , , , "Relatório de Vendas  - Notas Fiscais"], per, cab].concat(corpo, [[], tot, v, []]);
}
const CORPO = [
  forma("CARTAO DEBITO"),
  nota(100, "1", "DIVERSOS1", 25, 15), nota(7, "3", "DIVERSOS1", 30, 30), nota(101, "1", "DIVERSOS1", 12.5, 12.5),
  subtotal(208, 67.5, 57.5),
  forma("DINHEIRO"), nota(100, "1", "DIVERSOS1", 25, 10), subtotal(100, 25, 10),
  forma("CARTEIRA"), nota(102, "1", "MARIA APARECIDA DE CARVALHO (TIA)", 40, 40), subtotal(102, 40, 40),
  forma("PIX EXTERNO"), nota(8, "3", "DIVERSOS1", 22.9, 22.9), subtotal(8, 22.9, 22.9)
];

test("lê o relatório: dia, Vl.Pgto em centavos, série → caixa, cliente abreviado", () => {
  const r = N.lerRelatorio(planilha(CORPO, 130.4), CAIXAS);
  assert.equal(r.data, "2026-12-01");
  assert.deepEqual(r.avisos, []);
  assert.equal(r.notas.length, 6);
  assert.equal(r.total, 13040);
  assert.equal(r.totalRelatorio, 13040);
  const n = r.notas[0];
  assert.deepEqual(n, { nota: 100, serie: "1", caixa: "caixa1", forma: "debito", valor_nf_centavos: 2500, valor_centavos: 1500, cliente: "" });
  assert.equal(r.notas.find((x) => x.forma === "carteira").cliente, "MARIA A.");
  assert.equal(r.notas.find((x) => x.forma === "pix_delivery").caixa, "caixa2");
  assert.equal(r.porForma.debito, 5750);
});

test("totais por caixa contam a nota paga com duas formas uma vez só", () => {
  const r = N.lerRelatorio(planilha(CORPO, 130.4), CAIXAS);
  const t = N.totaisPorCaixa(r.notas);
  assert.equal(t.caixa1.debito, 2750);
  assert.equal(t.caixa1.dinheiro, 1000);
  assert.equal(t.caixa1.total, 7750);
  assert.equal(t.caixa1.quantidade, 3);
  assert.equal(t.caixa2.total, 5290);
  const c = N.cupomDasNotas(r.notas, "caixa2");
  assert.equal(c.formas.debito.vendas, 3000);
  assert.equal(c.formas.pix_delivery.vendas, 2290);
  assert.equal(c.origem, "notas");
  assert.equal(N.cupomDasNotas(r.notas, "caixa9"), null);
});

test("avisa total e subtotal que não batem, série sem caixa e forma desconhecida", () => {
  const corpo = CORPO.slice(0, 4).concat([subtotal(1, 1, 50), forma("CHEQUE"), nota(5, "1", "X", 9, 9), forma("PIX"), nota(9, "9", "DIVERSOS1", 3, 3)]);
  const r = N.lerRelatorio(planilha(corpo, 999), CAIXAS);
  assert.ok(r.avisos.some((a) => /subtotal/.test(a)));
  assert.ok(r.avisos.some((a) => /CHEQUE/.test(a)));
  assert.ok(r.avisos.some((a) => /série 9/.test(a)));
  assert.equal(r.notas.find((x) => x.nota === 9).caixa, null);
});

test("recusa relatório de mais de um dia e planilha errada", () => {
  assert.throws(() => N.lerRelatorio(planilha(CORPO, 0, "Data Inicial : 01/12/2026 Data Final : 02/12/2026"), CAIXAS), /um dia só/);
  assert.throws(() => N.lerRelatorio([["Produto", "Total"]], CAIXAS), /Forma Pagto/);
});

test("cupom × notas: só as formas que não batem", () => {
  const r = N.lerRelatorio(planilha(CORPO, 130.4), CAIXAS);
  const cupom = { formas: { debito: { vendas: 2750, receb: 500 }, dinheiro: { vendas: 1200, receb: 0 }, carteira: { vendas: 4000 } } };
  assert.deepEqual(N.compararComCupom(cupom, r.notas, "caixa1").map((x) => [x.forma, x.diferenca]), [["dinheiro", -200]]);
});

function venda(valor, hora, forma, maquina, aprovada) {
  return { data: "2026-12-01", hora: hora, forma: forma, valor_centavos: valor, maquina: maquina, aprovada: aprovada !== false };
}
const caixaDaVenda = (v) => ({ M1: "caixa1", M2: "caixa2" })[v.maquina];

test("casa notas com a Cielo e explica o que sobrou", () => {
  const notas = [
    { nota: 1, caixa: "caixa1", forma: "debito", valor_centavos: 1000 },
    { nota: 2, caixa: "caixa1", forma: "debito", valor_centavos: 2000 },   // passou no crédito
    { nota: 3, caixa: "caixa1", forma: "credito", valor_centavos: 3000 },  // passou na máquina do caixa 2
    { nota: 4, caixa: "caixa1", forma: "debito", valor_centavos: 5000 },   // duas passadas: 2500 + 2500
    { nota: 5, caixa: "caixa1", forma: "pix", valor_centavos: 777 },       // PIX na chave (BB)
    { nota: 6, caixa: "caixa1", forma: "debito", valor_centavos: 999 },    // não aprovada
    { nota: 7, caixa: "caixa1", forma: "debito", valor_centavos: 4321 },   // nada
    { nota: 8, caixa: "caixa2", forma: "debito", valor_centavos: 600 },    // duas notas pagas juntas (600 + 400)
    { nota: 9, caixa: "caixa2", forma: "debito", valor_centavos: 400 }
  ];
  const vendas = [
    venda(1000, "08:00", "debito", "M1"), venda(2000, "08:10", "credito", "M1"), venda(3000, "08:20", "credito", "M2"),
    venda(2500, "09:00", "debito", "M1"), venda(2500, "09:01", "debito", "M1"), venda(999, "09:30", "debito", "M1", false),
    venda(1500, "10:00", "debito", "M1"), venda(5555, "11:00", "debito", "M1"), venda(1000, "12:00", "debito", "M2")
  ];
  const cupons = { caixa1: { recebimentos: [{ forma: "debito", valor: 1500, nome: "JOSE S." }] } };
  const r = N.casarComCielo({ data: "2026-12-01", notas, vendas, caixas: CAIXAS, caixaDaVenda, cupons,
    bbTerceiros: [{ valor_centavos: 777, hora: "13:00" }] });
  const deb = r.caixas.caixa1.debito;
  assert.equal(deb.notas, 5);
  assert.equal(deb.casadas, 1);
  const tipos = Object.fromEntries(deb.soNotas.map((s) => [s.nota.nota, s.explicacao.tipo]));
  assert.deepEqual(tipos, { 2: "forma_trocada", 4: "duas_vezes", 6: "nao_aprovada", 7: "nada" });
  assert.equal(r.caixas.caixa1.credito.soNotas[0].explicacao.tipo, "outro_caixa");
  assert.equal(r.caixas.caixa1.pix.soNotas[0].explicacao.tipo, "pix_chave");
  const soCielo = deb.soCielo.map((s) => [s.venda.valor_centavos, s.explicacao.tipo]);
  assert.deepEqual(soCielo, [[1500, "recebimento"], [5555, "nada"]]);
  // caixa 2: a venda de 1000 é a soma das notas 8 e 9 (nenhuma achou par sozinha)
  const c2 = r.caixas.caixa2.debito;
  assert.equal(c2.soNotas.length, 2);
  assert.equal(c2.soCielo[0].explicacao.tipo, "notas_juntas");
  assert.ok(/nota 8/.test(c2.soCielo[0].explicacao.texto) && /nota 9/.test(c2.soCielo[0].explicacao.texto));
  // a venda de crédito do caixa 2 explicou a nota 3: não aparece como sobra lá
  assert.equal(r.caixas.caixa2.credito.soCielo.length, 0);
});

test("PIX Externo × BB: exato, próximo, sem PIX e recebimento de fiado", () => {
  const notas = [
    { nota: 1, caixa: "caixa1", forma: "pix_delivery", valor_centavos: 2290 },
    { nota: 2, caixa: "caixa2", forma: "pix_delivery", valor_centavos: 5000 },
    { nota: 3, caixa: "caixa2", forma: "pix_delivery", valor_centavos: 12345 },
    { nota: 4, caixa: "caixa1", forma: "debito", valor_centavos: 2290 }
  ];
  const bb = [{ valor_centavos: 2290, hora: "10:00" }, { valor_centavos: 5100, hora: "11:00" }, { valor_centavos: 3000, hora: "12:00" }, { valor_centavos: 800, hora: "13:00" }];
  const r = N.casarPixExterno(notas, bb, [{ forma: "pix_delivery", valor: 3000, nome: "ANA B." }]);
  assert.equal(r.notas, 3);
  assert.equal(r.casadas, 1);
  assert.equal(r.proximos[0].nota.nota, 2);
  assert.equal(r.proximos[0].diferenca, 100);
  assert.deepEqual(r.soNotas.map((n) => n.nota), [3]);
  assert.deepEqual(r.soBB.map((x) => [x.bb.valor_centavos, !!x.recebimento]), [[3000, true], [800, false]]);
});

test("abrevia o cliente e ignora o consumidor", () => {
  assert.equal(N.abreviarCliente("DIVERSOS1"), "");
  assert.equal(N.abreviarCliente("DAVID WESLEY  - DEDE"), "DAVID W.");
  assert.equal(N.abreviarCliente("NEGO"), "NEGO");
  assert.equal(N.caixaDaSerie("03", CAIXAS), "caixa2");
});
