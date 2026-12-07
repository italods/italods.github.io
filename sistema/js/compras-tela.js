/*
 * Tela "Lista de compras" (#compras): o que vai acabar, o que acabou e o estoque negativo, com quanto comprar
 * para N dias e o texto para o WhatsApp. As contas ficam em compras.js.
 */
(function () {
  "use strict";
  var K = window.Compras, V = window.Vendas;
  var u = null;
  var estado = { mes: null, vendas: null, produtos: null, negativos: null, lista: "acabando", curva: "todas", cobertura: 15, mostrar: 60 };
  var visivel = [];

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function brl(c) { return u.brl(c); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR"); }
  function dataBR(iso) { return iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) : ""; }
  function hojeISO() {
    var d = new Date(Date.now() - 3 * 3600000);
    return d.toISOString().slice(0, 10);
  }

  function mostrar() {
    var conteudo = $("compras-conteudo");
    u.db.mesesVendas().then(function (meses) {
      if (!meses.length) {
        conteudo.innerHTML = '<div class="bloco"><p>Para montar a lista eu preciso das vendas do mês e do estoque.</p><p class="suave mini">Envie a ' +
          '<strong>Curva ABC de Produtos</strong> e o <strong>Relatório de Produtos</strong> do Diamante em <a href="#importar">Enviar arquivo</a>.</p></div>';
        return;
      }
      estado.mes = meses[0]; estado.vendas = null;
      return carregar();
    }).catch(function (e) { conteudo.innerHTML = ""; u.mostrarErro(e); });
  }

  function carregar() {
    if (estado.vendas) { desenhar(); return Promise.resolve(); }
    var conteudo = $("compras-conteudo"), mes = estado.mes;
    conteudo.innerHTML = '<p class="vazio">Carregando as vendas e o estoque…</p>';
    return u.db.listarVendas(mes).then(function (vendas) {
      var codigos = vendas.filter(function (v) { return Number(v.quantidade) > 0; }).map(function (v) { return v.codigo; });
      return Promise.all([u.db.estoqueDosProdutos(codigos), u.db.produtosNegativos()]).then(function (r) {
        if (mes !== estado.mes) return;
        estado.vendas = vendas; estado.produtos = r[0]; estado.negativos = K.negativos(r[1]);
        desenhar();
      });
    });
  }

  function filtrarCurva(l) {
    if (estado.curva === "a") return l.filter(function (x) { return x.classe === "A"; });
    if (estado.curva === "ab") return l.filter(function (x) { return x.classe === "A" || x.classe === "B"; });
    return l;
  }

  function desenhar() {
    var r = K.calcular({ mes: estado.mes, vendas: estado.vendas, produtos: estado.produtos, cobertura: estado.cobertura, hoje: hojeISO() });
    var listas = { acabando: filtrarCurva(r.acabando), zerados: filtrarCurva(r.zerados) };
    var html = '<p class="suave mini">Vendas de ' + esc(V.nomeMes(estado.mes)) + (r.estoqueEm ? " · estoque do cadastro de " + dataBR(r.estoqueEm) : "") +
      '. Tudo é estimativa pela média de venda por dia: confira na prateleira antes de pedir.</p>';
    html += '<div class="compras-controles">' +
      '<label class="campo compacto"><span>Comprar para</span><select id="compras-cobertura">' + [7, 15, 30].map(function (d) {
        return '<option value="' + d + '"' + (d === estado.cobertura ? " selected" : "") + ">" + d + " dias</option>";
      }).join("") + "</select></label>" +
      '<label class="campo compacto"><span>Produtos</span><select id="compras-curva">' +
      [["todas", "Todos"], ["ab", "Curva A e B"], ["a", "Só curva A"]].map(function (c) {
        return '<option value="' + c[0] + '"' + (c[0] === estado.curva ? " selected" : "") + ">" + c[1] + "</option>";
      }).join("") + "</select></label></div>";
    var filtros = [["acabando", "Vai acabar", listas.acabando.length], ["zerados", "Acabou", listas.zerados.length],
      ["negativos", "Estoque negativo", estado.negativos.length]];
    html += '<div class="vendas-filtros" role="group" aria-label="Lista">' + filtros.map(function (f) {
      return '<button type="button" class="vendas-filtro" data-lista="' + f[0] + '" aria-pressed="' + (estado.lista === f[0]) + '">' + esc(f[1]) +
        ' <span class="etiqueta">' + numeroBR(f[2]) + "</span></button>";
    }).join("") + "</div>";
    html += '<div class="bloco">' + (estado.lista === "negativos" ? listaNegativos() : listaCompra(listas[estado.lista], r)) + "</div>";
    $("compras-conteudo").innerHTML = html;
  }

  function listaCompra(l, r) {
    visivel = l;
    var textos = {
      acabando: "Têm estoque, mas não dão para " + r.cobertura + " dias. Do que acaba primeiro.",
      zerados: "Venderam no mês e o Diamante mostra estoque zerado ou negativo: acabou, ou a entrada da nota não foi lançada."
    };
    if (!l.length) return '<p class="vazio">Nenhum produto nesta lista.</p>';
    var ct = K.custoTotal(l);
    var html = '<p class="suave mini">' + esc(textos[estado.lista]) + "</p>" +
      '<div class="acoes"><button type="button" class="botao primario" id="compras-whats">Mandar no WhatsApp</button>' +
      '<button type="button" class="botao" id="compras-copiar">Copiar</button></div>' +
      (ct.centavos ? '<p class="mini">Custo estimado de tudo: <strong>' + brl(ct.centavos) + "</strong>" +
        (ct.semCusto ? ' <span class="suave">(' + numeroBR(ct.semCusto) + " sem custo no Diamante)</span>" : "") + "</p>" : "") +
      '<ul class="produtos-lista">' + l.slice(0, estado.mostrar).map(function (x) {
        var info = ["vende " + K.quantidade(Math.round(x.porDia * 10) / 10, x.unidade, x.porDia < 10 ? 1 : 0) + " por dia",
          (estado.lista === "acabando" ? "tinha " : "tem ") + K.quantidade(Math.round(x.estoque * 10) / 10, x.unidade, 1) +
          (r.estoqueEm ? " em " + dataBR(r.estoqueEm) : "")];
        if (estado.lista === "acabando") info.push(K.textoDias(x.dias));
        if (x.classe) info.push("curva " + x.classe);
        if (x.custo_centavos != null) info.push("custo ≈ " + brl(x.custo_centavos));
        return '<li><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco">' + esc(K.quantidade(x.comprar, x.unidade)) +
          '</div><div class="produto-info suave">' + esc(info.join(" · ")) + "</div></li>";
      }).join("") + "</ul>" +
      (l.length > estado.mostrar ? '<div class="acoes"><button type="button" class="botao" id="compras-mais">Mostrar mais (' +
        numeroBR(l.length - estado.mostrar) + ")</button></div>" : "");
    return html;
  }

  function listaNegativos() {
    var l = estado.negativos;
    visivel = [];
    if (!l.length) return '<p class="vazio">Nenhum produto com estoque negativo.</p>';
    return '<p class="suave mini">Estoque abaixo de zero no Diamante: vendeu mais do que entrou. Quase sempre é nota de compra que não foi ' +
      "lançada ou produto vendido no código errado. Corrigir deixa a lista de compras mais certa.</p>" +
      '<ul class="produtos-lista">' + l.slice(0, estado.mostrar).map(function (x) {
        return '<li><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco negativo">' +
          esc(K.quantidade(Math.round(Number(x.estoque) * 10) / 10, x.unidade)) + '</div><div class="produto-info suave">Cód. ' + esc(x.codigo) + "</div></li>";
      }).join("") + "</ul>" +
      (l.length > estado.mostrar ? '<div class="acoes"><button type="button" class="botao" id="compras-mais">Mostrar mais (' +
        numeroBR(l.length - estado.mostrar) + ")</button></div>" : "");
  }

  function texto() {
    var titulo = estado.lista === "zerados" ? "Acabou: repor" : "Lista de compras";
    return K.textoWhatsApp(visivel, { titulo: titulo, brl: brl, limite: 80,
      subtitulo: "Para " + estado.cobertura + " dias, pela venda de " + V.nomeMes(estado.mes) +
        (estado.curva === "a" ? " (só curva A)" : estado.curva === "ab" ? " (curva A e B)" : "") });
  }

  window.ComprasTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      var c = $("compras-conteudo");
      c.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-lista]");
        if (b) { estado.lista = b.dataset.lista; estado.mostrar = 60; desenhar(); return; }
        if (ev.target.id === "compras-mais") { estado.mostrar += 100; desenhar(); }
        if (ev.target.id === "compras-copiar") u.copiar(texto());
        if (ev.target.id === "compras-whats") window.open(window.Resumo.linkWhatsApp(texto()), "_blank", "noopener");
      });
      c.addEventListener("change", function (ev) {
        if (ev.target.id === "compras-cobertura") estado.cobertura = Number(ev.target.value);
        else if (ev.target.id === "compras-curva") estado.curva = ev.target.value;
        else return;
        estado.mostrar = 60;
        desenhar();
      });
    },
    mostrar: mostrar,
    recarregar: function () { estado.vendas = null; }
  };
})();
