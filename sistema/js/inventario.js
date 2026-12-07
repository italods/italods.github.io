/*
 * Inventário rotativo (puras + testes em tests/inventario.test.js): resultado de uma contagem (bateu, diferente com o valor,
 * não achou, falta contar), texto do lugar ("G1 · parede · M3 · P2"), progresso e o arquivo de ajuste (provisório).
 * Valor da diferença: pelo custo estimado (curva ABC) quando tem; senão pelo preço de venda (e diz qual).
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(raiz && raiz.Mapa);
  else raiz.Inventario = fabrica(raiz.Mapa);
})(typeof self !== "undefined" ? self : this, function (Mapa) {
  "use strict";

  var ORIGENS = { escolher: "Eu escolho os produtos", lugar: "Um lugar do mapa", curva_a: "Curva A (mais vendidos)", negativo: "Estoque negativo", sem_contar: "Sem contar há 30 dias" };

  function arred(n) { return Math.round(n * 1000) / 1000; }

  // "G1 · lado da parede · M3 · P2" (curto: "G1 parede · M3 P2")
  function lugarTexto(local, modulo, prateleira, M) {
    M = M || Mapa;
    if (!local) return "sem lugar no mapa";
    var lc = M && M.local ? M.local(local) : null, nome = lc ? lc.nome.replace(" (de frente para os caixas)", "") : local;
    if (modulo != null) nome += " · M" + modulo + " " + (Number(prateleira) === 0 ? "Base" : "P" + prateleira);
    return nome;
  }

  /*
   * itens = [{codigo, descricao, estoque_sistema, contado, nao_achou, custo_centavos, preco_centavos}]
   * → { total, contados, bateram: [], diferentes: [{..., diferenca, valor, peloPreco}], naoAchou: [], faltam: [],
   *     falta (R$ que sumiu), sobra (R$ a mais), peloPreco (algum valor foi pelo preço de venda) }
   */
  function resultado(itens) {
    var r = { total: 0, contados: 0, bateram: [], diferentes: [], naoAchou: [], faltam: [], falta: 0, sobra: 0, peloPreco: false };
    (itens || []).forEach(function (it) {
      r.total++;
      if (it.nao_achou) { r.contados++; r.naoAchou.push(it); return; }
      if (it.contado == null) { r.faltam.push(it); return; }
      r.contados++;
      var sist = it.estoque_sistema == null ? 0 : Number(it.estoque_sistema), dif = arred(Number(it.contado) - sist);
      if (dif === 0) { r.bateram.push(it); return; }
      var unit = it.custo_centavos != null ? Number(it.custo_centavos) : it.preco_centavos != null ? Number(it.preco_centavos) : null;
      var peloPreco = it.custo_centavos == null && unit != null;
      var valor = unit == null ? null : Math.round(dif * unit);
      if (peloPreco) r.peloPreco = true;
      if (valor != null) { if (valor < 0) r.falta += -valor; else r.sobra += valor; }
      r.diferentes.push(Object.assign({}, it, { diferenca: dif, valor: valor, peloPreco: peloPreco }));
    });
    // maior prejuízo primeiro
    r.diferentes.sort(function (a, b) { return (a.valor == null ? 0 : a.valor) - (b.valor == null ? 0 : b.valor) || a.diferenca - b.diferenca; });
    return r;
  }

  function progresso(itens) {
    var t = (itens || []).length, c = (itens || []).filter(function (x) { return x.contado != null || x.nao_achou; }).length;
    return { total: t, contados: c, pct: t ? Math.round(c * 100 / t) : 0 };
  }

  // Arquivo de ajuste (provisório até chegar o formato do Diamante): código de barras (ou código);quantidade contada
  function txtAjuste(itens) {
    return (itens || []).filter(function (it) { return it.contado != null && !it.nao_achou; }).map(function (it) {
      var ean = it.ean || (it.produtos && it.produtos.ean) || "";
      return (String(ean).replace(/\D/g, "") || String(it.codigo)) + ";" + String(arred(Number(it.contado))).replace(".", ",");
    }).join("\r\n") + "\r\n";
  }

  // Nome sugerido para a contagem
  function nomeSugerido(origem, local, de, ate, M) {
    M = M || Mapa;
    if (origem === "lugar" && local) {
      var lc = M && M.local ? M.local(local) : null, n = lc ? lc.nome.replace(" (de frente para os caixas)", "") : local;
      if (de || ate) n += " · M" + (de || 1) + (ate && ate !== de ? "–" + ate : "");
      return n;
    }
    return { escolher: "Produtos escolhidos", curva_a: "Curva A", negativo: "Estoque negativo", sem_contar: "Sem contar há 30 dias" }[origem] || "Contagem";
  }

  // Login do funcionário: usuário (definido em Funcionários) → e-mail interno do Supabase Auth
  var DOMINIO_USUARIO = "func.italods.com.br";
  function usuarioValido(u) { return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(String(u || "")); }
  function semAcento(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function usuarioSugerido(nome) {
    var partes = semAcento(nome).toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
    var u = partes[0] || "";
    if (u.length < 3 && partes[1]) u += "." + partes[1];
    return u.slice(0, 30);
  }
  function emailDoUsuario(u) { return String(u || "").trim().toLowerCase() + "@" + DOMINIO_USUARIO; }
  function loginParaEmail(texto) {
    var t = String(texto || "").trim();
    return t.indexOf("@") >= 0 ? t : emailDoUsuario(t);
  }
  function usuarioDoEmail(email) {
    var e = String(email || "").toLowerCase(), fim = "@" + DOMINIO_USUARIO;
    return e.slice(-fim.length) === fim ? e.slice(0, -fim.length) : e;
  }

  return { DOMINIO_USUARIO: DOMINIO_USUARIO, usuarioValido: usuarioValido, usuarioSugerido: usuarioSugerido,
    emailDoUsuario: emailDoUsuario, loginParaEmail: loginParaEmail, usuarioDoEmail: usuarioDoEmail, ORIGENS: ORIGENS, lugarTexto: lugarTexto, resultado: resultado, progresso: progresso, txtAjuste: txtAjuste, nomeSugerido: nomeSugerido };
});
