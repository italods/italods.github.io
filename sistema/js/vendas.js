/*
 * Vendas do mês por produto: leitura da "Curva ABC de Produtos - Vendas" do ERP Diamante (.xlsx) e as contas
 * da tela "Vendas do mês". Funções puras (navegador + Node), com testes em tests/vendas.test.js.
 * O .xlsx é aberto por Produtos.lerXlsx (no aparelho). Dinheiro em centavos.
 *
 * O "Lucro%" do Diamante é sobre o valor vendido (lucro bruto pelo custo líquido). Produto sem custo
 * cadastrado aparece com 100%: aqui ele fica "sem custo" (lucro_centavos = null) e fora da margem.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./produtos.js"));
  else raiz.Vendas = fabrica(raiz.Produtos);
})(typeof self !== "undefined" ? self : this, function (Produtos) {
  "use strict";

  var MARGEM_BAIXA = 10;   // % abaixo disso entra em "Margem baixa"

  function chave(t) {
    return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  }
  var COLUNAS = {
    codigo: ["codprod", "codigo", "cod"], ean: ["codbarra", "codigodebarras", "ean"],
    descricao: ["nomeproduto", "produto", "descricao"], quantidade: ["quant", "quantidade", "qtd", "qtde"],
    unidade: ["un", "unidade"], total: ["total", "valor", "valortotal"], lucro: ["lucro", "lucrop"],
    classe: ["fx", "faixa", "classe", "curva"], estoque: ["estatual", "estoque", "estoqueatual"]
  };
  function acharCabecalho(linhas) {
    for (var i = 0; i < linhas.length && i < 200; i++) {
      var mapa = {};
      (linhas[i] || []).forEach(function (cel, col) {
        var k = chave(cel);
        Object.keys(COLUNAS).forEach(function (campo) {
          if (mapa[campo] === undefined && COLUNAS[campo].indexOf(k) >= 0) mapa[campo] = col;
        });
      });
      if (mapa.codigo !== undefined && mapa.descricao !== undefined && mapa.total !== undefined) return { linha: i, colunas: mapa };
    }
    return null;
  }
  function numero(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).trim().replace(/\s/g, "");
    if (/,\d{1,10}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function texto(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }
  function ultimoDia(ano, mes) { return new Date(Date.UTC(ano, mes, 0)).getUTCDate(); }

  // "Data Inicial : 01/11/2026 Data Final : 30/11/2026" → { inicio, fim, mes, mesInteiro }
  function periodo(linhas, ate) {
    for (var i = 0; i < ate; i++) {
      var cels = linhas[i] || [];
      for (var j = 0; j < cels.length; j++) {
        var d = String(cels[j] || "").match(/(\d{2})\/(\d{2})\/(\d{4})/g);
        if (d && d.length >= 2) {
          var a = d[0].split("/"), b = d[1].split("/");
          var inicio = a[2] + "-" + a[1] + "-" + a[0], fim = b[2] + "-" + b[1] + "-" + b[0];
          return {
            inicio: inicio, fim: fim, mes: a[2] + "-" + a[1] + "-01",
            mesInteiro: a[0] === "01" && a[1] === b[1] && a[2] === b[2] && +b[0] === ultimoDia(+b[2], +b[1])
          };
        }
      }
    }
    return null;
  }

  // Linhas da planilha → { mes, periodo, itens, ignoradas, avisos, acentosCorrigidos }
  function lerCurvaABC(linhas) {
    var cab = acharCabecalho(linhas);
    if (!cab) throw new Error("Não achei as colunas \"CodProd\", \"Nome Produto\" e \"Total\". É a Curva ABC de Produtos do Diamante?");
    var c = cab.colunas, per = periodo(linhas, cab.linha), brutos = [], ignoradas = [], totalRelatorio = null;
    if (!per) throw new Error("Não achei o período (Data Inicial e Data Final) no relatório.");
    for (var i = cab.linha + 1; i < linhas.length; i++) {
      var l = linhas[i] || [];
      if (!l.some(function (x) { return x !== null && x !== undefined && x !== ""; })) continue;
      var rotuloTotal = l.some(function (x) { return /^total\s*:?$/i.test(texto(x)); });
      if (rotuloTotal) {
        var nums = l.map(numero).filter(function (n) { return n !== null; });
        if (nums.length) totalRelatorio = Math.round(nums[0] * 100);
        continue;
      }
      var cod = numero(l[c.codigo]);
      if (cod === null && !texto(l[c.descricao])) continue;   // linha de totais (quantidade)
      if (cod === null || cod <= 0 || Math.floor(cod) !== cod) { ignoradas.push({ linha: i + 1, motivo: "sem código" }); continue; }
      brutos.push({ linha: i + 1, codigo: cod, l: l });
    }
    var corrigir = Produtos.precisaCorrigir(brutos.map(function (b) { return b.l[c.descricao]; }));
    var vistos = {}, itens = [], avisos = [], juntados = [], unidadesDe = {};
    brutos.forEach(function (b) {
      var l = b.l, desc = texto(l[c.descricao]);
      if (corrigir) desc = Produtos.corrigirAcentos(desc);
      var total = Math.round((numero(l[c.total]) || 0) * 100);
      var pct = c.lucro !== undefined ? numero(l[c.lucro]) : null;
      var semCusto = pct === null || pct >= 99.995;
      var q = c.quantidade !== undefined ? numero(l[c.quantidade]) : null;
      var est = c.estoque !== undefined ? numero(l[c.estoque]) : null;
      var cl = c.classe !== undefined ? texto(l[c.classe]).toUpperCase() : "";
      var un = c.unidade !== undefined ? (texto(l[c.unidade]).toUpperCase().slice(0, 6) || null) : null;
      var igual = vistos[b.codigo];
      if (igual) {
        // O mesmo produto vendido em outra unidade (ex.: UN e KG) vem em duas linhas: soma valor e lucro
        igual.total_centavos += total;
        if (!semCusto) igual.lucro_centavos = (igual.lucro_centavos || 0) + Math.round(total * pct / 100);
        if (igual.unidade === un && q !== null) igual.quantidade = Math.round((igual.quantidade + q) * 10000) / 10000;
        if (!unidadesDe[b.codigo]) juntados.push(igual);
        (unidadesDe[b.codigo] = unidadesDe[b.codigo] || [igual.unidade || "?"]).push(un || "?");
        return;
      }
      var item = vistos[b.codigo] = {
        codigo: b.codigo,
        descricao: (desc || "Produto " + b.codigo).slice(0, 120),
        unidade: un,
        quantidade: q === null ? 0 : Math.round(q * 10000) / 10000,
        total_centavos: total,
        lucro_centavos: semCusto ? null : Math.round(total * pct / 100),
        classe: /^[ABC]$/.test(cl) ? cl : null,
        estoque: est === null ? null : Math.round(est * 10000) / 10000
      };
      itens.push(item);
    });
    if (juntados.length) {
      // Diz quais: código, nome e as unidades de cada linha (mesma unidade nas duas = linha repetida no relatório)
      var nomes = juntados.slice(0, 8).map(function (x) {
        var uns = unidadesDe[x.codigo], iguais = uns.every(function (u) { return u === uns[0]; });
        return x.codigo + " – " + x.descricao + " (" + (iguais ? uns.length + " linhas em " + uns[0] : uns.join(" e ")) + ")";
      });
      if (juntados.length > 8) nomes.push("e mais " + (juntados.length - 8));
      avisos.push((juntados.length === 1 ? "1 produto aparece" : juntados.length + " produtos aparecem") +
        " em mais de uma linha (ex.: UN e KG); os valores foram somados numa linha só: " + nomes.join("; ") + ".");
    }
    if (!per.mesInteiro) avisos.push("O período (" + per.inicio.split("-").reverse().join("/") + " a " + per.fim.split("-").reverse().join("/") +
      ") não é um mês inteiro. Vai ser gravado como o mês de " + nomeMes(per.mes) + ".");
    var soma = itens.reduce(function (s, x) { return s + x.total_centavos; }, 0);
    if (totalRelatorio !== null && Math.abs(totalRelatorio - soma) > itens.length) {
      avisos.push("A soma dos produtos não bate com o total do relatório. Confira se o arquivo está completo.");
    }
    return { mes: per.mes, periodo: per, itens: itens, ignoradas: ignoradas, avisos: avisos, acentosCorrigidos: corrigir, totalRelatorio: totalRelatorio };
  }

  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function nomeMes(mes) { var p = String(mes).split("-"); return MESES[+p[1] - 1] + " de " + p[0]; }

  function margem(x) { return x.lucro_centavos == null || !x.total_centavos ? null : x.lucro_centavos * 100 / x.total_centavos; }

  // Indicadores do mês
  function resumo(itens) {
    var r = { produtos: itens.length, vendido: 0, comCusto: 0, lucro: 0, semCusto: 0, semCustoValor: 0, prejuizo: 0, margemBaixa: 0,
      classes: { A: { n: 0, valor: 0 }, B: { n: 0, valor: 0 }, C: { n: 0, valor: 0 } } };
    itens.forEach(function (x) {
      r.vendido += x.total_centavos;
      if (x.lucro_centavos == null) { r.semCusto++; r.semCustoValor += x.total_centavos; }
      else {
        r.comCusto += x.total_centavos; r.lucro += x.lucro_centavos;
        var m = margem(x);
        if (x.lucro_centavos < 0) r.prejuizo++;
        else if (m < MARGEM_BAIXA) r.margemBaixa++;
      }
      if (x.classe && r.classes[x.classe]) { r.classes[x.classe].n++; r.classes[x.classe].valor += x.total_centavos; }
    });
    r.margem = r.comCusto ? r.lucro * 100 / r.comCusto : null;
    return r;
  }

  // Listas da tela: "vendidos", "lucro", "margem" (baixa ou prejuízo) e "semcusto"
  function lista(itens, tipo, limite) {
    var l;
    if (tipo === "lucro") l = itens.filter(function (x) { return x.lucro_centavos != null; })
      .sort(function (a, b) { return b.lucro_centavos - a.lucro_centavos; });
    else if (tipo === "margem") l = itens.filter(function (x) { var m = margem(x); return m !== null && m < MARGEM_BAIXA; })
      .sort(function (a, b) { return margem(a) - margem(b) || b.total_centavos - a.total_centavos; });
    else if (tipo === "semcusto") l = itens.filter(function (x) { return x.lucro_centavos == null; })
      .sort(function (a, b) { return b.total_centavos - a.total_centavos; });
    else l = itens.slice().sort(function (a, b) { return b.total_centavos - a.total_centavos; });
    return limite ? l.slice(0, limite) : l;
  }

  // Quantidade para mostrar: KG com até 3 casas, o resto inteiro quando der
  function quantidadeBR(q, un) {
    var n = Number(q) || 0, kg = /^KG$/i.test(un || "");
    var casas = kg ? 3 : (Math.round(n) === n ? 0 : 2);
    return n.toLocaleString("pt-BR", { minimumFractionDigits: kg ? 1 : casas, maximumFractionDigits: casas }) + " " + (kg ? "kg" : (un || "").toLowerCase());
  }

  return { lerCurvaABC: lerCurvaABC, resumo: resumo, lista: lista, margem: margem, nomeMes: nomeMes, quantidadeBR: quantidadeBR,
    MARGEM_BAIXA: MARGEM_BAIXA };
});
