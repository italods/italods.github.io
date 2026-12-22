// Testes da Visão geral (indicadores e "O que precisa de atenção"). Dados INVENTADOS.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../sistema/js/painel.js");
const RH = require("../sistema/js/rh.js");

const CAIXAS = [{ id: "caixa1", curto: "Caixa 1" }, { id: "caixa2", curto: "Caixa 2" }];
const HOJE = "2027-01-15";
const c = (id, tipo, caixa, data, hora, extra) => Object.assign({ id, tipo, caixa, data, hora }, extra || {});
const confs = [
  c("a", "abertura", "caixa1", HOJE, "07:00"),                                            // aberto hoje
  c("b", "abertura", "caixa2", "2027-01-14", "07:00"),
  c("d", "fechamento", "caixa2", "2027-01-14", "19:00", { diferenca_centavos: -1240, cupom: { formas: {} }, operador: "FULANO" }),
  c("e", "abertura", "caixa1", "2027-01-14", "07:00"),                                    // ficou aberto ontem
  c("f", "fechamento", "caixa1", "2027-01-13", "19:00", { pendente: true, diferenca_centavos: null }),
  c("g", "fechamento", "caixa2", "2027-01-13", "19:00", { diferenca_centavos: 300, cupom: { formas: {} } }),
  c("h", "fechamento", "caixa2", "2027-01-05", "19:00", { diferenca_centavos: 5000, cupom: { formas: {} } }) // antigo: fora dos 3 dias
];

test("diferença do dinheiro por dia", () => {
  const d = P.diferencasPorDia(confs, "2027-01-13", HOJE);
  assert.deepEqual(d.map((x) => x.diferenca), [300, -1240, null]);
  assert.equal(d[0].pendentes, 1);
  assert.equal(P.diasEntre("2027-01-30", "2027-02-02").length, 4);
});

test("indicadores do dia", () => {
  const equipe = { trabalhando: [{}, {}, {}], faltas: [{}], atestados: [], folgas: [] };
  const i = P.indicadores({ hoje: HOJE, caixas: CAIXAS, conferencias: confs, escutaNovas: 2, equipe });
  assert.deepEqual(i.caixas, { total: 2, fechados: 0, abertos: 1 });
  assert.equal(i.ultimoDia.data, "2027-01-14");
  assert.equal(i.ultimoDia.diferenca, -1240);
  assert.equal(i.escutaNovas, 2);
  assert.deepEqual(i.equipe, { naEscala: 3, ausentes: 1, folgas: 0, ferias: 0 });
  assert.equal(P.indicadores({ hoje: HOJE, caixas: CAIXAS, conferencias: [] }).ultimoDia, null, "sem dados: nada inventado");
});

test("o que precisa de atenção", () => {
  const quadro = { temCielo: true, dia: { debito: 0, credito: 0, pix: 1577 }, pixDelivery: { diferenca: -483 } };
  const a = P.atencao({
    hoje: HOJE, caixas: CAIXAS, conferencias: confs,
    cielo: { "2027-01-14": 30 }, banco: {},
    quadros: [{ data: "2027-01-14", quadro }], escutaNovas: 3,
    equipe: { trabalhando: [], faltas: [{ nome: "Ana Exemplo" }], atestados: [{ nome: "Beto Teste" }], folgas: [] },
    holerites: { rotulo: "dezembro", faltando: ["Ana Exemplo", "Beto Teste"] }
  });
  const t = a.map((x) => x.titulo.replace(/\s/g, " "));
  assert.equal(a[0].nivel, "erro", "falta de dinheiro vem primeiro");
  assert.equal(t[0], "Caixa 2 fechou com falta de R$ 12,40");
  assert.ok(t.includes("Caixa 1 aberto desde 07:00"));
  assert.ok(t.includes("Caixa 1 ficou aberto em 14/01"));
  assert.ok(t.includes("1 fechamento sem o cupom do Diamante"));
  assert.ok(t.includes("Caixa 2 fechou com sobra de R$ 3,00"));
  assert.ok(!t.some((x) => x.includes("R$ 50,00")), "diferença antiga (mais de 3 dias) não aparece");
  const cielo = a.find((x) => x.titulo === "Vendas da Cielo não importadas");
  assert.ok(cielo && cielo.detalhe.includes("13/01") && !cielo.detalhe.includes("14/01"), "só o dia sem Cielo (13/01)");
  assert.ok(t.includes("Extrato do Banco do Brasil não importado"));
  const pix = a.find((x) => x.titulo === "Cartões e PIX de 14/01 com diferença");
  assert.match(pix.detalhe, /PIX maquininha: Cielo R\$\s15,77 a mais; PIX Delivery: BB R\$\s4,83 a menos/);
  assert.equal(pix.data, "2027-01-14");
  assert.ok(t.includes("3 mensagens novas no Veneza Escuta"));
  assert.ok(t.includes("1 falta hoje"));
  assert.ok(t.includes("Atestado hoje"));
  assert.ok(t.includes("Holerite de dezembro não registrado"));
  // nada para mostrar
  assert.deepEqual(P.atencao({ hoje: HOJE, caixas: CAIXAS, conferencias: [] }), []);
});

