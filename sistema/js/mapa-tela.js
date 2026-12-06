/*
 * Tela "Mapa da loja" (#mapa): a planta (Mapa.svg) com as cores das vendas do mês por lugar, e o painel do lugar
 * tocado (setor, prateleiras, observação, produtos ligados e a busca para ligar mais). Contas em mapa.js.
 */
(function () {
  "use strict";
  var M = window.Mapa, V = window.Vendas;
  var u = null;
  var estado = { mes: null, meses: [], anotacoes: {}, vendas: {}, sel: null, produtos: null, busca: [], buscaTermo: "" };
  var buscaTimer = null, buscaPedido = 0, deitadoAntes = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function brl(c) { return u.brl(Number(c)); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR"); }
  function reaisCurto(c) { return (Number(c) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }
  function pct(n) { return n == null ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%"; }
  function erroTabela(e) {
    return /mapa_|vendas_mensais/.test(e && e.message || "") ? new Error("Falta criar as tabelas do mapa no banco (supabase/mapa.sql).") : e;
  }

  function deitado() { var c = $("mapa-planta"); return !!c && c.clientWidth >= 700; }

  function niveis() {
    var maior = 0, n = {};
    Object.keys(estado.vendas).forEach(function (k) { maior = Math.max(maior, estado.vendas[k].total); });
    Object.keys(estado.vendas).forEach(function (k) {
      var v = estado.vendas[k];
      n[k] = !v.produtos ? 0 : v.total ? M.nivel(v.total, maior) : "ligado";   // "ligado" = tem produtos, sem venda
    });
    return n;
  }

  function desenharPlanta() {
    var c = $("mapa-planta");
    deitadoAntes = deitado();
    c.innerHTML = M.svg({ deitado: deitadoAntes, niveis: niveis(), selecionado: estado.sel });
  }

  // ---------------------------------------------------------------- carregar
  function mostrar() {
    $("mapa-painel").innerHTML = '<p class="vazio">Carregando…</p>';
    desenharPlanta();
    Promise.all([u.db.mesesVendas().catch(function () { return []; }), u.db.mapaLocais()]).then(function (r) {
      estado.meses = r[0];
      if (!estado.mes || estado.meses.indexOf(estado.mes) < 0) estado.mes = estado.meses[0] || null;
      estado.anotacoes = {};
      (r[1] || []).forEach(function (a) { estado.anotacoes[a.id] = a; });
      atualizarSetores();
      var sel = $("mapa-mes");
      sel.parentNode.hidden = !estado.meses.length;
      sel.innerHTML = estado.meses.map(function (m) {
        var n = V.nomeMes(m);
        return '<option value="' + m + '"' + (m === estado.mes ? " selected" : "") + ">" + esc(n.charAt(0).toUpperCase() + n.slice(1)) + "</option>";
      }).join("");
      return carregarVendas();
    }).catch(function (e) { $("mapa-painel").innerHTML = ""; u.mostrarErro(erroTabela(e)); });
  }

  function carregarVendas() {
    return u.db.mapaVendas(estado.mes).then(function (l) {
      estado.vendas = {};
      (l || []).forEach(function (x) {
        estado.vendas[x.local] = { produtos: Number(x.produtos), vendidos: Number(x.vendidos), total: Number(x.total_centavos), lucro: Number(x.lucro_centavos) };
      });
      desenharPlanta();
      return estado.sel ? carregarLocal() : desenharPainel();
    });
  }

  function carregarLocal() {
    var id = estado.sel;
    estado.produtos = null;
    desenharPainel();
    return u.db.mapaProdutosDoLocal(id, estado.mes).then(function (l) {
      if (id !== estado.sel) return;
      estado.produtos = l || [];
      desenharPainel();
    }, function (e) { u.mostrarErro(erroTabela(e)); });
  }

  // ---------------------------------------------------------------- painel
  function desenharPainel() {
    var p = $("mapa-painel");
    if (!estado.sel) { p.innerHTML = resumoGeral(); return; }
    var lc = M.local(estado.sel), an = estado.anotacoes[estado.sel] || {}, v = estado.vendas[estado.sel] || { produtos: 0, vendidos: 0, total: 0, lucro: 0 };
    var peca = lc.peca, gondola = /-[abp]$/.test(estado.sel);
    var html = '<div class="mapa-painel-topo"><h2>' + esc(lc.nome) + '</h2><button type="button" class="botao fantasma" data-acao="fechar" aria-label="Fechar">×</button></div>';
    if (gondola) {
      html += '<div class="vendas-filtros" role="group" aria-label="Parte da gôndola">' + ["a", "b", "p"].map(function (f) {
        var id = peca + "-" + f, nome = M.local(id).nome.replace(/^G\d · /, "").replace(" (de frente para os caixas)", "");
        return '<button type="button" class="vendas-filtro" data-local="' + id + '" aria-pressed="' + (id === estado.sel) + '">' + esc(nome.charAt(0).toUpperCase() + nome.slice(1)) + "</button>";
      }).join("") + "</div>";
    }
    html += '<div class="kpis">' +
      kpi("Vendas" + (estado.mes ? " em " + V.nomeMes(estado.mes).split(" ")[0] : ""), v.total ? reaisCurto(v.total) : "—", v.vendidos + " de " + v.produtos + " produtos venderam") +
      kpi("Lucro bruto", v.lucro ? reaisCurto(v.lucro) : "—", v.total ? "margem " + pct(v.lucro * 100 / v.total) : "") + "</div>";
    html += '<div class="dupla"><label class="campo"><span>Setor</span><input type="text" id="mapa-setor" maxlength="60" list="mapa-setores" value="' +
      esc(an.setor || "") + '" placeholder="Ex.: Biscoitos" /></label><label class="campo"><span>Prateleiras</span><input type="number" id="mapa-prateleiras" min="0" max="20" inputmode="numeric" value="' +
      (an.prateleiras == null ? "" : an.prateleiras) + '" /></label></div>' +
      '<label class="campo"><span>Observação</span><input type="text" id="mapa-obs" maxlength="300" value="' + esc(an.observacao || "") + '" /></label>' +
      '<div class="acoes"><button type="button" class="botao" data-acao="salvar">Salvar anotação</button></div>';
    html += '<h3 class="ficha-sub">Produtos aqui</h3>';
    if (estado.produtos === null) html += '<p class="vazio">Carregando…</p>';
    else if (!estado.produtos.length) html += '<p class="suave mini">Nenhum produto ligado ainda. Busque abaixo e toque em "+".</p>';
    else html += '<ul class="produtos-lista">' + estado.produtos.slice(0, 100).map(function (x) {
      var info = ["Cód. " + x.codigo];
      if (x.total_centavos != null) info.push(V.quantidadeBR(x.quantidade, x.unidade), x.lucro_centavos == null ? "sem custo" : "margem " + pct(x.lucro_centavos * 100 / x.total_centavos));
      else info.push("não vendeu no mês");
      return '<li class="mapa-item"><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco">' +
        (x.total_centavos != null ? brl(x.total_centavos) : "—") + '</div><div class="produto-info suave">' + esc(info.join(" · ")) +
        '</div><button type="button" class="botao fantasma mapa-tirar" data-tirar="' + x.codigo + '" aria-label="Tirar daqui">×</button></li>';
    }).join("") + "</ul>" + (estado.produtos.length > 100 ? '<p class="suave mini">Mostrando 100 de ' + numeroBR(estado.produtos.length) + ".</p>" : "");
    html += '<h3 class="ficha-sub">Ligar produtos a este lugar</h3>' +
      '<p class="suave mini">Tire foto de um trecho da prateleira (com as etiquetas de preço) ou bipe o código de barras de cada produto. ' +
      "Lido neste aparelho: a foto não é enviada.</p>" +
      '<div class="acoes"><label class="botao primario" for="prat-foto" id="prat-foto-rotulo" role="button" tabindex="0">Fotografar a prateleira</label>' +
      '<input type="file" id="prat-foto" accept="image/*" capture="environment" hidden />' +
      '<button type="button" class="botao" data-acao="bipar">Bipar os produtos</button></div>' +
      '<label class="campo"><span>Buscar por nome, código ou código de barras</span><input type="search" id="mapa-busca" autocomplete="off" placeholder="Ex.: biscoito" value="' +
      esc(estado.buscaTermo) + '" /></label><div id="mapa-busca-res">' + resultadosBusca() + "</div>";
    p.innerHTML = html;
  }

  function kpi(rotulo, valor, sub) {
    return '<div class="kpi"><span class="kpi-rotulo">' + esc(rotulo) + '</span><span class="kpi-valor">' + esc(valor) + '</span><span class="kpi-sub">' + esc(sub) + "</span></div>";
  }

  function resumoGeral() {
    var lista = Object.keys(estado.vendas).map(function (k) { return { id: k, v: estado.vendas[k] }; })
      .sort(function (a, b) { return b.v.total - a.v.total; });
    if (!lista.length) {
      return '<p><strong>Toque numa gôndola</strong> para anotar o setor e ligar os produtos que ficam nela.</p>' +
        '<p class="suave mini">Cada gôndola tem os dois lados e a ponta. Depois de ligar os produtos, o mapa fica colorido pelas vendas do mês: ' +
        "quanto mais escuro, mais vende.</p>";
    }
    return '<p class="suave mini">Toque numa gôndola para ver os produtos. Lugares que mais venderam' + (estado.mes ? " em " + esc(V.nomeMes(estado.mes)) : "") + ":</p>" +
      '<ul class="produtos-lista">' + lista.slice(0, 15).map(function (x) {
        var lc = M.local(x.id), an = estado.anotacoes[x.id];
        return '<li class="clicavel" role="button" tabindex="0" data-local="' + x.id + '"><div class="produto-nome">' + esc(lc ? lc.nome : x.id) +
          (an && an.setor ? ' <span class="etiqueta">' + esc(an.setor) + "</span>" : "") + '</div><div class="produto-preco">' + brl(x.v.total) +
          '</div><div class="produto-info suave">' + numeroBR(x.v.produtos) + " produtos ligados · " + numeroBR(x.v.vendidos) + " venderam</div></li>";
      }).join("") + "</ul>";
  }

  // ---------------------------------------------------------------- busca e ligar
  function resultadosBusca() {
    if (estado.buscaTermo.length < 2) return "";
    if (!estado.busca) return '<p class="vazio">Buscando…</p>';
    if (!estado.busca.length) return '<p class="suave mini">Nenhum produto encontrado.</p>';
    var ligados = {};
    (estado.produtos || []).forEach(function (x) { ligados[x.codigo] = true; });
    var novos = estado.busca.filter(function (x) { return !ligados[x.codigo]; });
    var html = novos.length > 1 ? '<div class="acoes"><button type="button" class="botao" data-acao="todos">Ligar os ' + numeroBR(novos.length) +
      (estado.busca.length >= 1000 ? "+" : "") + " encontrados</button></div>" : "";
    return html + '<ul class="produtos-lista">' + estado.busca.slice(0, 40).map(function (x) {
      return '<li class="mapa-item"><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco">' +
        (x.preco_centavos != null ? brl(x.preco_centavos) : "") + '</div><div class="produto-info suave">Cód. ' + esc(x.codigo) + "</div>" +
        (ligados[x.codigo] ? '<span class="mapa-ok" aria-label="Já está aqui">✓</span>'
          : '<button type="button" class="botao fantasma mapa-tirar" data-ligar="' + x.codigo + '" aria-label="Ligar aqui">+</button>') + "</li>";
    }).join("") + "</ul>" + (estado.busca.length > 40 ? '<p class="suave mini">Mostrando 40 de ' + numeroBR(estado.busca.length) + ". O botão acima liga todos.</p>" : "");
  }

  function buscar() {
    var termo = estado.buscaTermo, meu = ++buscaPedido;
    if (termo.length < 2) { $("mapa-busca-res").innerHTML = ""; return; }
    estado.busca = null;
    $("mapa-busca-res").innerHTML = resultadosBusca();
    u.db.buscarProdutos(termo, 1000).then(function (l) {
      if (meu !== buscaPedido) return;
      estado.busca = l || [];
      $("mapa-busca-res").innerHTML = resultadosBusca();
    }, u.mostrarErro);
  }

  function ligar(codigos, botao) {
    if (botao) u.ocupado(botao, true, "Ligando…");
    u.db.ligarProdutos(estado.sel, codigos).then(function () {
      u.toast(codigos.length === 1 ? "Produto ligado." : numeroBR(codigos.length) + " produtos ligados.");
      return carregarVendas();
    }).then(function () { if ($("mapa-busca-res")) $("mapa-busca-res").innerHTML = resultadosBusca(); },
      function (e) { u.mostrarErro(erroTabela(e)); if (botao) u.ocupado(botao, false); });
  }

  function salvar(botao) {
    var pr = $("mapa-prateleiras").value.trim();
    var a = { id: estado.sel, setor: $("mapa-setor").value.trim(), prateleiras: pr === "" ? null : Math.max(0, Math.min(20, parseInt(pr, 10) || 0)),
      observacao: $("mapa-obs").value.trim() };
    u.ocupado(botao, true, "Salvando…");
    u.db.salvarMapaLocal(a).then(function () {
      estado.anotacoes[a.id] = a;
      u.toast("Anotação salva.");
      atualizarSetores();
    }, function (e) { u.mostrarErro(erroTabela(e)); }).then(function () { u.ocupado(botao, false); });
  }

  function atualizarSetores() {
    var vistos = {};
    Object.keys(estado.anotacoes).forEach(function (k) { var s = estado.anotacoes[k].setor; if (s) vistos[s] = true; });
    $("mapa-setores").innerHTML = Object.keys(vistos).sort().map(function (s) { return '<option value="' + esc(s) + '">'; }).join("");
  }

  function selecionar(id) {
    if (!M.local(id)) return;
    estado.sel = id;
    desenharPlanta();
    carregarLocal().then(function () {
      if (window.innerWidth < 1024) { var p = $("mapa-painel"); if (p.scrollIntoView) p.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
  }

  window.MapaTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      $("mapa-planta").addEventListener("click", function (ev) {
        var r = ev.target.closest("[data-local]");
        if (r) selecionar(r.getAttribute("data-local"));
      });
      $("mapa-planta").addEventListener("keydown", function (ev) {
        var r = ev.target.closest && ev.target.closest("[data-local]");
        if (r && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); selecionar(r.getAttribute("data-local")); }
      });
      $("mapa-mes").addEventListener("change", function (ev) { estado.mes = ev.target.value; carregarVendas().catch(u.mostrarErro); });
      $("mapa-painel").addEventListener("click", function (ev) {
        var b = ev.target.closest("button, [data-local]");
        if (!b) return;
        if (b.dataset.acao === "fechar") { estado.sel = null; estado.produtos = null; desenharPlanta(); desenharPainel(); return; }
        if (b.dataset.acao === "salvar") { salvar(b); return; }
        if (b.dataset.acao === "bipar") { window.PrateleiraTela.bipar(estado.sel, function () { carregarVendas(); }); return; }
        if (b.dataset.acao === "todos") {
          var ligados = {}; (estado.produtos || []).forEach(function (x) { ligados[x.codigo] = true; });
          ligar(estado.busca.filter(function (x) { return !ligados[x.codigo]; }).map(function (x) { return x.codigo; }), b);
          return;
        }
        if (b.dataset.ligar) { ligar([Number(b.dataset.ligar)], b); return; }
        if (b.dataset.tirar) {
          u.db.desligarProduto(estado.sel, Number(b.dataset.tirar)).then(function () { u.toast("Produto tirado deste lugar."); return carregarVendas(); },
            function (e) { u.mostrarErro(erroTabela(e)); });
          return;
        }
        if (b.dataset.local) selecionar(b.dataset.local);
      });
      $("mapa-painel").addEventListener("change", function (ev) {
        if (ev.target.id !== "prat-foto" || !ev.target.files || !ev.target.files.length) return;
        var arquivos = Array.prototype.slice.call(ev.target.files);
        ev.target.value = "";
        window.PrateleiraTela.lerFotos(arquivos, estado.sel, function () { carregarVendas(); });
      });
      $("mapa-painel").addEventListener("keydown", function (ev) {
        if (ev.target.id === "prat-foto-rotulo" && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); $("prat-foto").click(); }
      });
      $("mapa-painel").addEventListener("input", function (ev) {
        if (ev.target.id !== "mapa-busca") return;
        estado.buscaTermo = ev.target.value.trim();
        clearTimeout(buscaTimer);
        buscaTimer = setTimeout(buscar, 300);
      });
      window.addEventListener("resize", function () {
        if (!$("aba-mapa") || $("aba-mapa").hidden) return;
        if (deitado() !== deitadoAntes) desenharPlanta();
      });
    },
    mostrar: mostrar
  };
})();
