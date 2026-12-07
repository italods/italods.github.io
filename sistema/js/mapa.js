/*
 * Mapa da loja: planta do Supermercado Veneza em escala (da "Planta-Baixa-Veneza", medidas em centímetros) e as
 * contas do mapa. Funções puras (navegador + Node), com testes em tests/mapa.test.js.
 *
 * Coordenadas: x = largura (0 = parede esquerda de quem olha a planta, 976 = direita), y = profundidade
 * (0 = rua/entrada, 3720 = fundo). Cada gôndola de corredor tem duas faces (a = lado esquerdo da planta,
 * b = lado direito) e a ponta (0,40 m virada para os caixas). Mudou a loja: mude aqui (e não reuse um id).
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Mapa = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var LARGURA = 976, FUNDO = 3720, SALAO = 3393;

  // Peças da planta. tipo: gondola (com faces a/b e ponta), parede, horti, freezer, geladeira, caixa, balcao, area, fixo
  var PECAS = [
    { id: "G1", tipo: "gondola", nome: "G1", x: 209, y: 660, w: 91, h: 1140, ponta: 40, faces: ["lado da parede", "lado do G2"] },
    { id: "G2", tipo: "gondola", nome: "G2", x: 468, y: 660, w: 91, h: 1140, ponta: 40, faces: ["lado do G1", "lado do G3"] },
    { id: "G3", tipo: "gondola", nome: "G3", x: 727, y: 660, w: 91, h: 1140, ponta: 40, faces: ["lado do G2", "lado da parede"] },
    { id: "G4", tipo: "gondola", nome: "G4", x: 209, y: 1960, w: 91, h: 1060, ponta: 40, faces: ["lado da parede", "lado do G5"] },
    { id: "G5", tipo: "gondola", nome: "G5", x: 468, y: 1960, w: 91, h: 1010, ponta: 40, faces: ["lado do G4", "lado do horti"] },
    { id: "G6", tipo: "parede", nome: "G6 · parede", x: 0, y: 620, w: 50, h: 2420 },
    { id: "G7", tipo: "parede", nome: "G7 · parede", x: 932, y: 660, w: 44, h: 1300 },
    { id: "EST", tipo: "parede", nome: "Estoque", x: 932, y: 1960, w: 44, h: 1290 },
    { id: "H1", tipo: "horti", nome: "Horti 1", x: 694, y: 1960, w: 100, h: 200 },
    { id: "H2", tipo: "horti", nome: "Horti 2", x: 694, y: 2260, w: 100, h: 200 },
    { id: "CX1", tipo: "caixa", nome: "Caixa 1", x: 222, y: 317, w: 74, h: 165 },
    { id: "CX2", tipo: "caixa", nome: "Caixa 2", x: 392, y: 317, w: 74, h: 165 },
    { id: "BAL", tipo: "balcao", nome: "Balcão", x: 744, y: 286, w: 64, h: 182 },
    { id: "GEL", tipo: "geladeira", nome: "Geladeira de frios", x: 720, y: 3315, w: 162, h: 75 },
    { id: "ACO", tipo: "area", nome: "Açougue", x: 0, y: SALAO, w: 310, h: FUNDO - SALAO },
    { id: "FZ1", tipo: "freezer", nome: "Freezers (açougue)", x: 10, y: 3410, w: 290, h: 70 },
    { id: "FZ2", tipo: "freezer", nome: "Freezer 2", x: 465, y: 3410, w: 55, h: 180 },
    { id: "FZ3", tipo: "freezer", nome: "Freezer 3", x: 610, y: 3440, w: 56, h: 130 },
    { id: "FZ4", tipo: "freezer", nome: "Freezer 4", x: 320, y: 3635, w: 118, h: 68 },
    { id: "FZ5", tipo: "freezer", nome: "Freezer 5", x: 548, y: 3635, w: 85, h: 68 },
    { id: "QUA", tipo: "fixo", nome: "Quarto", x: 697, y: 3400, w: 210, h: 190 },
    { id: "BAN", tipo: "fixo", nome: "Banheiro", x: 697, y: 3590, w: 210, h: 130 },
    { id: "ESC", tipo: "fixo", nome: "Escada", x: 907, y: 3410, w: 69, h: 310 }
  ];
  var LETRA = { a: 0, b: 1 };

  // Lugares onde ficam produtos: as faces e pontas das gôndolas e as outras peças (menos as fixas)
  function locais() {
    var l = [];
    PECAS.forEach(function (p) {
      if (p.tipo === "fixo") return;
      if (p.tipo === "gondola") {
        l.push({ id: p.id + "-a", peca: p.id, nome: p.nome + " · " + p.faces[0] });
        l.push({ id: p.id + "-b", peca: p.id, nome: p.nome + " · " + p.faces[1] });
        l.push({ id: p.id + "-p", peca: p.id, nome: p.nome + " · ponta (de frente para os caixas)" });
      } else {
        l.push({ id: p.id, peca: p.id, nome: p.nome });
      }
    });
    return l;
  }
  function local(id) {
    var l = locais();
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }

  // Retângulo de cada local na planta (as faces são metade da gôndola, a ponta é a cabeça)
  function retangulos() {
    var r = [];
    PECAS.forEach(function (p) {
      if (p.tipo === "fixo") return;
      if (p.tipo === "gondola") {
        var meio = p.w / 2, corpo = p.h - p.ponta;
        r.push({ id: p.id + "-p", x: p.x, y: p.y, w: p.w, h: p.ponta });
        r.push({ id: p.id + "-a", x: p.x, y: p.y + p.ponta, w: meio, h: corpo });
        r.push({ id: p.id + "-b", x: p.x + meio, y: p.y + p.ponta, w: meio, h: corpo });
      } else {
        r.push({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h });
      }
    });
    return r;
  }

  // Vendas por local: ligacoes = [{codigo, local}], vendas = [{codigo, total_centavos, lucro_centavos}].
  // Produto em mais de um local conta inteiro em cada um (é o que aquele lugar oferece).
  function vendasPorLocal(ligacoes, vendas) {
    var porCodigo = {}, r = {};
    (vendas || []).forEach(function (v) { porCodigo[v.codigo] = v; });
    (ligacoes || []).forEach(function (g) {
      var x = r[g.local] || (r[g.local] = { produtos: 0, vendidos: 0, total: 0, lucro: 0 });
      x.produtos++;
      var v = porCodigo[g.codigo];
      if (v) { x.vendidos++; x.total += v.total_centavos; x.lucro += v.lucro_centavos || 0; }
    });
    return r;
  }

  // Nível de cor 0–4 (0 = sem produtos ligados ou sem vendas). Divide pelo maior valor do mapa.
  function nivel(valor, maior) {
    if (!valor || valor <= 0 || !maior) return 0;
    return Math.max(1, Math.min(4, Math.ceil(valor * 4 / maior)));
  }


  // ---------------------------------------------------------------- módulos e prateleiras
  // Cada lado tem "modulos" (1 = o mais perto da entrada) e "prateleiras" por módulo (1 = a de cima), mais a base (0, no
  // chão) se "base" não for false. "excecoes" = {"12": 5}: módulo com outro número de prateleiras.
  function prateleirasDoModulo(an, m) {
    var e = an && an.excecoes && an.excecoes[String(m)];
    if (e != null && e !== "" && !isNaN(e)) return Math.max(0, Math.min(20, Number(e)));
    return an && an.prateleiras ? Number(an.prateleiras) : 0;
  }
  function temBase(an) { return !an || an.base !== false; }
  function nomePrateleira(p, curto) { return p === 0 ? "Base" : (curto ? "P" : "Prateleira ") + p; }
  function nomePosicao(m, p) { return "Módulo " + m + " · " + nomePrateleira(p); }
  function existe(an, m, p) {
    var mods = an && an.modulos ? Number(an.modulos) : 0;
    if (!(m >= 1 && m <= mods)) return false;
    return p === 0 ? temBase(an) : p >= 1 && p <= prateleirasDoModulo(an, m);
  }

  /*
   * A "frente" de um lado: linhas = prateleiras de cima para baixo (1..maior, depois a base), colunas = módulos.
   * produtos = [{codigo, modulo, prateleira, total_centavos}]. Cada célula: {m, p, existe, produtos, vendidos, total, nivel}.
   * semPosicao = produtos do lado ainda sem prateleira.
   */
  function frente(an, produtos) {
    var mods = an && an.modulos ? Number(an.modulos) : 0, maior = 0, linhas = [], cel = {}, sem = { produtos: 0, total: 0 };
    for (var m = 1; m <= mods; m++) maior = Math.max(maior, prateleirasDoModulo(an, m));
    for (var p = 1; p <= maior; p++) linhas.push(p);
    if (mods && temBase(an)) linhas.push(0);
    (produtos || []).forEach(function (x) {
      var t = Number(x.total_centavos) || 0;
      if (x.modulo == null || !existe(an, Number(x.modulo), Number(x.prateleira))) { sem.produtos++; sem.total += t; return; }
      var k = x.modulo + "|" + x.prateleira, c = cel[k] || (cel[k] = { produtos: 0, vendidos: 0, total: 0 });
      c.produtos++; c.total += t; if (x.total_centavos != null) c.vendidos++;
    });
    var topo = 0;
    Object.keys(cel).forEach(function (k) { topo = Math.max(topo, cel[k].total); });
    var grade = linhas.map(function (p) {
      var cols = [];
      for (var m = 1; m <= mods; m++) {
        var c = cel[m + "|" + p] || { produtos: 0, vendidos: 0, total: 0 };
        cols.push({ m: m, p: p, existe: existe(an, m, p), produtos: c.produtos, vendidos: c.vendidos, total: c.total,
          nivel: !c.produtos ? 0 : c.total ? nivel(c.total, topo) : "ligado" });
      }
      return { p: p, nome: nomePrateleira(p, true), celulas: cols };
    });
    return { modulos: mods, linhas: grade, semPosicao: sem };
  }

  // Prateleira vizinha: dir = "cima", "baixo", "esquerda" (módulo anterior) ou "direita". null = não tem.
  function vizinha(an, m, p, dir) {
    var ordem = function (mod) { var l = []; for (var i = 1; i <= prateleirasDoModulo(an, mod); i++) l.push(i); if (temBase(an)) l.push(0); return l; };
    if (dir === "cima" || dir === "baixo") {
      var l = ordem(m), i = l.indexOf(p) + (dir === "cima" ? -1 : 1);
      return i >= 0 && i < l.length ? { m: m, p: l[i] } : null;
    }
    var m2 = m + (dir === "esquerda" ? -1 : 1);
    if (!(m2 >= 1 && m2 <= Number(an && an.modulos || 0))) return null;
    if (existe(an, m2, p)) return { m: m2, p: p };
    var l2 = ordem(m2);   // o módulo do lado tem menos prateleiras: vai para a mais baixa antes da base
    var semBase = l2.filter(function (x) { return x !== 0; });
    return { m: m2, p: p === 0 ? (l2.length ? l2[l2.length - 1] : 0) : semBase.length ? semBase[semBase.length - 1] : 0 };
  }

  // Exceções digitadas na tela: [{modulo, prateleiras}] → {"12": 5}, ignorando módulo fora do lado e o igual ao padrão
  function excecoesDe(linhas, modulos, padrao) {
    var r = {};
    (linhas || []).forEach(function (x) {
      var m = parseInt(x.modulo, 10), n = parseInt(x.prateleiras, 10);
      if (!(m >= 1 && m <= modulos) || isNaN(n) || n < 0 || n > 20 || n === Number(padrao || 0)) return;
      r[String(m)] = n;
    });
    return r;
  }

  function escXml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  /*
   * SVG da planta. op = { deitado: true (entrada à esquerda, para telas largas), niveis: {local: 0..4},
   * selecionado: id do local }. Cada local é um <rect data-local="..."> com classe mapa-local + nivel-N.
   */
  function svg(op) {
    op = op || {};
    var deitado = !!op.deitado, niveis = op.niveis || {}, sel = op.selecionado || "";
    // em pé: (x, y); deitado: gira para a entrada ficar à esquerda e a parede do G6 embaixo
    function t(x, y, w, h) { return deitado ? { x: y, y: LARGURA - x - w, w: h, h: w } : { x: x, y: y, w: w, h: h }; }
    var W = deitado ? FUNDO : LARGURA, H = deitado ? LARGURA : FUNDO;
    var partes = ['<svg class="mapa-svg" viewBox="' + (deitado ? "-70 -20 " + (W + 90) + " " + (H + 40) : "-20 -70 " + (W + 40) + " " + (H + 90)) + '" role="img" aria-label="Planta da loja">'];
    var c = t(0, 0, LARGURA, FUNDO);
    partes.push('<rect class="mapa-parede" x="' + c.x + '" y="' + c.y + '" width="' + c.w + '" height="' + c.h + '"/>');
    partes.push(deitado ? '<line class="mapa-divisa" x1="' + SALAO + '" y1="0" x2="' + SALAO + '" y2="' + LARGURA + '"/>'
      : '<line class="mapa-divisa" x1="0" y1="' + SALAO + '" x2="' + LARGURA + '" y2="' + SALAO + '"/>');
    partes.push(deitado ? '<line class="mapa-porta" x1="0" y1="' + (LARGURA - 784) + '" x2="0" y2="' + LARGURA + '"/>'
      : '<line class="mapa-porta" x1="0" y1="0" x2="784" y2="0"/>');
    partes.push(deitado
      ? '<text class="mapa-rotulo-fora" x="-24" y="' + (LARGURA / 2) + '" transform="rotate(-90 -24 ' + (LARGURA / 2) + ')" text-anchor="middle">ENTRADA</text>'
      : '<text class="mapa-rotulo-fora" x="' + (LARGURA / 2) + '" y="-24" text-anchor="middle">RUA · ENTRADA</text>');
    PECAS.filter(function (p) { return p.tipo === "fixo"; }).forEach(function (p) {
      var r = t(p.x, p.y, p.w, p.h);
      partes.push('<rect class="mapa-fixo" x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '"/>');
    });
    retangulos().forEach(function (q) {
      var r = t(q.x, q.y, q.w, q.h), lc = local(q.id);
      partes.push('<rect class="mapa-local nivel-' + (niveis[q.id] || 0) + (q.id === sel ? " selecionado" : "") + '" data-local="' + q.id +
        '" x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '" tabindex="0" role="button"><title>' + escXml(lc ? lc.nome : q.id) + "</title></rect>");
    });
    // nomes: um por peça, no meio
    PECAS.forEach(function (p) {
      var r = t(p.x, p.y, p.w, p.h), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      var nome = p.tipo === "gondola" ? p.nome : p.nome.replace(" · parede", "");
      var vertical = r.h > r.w * 1.5 && r.w < 140;
      var tam = (p.tipo === "gondola" || p.tipo === "parede" ? 46 : 34) * (deitado ? 1.4 : 1);
      partes.push('<text class="mapa-nome' + (p.tipo === "fixo" ? " fixo" : "") + '" x="' + cx + '" y="' + cy + '" font-size="' + tam +
        '" text-anchor="middle" dominant-baseline="central"' + (vertical ? ' transform="rotate(-90 ' + cx + " " + cy + ')"' : "") + ">" + escXml(nome) + "</text>");
    });
    partes.push("</svg>");
    return partes.join("");
  }

  return {
    LARGURA: LARGURA, FUNDO: FUNDO, PECAS: PECAS, LETRA: LETRA,
    locais: locais, local: local, retangulos: retangulos, vendasPorLocal: vendasPorLocal, nivel: nivel, svg: svg,
    prateleirasDoModulo: prateleirasDoModulo, temBase: temBase, nomePrateleira: nomePrateleira, nomePosicao: nomePosicao, existe: existe,
    frente: frente, vizinha: vizinha, excecoesDe: excecoesDe
  };
});
