// Testes do leitor do "Relatório de Produtos" do Diamante (.xlsx). Rodar com: node --test tests/
// Produtos, códigos e preços INVENTADOS, no mesmo formato da planilha do Diamante.
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const P = require("../sistema/js/produtos.js");

function cel(ref, v) {
  if (typeof v === "number") return '<c s="13" r="' + ref + '"><v>' + v.toFixed(4) + "</v></c>";
  return '<c s="12" t="inlineStr" r="' + ref + '"><is><t xml:space="preserve">' + v + "</t></is></c>";
}
function linha(n, cels) {
  return '<row r="' + n + '">' + Object.keys(cels).map(function (c) { return cel(c + n, cels[c]); }).join("") + "</row>";
}
// Planilha no formato do Diamante: cabeçalho da loja, data, linha de títulos e os produtos
const XML = '<?xml version="1.0" encoding="utf-8"?><worksheet><sheetData>' +
  linha(1, { F: "MERCADINHO EXEMPLO LTDA" }) +
  linha(2, { Q: "04/12/2026 12:58:51" }) +
  '<row r="3" ht="0.5"></row>' +
  linha(19, { A: "Código", D: "Ean", H: "Referência", K: "Descrição", O: "Pr. Venda", R: "Un", S: "Estoque" }) +
  '<row r="20"><c s="11" r="A20"><v>101</v></c>' + cel("D20", "07890000000017") + cel("H20", "") +
  cel("K20", "101 - CAFE EXEMPLO  250G") + cel("O20", 16.9) + cel("R20", "UN") + cel("S20", 12) + "</row>" +
  '<row r="21"><c s="11" r="A21"><v>102</v></c>' + cel("D21", "07890000000024") + cel("H21", "REF9") +
  cel("K21", "A€UCAR EXEMPLO 1KG") + cel("O21", 4.99) + cel("R21", "Kg") + cel("S21", -2.5) + "</row>" +
  '<row r="22"><c s="11" r="A22"><v>103</v></c>' + cel("D22", "0+78900000003") + cel("H22", "") +
  cel("K22", "SABAO P&amp;G LIMPA FµCIL N§1") + cel("O22", 0) + cel("R22", "CX") + cel("S22", 0) + "</row>" +
  '<row r="23"><c s="11" r="A23"><v>102</v></c>' + cel("D23", "07890000000031") + cel("K23", "REPETIDO") + "</row>" +
  "<row r=\"24\"></row></sheetData></worksheet>";

// .xlsx mínimo (zip com a planilha compactada), montado aqui para testar a abertura do arquivo
function zip(arquivos) {
  const locais = [], centrais = [];
  let pos = 0;
  arquivos.forEach(function (a) {
    const nome = Buffer.from(a.nome), dados = zlib.deflateRawSync(Buffer.from(a.texto, "utf-8"));
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(dados.length, 18); h.writeUInt32LE(Buffer.byteLength(a.texto), 22); h.writeUInt16LE(nome.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(dados.length, 20); c.writeUInt32LE(Buffer.byteLength(a.texto), 24); c.writeUInt16LE(nome.length, 28);
    c.writeUInt32LE(pos, 42);
    locais.push(h, nome, dados); centrais.push(c, nome);
    pos += 30 + nome.length + dados.length;
  });
  const central = Buffer.concat(centrais), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(central.length, 12); fim.writeUInt32LE(pos, 16);
  const b = Buffer.concat(locais.concat([central, fim]));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

test("acentos: CP850 lido como Windows-1252 volta ao normal", () => {
  assert.equal(P.corrigirAcentos("A€AI"), "AÇAI");
  assert.equal(P.corrigirAcentos("CAMINHÇO M\u0090DIO"), "CAMINHÃO MÉDIO");
  assert.equal(P.corrigirAcentos("LIMPA FµCIL N§1 Nø4"), "LIMPA FÁCIL Nº1 N°4");
  assert.equal(P.corrigirAcentos("CANELA EM Pà"), "CANELA EM PÓ");
  assert.equal(P.precisaCorrigir(["AÇÚCAR", "CAFÉ"]), false);
  assert.equal(P.precisaCorrigir(["A€UCAR"]), true);
});

test("planilha: texto inline, números, entidades e posição da coluna", () => {
  const l = P.lerPlanilhaXml(XML);
  assert.equal(l[18][0], "Código");          // linha 19 do Excel
  assert.deepEqual(l[3], []);                  // linhas que não vieram ficam vazias
  assert.equal(l[19][0], 101);
  assert.equal(l[19][14], 16.9);
  assert.equal(l[21][10], "SABAO P&G LIMPA FµCIL N§1");
});

test("planilha com textos compartilhados (sharedStrings)", () => {
  const comp = P.lerCompartilhados('<sst><si><t>Código</t></si><si><r><t>Descri</t></r><r><t>ção</t></r></si></sst>');
  assert.deepEqual(comp, ["Código", "Descrição"]);
  const l = P.lerPlanilhaXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>', comp);
  assert.deepEqual(l[0], ["Código", "Descrição"]);
});

test("relatório: produtos, data, prefixo do código, preço em centavos e avisos", () => {
  const r = P.lerRelatorio(P.lerPlanilhaXml(XML));
  assert.equal(r.data, "2026-12-04T12:58:51-03:00");
  assert.equal(r.acentosCorrigidos, true);
  assert.equal(r.produtos.length, 3);
  assert.deepEqual(r.produtos[0], {
    codigo: 101, ean: "07890000000017", referencia: null, descricao: "CAFE EXEMPLO 250G", unidade: "UN",
    preco_centavos: 1690, estoque: 12, estoque_em: "2026-12-04T12:58:51-03:00"
  });
  assert.equal(r.produtos[1].descricao, "AÇUCAR EXEMPLO 1KG");
  assert.equal(r.produtos[1].preco_centavos, 499);
  assert.equal(r.produtos[1].unidade, "KG");
  assert.equal(r.produtos[1].estoque, -2.5);
  assert.equal(r.produtos[1].referencia, "REF9");
  assert.equal(r.produtos[2].descricao, "SABAO P&G LIMPA FÁCIL Nº1");
  assert.deepEqual(r.ignoradas, [{ linha: 23, motivo: "código 102 repetido" }]);
  assert.equal(r.avisos.length, 2);
  const res = P.resumo(r.produtos);
  assert.equal(res.comEstoque, 1);
  assert.equal(res.estoqueNegativo, 1);
});

test("relatório errado: avisa que não achou as colunas", () => {
  assert.throws(() => P.lerRelatorio([["Data", "Valor"], ["01/12/2026", 10]]), /Código.*Descrição/);
});

test("abre o .xlsx (zip) e lê a primeira planilha", async () => {
  const buf = zip([{ nome: "xl/workbook.xml", texto: "<workbook/>" }, { nome: "xl/worksheets/sheet1.xml", texto: XML }]);
  const r = P.lerRelatorio(await P.lerXlsx(buf));
  assert.equal(r.produtos.length, 3);
  assert.equal(r.produtos[0].descricao, "CAFE EXEMPLO 250G");
  await assert.rejects(P.lerXlsx(new ArrayBuffer(10)), /Excel/);
});
