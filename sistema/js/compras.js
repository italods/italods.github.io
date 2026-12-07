/*
 * Lista de compras / reposição (funções puras, navegador e Node).
 * Cruza as vendas do mês (Curva ABC) com o estoque do último cadastro de produtos:
 * venda por dia, quantos dias o estoque dura, quanto comprar para N dias e o custo estimado
 * (custo = venda − lucro do mês, por unidade). Tudo é estimativa: o Diamante é quem manda.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Compras = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DIA = 86400000;

  function diasDoMes(mes) {
    var p = String(mes).split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
  }

  // Dias inteiros entre duas datas (texto ISO ou Date); nunca negativo
  function diasEntre(de, ate) {
    if (!de || !ate) return 0;
    var a = Date.parse(String(de).slice(0, 10)), b = Date.parse(String(ate).slice(0, 10));
    if (isNaN(a) || isNaN(b)) return 0;
    return Math.max(0, Math.round((b - a) / DIA));
  }

  function porKg(un) { return /^KG$/i.test(un || ""); }

  // Arredonda para cima: KG de meio em meio quilo, o resto em unidades inteiras
  function arredondarCompra(q, un) {
    if (!(q > 0)) return 0;
    if (porKg(un)) return Math.ceil(q * 2 - 1e-9) / 2;
    return Math.ceil(q - 1e-9);
  }

  /*
   * p = { mes, vendas: [{codigo, descricao, unidade, quantidade, total_centavos, lucro_centavos, classe, estoque}],
   *       produtos: [{codigo, descricao, unidade, estoque, estoque_em, preco_centavos}], cobertura (dias), hoje (AAAA-MM-DD) }
   * Devolve { acabando, zerados, estoqueEm, diasMes, cobertura }.
   *   acabando: tem estoque, mas não dá para a cobertura (comprar > 0), do que acaba primeiro;
   *   zerados: vendeu no mês e o estoque está zerado ou negativo, do que mais vendeu.
   */
  function calcular(p) {
    var diasMes = diasDoMes(p.mes), cobertura = p.cobertura || 15;
    var cad = {};
    (p.produtos || []).forEach(function (x) { cad[x.codigo] = x; });
    var estoqueEm = null;
    var acabando = [], zerados = [];
    (p.vendas || []).forEach(function (v) {
      var qtd = Number(v.quantidade) || 0;
      if (qtd <= 0) return;
      var c = cad[v.codigo];
      var estoque = c && c.estoque != null ? Number(c.estoque) : (v.estoque != null ? Number(v.estoque) : null);
      if (estoque == null || isNaN(estoque)) return;
      if (c && c.estoque_em && (!estoqueEm || c.estoque_em > estoqueEm)) estoqueEm = c.estoque_em;
      var un = (c && c.unidade) || v.unidade || "";
      var porDia = qtd / diasMes;
      var desde = c ? diasEntre(c.estoque_em, p.hoje) : 0;
      var agora = estoque - porDia * desde;              // estimativa: estoque do relatório menos o que vendeu desde então
      var custoUn = v.lucro_centavos != null ? (v.total_centavos - v.lucro_centavos) / qtd : null;
      var item = {
        codigo: v.codigo, descricao: (c && c.descricao) || v.descricao, unidade: un, classe: v.classe || null,
        vendido: qtd, total_centavos: v.total_centavos, porDia: porDia, estoque: estoque,
        estoque_agora: agora, preco_centavos: c ? c.preco_centavos : null, custo_unitario: custoUn
      };
      if (estoque <= 0) {
        item.dias = 0;
        item.comprar = arredondarCompra(porDia * cobertura, un);
        zerados.push(item);
      } else {
        item.dias = agora > 0 ? agora / porDia : 0;     // quantos dias ainda dura, a partir de hoje
        item.comprar = arredondarCompra(porDia * cobertura - Math.max(0, agora), un);
        if (item.comprar > 0) acabando.push(item);
      }
      item.custo_centavos = custoUn != null && custoUn > 0 ? Math.round(custoUn * item.comprar) : null;
    });
    acabando.sort(function (a, b) { return a.dias - b.dias || b.total_centavos - a.total_centavos; });
    zerados.sort(function (a, b) { return b.total_centavos - a.total_centavos; });
    return { acabando: acabando, zerados: zerados, estoqueEm: estoqueEm, diasMes: diasMes, cobertura: cobertura };
  }

  // Produtos com estoque negativo (entrada de nota não lançada no Diamante), do mais negativo
  function negativos(produtos) {
    return (produtos || []).filter(function (x) { return x.estoque != null && Number(x.estoque) < 0; })
      .sort(function (a, b) { return Number(a.estoque) - Number(b.estoque); });
  }

  function custoTotal(lista) {
    var t = 0, sem = 0;
    lista.forEach(function (x) { if (x.custo_centavos != null) t += x.custo_centavos; else sem++; });
    return { centavos: t, semCusto: sem };
  }

  // casas: decimais para unidade (padrão 0; KG sempre até 1)
  function quantidade(q, un, casas) {
    var kg = porKg(un), n = Number(q) || 0;
    var s = n.toLocaleString("pt-BR", { maximumFractionDigits: kg ? 1 : (casas || 0) });
    return s + " " + (kg ? "kg" : (un || "un").toLowerCase());
  }

  function textoDias(d) {
    if (d <= 0) return "já deve ter acabado";
    if (d < 1) return "acaba hoje";
    var n = Math.floor(d);
    return "dura " + n + (n === 1 ? " dia" : " dias");
  }

  // Texto para o WhatsApp (até "limite" itens)
  function textoWhatsApp(lista, op) {
    op = op || {};
    var limite = op.limite || 80, brl = op.brl || function (c) { return "R$ " + (c / 100).toFixed(2).replace(".", ","); };
    var l = ["*" + (op.titulo || "Lista de compras") + " — Supermercado Veneza*"];
    if (op.subtitulo) l.push(op.subtitulo);
    l.push("");
    lista.slice(0, limite).forEach(function (x) {
      l.push("• " + x.descricao + ": *" + quantidade(x.comprar, x.unidade) + "*");
    });
    if (lista.length > limite) l.push("… e mais " + (lista.length - limite) + " produtos (veja no sistema).");
    var ct = custoTotal(lista.slice(0, limite));
    if (ct.centavos) {
      l.push("");
      l.push("Custo estimado: " + brl(ct.centavos) + (ct.semCusto ? " (sem " + ct.semCusto + " produtos sem custo no Diamante)" : ""));
    }
    return l.join("\n");
  }

  return { calcular: calcular, negativos: negativos, custoTotal: custoTotal, quantidade: quantidade, textoDias: textoDias,
    textoWhatsApp: textoWhatsApp, arredondarCompra: arredondarCompra, diasDoMes: diasDoMes, diasEntre: diasEntre };
});
