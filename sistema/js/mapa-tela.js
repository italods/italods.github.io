/*
 * Tela "Mapa da loja" (#mapa): a planta (Mapa.svg) com as cores das vendas do mês por lugar, e o painel do lugar
 * tocado (setor, prateleiras, observação, produtos ligados e a busca para ligar mais). Contas em mapa.js.
 */
(function () {
  "use strict";
  var M = window.Mapa, V = window.Vendas;
  var u = null;
  var estado = { mes: null, meses: [], anotacoes: {}, vendas: {}, sel: null, cel: null, produtos: null, busca: [], buscaTermo: "", verSem: false, semAberto: false };
  var buscaTimer = null, buscaPedido = 0, deitadoAntes = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function brl(c) { return u.brl(Number(c)); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR"); }
  function reaisCurto(c) { return (Number(c) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }
  function pct(n) { return n == null ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%"; }
  function erroTabela(e) {
    var m = e && e.message || "";
    if (/modulo|prateleira|excecoes|base/.test(m) && /column|coluna/.test(m)) return new Error("Falta atualizar o mapa no banco: cole o supabase/mapa.sql no SQL Editor e rode.");
    return /mapa_|vendas_mensais/.test(m) ? new Error("Falta criar as tabelas do mapa no banco (supabase/mapa.sql).") : e;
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
  function anotacao() { return estado.anotacoes[estado.sel] || {}; }
  function noLugar(x) { return estado.cel && x.modulo === estado.cel.m && x.prateleira === estado.cel.p; }

  function desenharPainel() {
    var p = $("mapa-painel");
    if (!estado.sel) { p.innerHTML = resumoGeral(); return; }
    var lc = M.local(estado.sel), an = anotacao(), v = estado.vendas[estado.sel] || { produtos: 0, vendidos: 0, total: 0, lucro: 0 };
    var peca = lc.peca, gondola = /-[abp]$/.test(estado.sel);
    if (estado.cel && !M.existe(an, estado.cel.m, estado.cel.p)) estado.cel = null;
    var html = '<div class="mapa-painel-topo"><h2>' + esc(lc.nome) + '</h2><button type="button" class="botao fantasma" data-acao="fechar" aria-label="Fechar">×</button></div>';
    if (gondola) {
      html += '<div class="vendas-filtros" role="group" aria-label="Parte da gôndola">' + ["a", "b", "p"].map(function (f) {
        var id = peca + "-" + f, nome = M.local(id).nome.replace(/^G\d · /, "").replace(" (de frente para os caixas)", "");
        return '<button type="button" class="vendas-filtro" data-local="' + id + '" aria-pressed="' + (id === estado.sel) + '">' + esc(nome.charAt(0).toUpperCase() + nome.slice(1)) + "</button>";
      }).join("") + "</div>";
    }
    if (an.setor || an.modulos) {
      html += '<p class="suave mini">' + esc([an.setor, an.modulos ? an.modulos + (an.modulos == 1 ? " módulo" : " módulos") : "",
        an.modulos && an.prateleiras ? an.prateleiras + " prateleiras" + (M.temBase(an) ? " + base" : "") : "", an.observacao].filter(Boolean).join(" · ")) + "</p>";
    }
    html += '<div class="kpis">' +
      kpi("Vendas" + (estado.mes ? " em " + V.nomeMes(estado.mes).split(" ")[0] : ""), v.total ? reaisCurto(v.total) : "—", v.vendidos + " de " + v.produtos + " produtos venderam") +
      kpi("Lucro bruto", v.lucro ? reaisCurto(v.lucro) : "—", v.total ? "margem " + pct(v.lucro * 100 / v.total) : "") + "</div>";
    if (an.modulos) html += frenteHtml(an);
    html += ajustesHtml(an);
    html += estado.cel ? celulaHtml(an) : listaHtml(an);
    p.innerHTML = html;
  }

  // A frente do lado: módulos (colunas, M1 = o mais perto da entrada) × prateleiras (linhas, P1 = a de cima)
  function frenteHtml(an) {
    var f = M.frente(an, estado.produtos || []);
    var html = '<h3 class="ficha-sub">Frente · toque numa prateleira</h3><div class="frente-rolar"><table class="frente"><thead><tr><th></th>';
    for (var m = 1; m <= f.modulos; m++) html += '<th scope="col">M' + m + "</th>";
    html += "</tr></thead><tbody>" + f.linhas.map(function (l) {
      return '<tr><th scope="row">' + esc(l.nome) + "</th>" + l.celulas.map(function (c) {
        if (!c.existe) return '<td class="frente-nao"></td>';
        var sel = estado.cel && estado.cel.m === c.m && estado.cel.p === c.p;
        return '<td><button type="button" class="frente-cel nivel-' + c.nivel + (sel ? " selecionado" : "") + '" data-cel="' + c.m + "|" + c.p +
          '" aria-label="' + esc(M.nomePosicao(c.m, c.p) + ": " + c.produtos + " produtos") + '"' + (sel ? ' aria-current="true"' : "") + ">" +
          (c.produtos ? c.produtos : "") + "</button></td>";
      }).join("") + "</tr>";
    }).join("") + "</tbody></table></div>";
    html += '<p class="suave mini frente-nota">M1 = módulo mais perto da entrada · número = produtos' + (estado.produtos === null ? "" : f.semPosicao.produtos
      ? ' · <button type="button" class="botao-texto" data-acao="ver-sem">' + numeroBR(f.semPosicao.produtos) + " sem prateleira</button>" : "") + "</p>";
    return html;
  }

  function ajustesHtml(an) {
    var exc = Object.keys(an.excecoes || {}).sort(function (a, b) { return a - b; }).map(function (k) { return { modulo: k, prateleiras: an.excecoes[k] }; });
    exc.push({ modulo: "", prateleiras: "" });
    return '<details class="ajustes"' + (!an.setor && !an.modulos ? " open" : "") + '><summary>Ajustar este lado</summary>' +
      '<label class="campo"><span>Setor</span><input type="text" id="mapa-setor" maxlength="60" list="mapa-setores" value="' + esc(an.setor || "") + '" placeholder="Ex.: Perfumaria" /></label>' +
      '<div class="dupla"><label class="campo"><span>Módulos</span><input type="number" id="mapa-modulos" min="0" max="40" inputmode="numeric" value="' +
      (an.modulos == null ? "" : an.modulos) + '" placeholder="Ex.: 12" /></label><label class="campo"><span>Prateleiras em cada módulo</span><input type="number" id="mapa-prateleiras" min="0" max="20" inputmode="numeric" value="' +
      (an.prateleiras == null ? "" : an.prateleiras) + '" placeholder="Sem contar a base" /></label></div>' +
      '<label class="marcar"><input type="checkbox" id="mapa-base"' + (M.temBase(an) ? " checked" : "") + " /> Tem a base (a prateleira do chão)</label>" +
      '<p class="suave mini">Algum módulo tem prateleiras a mais ou a menos? Escreva só ele:</p><div id="mapa-excecoes">' +
      exc.map(linhaExcecao).join("") + '</div><button type="button" class="botao fantasma" data-acao="mais-excecao">+ Outro módulo diferente</button>' +
      '<label class="campo"><span>Observação</span><input type="text" id="mapa-obs" maxlength="300" value="' + esc(an.observacao || "") + '" /></label>' +
      '<div class="acoes"><button type="button" class="botao primario" data-acao="salvar">Salvar</button></div>' +
      '<p class="suave mini">Mudou o número de módulos ou prateleiras? Os produtos de uma prateleira que deixou de existir voltam para "sem prateleira".</p></details>';
  }
  function linhaExcecao(x) {
    return '<div class="dupla mapa-excecao"><label class="campo"><span>Módulo</span><input type="number" min="1" max="40" inputmode="numeric" data-exc="modulo" value="' +
      esc(x.modulo) + '" /></label><label class="campo"><span>Prateleiras</span><input type="number" min="0" max="20" inputmode="numeric" data-exc="prateleiras" value="' +
      esc(x.prateleiras) + '" /></label></div>';
  }

  function itemProduto(x, botao) {
    var info = ["Cód. " + x.codigo];
    if (x.total_centavos != null) info.push(V.quantidadeBR(x.quantidade, x.unidade), x.lucro_centavos == null ? "sem custo" : "margem " + pct(x.lucro_centavos * 100 / x.total_centavos));
    else info.push("não vendeu no mês");
    if (!estado.cel && x.modulo != null) info.push("M" + x.modulo + " " + M.nomePrateleira(x.prateleira, true));
    return '<li class="mapa-item"><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco">' +
      (x.total_centavos != null ? brl(x.total_centavos) : "—") + '</div><div class="produto-info suave">' + esc(info.join(" · ")) + "</div>" + botao + "</li>";
  }

  function botoesLigar(onde) {
    return '<h3 class="ficha-sub">Colocar produtos ' + esc(onde) + "</h3>" +
      '<p class="suave mini">Tire foto de um trecho da prateleira (com as etiquetas de preço) ou bipe o código de barras de cada produto. ' +
      "Lido neste aparelho: a foto não é enviada.</p>" +
      '<div class="acoes"><label class="botao primario" for="prat-foto" id="prat-foto-rotulo" role="button" tabindex="0">Fotografar a prateleira</label>' +
      '<input type="file" id="prat-foto" accept="image/*" capture="environment" hidden />' +
      '<button type="button" class="botao" data-acao="bipar">Bipar os produtos</button></div>' +
      '<label class="campo"><span>Buscar por nome, código ou código de barras</span><input type="search" id="mapa-busca" autocomplete="off" placeholder="Ex.: tintura" value="' +
      esc(estado.buscaTermo) + '" /></label><div id="mapa-busca-res">' + resultadosBusca() + "</div>";
  }

  // Lado inteiro: todos os produtos (ou só os sem prateleira) e ligar ao lado
  function listaHtml(an) {
    var lista = estado.produtos || [], sem = estado.verSem && an.modulos;
    if (sem) lista = lista.filter(function (x) { return x.modulo == null || !M.existe(an, x.modulo, x.prateleira); });
    var html = '<h3 class="ficha-sub">' + (sem ? 'Sem prateleira <button type="button" class="botao-texto" data-acao="ver-todos">ver todos</button>' : "Produtos aqui") + "</h3>";
    if (estado.produtos === null) html += '<p class="vazio">Carregando…</p>';
    else if (!lista.length) html += '<p class="suave mini">' + (sem ? "Todos os produtos estão numa prateleira." : 'Nenhum produto ligado ainda. Busque abaixo e toque em "+".') + "</p>";
    else html += '<ul class="produtos-lista">' + lista.slice(0, 100).map(function (x) {
      return itemProduto(x, '<button type="button" class="botao fantasma mapa-tirar" data-tirar="' + x.codigo + '" aria-label="Tirar deste lado">×</button>');
    }).join("") + "</ul>" + (lista.length > 100 ? '<p class="suave mini">Mostrando 100 de ' + numeroBR(lista.length) + ".</p>" : "");
    if (an.modulos) html += '<p class="suave mini">Para pôr um produto numa prateleira, toque nela na frente acima.</p>';
    return html + botoesLigar(an.modulos ? "neste lado (sem prateleira)" : "neste lugar");
  }

  // Uma prateleira de um módulo: os produtos dela, as vizinhas e colocar produtos ali
  function celulaHtml(an) {
    var c = estado.cel, aqui = (estado.produtos || []).filter(noLugar), total = 0;
    aqui.forEach(function (x) { total += Number(x.total_centavos) || 0; });
    var nav = [["esquerda", "‹ "], ["cima", "↑ "], ["baixo", "↓ "], ["direita", ""]].map(function (d) {
      var vz = M.vizinha(an, c.m, c.p, d[0]);
      var nome = !vz ? (d[0] === "cima" || d[0] === "baixo" ? "—" : "—") : d[0] === "cima" || d[0] === "baixo" ? M.nomePrateleira(vz.p, true) : "M" + vz.m;
      return '<button type="button" class="botao fantasma"' + (vz ? ' data-cel="' + vz.m + "|" + vz.p + '" aria-label="Ir para ' + esc(M.nomePosicao(vz.m, vz.p)) + '"' : " disabled") + ">" +
        (vz ? d[1] + nome + (d[0] === "direita" ? " ›" : "") : "—") + "</button>";
    }).join("");
    var html = '<div class="mapa-cel-topo"><h3>' + esc(M.nomePosicao(c.m, c.p)) + '</h3><button type="button" class="botao fantasma" data-acao="sair-cel" aria-label="Voltar ao lado inteiro">×</button></div>' +
      '<p class="suave mini">' + numeroBR(aqui.length) + (aqui.length === 1 ? " produto" : " produtos") + (total ? " · " + brl(total) + " vendidos no mês" : "") + "</p>" +
      '<div class="mapa-nav">' + nav + "</div>";
    if (estado.produtos === null) html += '<p class="vazio">Carregando…</p>';
    else if (!aqui.length) html += '<p class="suave mini">Nenhum produto nesta prateleira ainda.</p>';
    else html += '<ul class="produtos-lista">' + aqui.map(function (x) {
      return itemProduto(x, '<button type="button" class="botao fantasma mapa-tirar" data-desposicionar="' + x.codigo + '" aria-label="Tirar desta prateleira">×</button>');
    }).join("") + "</ul>";
    var sem = (estado.produtos || []).filter(function (x) { return x.modulo == null || !M.existe(an, x.modulo, x.prateleira); });
    if (sem.length) {
      html += '<details class="ajustes" id="mapa-sem"' + (estado.semAberto ? " open" : "") + '><summary>Produtos deste lado sem prateleira (' + numeroBR(sem.length) + ")</summary>" +
        '<p class="suave mini">Toque em "+" para colocar nesta prateleira.</p><ul class="produtos-lista">' + sem.slice(0, 60).map(function (x) {
          return itemProduto(x, '<button type="button" class="botao fantasma mapa-tirar" data-posicionar="' + x.codigo + '" aria-label="Colocar nesta prateleira">+</button>');
        }).join("") + "</ul>" + (sem.length > 60 ? '<p class="suave mini">Mostrando 60 de ' + numeroBR(sem.length) + ". Use a busca abaixo para achar os outros.</p>" : "") + "</details>";
    }
    return html + botoesLigar("nesta prateleira");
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
    (estado.produtos || []).forEach(function (x) { if (!estado.cel || noLugar(x)) ligados[x.codigo] = true; });
    var novos = estado.busca.filter(function (x) { return !ligados[x.codigo]; });
    var html = novos.length > 1 ? '<div class="acoes"><button type="button" class="botao" data-acao="todos">Ligar os ' + numeroBR(novos.length) +
      (estado.busca.length >= 1000 ? "+" : "") + " encontrados</button></div>" : "";
    return html + '<ul class="produtos-lista">' + estado.busca.slice(0, 40).map(function (x) {
      return '<li class="mapa-item"><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco">' +
        (x.preco_centavos != null ? brl(x.preco_centavos) : "") + '</div><div class="produto-info suave">Cód. ' + esc(x.codigo) + "</div>" +
        (ligados[x.codigo] ? '<span class="mapa-ok" aria-label="Já está aqui">✓</span>'
          : '<button type="button" class="botao fantasma mapa-tirar" data-ligar="' + x.codigo + '" aria-label="Colocar aqui">+</button>') + "</li>";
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
    var c = estado.cel;
    (c ? u.db.posicionarProdutos(estado.sel, codigos, c.m, c.p) : u.db.ligarProdutos(estado.sel, codigos)).then(function () {
      u.toast((codigos.length === 1 ? "Produto colocado " : numeroBR(codigos.length) + " produtos colocados ") + (c ? "em " + M.nomePosicao(c.m, c.p) + "." : "aqui."));
      return carregarVendas();
    }).then(function () { if ($("mapa-busca-res")) $("mapa-busca-res").innerHTML = resultadosBusca(); },
      function (e) { u.mostrarErro(erroTabela(e)); if (botao) u.ocupado(botao, false); });
  }

  function numeroCampo(id, max) {
    var v = $(id).value.trim();
    return v === "" ? null : Math.max(0, Math.min(max, parseInt(v, 10) || 0));
  }
  function salvar(botao) {
    var mods = numeroCampo("mapa-modulos", 40), pr = numeroCampo("mapa-prateleiras", 20);
    var linhas = Array.prototype.map.call(document.querySelectorAll(".mapa-excecao"), function (d) {
      return { modulo: d.querySelector('[data-exc="modulo"]').value, prateleiras: d.querySelector('[data-exc="prateleiras"]').value };
    });
    var a = { id: estado.sel, setor: $("mapa-setor").value.trim(), prateleiras: pr, observacao: $("mapa-obs").value.trim() };
    var antes = anotacao();
    // só manda os campos novos quando usados (antes de rodar o mapa.sql novo, o resto continua salvando)
    if (mods != null || antes.modulos != null) {
      a.modulos = mods; a.base = $("mapa-base").checked; a.excecoes = M.excecoesDe(linhas, mods || 0, pr);
    }
    u.ocupado(botao, true, "Salvando…");
    u.db.salvarMapaLocal(a).then(function () {
      estado.anotacoes[a.id] = Object.assign({}, antes, a);
      u.toast("Salvo.");
      atualizarSetores();
      desenharPainel();
    }, function (e) { u.mostrarErro(erroTabela(e)); u.ocupado(botao, false); });
  }

  function atualizarSetores() {
    var vistos = {};
    Object.keys(estado.anotacoes).forEach(function (k) { var s = estado.anotacoes[k].setor; if (s) vistos[s] = true; });
    $("mapa-setores").innerHTML = Object.keys(vistos).sort().map(function (s) { return '<option value="' + esc(s) + '">'; }).join("");
  }

  function selecionar(id) {
    if (!M.local(id)) return;
    if (id !== estado.sel) { estado.cel = null; estado.verSem = false; }
    estado.sel = id;
    desenharPlanta();
    carregarLocal().then(function () {
      if (window.innerWidth < 1024) { var p = $("mapa-painel"); if (p.scrollIntoView) p.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
  }

  function posAtual() { return estado.cel ? { modulo: estado.cel.m, prateleira: estado.cel.p } : null; }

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
        if (b.dataset.acao === "fechar") { estado.sel = null; estado.cel = null; estado.produtos = null; desenharPlanta(); desenharPainel(); return; }
        if (b.dataset.acao === "salvar") { salvar(b); return; }
        if (b.dataset.acao === "bipar") { window.PrateleiraTela.bipar(estado.sel, function () { carregarVendas(); }, posAtual()); return; }
        if (b.dataset.acao === "mais-excecao") { $("mapa-excecoes").insertAdjacentHTML("beforeend", linhaExcecao({ modulo: "", prateleiras: "" })); return; }
        if (b.dataset.acao === "ver-sem") { estado.cel = null; estado.verSem = true; desenharPainel(); return; }
        if (b.dataset.acao === "ver-todos") { estado.verSem = false; desenharPainel(); return; }
        if (b.dataset.acao === "sair-cel") { estado.cel = null; desenharPainel(); return; }
        if (b.dataset.cel) {
          var pc = b.dataset.cel.split("|");
          estado.cel = { m: Number(pc[0]), p: Number(pc[1]) }; estado.verSem = false;
          desenharPainel();
          var t = document.querySelector(".mapa-cel-topo"); if (t && t.scrollIntoView && window.innerWidth < 1024) t.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        if (b.dataset.posicionar || b.dataset.desposicionar) {
          var cod = Number(b.dataset.posicionar || b.dataset.desposicionar), pos = b.dataset.posicionar ? estado.cel : null;
          u.ocupado(b, true, "…");
          u.db.posicionarProdutos(estado.sel, [cod], pos ? pos.m : null, pos ? pos.p : null).then(function () {
            u.toast(pos ? "Colocado em " + M.nomePosicao(pos.m, pos.p) + "." : "Tirado da prateleira (continua neste lado).");
            return carregarVendas();
          }, function (e) { u.mostrarErro(erroTabela(e)); u.ocupado(b, false); });
          return;
        }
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
      $("mapa-painel").addEventListener("toggle", function (ev) {
        if (ev.target.id === "mapa-sem") estado.semAberto = ev.target.open;
      }, true);
      $("mapa-painel").addEventListener("change", function (ev) {
        if (ev.target.id !== "prat-foto" || !ev.target.files || !ev.target.files.length) return;
        var arquivos = Array.prototype.slice.call(ev.target.files);
        ev.target.value = "";
        window.PrateleiraTela.lerFotos(arquivos, estado.sel, function () { carregarVendas(); }, posAtual());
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