test("equipe do dia (RH)", () => {
  const ctx = { turmas: [{ id: "t1", ordem: 0 }], horarios: [{ id: "h", ordem: 0, dias: { 5: { entrada: "07:00", saida: "13:00" } } }],
    ref: "2027-01-11", ocorrencias: [{ id: "o", funcionario: "f2", tipo: "falta", data: HOJE }], feriados: [] };
  const fs = [{ id: "f1", nome: "Ana", turma: "t1" }, { id: "f2", nome: "Beto", turma: "t1" }, { id: "f3", nome: "Caio" }];
  const e = RH.equipeDoDia(ctx, fs, HOJE);
  assert.deepEqual(e.trabalhando.map((x) => x.nome), ["Ana"]);
  assert.deepEqual(e.faltas.map((x) => x.nome), ["Beto"]);
  assert.deepEqual(e.semEscala.map((x) => x.nome), ["Caio"]);
});

test("atenção: avisos do RH entram na lista, por nível", () => {
  const P2 = require("../sistema/js/painel.js");
  const r = P2.atencao({ hoje: "2026-11-15", caixas: [], conferencias: [],
    rhAvisos: [{ nivel: "info", icone: "pessoas", titulo: "Exame", detalhe: "x", link: "#rh-saude" },
      { nivel: "erro", icone: "pessoas", titulo: "Férias vencidas", detalhe: "y", link: "#rh-ferias" }] });
  assert.deepEqual(r.map((x) => x.titulo), ["Férias vencidas", "Exame"]);
});

test("início: vendido no último dia com cupom, lista do que fazer e feito hoje", () => {
  const cup = (din, pix) => ({ formas: { dinheiro: { vendas: din, receb: 500 }, pix: { vendas: pix, receb: 0 } } });
  const l = [
    c("x1", "fechamento", "caixa1", "2027-01-14", "19:00", { cupom: cup(10000, 2000), diferenca_centavos: -50 }),
    c("x2", "fechamento", "caixa2", "2027-01-14", "19:10", { pendente: true }),
    c("x3", "fechamento", "caixa2", "2027-01-13", "19:10", { cupom: cup(99999, 0) }),
    c("x4", "fechamento", "caixa1", HOJE, "20:00", { diferenca_centavos: 0, operador: "FULANO" }),
    c("x5", "fechamento", "caixa2", HOJE, "20:05", { pendente: true })
  ];
  assert.deepEqual(P.vendidoNoDia(l, HOJE), { data: "2027-01-14", total: 12000, caixas: 1, semCupom: 1 });
  assert.equal(P.vendidoNoDia([], HOJE), null);
  const t = P.tarefas([
    { nivel: "erro", link: "#conferir", titulo: "falta" },
    { nivel: "info", link: "#caixa", titulo: "aberto" },
    { nivel: "aviso", link: "#importar", titulo: "cielo" },
    { nivel: "info", link: "#escuta-mensagens", titulo: "msg" },
    { nivel: "aviso", link: "#rh-ferias", titulo: "férias" },
    { nivel: "aviso", link: "#compras", titulo: "comprar" }
  ]);
  assert.deepEqual(t.agora.map((x) => x.titulo + ":" + x.acao), ["falta:Conferir", "aberto:Contar", "cielo:Enviar"]);
  assert.deepEqual(t.depois.map((x) => x.titulo + ":" + x.acao), ["msg:Ler", "férias:Ver", "comprar:Lista"]);
  const f = P.feitosHoje(l, CAIXAS, HOJE);
  assert.deepEqual(f.map((x) => x.titulo), ["Caixa 1 fechado: bateu", "Caixa 2 fechado: falta o cupom"]);
  assert.equal(f[0].detalhe, "20:00 · FULANO");
});

