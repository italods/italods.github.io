// Testes do lembrete da noite (avisos no celular). Rodar com: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const A = require("../sistema/js/avisos.js");

const caixas = [{ id: "caixa1", curto: "Caixa 1" }, { id: "caixa2", curto: "Caixa 2" }];
const c = (data, tipo, caixa, pendente, h) => ({ data, tipo, caixa, pendente: !!pendente, criado_em: data + "T" + h + ":00-03:00" });

test("tudo em dia: não manda nada", () => {
  const r = A.lembrete({ hoje: "2026-12-05", caixas, cieloAte: "2026-12-04", bancoAte: "2026-12-05",
    conferencias: [c("2026-12-05", "abertura", "caixa1", 0, "07:00"), c("2026-12-05", "fechamento", "caixa1", 0, "19:00")] });
  assert.equal(r, null);
});

test("caixa aberto sem fechamento, cupom faltando e Cielo atrasada", () => {
  const r = A.lembrete({ hoje: "2026-12-05", caixas, cieloAte: "2026-12-02", bancoAte: "2026-12-04",
    conferencias: [
      c("2026-12-03", "fechamento", "caixa1", 1, "19:08"),
      c("2026-12-04", "fechamento", "caixa1", 1, "18:32"),
      c("2026-12-05", "abertura", "caixa1", 0, "07:08"),
      c("2026-12-05", "abertura", "caixa2", 0, "07:58"),
      c("2026-12-05", "fechamento", "caixa2", 0, "19:00")
    ] });
  assert.deepEqual(r.itens, [
    "Caixa 1: falta o fechamento de hoje",
    "2 fechamentos sem cupom (Caixa 1 03/12, Caixa 1 04/12)",
    "Vendas da Cielo enviadas só até 02/12"
  ]);
  assert.equal(r.titulo, "Sistema Veneza: 3 pendências");
  assert.equal(r.url, "/sistema/#caixa");
});

test("abertura depois do fechamento (reabriu) conta como aberto", () => {
  const r = A.lembrete({ hoje: "2026-12-04", caixas, conferencias: [
    c("2026-12-04", "fechamento", "caixa2", 0, "18:33"), c("2026-12-04", "abertura", "caixa2", 0, "18:35")] });
  assert.deepEqual(r.itens, ["Caixa 2: falta o fechamento de hoje"]);
});

test("segunda-feira: arquivos valem até sábado; só os arquivos atrasados", () => {
  assert.equal(A.diaAnterior("2026-12-07"), "2026-12-05");
  assert.equal(A.lembrete({ hoje: "2026-12-07", caixas, cieloAte: "2026-12-05", bancoAte: "2026-12-05", conferencias: [] }), null);
  const dom = A.lembrete({ hoje: "2026-12-06", caixas, conferencias: [],
    cieloAte: null });
  assert.deepEqual(dom.itens, ["Vendas da Cielo ainda não enviadas"]);
  assert.equal(dom.url, "/sistema/#importar");
});

test("um fechamento sem cupom; cupom antigo (mais de 7 dias) não entra", () => {
  const r = A.lembrete({ hoje: "2026-12-05", caixas, conferencias: [
    c("2026-11-20", "fechamento", "caixa1", 1, "19:00"), c("2026-12-03", "fechamento", "caixa2", 1, "19:00")] });
  assert.deepEqual(r.itens, ["Caixa 2 03/12: falta o cupom do Diamante"]);
  assert.equal(r.titulo, "Sistema Veneza: 1 pendência");
});

test("hoje no horário do Piauí", () => {
  assert.equal(A.hojePiaui("2026-12-06T00:00:00Z"), "2026-12-05");
  assert.equal(A.hojePiaui("2026-12-06T03:00:00Z"), "2026-12-06");
});

test("a função avisos usa a mesma cópia de avisos.js", () => {
  const raiz = path.join(__dirname, "..");
  assert.equal(fs.readFileSync(path.join(raiz, "supabase/functions/avisos/avisos.js"), "utf8"),
    fs.readFileSync(path.join(raiz, "sistema/js/avisos.js"), "utf8"),
    "Copie sistema/js/avisos.js para supabase/functions/avisos/ e publique a função de novo.");
});

test("dia anterior com abertura e sem fechamento também entra", () => {
  const r = A.lembrete({ hoje: "2026-12-07", caixas, conferencias: [
    c("2026-12-05", "abertura", "caixa2", 0, "07:58"), c("2026-12-05", "abertura", "caixa1", 0, "07:08")] });
  assert.deepEqual(r.itens, ["Caixa 1 05/12: falta o fechamento", "Caixa 2 05/12: falta o fechamento"]);
});
