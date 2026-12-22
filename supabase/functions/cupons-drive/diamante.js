/*
 * Cupom "Fechamento de turno" do ERP Diamante: leitura do texto (PDF ou colado), conferência das
 * somas e o esperado de cada forma de pagamento. Funções puras (navegador e Node), centavos inteiros.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Diamante = fabrica();
})(typeof self !== "undefined" ? self : typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Formas do cupom, na ordem em que aparecem. "chave" é o nome guardado no banco.
  var FORMAS = [
    { chave: "dinheiro", nome: "Dinheiro", curto: "Dinheiro", cupom: "DINHEIRO" },
    { chave: "carteira", nome: "Carteira (fiado)", curto: "Carteira", cupom: "CARTEIRA" },
    { chave: "credito", nome: "Cartão crédito", curto: "Crédito", cupom: "CARTAO CREDITO" },
    { chave: "debito", nome: "Cartão débito", curto: "Débito", cupom: "CARTAO DEBITO" },
    { chave: "pix", nome: "PIX (maquininha)", curto: "PIX", cupom: "PIX" },
    { chave: "pix_delivery", nome: "PIX Delivery", curto: "PIX Delivery", cupom: "PIX DELIVERY" }
  ];
  var POR_CUPOM = {};
  FORMAS.forEach(function (f) { POR_CUPOM[f.cupom] = f.chave; });
  // Desde meados de nov/2026 o Diamante escreve "PIX EXTERNO" no lugar de "PIX DELIVERY" (é a mesma forma)
  POR_CUPOM["PIX EXTERNO"] = "pix_delivery";
  // Boleto (dez/2026, cupom de 17/12): venda a prazo como a carteira; soma na carteira (o banco só conhece as 6 formas)
  POR_CUPOM["BOLETO"] = "carteira";
  // PIX DELIVERY/EXTERNO antes de PIX, para o PIX não "engolir" o resto do nome
  var RE_FORMA = "(DINHEIRO|CARTEIRA|BOLETO|CARTAO CREDITO|CARTAO DEBITO|PIX DELIVERY|PIX EXTERNO|PIX)";
  var RE_VALOR = "(-?\\d{1,3}(?:\\.\\d{3})*,\\d{2})";

  // "1.234,56" -> 123456 ; "-1.500,00" -> -150000
  function centavos(texto) {
    var m = /^(-?)(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/.exec(String(texto || "").trim());
    if (!m) return null;
    var v = parseInt(m[2].replace(/\./g, ""), 10) * 100 + parseInt(m[3], 10);
    return m[1] ? -v : v;
  }

  function semAcento(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  var PARTICULAS = { DA: 1, DE: 1, DI: 1, DO: 1, DU: 1, DAS: 1, DOS: 1, E: 1 };
  // "MARIA APARECIDA DE CARVALHO" -> "MARIA A." ; "IRINEU" -> "IRINEU". Sem apelidos entre parênteses.
  function abreviarNome(nome) {
    var partes = String(nome || "").replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return "";
    var primeiro = partes[0].toUpperCase().slice(0, 20);
    var resto = partes.slice(1).filter(function (p) { return !PARTICULAS[p.toUpperCase()]; });
    return resto.length ? primeiro + " " + resto[0].charAt(0).toUpperCase() + "." : primeiro;
  }

  function cupomVazio() {
    var formas = {};
    FORMAS.forEach(function (f) { formas[f.chave] = { vendas: 0, receb: 0 }; });
    return {
      terminal: "", data: "", turno: "", operador: "", abertura: "", encerramento: "",
      formas: formas, venda_bruta: 0, fundo: 0, sangria: 0, devolucao: 0, recebimento: 0, total_liquido: 0,
      cancelamentos: 0, desconto: 0, acrescimos: 0, recebimentos: [], sangrias: [], origem: "digitado"
    };
  }

  // Junta pedaços de texto que vieram em linhas separadas e tira espaços repetidos
  function linhasDoTexto(texto) {
    return String(texto || "").replace(/\r/g, "").split("\n").map(function (l) {
      return semAcento(l).replace(/\s+/g, " ").trim().toUpperCase();
    }).filter(Boolean);
  }

  /*
   * Lê o texto do cupom. Devolve { cupom, erros: [texto] }.
   * erros vazio = leu o essencial (terminal, data e as formas de pagamento).
   */
  function lerCupom(texto) {
    var c = cupomVazio();
    c.origem = "pdf";
    var erros = [];
    var linhas = linhasDoTexto(texto);
    if (!linhas.some(function (l) { return l.indexOf("FECHAMENTO DE TURNO") >= 0; })) {
      return { cupom: null, erros: ["Este arquivo não parece um cupom de \"Fechamento de turno\" do Diamante."] };
    }
    var secao = "";
    var achouForma = {};
    var reCampo = /^([A-Z .]+?)\s*\.*\s*:\s*(.*)$/;
    var reForma = new RegExp("^" + RE_FORMA + " " + RE_VALOR + " " + RE_VALOR + "$");
    var reReceb = new RegExp("^" + RE_FORMA + " " + RE_VALOR + " (\\d{1,8}) - (.+)$");
    var reSangria = new RegExp("^" + RE_FORMA + " " + RE_VALOR + "$");
    var reResumo = new RegExp("^(VENDA BRUTA|FUNDO DE CAIXA|SANGRIA|RECEBIMENTO|DEVOLUCAO|DEVOLUCOES|TOTAL ENTRADAS|TOTAL SAIDAS|TOTAL CAIXA|TOTAL LIQUIDO|CANCELAMENTOS ITEM|DESCONTO|ACRESCIMOS|SUPRIMENTOS?|CANCELAMENTO ?NF)\\s*:?\\s*" + RE_VALOR + "$");
    var totais = {};
    linhas.forEach(function (l) {
      if (/RESUMO DE FORMAS/.test(l)) { secao = "formas"; return; }
      if (/RESUMO DO CAIXA/.test(l)) { secao = "caixa"; return; }
      if (/\*+ *RECEBIMENTOS/.test(l)) { secao = "receb"; return; }
      if (/\*+ *S A N G R I A S|\*+ *SANGRIAS/.test(l)) { secao = "sangrias"; return; }
      var m;
      if (secao === "receb" && (m = reReceb.exec(l))) {
        c.recebimentos.push({ forma: POR_CUPOM[m[1]], valor: centavos(m[2]), codigo: m[3], nome: abreviarNome(m[4]) });
        return;
      }
      if (secao === "sangrias" && (m = reSangria.exec(l))) {
        c.sangrias.push(Math.abs(centavos(m[2])));
        return;
      }
      if ((m = reForma.exec(l)) && secao !== "receb") {
        var ch = POR_CUPOM[m[1]], antes = achouForma[ch] ? c.formas[ch] : { vendas: 0, receb: 0 };
        c.formas[ch] = { vendas: antes.vendas + centavos(m[2]), receb: antes.receb + centavos(m[3]) };
        achouForma[ch] = true;
        return;
      }
      if ((m = reResumo.exec(l))) { totais[m[1]] = centavos(m[2]); return; }
      if ((m = reCampo.exec(l))) {
        var nome = m[1].replace(/\.+$/, "").replace(/\s+/g, " ").trim();
        var valor = m[2].trim();
        if (/^TERMINAL$/.test(nome)) c.terminal = valor.replace(/\D/g, "");
        else if (/^DATA MOV$/.test(nome)) {
          var d = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(valor);
          if (d) c.data = d[3] + "-" + d[2] + "-" + d[1];
        } else if (/^HORA ABERTURA$/.test(nome)) c.abertura = valor.slice(0, 8);
        else if (/^HORA ENC$/.test(nome)) c.encerramento = valor.slice(0, 8);
        else if (/^TURNO/.test(nome)) c.turno = valor.replace(/\s+/g, "");
        else if (/^OPERADOR$/.test(nome)) c.operador = valor.replace(/^\d+\s*-\s*/, "").slice(0, 80);
      }
    });
    var mapa = { "VENDA BRUTA": "venda_bruta", "FUNDO DE CAIXA": "fundo", "RECEBIMENTO": "recebimento",
      "TOTAL LIQUIDO": "total_liquido", "CANCELAMENTOS ITEM": "cancelamentos", "DESCONTO": "desconto", "ACRESCIMOS": "acrescimos" };
    Object.keys(mapa).forEach(function (k) { if (totais[k] != null) c[mapa[k]] = totais[k]; });
    if (totais.SANGRIA != null) c.sangria = Math.abs(totais.SANGRIA);
    // Devolução: dinheiro devolvido ao cliente, sai da gaveta (entra no "TOTAL SAIDAS" do Diamante)
    var dev = totais.DEVOLUCAO != null ? totais.DEVOLUCAO : totais.DEVOLUCOES;
    if (dev != null) c.devolucao = Math.abs(dev);
    // Suprimento (reforço de troco) entra na gaveta e no total líquido do Diamante
    var sup = totais.SUPRIMENTO != null ? totais.SUPRIMENTO : totais.SUPRIMENTOS;
    if (sup != null) c.suprimento = Math.abs(sup);
    // Nota cancelada: está na venda bruta, mas não nas formas (a venda bruta fica sem ela)
    var cnf = totais["CANCELAMENTO NF"] != null ? totais["CANCELAMENTO NF"] : totais.CANCELAMENTONF;
    if (cnf != null && Math.abs(cnf)) { c.cancelamento_nf = Math.abs(cnf); c.venda_bruta -= c.cancelamento_nf; }
    // Devolução que não foi em dinheiro (ex.: troca ou na carteira): o Diamante não tira do total líquido
    if (c.devolucao && totais["TOTAL LIQUIDO"] != null && liquidoCalculado(c) !== c.total_liquido &&
        liquidoCalculado(c) + c.devolucao === c.total_liquido) {
      c.devolucao_fora = c.devolucao;
      c.devolucao = 0;
    }
    if (!c.terminal) erros.push("Não encontrei o número do terminal.");
    if (!c.data) erros.push("Não encontrei a data do movimento.");
    var faltando = FORMAS.filter(function (f) { return !achouForma[f.chave]; }).map(function (f) { return f.nome; });
    if (faltando.length === FORMAS.length) erros.push("Não encontrei o resumo das formas de pagamento.");
    else if (faltando.length) erros.push("Faltou no cupom: " + faltando.join(", ") + ".");
    if (totais["TOTAL LIQUIDO"] == null) erros.push("Não encontrei o total líquido.");
    return { cupom: c, erros: erros };
  }

  function somaFormas(c, campo) {
    return FORMAS.reduce(function (s, f) { return s + ((c.formas[f.chave] || {})[campo] || 0); }, 0);
  }

  // Dinheiro esperado na gaveta, pela fórmula do Diamante (sangrias e devoluções saem da gaveta)
  function liquidoCalculado(c) {
    var d = c.formas.dinheiro || {};
    return (d.vendas || 0) + (d.receb || 0) + (c.fundo || 0) + (c.suprimento || 0) - (c.sangria || 0) - (c.devolucao || 0);
  }

  function brl(v) {
    return (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  /*
   * Confere as somas do cupom (pega erro de digitação ou de leitura).
   * Devolve [{ nivel: "erro" | "aviso", texto }]. Vazio = tudo bate.
   */
  function conferirCupom(c) {
    var r = [];
    function dif(nome, a, b, nivel) {
      if (a !== b) r.push({ nivel: nivel || "erro", texto: nome + ": " + brl(a) + " ≠ " + brl(b) + " (diferença " + brl(a - b) + ")." });
    }
    dif("Soma das vendas por forma × venda bruta", somaFormas(c, "vendas"), c.venda_bruta);
    dif("Soma dos recebimentos por forma × recebimento", somaFormas(c, "receb"), c.recebimento);
    dif("Total líquido calculado (dinheiro vendas + recebimentos + fundo + suprimento − sangrias − devoluções) × total líquido do cupom",
      liquidoCalculado(c), c.total_liquido);
    if (c.sangrias && c.sangrias.length) {
      dif("Lista de sangrias × total de sangrias", c.sangrias.reduce(function (s, v) { return s + v; }, 0), c.sangria);
    }
    if (c.recebimentos && c.recebimentos.length) {
      FORMAS.forEach(function (f) {
        var lista = c.recebimentos.filter(function (x) { return x.forma === f.chave; })
          .reduce(function (s, x) { return s + x.valor; }, 0);
        dif("Recebimentos listados em " + f.nome + " × resumo", lista, (c.formas[f.chave] || {}).receb || 0, "aviso");
      });
    }
    FORMAS.forEach(function (f) {
      var x = c.formas[f.chave] || {};
      if ((x.vendas || 0) < 0 || (x.receb || 0) < 0) r.push({ nivel: "erro", texto: f.nome + " com valor negativo." });
    });
    return r;
  }

  // Quanto deveria ter entrado em cada forma (vendas + recebimentos). Carteira é só informativo.
  function esperadoPorForma(c) {
    var e = {};
    FORMAS.forEach(function (f) {
      var x = c.formas[f.chave] || {};
      e[f.chave] = f.chave === "dinheiro" ? liquidoCalculado(c)
        : f.chave === "carteira" ? (x.vendas || 0) : (x.vendas || 0) + (x.receb || 0);
    });
    return e;
  }

  /*
   * O cupom é deste caixa? Devolve null (ok) ou a mensagem do problema.
   * Compara o terminal do cupom com o terminal cadastrado do caixa escolhido (config.CAIXAS).
   */
  function problemaCaixaDoCupom(caixas, cupom, caixaId) {
    if (!cupom || !cupom.terminal) return null;
    var escolhido = (caixas || []).filter(function (cx) { return cx.id === caixaId; })[0];
    var doCupom = caixaDoTerminal(caixas, cupom.terminal);
    if (!doCupom) return "O terminal " + cupom.terminal + " do cupom não está ligado a nenhum caixa (config.js).";
    if (!escolhido || doCupom.id !== escolhido.id) {
      return "Este cupom é do Terminal " + cupom.terminal + " (" + (doCupom.curto || doCupom.id) + "), mas o fechamento está no " +
        (escolhido ? escolhido.curto || escolhido.id : "caixa " + caixaId) + ".";
    }
    return null;
  }

  // Outro fechamento já salvo com cupom do mesmo caixa, dia e turno (para não importar duas vezes)
  function cupomRepetido(conferencias, cupom, caixa, data, idAtual) {
    if (!cupom) return null;
    return (conferencias || []).filter(function (r) {
      return r.tipo === "fechamento" && r.cupom && r.id !== idAtual && r.caixa === caixa && r.data === data &&
        String(r.cupom.turno || "") === String(cupom.turno || "");
    })[0] || null;
  }

  /*
   * Monta o texto do cupom a partir dos pedaços que o pdf.js devolve ({ str, transform: [.., .., .., .., x, y] }).
   * Pedaços com a mesma altura (y, tolerância de 3 pontos) formam uma linha, da esquerda para a direita.
   */
  function textoDeItensPdf(itens) {
    var pedacos = (itens || []).filter(function (i) { return i && String(i.str || "").trim(); }).map(function (i) {
      return { x: +i.transform[4], y: +i.transform[5], s: String(i.str) };
    });
    pedacos.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var linhas = [];
    pedacos.forEach(function (p) {
      var l = null;
      for (var k = 0; k < linhas.length; k++) if (Math.abs(linhas[k].y - p.y) <= 3) { l = linhas[k]; break; }
      if (l) l.p.push(p); else linhas.push({ y: p.y, p: [p] });
    });
    return linhas.map(function (l) {
      return l.p.sort(function (a, b) { return a.x - b.x; }).map(function (p) { return p.s; }).join(" ").replace(/\s+/g, " ").trim();
    }).join("\n");
  }

  // Caixa (de config.CAIXAS) que usa o terminal do cupom
  function caixaDoTerminal(caixas, terminal) {
    return (caixas || []).filter(function (cx) { return String(cx.terminal) === String(terminal); })[0] || null;
  }

  /*
   * Em qual fechamento salvo entra este cupom (aba Importar > Cupons do Diamante).
   * Caixa pelo terminal, mesmo dia, de preferência o que está "falta o cupom"; com vários,
   * o mais perto da hora de encerramento do cupom. Devolve { conferencia, caixa } ou { erro, caixa, repetido }.
   */
  function fechamentoDoCupom(caixas, conferencias, cupom) {
    function br(iso) { var p = String(iso || "").split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : iso; }
    function hm(h) { return String(h || "").slice(0, 5); }
    function minutos(h) { var p = hm(h).split(":"); return p.length === 2 ? +p[0] * 60 + +p[1] : null; }
    if (!cupom || !cupom.data) return { erro: "Não foi possível ler a data do cupom." };
    var cx = caixaDoTerminal(caixas, cupom.terminal);
    if (!cx) {
      return { erro: cupom.terminal ? "O terminal " + cupom.terminal + " do cupom não está ligado a nenhum caixa (config.js)."
        : "Não foi possível ler o terminal do cupom." };
    }
    var nome = cx.curto || cx.id;
    var fech = (conferencias || []).filter(function (r) {
      return r.tipo === "fechamento" && r.caixa === cx.id && r.data === cupom.data;
    });
    if (!fech.length) {
      return { caixa: cx, erro: "Não há contagem de fechamento do " + nome + " em " + br(cupom.data) +
        ". Salve a contagem primeiro (Caixa > Nova contagem) e importe o cupom de novo." };
    }
    var mesmo = fech.filter(function (r) { return r.cupom && String(r.cupom.turno || "") === String(cupom.turno || ""); })[0];
    if (mesmo) return { caixa: cx, repetido: mesmo, erro: "Este cupom já está no fechamento das " + hm(mesmo.hora) + "." };
    var livres = fech.filter(function (r) { return !r.cupom; });
    if (!livres.length) return { caixa: cx, erro: "Os fechamentos do " + nome + " em " + br(cupom.data) + " já têm cupom." };
    var fim = minutos(cupom.encerramento);
    livres.sort(function (a, b) {
      if (!!a.pendente !== !!b.pendente) return a.pendente ? -1 : 1;
      if (fim != null) {
        var da = Math.abs(minutos(a.hora) - fim), dbb = Math.abs(minutos(b.hora) - fim);
        if (da !== dbb) return da - dbb;
      }
      return hm(a.hora) < hm(b.hora) ? -1 : 1;
    });
    return { caixa: cx, conferencia: livres[0] };
  }

  /* ----------------------- Cupom fotografado (OCR) ----------------------- */

  // Palavras do cupom que a leitura da foto pode errar (comparadas sem acento, em maiúsculas)
  var ROTULOS = ["FECHAMENTO DE TURNO", "RESUMO DE FORMAS PAGTO", "RESUMO DO CAIXA", "FORMA PAGTO VENDAS RECBTOS",
    "CARTAO CREDITO", "CARTAO DEBITO", "PIX DELIVERY", "PIX EXTERNO", "DINHEIRO", "CARTEIRA", "PIX",
    "VENDA BRUTA", "FUNDO DE CAIXA", "SANGRIA", "RECEBIMENTO", "DEVOLUCAO", "TOTAL ENTRADAS", "TOTAL SAIDAS", "TOTAL CAIXA",
    "TOTAL LIQUIDO", "CANCELAMENTOS ITEM", "DESCONTO", "ACRESCIMOS", "SUPRIMENTO", "CANCELAMENTONF"];
  var CAMPOS = ["TERMINAL", "DATA MOV", "HORA ABERTURA", "HORA ENC", "DATA ENC", "TURNO", "OPERADOR"];

  function distancia(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    if (!m) return n;
    if (!n) return m;
    for (i = 0; i <= m; i++) d[i] = [i];
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return d[m][n];
  }

  // Valor em reais lido da foto: "1.000.50" / "1,000,50" / "1 000,5O" / "1000.50" -> "1.000,50"
  function valorDaFoto(t) {
    var s = String(t).replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/\s+/g, "");
    var neg = /^-/.test(s);
    s = s.replace(/^-/, "");
    var m = /^([\d.,']*\d)[.,'](\d{2})$/.exec(s);
    if (!m) return null;
    var inteiro = m[1].replace(/[.,']/g, "");
    if (!/^\d{1,9}$/.test(inteiro)) return null;
    inteiro = String(parseInt(inteiro, 10)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (neg ? "-" : "") + inteiro + "," + m[2];
  }

  /*
   * Arruma o texto que a leitura da foto devolve, para lerCupom entender: valores com ponto/vírgula trocados ou
   * milhar separado por espaço, "O" no lugar de "0", palavras conhecidas com 1–2 letras erradas ("DEB1TO"),
   * campos "TERMINAL ..... : 7" e os títulos "***** RECEBIMENTOS *****" / "***** S A N G R I A S *****".
   */
  function pareceValor(t) { return /\d/.test(t) && /[.,'][\dOo]{2}$/.test(t) && !/[A-NP-Z]/.test(t.replace(/^-/, "")); }
  function textoDeFoto(texto) {
    return linhasDoTexto(texto).map(function (l) {
      // títulos das listas: os asteriscos costumam virar letras ("FE EAA RECEBIMENTOS REL RA")
      if (!/\d[.,']\d\d/.test(l)) {
        var palavras = l.split(" ").map(function (w) { return w.replace(/[^A-Z0-9]/g, "").replace(/0/g, "O").replace(/1/g, "I").replace(/5/g, "S"); });
        var juntas = l.replace(/[^A-Z0-9]/g, "").replace(/0/g, "O").replace(/1/g, "I").replace(/5/g, "S");
        if (palavras.some(function (w) { return distancia(w, "RECEBIMENTOS") <= 2; })) return "***** RECEBIMENTOS *****";
        if (palavras.some(function (w) { return distancia(w, "SANGRIAS") <= 1; }) || /SANGRIAS/.test(juntas)) return "***** S A N G R I A S *****";
        if (/\*/.test(l)) return l;
      }
      var toks = l.split(" "), out = [];
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i], prox = toks[i + 1];
        // "1 000,50" (milhar separado por espaço)
        if (/^-?[\dOo]{1,3}$/.test(t) && prox && /^[\dOo]{3}[.,'][\dOo]{2}$/.test(prox)) { t = t + prox; i++; }
        out.push(pareceValor(t) ? (valorDaFoto(t) || t) : t);
      }
      // rótulo = palavras do começo da linha (com letra), até o primeiro número
      var rot = [], k = 0, doisPontos = false;
      for (; k < out.length; k++) {
        var tk = out[k], limpo = tk.replace(/[^A-Z0-9]/g, "");
        if (/:/.test(tk)) doisPontos = true;
        if (!limpo) continue;
        if (!/[A-Z]/.test(limpo) || pareceValor(tk)) break;
        rot.push(limpo.replace(/0/g, "O").replace(/1/g, "I").replace(/5/g, "S").replace(/8/g, "B"));
        if (/:$/.test(tk)) { k++; break; }
      }
      var rotulo = rot.join(" "), resto = out.slice(k).join(" ").replace(/^[.,:;_\s]+/, "").trim();
      if (!rotulo) return out.join(" ");
      var tol = function (alvo) { return alvo.length <= 4 ? 0 : alvo.length <= 8 ? 1 : 2; };
      var campo = CAMPOS.filter(function (c) { return distancia(rotulo, c) <= tol(c); })[0];
      if (campo === "TURNO") {
        var t = /(\d{1,4})\s*-\s*(\d{1,3})\s*$/.exec(resto);
        return "TURNO : " + (t ? t[1] + " - " + t[2] : resto);
      }
      if (campo) return campo + " : " + resto;
      var conhecido = ROTULOS.map(function (r) { return { r: r, d: distancia(rotulo, r) }; })
        .filter(function (x) { return x.d <= tol(x.r); }).sort(function (a, b) { return a.d - b.d; })[0];
      if (conhecido) return (conhecido.r + (doisPontos ? " : " : " ") + resto).trim();
      return out.join(" ");
    }).join("\n");
  }

  // Cupom a partir do texto lido de uma foto (mesmas regras do PDF, com a correção acima)
  function lerCupomFoto(texto) {
    var r = lerCupom(textoDeFoto(texto));
    if (r.cupom) r.cupom.origem = "foto";
    return r;
  }


  /*
   * Busca automática no Google Drive (função cupons-drive): o que fazer com um cupom lido.
   * leitura = resultado de lerCupom. Grava sozinho só quando o cupom foi lido inteiro, as somas
   * batem e há um fechamento livre do caixa e dia; senão deixa para o Italo conferir.
   * Devolve { situacao, caixa, conferencia, mensagem }:
   *   gravado (conferencia = id do fechamento), ja_tinha, sem_fechamento, conferir ou erro.
   * forcar = true grava mesmo com aviso nas somas ("Gravar assim mesmo").
   */
  function destinoAutomatico(caixas, conferencias, leitura, forcar) {
    var c = leitura && leitura.cupom;
    var fatais = ((leitura && leitura.erros) || []).filter(function (e) {
      return /Fechamento de turno|resumo das formas|terminal|data do movimento/.test(e);
    });
    if (!c || fatais.length) {
      return { situacao: "erro", caixa: null, conferencia: null,
        mensagem: (fatais[0] || (leitura && leitura.erros && leitura.erros[0]) || "Não consegui ler o cupom.") };
    }
    var m = fechamentoDoCupom(caixas, conferencias, c);
    var cx = m.caixa ? m.caixa.id : null;
    if (m.repetido) return { situacao: "ja_tinha", caixa: cx, conferencia: m.repetido.id, mensagem: m.erro };
    if (!m.caixa) return { situacao: "erro", caixa: null, conferencia: null, mensagem: m.erro };
    if (!m.conferencia) {
      var temFechamento = (conferencias || []).some(function (r) {
        return r.tipo === "fechamento" && r.caixa === cx && r.data === c.data;
      });
      if (!temFechamento) {
        return { situacao: "sem_fechamento", caixa: cx, conferencia: null,
          mensagem: "Ainda não há contagem de fechamento deste caixa neste dia. Quando a contagem for salva, o cupom entra na próxima busca." };
      }
      return { situacao: "conferir", caixa: cx, conferencia: null, mensagem: m.erro };
    }
    var problemas = leitura.erros.concat(conferirCupom(c).filter(function (a) { return a.nivel === "erro"; })
      .map(function (a) { return a.texto; }));
    if (problemas.length && !forcar) {
      return { situacao: "conferir", caixa: cx, conferencia: null, mensagem: problemas.join(" ") };
    }
    return { situacao: "gravado", caixa: cx, conferencia: m.conferencia.id,
      mensagem: problemas.length ? "Gravado assim mesmo: " + problemas.join(" ") : "" };
  }

  return {
    FORMAS: FORMAS,
    centavos: centavos,
    abreviarNome: abreviarNome,
    cupomVazio: cupomVazio,
    lerCupom: lerCupom,
    somaFormas: somaFormas,
    liquidoCalculado: liquidoCalculado,
    conferirCupom: conferirCupom,
    esperadoPorForma: esperadoPorForma,
    caixaDoTerminal: caixaDoTerminal,
    textoDeItensPdf: textoDeItensPdf,
    problemaCaixaDoCupom: problemaCaixaDoCupom,
    cupomRepetido: cupomRepetido,
    fechamentoDoCupom: fechamentoDoCupom,
    destinoAutomatico: destinoAutomatico,
    valorDaFoto: valorDaFoto,
    textoDeFoto: textoDeFoto,
    lerCupomFoto: lerCupomFoto
  };
});
