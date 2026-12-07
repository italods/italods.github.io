/*
 * Coletor de código de barras (puras + testes em tests/coletor.test.js). A coleta fica no celular até enviar:
 * { id, nome, tipo, modo ("soma" = cada bipe soma 1, "pergunta" = digita a quantidade), criada_em, itens: [...] }.
 * Item: { ean, codigo (do Diamante, null = fora do cadastro), descricao, unidade, qtd, foto (só dos pendentes) }.
 * O arquivo TXT ainda é provisório (código;quantidade): o formato do coletor do Diamante entra quando chegar o exemplo.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Coletor = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var TIPOS = { balanco: "Balanço / estoque", nota: "Nota de entrada", pedido: "Pedido", etiquetas: "Etiquetas" };

  function uuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  }

  function novaColeta(nome, tipo, modo, agora) {
    return { id: uuid(), nome: String(nome || "").trim().slice(0, 80) || "Coleta", tipo: TIPOS[tipo] ? tipo : "balanco",
      modo: modo === "pergunta" ? "pergunta" : "soma", criada_em: (agora || new Date()).toISOString(), itens: [], enviada_em: null };
  }

  function soDigitos(s) { return String(s == null ? "" : s).replace(/\D/g, ""); }
  function semZeros(s) { return soDigitos(s).replace(/^0+/, ""); }

  /*
   * Acha o produto pelo que foi bipado ou digitado. indice = { porEan: {ean sem zeros: [codigo]}, produtos: {codigo: p} }
   * (o mesmo de Prateleira.indice). Número curto (até 6 dígitos) que não é código de barras vale como código do Diamante.
   */
  function achar(indice, lido) {
    var d = soDigitos(lido);
    if (!d) return null;
    var l = indice && indice.porEan && indice.porEan[semZeros(d)];
    if (l && l.length) return indice.produtos[l[0]] || null;
    if (d.length <= 6 && indice && indice.produtos && indice.produtos[Number(d)]) return indice.produtos[Number(d)];
    return null;
  }

  // Quantidade digitada ("3", "1,5", "0,250") → número com até 3 casas, ou null se inválida
  function lerQtd(s) {
    var t = String(s == null ? "" : s).trim().replace(/\s/g, "");
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "");
    t = t.replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    var n = Math.round(Number(t) * 1000) / 1000;
    return n > 0 && n < 100000 ? n : null;
  }

  function chave(it) { return it.codigo != null ? "c" + it.codigo : "e" + semZeros(it.ean); }

  /*
   * Põe um bipe na coleta. O mesmo produto soma na linha que já existe e ela sobe para o topo.
   * Devolve a coleta nova (não muda a recebida) e o item.
   */
  function adicionar(coleta, lido, produto, qtd) {
    var ean = soDigitos(lido), q = qtd == null ? 1 : qtd;
    var novo = { ean: produto && produto.ean ? soDigitos(produto.ean) || ean : ean, codigo: produto ? produto.codigo : null,
      descricao: produto ? produto.descricao : "", unidade: produto ? produto.unidade || "" : "", qtd: 0 };
    if (!produto) novo.ean = ean;
    var k = chave(novo), achado = null, resto = [];
    coleta.itens.forEach(function (it) { if (!achado && chave(it) === k) achado = it; else resto.push(it); });
    var item = Object.assign({}, achado || novo);
    item.qtd = Math.round((Number(item.qtd) + q) * 1000) / 1000;
    return { coleta: Object.assign({}, coleta, { itens: [item].concat(resto) }), item: item };
  }

  function mudarQtd(coleta, k, qtd) {
    var itens = coleta.itens.map(function (it) { return chave(it) === k ? Object.assign({}, it, { qtd: qtd }) : it; })
      .filter(function (it) { return it.qtd > 0; });
    return Object.assign({}, coleta, { itens: itens });
  }
  function remover(coleta, k) {
    return Object.assign({}, coleta, { itens: coleta.itens.filter(function (it) { return chave(it) !== k; }) });
  }
  function anotar(coleta, k, campos) {
    return Object.assign({}, coleta, { itens: coleta.itens.map(function (it) { return chave(it) === k ? Object.assign({}, it, campos) : it; }) });
  }

  function resumo(coleta) {
    var r = { produtos: 0, unidades: 0, desconhecidos: 0, semFoto: 0 };
    (coleta.itens || []).forEach(function (it) {
      r.produtos++; r.unidades += Number(it.qtd) || 0;
      if (it.codigo == null) { r.desconhecidos++; if (!it.foto) r.semFoto++; }
    });
    r.unidades = Math.round(r.unidades * 1000) / 1000;
    return r;
  }

  function qtdTexto(q) {
    return Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  }

  // TXT provisório: uma linha por produto, "código de barras;quantidade" (vírgula decimal), fim de linha do Windows
  function txt(coleta) {
    return (coleta.itens || []).slice().reverse().map(function (it) {
      return (it.ean || String(it.codigo)) + ";" + String(it.qtd).replace(".", ",");
    }).join("\r\n") + "\r\n";
  }

  function nomeArquivo(coleta) {
    var base = String(coleta.nome || "coleta").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "COLETA";
    var d = new Date(coleta.criada_em);
    var dd = ("0" + d.getDate()).slice(-2), mm = ("0" + (d.getMonth() + 1)).slice(-2);
    return base + "-" + dd + "-" + mm + ".txt";
  }

  // Linha da coleta para a tabela coletas (sem as fotos, que vão para a pasta)
  function paraBanco(coleta) {
    var r = resumo(coleta);
    return { id: coleta.id, nome: coleta.nome, tipo: coleta.tipo, criada_em: coleta.criada_em, produtos: r.produtos, unidades: r.unidades,
      itens: coleta.itens.map(function (it) { return { ean: it.ean, codigo: it.codigo, descricao: it.descricao, unidade: it.unidade, qtd: it.qtd }; }) };
  }

  return { TIPOS: TIPOS, uuid: uuid, novaColeta: novaColeta, soDigitos: soDigitos, achar: achar, lerQtd: lerQtd, chave: chave,
    adicionar: adicionar, mudarQtd: mudarQtd, remover: remover, anotar: anotar, resumo: resumo, qtdTexto: qtdTexto, txt: txt,
    nomeArquivo: nomeArquivo, paraBanco: paraBanco };
});
