// Testes do resumo do dia para o WhatsApp. Rodar com: node --test tests/
// Dados INVENTADOS.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../sistema/js/resumo.js");

const caixas = [{ id: "caixa1", curto: "Caixa 1" }, { id: "caixa2", curto: "Caixa 2" }, { id: "caixa3", curto: "Caixa 3" }];
const D = "2027-01-16"; // sábado
const cupom = (din, pix, deb, cred, deliv, sangria) => ({
  formas: { dinheiro: { vendas: din, receb: 1000 }, pix: { vendas: pix, receb: 0 }, debito: { vendas: deb, receb: 0 },
    credito: { vendas: cred, receb: 0 }, pix_delivery: { vendas: deliv, receb: 0 }, carteira: { vendas: 0, receb: 0 } },
  sangria
});
const conf = (caixa, hora, tipo, extra) => Object.assign({ data: D, caixa, hora, tipo }, extra);

test("dia completo: vendido por forma, caixas, Cielo, PIX Delivery e pendências", () => {
  const conferencias = [
    conf("caixa1", "07:00", "abertura"),
    conf("caixa1", "20:00", "fechamento", { cupom: cupom(100000, 50000, 30000, 20000, 5000, 40000), diferenca_centavos: -5438 }),
    conf("caixa2", "07:00", "abertura"),
    conf("caixa2", "20:10", "fechamento", { cupom: cupom(80000, 0, 10000, 0, 0, 0), diferenca_centavos: 0 }),
    conf("caixa3", "13:00", "abertura")
  ];
  const quadro = { dia: { dinheiro: -5438, debito: 0, credito: 1500, pix: 0 }, temCielo: true, temBanco: true, semCaixa: 0,
    pixDelivery: { esperado: 5000, encontrado: 4000, diferenca: -1000 } };
  const r = R.textoDoDia({ data: D, caixas, conferencias, quadro });
  const t = r.texto.replace(/ /g, " ");
  assert.match(t, /^\*Resumo do dia — Supermercado Veneza\*\nSábado, 16\/01\/2027/);
  assert.equal(r.vendido, 295000);
  assert.match(t, /\*Vendido: R\$ 2\.950,00\*/);
  assert.match(t, /Dinheiro: R\$ 1\.800,00/);
  assert.match(t, /PIX maquininha: R\$ 500,00/);
  assert.match(t, /Recebimentos de fiado: R\$ 20,00/);
  assert.match(t, /Sangrias: R\$ 400,00/);
  assert.doesNotMatch(t, /Carteira/, "forma sem venda não aparece");
  assert.match(t, /• Caixa 1: dinheiro falta de R\$ 54,38 · vendeu R\$ 2\.050,00/);
  assert.match(t, /• Caixa 2: dinheiro bateu ✅ · vendeu R\$ 900,00/);
  assert.match(t, /• Caixa 3: aberto, falta o fechamento/);
  assert.match(t, /Dinheiro no dia: falta de R\$ 54,38/);
  assert.match(t, /Débito: bateu ✅/);
  assert.match(t, /Crédito: a Cielo tem R\$ 15,00 a mais/);
  assert.match(t, /PIX Delivery × BB: o BB tem R\$ 10,00 a menos/);
  assert.deepEqual(r.pendencias, ["Caixa 3: falta o fechamento"]);
  assert.match(t, /\*Falta\*\n• Caixa 3: falta o fechamento$/);
});

test("fechamento sem cupom e Cielo/BB não importados viram pendência", () => {
  const conferencias = [
    conf("caixa1", "20:00", "fechamento", { cupom: cupom(1000, 0, 0, 0, 500, 0), diferenca_centavos: 0 }),
    conf("caixa2", "20:00", "fechamento", { pendente: true })
  ];
  const quadro = { dia: { dinheiro: 0, debito: null, credito: null, pix: null }, temCielo: false, temBanco: false, semCaixa: 0, pixDelivery: null };
  const r = R.textoDoDia({ data: D, caixas, conferencias, quadro });
  assert.match(r.texto, /• Caixa 2: falta o cupom/);
  assert.match(r.texto, /\*Vendido: R\$\s?15,00\* \(sem o Caixa 2, que está sem cupom\)/);
  assert.match(r.texto, /Cielo deste dia ainda não importada/);
  assert.match(r.texto, /PIX Delivery: extrato do BB ainda não importado/);
  assert.deepEqual(r.pendencias, ["Caixa 2: falta o cupom do Diamante", "Importar o CSV da Cielo", "Importar o extrato do BB"]);
  assert.doesNotMatch(r.texto, /Caixa 3/, "caixa sem movimento não aparece");
});

test("tudo certo e dia sem movimento", () => {
  const conferencias = [conf("caixa1", "20:00", "fechamento", { cupom: cupom(1000, 0, 0, 0, 0, 0), diferenca_centavos: 0 })];
  const quadro = { dia: { dinheiro: 0, debito: 0, credito: 0, pix: 0 }, temCielo: true, temBanco: true, semCaixa: 0, pixDelivery: null };
  const r = R.textoDoDia({ data: D, caixas, conferencias, quadro });
  assert.match(r.texto, /Tudo conferido ✅$/);
  assert.doesNotMatch(r.texto, /Dinheiro no dia/, "com um caixa só, não repete");
  const v = R.textoDoDia({ data: D, caixas, conferencias: [], quadro: null });
  assert.match(v.texto, /Nenhum caixa foi aberto neste dia\./);
  assert.equal(R.linkWhatsApp("a b\n*c*"), "https://wa.me/?text=a%20b%0A*c*");
  assert.equal(R.diaDaSemana("2027-01-17"), "Domingo");
});
