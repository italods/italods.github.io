/*
 * Coletor de código de barras (puras + testes em tests/coletor.test.js). A coleta fica no celular até enviar:
 * { id, nome, tipo, modo ("soma" = cada bipe soma 1, "pergunta" = digita a quantidade), criada_em, itens: [...] }.
 * Item: { ean, codigo (do Diamante, null = fora do cadastro), descricao, unidade, qtd, foto (só dos pendentes) }.
 * Arquivo TXT no formato do coletor do Diamante (exemplo do Italo, dez/2026): uma linha por produto,
 * "código de barras com 14 dígitos (zeros à esquerda);quantidade com vírgula e 4 casas", fim de linha do Windows (CRLF).
 *   00000078921481;70,0000
 *   07899320355258;7,0000
 * Nome: <nome da coleta>-DDMMAAAA_HHMMSS.txt (ex.: bala-15112026_150319.txt).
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

  /*
   * Teclado de números da tela (no lugar do teclado do iPhone, que não abre sozinho depois de um bipe da câmera):
   * atual = o que já foi digitado; tecla = "0".."9", ",", "apagar" ou "limpar". Até 6 dígitos antes da vírgula e 3 depois.
   */
  function digitar(atual, tecla) {
    var t = String(atual || "");
    if (tecla === "apagar") return t.slice(0, -1);
    if (tecla === "limpar") return "";
    if (tecla === "," || tecla === ".") {
      if (t.indexOf(",") >= 0) return t;
      return (t || "0") + ",";
    }
    if (!/^[0-9]$/.test(tecla)) return t;
    var partes = t.split(",");
    if (partes.length === 2) return partes[1].length >= 3 ? t : t + tecla;
    if (t === "0") return tecla;
    return t.length >= 6 ? t : t + tecla;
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

  // Código do arquivo: o código de barras com 14 dígitos; sem código de barras, o código do Diamante com 14 dígitos
  function codigo14(it) {
    var d = semZeros(it.ean) || semZeros(it.codigo);
    if (!d) return null;
    return d.length >= 14 ? d : ("00000000000000" + d).slice(-14);
  }

  // Quantidade com vírgula e 4 casas (1,25 → "1,2500"), sem float: arredonda na 4ª casa
  function qtd4(q) {
    var n = Math.round(Number(q) * 10000);
    var inteiro = Math.floor(n / 10000), resto = String(n % 10000);
    return inteiro + "," + ("0000" + resto).slice(-4);
  }

  // TXT do Diamante, na ordem em que foi bipado (a lista guarda o mais recente no topo)
  function txt(coleta) {
    var linhas = (coleta.itens || []).slice().reverse().filter(function (it) { return codigo14(it) && Number(it.qtd) > 0; })
      .map(function (it) { return codigo14(it) + ";" + qtd4(it.qtd); });
    return linhas.length ? linhas.join("\r\n") + "\r\n" : "";
  }

  function doisDig(n) { return ("0" + n).slice(-2); }

  // <nome>-DDMMAAAA_HHMMSS.txt, com a hora em que o arquivo foi gerado (quando = Date; padrão: agora)
  function nomeArquivo(coleta, quando) {
    var base = String(coleta.nome || "coleta").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "coleta";
    var d = quando || new Date();
    return base + "-" + doisDig(d.getDate()) + doisDig(d.getMonth() + 1) + d.getFullYear() + "_" +
      doisDig(d.getHours()) + doisDig(d.getMinutes()) + doisDig(d.getSeconds()) + ".txt";
  }

  /*
   * Linha da coleta para a tabela coletas (sem as fotos, que vão para a pasta). opcoes.drive = true: o script do Google
   * leva o arquivo para a pasta do Drive (arquivo_nome/arquivo_texto já prontos, gerados aqui no aparelho).
   */
  function paraBanco(coleta, opcoes) {
    var r = resumo(coleta), o = opcoes || {};
    var linha = { id: coleta.id, nome: coleta.nome, tipo: coleta.tipo, criada_em: coleta.criada_em, produtos: r.produtos, unidades: r.unidades,
      itens: coleta.itens.map(function (it) { return { ean: it.ean, codigo: it.codigo, descricao: it.descricao, unidade: it.unidade, qtd: it.qtd }; }) };
    if (o.drive) {
      linha.drive_pedido = true;
      linha.arquivo_nome = nomeArquivo(coleta, o.quando);
      linha.arquivo_texto = txt(coleta);
    }
    return linha;
  }

  // Situação da coleta enviada em relação ao Drive (para a lista "Enviadas")
  function situacaoDrive(c) {
    if (c.drive_em) return "no_drive";
    if (c.drive_pedido) return "indo";
    return "fora";
  }

  return { TIPOS: TIPOS, uuid: uuid, novaColeta: novaColeta, soDigitos: soDigitos, achar: achar, lerQtd: lerQtd, digitar: digitar, chave: chave,
    adicionar: adicionar, mudarQtd: mudarQtd, remover: remover, anotar: anotar, resumo: resumo, qtdTexto: qtdTexto, txt: txt,
    codigo14: codigo14, qtd4: qtd4, nomeArquivo: nomeArquivo, paraBanco: paraBanco, situacaoDrive: situacaoDrive };
});
