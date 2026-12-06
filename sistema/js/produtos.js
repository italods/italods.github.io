/*
 * Cadastro de produtos: leitura do "Relatório de Produtos" do ERP Diamante exportado em Excel (.xlsx).
 * Tudo no aparelho: o .xlsx é aberto aqui (zip + XML, sem biblioteca) e só os campos do produto vão
 * para o banco (código, EAN, referência, descrição, unidade, preço em centavos e estoque).
 * O Diamante grava os acentos em CP850 e o Excel lê como Windows-1252 ("A€AI" = "AÇAI"): corrigido aqui.
 * Funções puras (navegador + Node), com testes em tests/produtos.test.js.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Produtos = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------- acentos (CP850 lido como Windows-1252)
  var CP850 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ";
  // Caracteres do Windows-1252 nas posições 0x80–0x9F
  var W1252 = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89,
    "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96,
    "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };
  // Sinais de que o texto veio trocado: não aparecem em descrição de produto em maiúsculas
  var SINAIS = /[€µ§ø\u0080-\u009fÒÖ]/;

  function byteW1252(ch) {
    if (W1252[ch] !== undefined) return W1252[ch];
    var c = ch.charCodeAt(0);
    return c >= 0x80 && c <= 0xff ? c : -1;
  }
  function corrigirAcentos(texto) {
    var s = String(texto == null ? "" : texto), out = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch.charCodeAt(0) < 0x80) { out += ch; continue; }
      var b = byteW1252(ch);
      out += b >= 0x80 ? CP850.charAt(b - 0x80) : ch;
    }
    return out;
  }
  function precisaCorrigir(textos) {
    return textos.some(function (t) { return SINAIS.test(String(t || "")); });
  }

  // ---------------------------------------------------------------- XML da planilha
  function desescapar(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (_, e) {
      var k = e.toLowerCase();
      if (k === "amp") return "&";
      if (k === "lt") return "<";
      if (k === "gt") return ">";
      if (k === "quot") return '"';
      if (k === "apos") return "'";
      return String.fromCodePoint(k.charAt(1) === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
    });
  }
  function colunaNumero(ref) {
    var letras = String(ref).replace(/[^A-Z]/gi, "").toUpperCase(), n = 0;
    for (var i = 0; i < letras.length; i++) n = n * 26 + (letras.charCodeAt(i) - 64);
    return n - 1;
  }
  function atributo(tag, nome) {
    var m = new RegExp("\\s" + nome + '="([^"]*)"').exec(tag);
    return m ? m[1] : null;
  }
  // Planilha (sheet1.xml) → lista de linhas; cada linha é um array (posição = coluna, A = 0).
  // Aceita texto inline (inlineStr), compartilhado (s, com a lista sharedStrings) e números.
  function lerPlanilhaXml(xml, compartilhados) {
    var linhas = [], reLinha = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, mL;
    var reCel = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    while ((mL = reLinha.exec(xml))) {
      var linha = [], corpo = mL[2] || "", nLinha = +atributo(mL[1], "r"), mC;
      reCel.lastIndex = 0;
      while ((mC = reCel.exec(corpo))) {
        var attrs = mC[1], dentro = mC[2] || "", tipo = atributo(attrs, "t"), ref = atributo(attrs, "r");
        var col = ref ? colunaNumero(ref) : linha.length, valor = null;
        if (tipo === "inlineStr") {
          var ts = dentro.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
          valor = desescapar(ts.map(function (t) { return t.replace(/^<t\b[^>]*>|<\/t>$/g, ""); }).join(""));
        } else {
          var v = /<v>([\s\S]*?)<\/v>/.exec(dentro);
          if (v) {
            if (tipo === "s") valor = (compartilhados || [])[+v[1]];
            else if (tipo === "str" || tipo === "e") valor = desescapar(v[1]);
            else if (tipo === "b") valor = v[1] === "1";
            else valor = Number(v[1]);
          }
        }
        linha[col] = valor;
      }
      if (nLinha > 0 && nLinha > linhas.length) linhas[nLinha - 1] = linha; else linhas.push(linha);
    }
    for (var i = 0; i < linhas.length; i++) if (!linhas[i]) linhas[i] = [];
    return linhas;
  }
  function lerCompartilhados(xml) {
    var lista = [], re = /<si\b[^>]*>([\s\S]*?)<\/si>/g, m;
    while ((m = re.exec(xml || ""))) {
      var ts = m[1].match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      lista.push(desescapar(ts.map(function (t) { return t.replace(/^<t\b[^>]*>|<\/t>$/g, ""); }).join("")));
    }
    return lista;
  }

  // ---------------------------------------------------------------- relatório de produtos
  function chaveCabecalho(t) {
    return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  }
  var COLUNAS = {
    codigo: ["codigo"], ean: ["ean", "codigodebarras", "gtin"], referencia: ["referencia"],
    descricao: ["descricao", "produto"], preco: ["prvenda", "precovenda", "precodevenda", "preco"],
    unidade: ["un", "unidade", "und"], estoque: ["estoque", "saldo", "qtdestoque"]
  };
  function acharCabecalho(linhas) {
    for (var i = 0; i < linhas.length && i < 200; i++) {
      var mapa = {};
      (linhas[i] || []).forEach(function (cel, col) {
        var k = chaveCabecalho(cel);
        Object.keys(COLUNAS).forEach(function (campo) {
          if (mapa[campo] === undefined && COLUNAS[campo].indexOf(k) >= 0) mapa[campo] = col;
        });
      });
      if (mapa.codigo !== undefined && mapa.descricao !== undefined) return { linha: i, colunas: mapa };
    }
    return null;
  }
  function dataDoRelatorio(linhas, ate) {
    for (var i = 0; i < ate; i++) {
      var celulas = linhas[i] || [];
      for (var j = 0; j < celulas.length; j++) {
        var m = /(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(celulas[j] || ""));
        if (m) return m[3] + "-" + m[2] + "-" + m[1] + "T" + (m[4] || "00") + ":" + (m[5] || "00") + ":" + (m[6] || "00") + "-03:00";
      }
    }
    return null;
  }
  function numero(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).trim().replace(/\s/g, "");
    if (/,\d{1,4}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function centavos(v) {
    var n = numero(v);
    return n === null ? null : Math.round(n * 100);
  }
  function texto(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }

  // Linhas da planilha → { produtos, ignoradas, avisos, data, acentosCorrigidos }
  function lerRelatorio(linhas) {
    var cab = acharCabecalho(linhas);
    if (!cab) throw new Error("Não achei as colunas \"Código\" e \"Descrição\". É o Relatório de Produtos do Diamante?");
    var c = cab.colunas, brutos = [], ignoradas = [];
    for (var i = cab.linha + 1; i < linhas.length; i++) {
      var l = linhas[i] || [];
      if (!l.some(function (x) { return x !== null && x !== undefined && x !== ""; })) continue;
      var cod = numero(l[c.codigo]);
      if (cod === null || cod <= 0 || Math.floor(cod) !== cod) { ignoradas.push({ linha: i + 1, motivo: "sem código" }); continue; }
      brutos.push({ linha: i + 1, codigo: cod, l: l });
    }
    var corrigir = precisaCorrigir(brutos.map(function (b) { return b.l[c.descricao]; }));
    var vistos = {}, produtos = [], avisos = [], eanEstranho = 0, semPreco = 0;
    brutos.forEach(function (b) {
      var l = b.l, desc = texto(l[c.descricao]);
      if (corrigir) desc = corrigirAcentos(desc);
      var prefixo = String(b.codigo) + " - ";
      if (desc.indexOf(prefixo) === 0) desc = desc.slice(prefixo.length).trim();
      if (!desc) { ignoradas.push({ linha: b.linha, motivo: "sem descrição" }); return; }
      if (vistos[b.codigo]) { ignoradas.push({ linha: b.linha, motivo: "código " + b.codigo + " repetido" }); return; }
      vistos[b.codigo] = true;
      var ean = c.ean !== undefined ? texto(l[c.ean]) : "";
      if (ean && !/^\d{1,14}$/.test(ean)) eanEstranho++;
      var preco = c.preco !== undefined ? centavos(l[c.preco]) : null;
      if (!preco) semPreco++;
      var ref = c.referencia !== undefined ? texto(l[c.referencia]) : "";
      var un = c.unidade !== undefined ? texto(l[c.unidade]).toUpperCase() : "";
      var est = c.estoque !== undefined ? numero(l[c.estoque]) : null;
      produtos.push({
        codigo: b.codigo,
        ean: ean ? ean.slice(0, 20) : null,
        referencia: ref ? ref.slice(0, 40) : null,
        descricao: desc.slice(0, 120),
        unidade: un ? un.slice(0, 6) : null,
        preco_centavos: preco === null ? null : Math.max(0, preco),
        estoque: est === null ? null : Math.round(est * 10000) / 10000
      });
    });
    if (eanEstranho) avisos.push(eanEstranho + (eanEstranho === 1 ? " produto tem" : " produtos têm") + " código de barras com sinais que não são números (vai como está).");
    if (semPreco) avisos.push(semPreco + (semPreco === 1 ? " produto está" : " produtos estão") + " sem preço de venda.");
    var data = dataDoRelatorio(linhas, cab.linha);
    produtos.forEach(function (p) { p.estoque_em = data; });
    return { produtos: produtos, ignoradas: ignoradas, avisos: avisos, data: data, acentosCorrigidos: corrigir };
  }

  function resumo(produtos) {
    var r = { total: produtos.length, comEstoque: 0, estoqueNegativo: 0, unidades: {} };
    produtos.forEach(function (p) {
      if (p.estoque > 0) r.comEstoque++;
      if (p.estoque < 0) r.estoqueNegativo++;
      var u = p.unidade || "?";
      r.unidades[u] = (r.unidades[u] || 0) + 1;
    });
    return r;
  }

  // ---------------------------------------------------------------- abrir o .xlsx (zip) no aparelho
  function u16(d, o) { return d.getUint16(o, true); }
  function u32(d, o) { return d.getUint32(o, true); }
  function listarZip(buf) {
    var d = new DataView(buf), fim = -1;
    for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
      if (u32(d, i) === 0x06054b50) { fim = i; break; }
    }
    if (fim < 0) throw new Error("O arquivo não é um Excel (.xlsx) válido.");
    var qtd = u16(d, fim + 10), pos = u32(d, fim + 16), entradas = [], dec = new TextDecoder("utf-8");
    for (var n = 0; n < qtd; n++) {
      if (u32(d, pos) !== 0x02014b50) throw new Error("O arquivo Excel está danificado.");
      var metodo = u16(d, pos + 10), tam = u32(d, pos + 20), lNome = u16(d, pos + 28), lExtra = u16(d, pos + 30),
        lComent = u16(d, pos + 32), local = u32(d, pos + 42);
      var nome = dec.decode(new Uint8Array(buf, pos + 46, lNome));
      entradas.push({ nome: nome, metodo: metodo, tamanho: tam, local: local });
      pos += 46 + lNome + lExtra + lComent;
    }
    return entradas;
  }
  function extrairZip(buf, entrada) {
    var d = new DataView(buf), p = entrada.local;
    if (u32(d, p) !== 0x04034b50) return Promise.reject(new Error("O arquivo Excel está danificado."));
    var ini = p + 30 + u16(d, p + 26) + u16(d, p + 28), dados = new Uint8Array(buf, ini, entrada.tamanho);
    if (entrada.metodo === 0) return Promise.resolve(new TextDecoder("utf-8").decode(dados));
    if (entrada.metodo !== 8) return Promise.reject(new Error("Formato de compactação do Excel não suportado."));
    var fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(fluxo).text();
  }
  // ArrayBuffer do .xlsx → Promise das linhas da primeira planilha
  function lerXlsx(buf) {
    var entradas;
    try { entradas = listarZip(buf); } catch (e) { return Promise.reject(e); }
    var planilhas = entradas.filter(function (e) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(e.nome); })
      .sort(function (a, b) { return a.nome.localeCompare(b.nome, "en", { numeric: true }); });
    if (!planilhas.length) return Promise.reject(new Error("Não achei nenhuma planilha dentro do arquivo."));
    var comp = entradas.filter(function (e) { return e.nome === "xl/sharedStrings.xml"; })[0];
    return (comp ? extrairZip(buf, comp) : Promise.resolve("")).then(function (xmlComp) {
      return extrairZip(buf, planilhas[0]).then(function (xml) { return lerPlanilhaXml(xml, lerCompartilhados(xmlComp)); });
    });
  }

  return {
    corrigirAcentos: corrigirAcentos,
    precisaCorrigir: precisaCorrigir,
    lerPlanilhaXml: lerPlanilhaXml,
    lerCompartilhados: lerCompartilhados,
    lerRelatorio: lerRelatorio,
    resumo: resumo,
    listarZip: listarZip,
    lerXlsx: lerXlsx
  };
});
