/*
 * Foto da prateleira → produtos do cadastro. Funções puras (navegador + Node), com testes em tests/prateleira.test.js.
 * Entra o que o aparelho leu da foto (códigos de barras e o texto das etiquetas/embalagens) e sai a lista de
 * produtos sugeridos, cada um com o motivo. Nada é ligado sozinho: o Italo marca e confirma na tela.
 *
 * Texto: compara as palavras de cada linha lida (e de duas ou três linhas juntas, porque a etiqueta costuma ter nome, peso e preço em linhas separadas) com a
 * descrição dos produtos. Palavras raras valem mais (ex.: "CAMPONESA" vale mais que "LEITE"). Aceita 1 letra errada
 * nas palavras longas (erro comum da leitura). O preço da etiqueta igual ao do cadastro reforça a sugestão.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Prateleira = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var PARADAS = { DE: 1, DA: 1, DO: 1, DAS: 1, DOS: 1, COM: 1, SEM: 1, E: 1, C: 1, P: 1, A: 1, O: 1, EM: 1, NA: 1, NO: 1, UN: 1, UND: 1, UNID: 1, R: 1, RS: 1, CX: 1, PCT: 1, KG: 1 };
  var UNIDADES = { KG: "KG", G: "G", GR: "G", GRS: "G", ML: "ML", L: "L", LT: "L", LTS: "L", M: "M", MM: "MM", UN: "UN" };

  function normalizar(s) {
    var t = String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
      .replace(/[^A-Z0-9,.]+/g, " ");
    // 500 G / 500GR → 500G ; 1,5 L → 1.5L
    t = t.replace(/(\d+)[,.](\d+)\s*(KG|GRS|GR|G|ML|LTS|LT|L)\b/g, function (_, a, b, u) { return a + "." + b + UNIDADES[u]; });
    t = t.replace(/(\d+)\s*(KG|GRS|GR|G|ML|LTS|LT|L)\b/g, function (_, a, u) { return a + UNIDADES[u]; });
    return t.replace(/[,.](?!\d)/g, " ").replace(/\s+/g, " ").trim();
  }
  function palavras(s) {
    return normalizar(s).split(" ").filter(function (p) { return p.length >= 2 && !PARADAS[p] && !/^\d{1,2}$/.test(p); });
  }
  function semZeros(c) { return String(c || "").replace(/\D/g, "").replace(/^0+/, ""); }

  // Índice do cadastro: produtos = [{codigo, descricao, ean, preco_centavos}]
  function indice(produtos) {
    var ix = { produtos: {}, palavras: {}, porEan: {}, porLetra: {}, n: 0 };
    (produtos || []).forEach(function (p) {
      var ps = {}, lista = [];
      palavras(p.descricao).forEach(function (w) { if (!ps[w]) { ps[w] = true; lista.push(w); } });
      ix.produtos[p.codigo] = { codigo: p.codigo, descricao: p.descricao, preco: p.preco_centavos, ean: p.ean || "", unidade: p.unidade || "",
        estoque: p.estoque == null ? null : Number(p.estoque), palavras: lista };
      lista.forEach(function (w) { (ix.palavras[w] || (ix.palavras[w] = [])).push(p.codigo); });
      var e = semZeros(p.ean);
      if (e.length >= 6) (ix.porEan[e] || (ix.porEan[e] = [])).push(p.codigo);
      ix.n++;
    });
    Object.keys(ix.palavras).forEach(function (w) {
      if (w.length >= 5) (ix.porLetra[w.charAt(0) + w.length] || (ix.porLetra[w.charAt(0) + w.length] = [])).push(w);
    });
    return ix;
  }
  function peso(ix, w) { var l = ix.palavras[w]; return l ? Math.log(1 + ix.n / l.length) : 0; }

  // Uma letra trocada, sobrando ou faltando (só palavras de 5+ letras)
  function quase(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, erros = 0;
    while (i < a.length && j < b.length) {
      if (a.charAt(i) === b.charAt(j)) { i++; j++; continue; }
      if (++erros > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return erros + (a.length - i) + (b.length - j) <= 1;
  }
  function corrigirPalavra(ix, w) {
    if (ix.palavras[w] || w.length < 5 || /\d/.test(w)) return w;
    var achada = null;
    [-1, 0, 1].forEach(function (d) {
      (ix.porLetra[w.charAt(0) + (w.length + d)] || []).forEach(function (c) { if (!achada && quase(w, c)) achada = c; });
    });
    return achada || w;
  }

  function precos(texto) {
    var r = [];
    String(texto).replace(/(\d{1,4})[,.](\d{2})(?!\d)/g, function (_, a, b) { r.push(Number(a) * 100 + Number(b)); return _; });
    return r;
  }

  /*
   * leitura = { texto: "linhas lidas da foto", codigos: ["7891234567895", ...] }
   * Devolve [{ codigo, descricao, pontos (0–1), motivo, trecho }], mais provável primeiro.
   */
  function sugerir(ix, leitura, op) {
    op = op || {};
    var minimo = op.minimo || 0.6, achados = {};
    function anotar(codigo, pontos, motivo, trecho) {
      var a = achados[codigo];
      if (!a || pontos > a.pontos) achados[codigo] = { codigo: codigo, descricao: ix.produtos[codigo].descricao, pontos: pontos, motivo: motivo, trecho: trecho };
    }
    (leitura.codigos || []).forEach(function (c) {
      (ix.porEan[semZeros(c)] || []).forEach(function (cod) { anotar(cod, 1, "código de barras", String(c)); });
    });
    var linhas = String(leitura.texto || "").split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    var janelas = [];
    linhas.forEach(function (l, i) {
      janelas.push(l);
      if (i + 1 < linhas.length) janelas.push(l + " " + linhas[i + 1]);
      if (i + 2 < linhas.length) janelas.push(l + " " + linhas[i + 1] + " " + linhas[i + 2]);
    });
    var raras = ix.n * 0.08;
    janelas.forEach(function (jan) {
      var ws = {};
      palavras(jan).forEach(function (w) { ws[corrigirPalavra(ix, w)] = true; });
      var candidatos = {};
      Object.keys(ws).forEach(function (w) {
        var l = ix.palavras[w];
        if (l && l.length <= Math.max(raras, 3)) l.forEach(function (c) { candidatos[c] = true; });
      });
      var ps = precos(jan), melhores = [];
      Object.keys(candidatos).forEach(function (c) {
        var p = ix.produtos[c], total = 0, bate = 0, n = 0;
        p.palavras.forEach(function (w) { var pw = peso(ix, w); total += pw; if (ws[w]) { bate += pw; n++; } });
        if (!total || n < Math.min(2, p.palavras.length)) return;
        var pontos = bate / total, motivo = "texto";
        if (p.preco && ps.indexOf(p.preco) >= 0) { pontos += 0.15; motivo = "texto e preço"; }
        if (pontos >= minimo) melhores.push({ c: c, pontos: pontos, motivo: motivo });
      });
      melhores.sort(function (a, b) { return b.pontos - a.pontos; });
      melhores.forEach(function (m, i) {
        if (i < 3 && m.pontos >= melhores[0].pontos * 0.9) anotar(Number(m.c), m.pontos, m.motivo, jan.slice(0, 80));
      });
    });
    return Object.keys(achados).map(function (k) { var a = achados[k]; a.pontos = Math.min(1, Math.round(a.pontos * 100) / 100); return a; })
      .sort(function (a, b) { return b.pontos - a.pontos || a.descricao.localeCompare(b.descricao); })
      .slice(0, op.limite || 80);
  }

  return { normalizar: normalizar, palavras: palavras, indice: indice, sugerir: sugerir, quase: quase, semZeros: semZeros };
});