test("contagem terminada, adiar/ocultar e esconder valores", () => {
  const inv = [
    { id: "a", nome: "Estoque negativo", situacao: "terminada", responsavel: "x@func", inventario_itens: [{ contado: 2 }, { contado: 0 }, { nao_achou: true }] },
    { id: "b", nome: "Curva A", situacao: "aberta", responsavel: "x@func", inventario_itens: [] },
    { id: "c", nome: "Velha", situacao: "fechada", responsavel: "x@func", inventario_itens: [] }
  ];
  const l = P.contagensTerminadas(inv, () => "Fulano");
  assert.equal(l.length, 1);
  assert.equal(l[0].titulo, "Fulano terminou a contagem “Estoque negativo”");
  assert.match(l[0].detalhe, /^2 produtos contados · 1 não achou/);
  const t = P.tarefas(l);
  assert.equal(t.agora.length, 1);
  assert.equal(t.agora[0].acao, "Conferir");

  const itens = [{ titulo: "A" }, { titulo: "B", chave: "k" }, { titulo: "C" }];
  const f = P.filtrarAdiados(itens, { A: "2026-12-08", k: "sempre", C: "2026-12-07" }, "2026-12-07");
  assert.deepEqual(f.mostrar.map((x) => x.titulo), ["C"]);
  assert.equal(f.escondidos.length, 2);
  assert.deepEqual(P.limparAdiados({ A: "2026-12-08", k: "sempre", C: "2026-12-07", Z: "sempre" }, itens, "2026-12-07"), { A: "2026-12-08", k: "sempre" });

  assert.equal(P.ocultarValores("Falta de R$ 54,38"), "Falta de R$ •••");
  assert.equal(P.ocultarValores("R$ 1.234 mil · custo estimado R$ 12.345,67."), "R$ ••• · custo estimado R$ •••.");
  assert.equal(P.ocultarValores("3 caixas"), "3 caixas");
});

test("pendências do caixa: uma por ocorrência, ignorar some daqui e do Início", () => {
  const drive = [
    { arquivo_id: "arq1", arquivo_nome: "13 01 2027-Caixa1.pdf", caixa: "caixa1", data: "2027-01-13", situacao: "conferir", mensagem: "Somas não batem." },
    { arquivo_id: "arq2", arquivo_nome: "x.pdf", caixa: "caixa2", data: "2026-12-01", situacao: "sem_fechamento", mensagem: "" },   // velho: fora
    { arquivo_id: "arq3", arquivo_nome: "y.pdf", caixa: "caixa2", data: "2027-01-14", situacao: "gravado" }
  ];
  let r = P.pendenciasDoCaixa({ hoje: HOJE, caixas: CAIXAS, conferencias: confs, drive });
  assert.deepEqual(r.map((x) => x.chave), ["a:caixa1:20270114", "drive:arq1"]);   // o sem cupom de 13/01 está no Drive para conferir
  r = P.pendenciasDoCaixa({ hoje: HOJE, caixas: CAIXAS, conferencias: confs, drive: [] });
  assert.deepEqual(r.map((x) => x.tipo), ["aberto", "sem_cupom"]);
  const texto = P.gravarIgnoradas({}, "a:caixa1:20270114", HOJE);
  const ign = P.lerIgnoradas(P.gravarIgnoradas(P.lerIgnoradas(texto), "c:caixa1:20270113", HOJE));
  assert.deepEqual(P.pendenciasDoCaixa({ hoje: HOJE, caixas: CAIXAS, conferencias: confs, drive: [], ignoradas: ign }), []);
  const at = P.atencao({ hoje: HOJE, caixas: CAIXAS, conferencias: confs, ignoradas: ign });
  assert.ok(!at.some((x) => /ficou aberto|sem o cupom/.test(x.titulo)));
  assert.ok(at.some((x) => /aberto desde/.test(x.titulo)), "o caixa aberto hoje continua");
  // velhas (mais de 60 dias) saem da lista guardada; nunca passa de 500 caracteres
  assert.equal(P.gravarIgnoradas({ "a:caixa1:20261001": true }, null, HOJE), "");
  const muitas = {};
  for (let i = 0; i < 60; i++) muitas["c:caixa1:202701" + String(i % 28 + 1).padStart(2, "0") + i] = true;
  assert.ok(P.gravarIgnoradas(P.lerIgnoradas(Object.keys(muitas).join(",")), "a:caixa2:20270115", HOJE).length <= 500);
});
