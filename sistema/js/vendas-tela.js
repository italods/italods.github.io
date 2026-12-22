/*
 * "Vendas do mês" (#vendas) e o envio da Curva ABC em "Enviar arquivo". As contas ficam em vendas.js;
 * aqui só a tela: indicadores do mês e as listas (mais vendidos, mais lucro, margem baixa, sem custo, parados).
 */
(function () {
  "use strict";
  var V = window.Vendas;
  var u = null;
  var previa = null;          // relatório lido, antes de gravar
  var estado = { mes: null, itens: null, parados: null, sgc: null, lista: "vendidos" };
  var LIMITE = 50;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function brl(c) { return u.brl(c); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR"); }
  function pct(n) { return n == null ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%"; }
  function reaisCurto(c) { return (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }

  // ---------------------------------------------------------------- envio (Enviar arquivo > Vendas do mês)
  function lerArquivo(arquivo) {
    u.limparErro();
    var caixa = $("vendas-previa");
    caixa.hidden = false;
    caixa.innerHTML = '<p class="vazio">Lendo a planilha…</p>';
    arquivo.arrayBuffer().then(window.Produtos.lerXlsx).then(function (linhas) {
      previa = V.lerCurvaABC(linhas);
      desenharPrevia();
    }).catch(function (e) {
      previa = null;
      caixa.hidden = true;
      u.mostrarErro(e);
    });
  }

  function desenharPrevia() {
    var caixa = $("vendas-previa");
    if (!previa) { caixa.hidden = true; caixa.innerHTML = ""; return; }
    var r = previa, s = V.resumo(r.itens);
    var html = '<div class="resultado ok"><p><strong>' + esc(V.nomeMes(r.mes)) + ": " + numeroBR(s.produtos) + " produtos, " + brl(s.vendido) +
      "</strong></p><p class=\"mini\">Lucro bruto " + brl(s.lucro) + " (margem " + pct(s.margem) + ") · Curva A: " + numeroBR(s.classes.A.n) +
      " produtos</p>" + (r.acentosCorrigidos ? '<p class="mini suave">Acentos corrigidos.</p>' : "") + "</div>";
    var avisos = r.avisos.slice();
    if (r.ignoradas.length) avisos.push(r.ignoradas.length + " linhas ignoradas (sem código).");
    if (avisos.length) html += '<div class="resultado aviso"><p class="mini">' + avisos.map(esc).join("<br>") + "</p></div>";
    html += '<div class="acoes"><button type="button" class="botao primario" id="vendas-gravar">Gravar vendas de ' + esc(V.nomeMes(r.mes)) +
      '</button><button type="button" class="botao" id="vendas-cancelar">Cancelar</button></div><p class="mini suave" id="vendas-progresso"></p>';
    caixa.innerHTML = html;
  }

  function gravar() {
    var botao = $("vendas-gravar"), mes = previa.mes;
    u.ocupado(botao, true, "Gravando…");
    u.db.importarVendas(mes, previa.itens, function (feitos, total) {
      var p = $("vendas-progresso");
      if (p) p.textContent = "Gravando… " + numeroBR(feitos) + " de " + numeroBR(total);
    }).then(function (r) {
      u.toast(numeroBR(r.gravados) + " produtos gravados em " + V.nomeMes(mes) + ".");
      previa = null;
      desenharPrevia();
      estado.mes = mes; estado.itens = null; estado.parados = null;
      location.hash = "#vendas";
    }, function (e) {
      if (/vendas_mensais/.test(e && e.message || "")) e = new Error("Falta criar a tabela das vendas no banco (supabase/vendas.sql).");
      u.mostrarErro(e);
      u.ocupado(botao, false);
    });
  }

  // ---------------------------------------------------------------- tela Vendas do mês
  function mostrar() {
    var conteudo = $("vendas-conteudo");
    u.db.mesesVendas().then(function (meses) {
      var sel = $("vendas-mes");
      if (!meses.length) {
        sel.parentNode.hidden = true;
        conteudo.innerHTML = '<div class="bloco"><p>Ainda não há vendas no sistema.</p><p class="suave mini">No Diamante, exporte a ' +
          '<strong>Curva ABC de Produtos</strong> do mês em Excel e envie em <a href="#importar">Enviar arquivo</a> &gt; Vendas do mês.</p></div>';
        return;
      }
      sel.parentNode.hidden = false;
      if (!estado.mes || meses.indexOf(estado.mes) < 0) { estado.mes = meses[0]; estado.itens = null; estado.parados = null; }
      sel.innerHTML = meses.map(function (m) {
        var n = V.nomeMes(m);
        return '<option value="' + m + '"' + (m === estado.mes ? " selected" : "") + ">" + esc(n.charAt(0).toUpperCase() + n.slice(1)) + "</option>";
      }).join("");
      return carregar();
    }).catch(function (e) {
      conteudo.innerHTML = "";
      if (/vendas_mensais/.test(e && e.message || "")) e = new Error("Falta criar a tabela das vendas no banco (supabase/vendas.sql).");
      u.mostrarErro(e);
    });
  }

  function carregar() {
    var conteudo = $("vendas-conteudo"), mes = estado.mes;
    if (estado.itens) { desenhar(); return Promise.resolve(); }
    conteudo.innerHTML = '<p class="vazio">Carregando…</p>';
    return Promise.all([u.db.listarVendas(mes), u.db.paradosVendas(mes, LIMITE).catch(function () { return null; })]).then(function (r) {
      if (mes !== estado.mes) return;
      estado.itens = r[0];
      estado.parados = r[1];
      estado.sgc = null;
      desenhar();
      if (r[1] && r[1].length) u.db.sgcResumo(r[1].map(function (p) { return p.codigo; })).then(function (lista) {
        if (mes !== estado.mes) return;
        var m = {};
        (lista || []).forEach(function (x) { m[x.codigo] = x; });
        estado.sgc = m;
        if (estado.lista === "parados") desenhar();
      }, function () { /* sem a tabela do SGC ainda */ });
    });
  }

  // Linha do SGC no produto parado: ajuda a ver se está encalhado de verdade ou só vende devagar
  function textoSgc(r) {
    if (!Number(r.meses_sgc)) return "";
    if (!r.ultima) return "SGC: sem venda em " + r.meses_sgc + " meses";
    return "SGC: última venda " + window.Sgc.nomeMes(r.ultima) + ", vendeu em " + r.meses_com_venda + " de " + r.meses_sgc + " meses (" +
      Number(r.quantidade).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " no total)";
  }

  // Planilha "venda mês a mês" de todos os produtos (SGC + Diamante), um mês por coluna
  function baixarComparativo(botao) {
    u.ocupado(botao, true, "Montando a planilha…");
    u.db.vendasComparativo().then(function (c) {
      u.baixar("venda-mes-a-mes-" + new Date().toISOString().slice(0, 10) + ".csv", window.Sgc.comparativoCsv(c), "text/csv;charset=utf-8");
      u.toast("Planilha baixada: " + numeroBR((c.produtos || []).length + (c.so_sgc || []).length) + " produtos.");
    }).catch(u.mostrarErro).then(function () { u.ocupado(botao, false); });
  }

  function kpi(rotulo, valor, sub, classe) {
    return '<div class="kpi"><span class="kpi-rotulo">' + esc(rotulo) + '</span><span class="kpi-valor' + (classe ? " kpi-" + classe : "") + '">' +
      esc(valor) + '</span><span class="kpi-sub">' + esc(sub) + "</span></div>";
  }

  function desenhar() {
    var itens = estado.itens || [], s = V.resumo(itens), par = estado.parados;
    var parTotal = par && par.length ? Number(par[0].total) : 0, parValor = par && par.length ? Number(par[0].valor_total) : 0;
    var fatiaA = s.vendido ? Math.round(s.classes.A.valor * 100 / s.vendido) : 0;
    var html = '<div class="kpis">' +
      kpi("Vendido", reaisCurto(s.vendido), numeroBR(s.produtos) + " produtos") +
      kpi("Lucro bruto", reaisCurto(s.lucro), "margem de " + pct(s.margem), "ok") +
      kpi("Curva A", numeroBR(s.classes.A.n) + " produtos", "fazem " + fatiaA + "% das vendas") +
      (par ? kpi("Parados", numeroBR(parTotal) + " produtos", "com estoque e sem venda no mês", parTotal ? "aviso" : "") : "") +
      "</div>";
    var filtros = [
      ["vendidos", "Mais vendidos"], ["lucro", "Mais lucro"],
      ["margem", "Margem baixa", s.prejuizo + s.margemBaixa], ["semcusto", "Sem custo", s.semCusto]
    ];
    if (par) filtros.push(["parados", "Parados", parTotal]);
    html += '<div class="vendas-filtros" role="group" aria-label="Lista">' + filtros.map(function (f) {
      return '<button type="button" class="vendas-filtro" data-lista="' + f[0] + '" aria-pressed="' + (estado.lista === f[0]) + '">' + esc(f[1]) +
        (f[2] ? ' <span class="etiqueta">' + numeroBR(f[2]) + "</span>" : "") + "</button>";
    }).join("") + "</div>";
    html += '<div class="bloco">' + lista(s, parTotal, parValor) + "</div>";
    $("vendas-conteudo").innerHTML = html;
  }

  function lista(s, parTotal, parValor) {
    var tipo = estado.lista;
    if (tipo === "parados") {
      var par = estado.parados || [];
      if (!par.length) return '<p class="vazio">Nenhum produto parado: tudo que tem estoque vendeu no mês.</p>';
      return '<p class="suave mini">' + numeroBR(parTotal) + " produtos têm estoque e não venderam nada em " + esc(V.nomeMes(estado.mes)) +
        ". Somam " + brl(parValor) + " a preço de venda (pelo estoque do último cadastro enviado). Os " + Math.min(LIMITE, par.length) +
        " de maior valor (toque no produto para ver a venda mês a mês):</p><ul class=\"produtos-lista\">" + par.map(function (p) {
          var r = estado.sgc && estado.sgc[p.codigo];
          return '<li data-historico="' + esc(p.codigo) + '" tabindex="0" class="hist-tocavel"><div class="produto-nome">' + esc(p.descricao) +
            '</div><div class="produto-preco">' + brl(Number(p.valor_centavos)) +
            '</div><div class="produto-info suave">Cód. ' + esc(p.codigo) + " · estoque " + esc(V.quantidadeBR(p.estoque, p.unidade)) +
            (p.preco_centavos != null ? " · " + brl(Number(p.preco_centavos)) + " cada" : "") + "</div>" +
            (r ? '<div class="produto-info mini">' + esc(textoSgc(r)) + "</div>" : "") + "</li>";
        }).join("") + "</ul>";
    }
    var l = V.lista(estado.itens || [], tipo), total = l.length;
    var textos = {
      vendidos: "Os produtos que mais venderam em valor.",
      lucro: "Os produtos que mais deixaram lucro bruto (venda menos custo).",
      margem: "Produtos com margem abaixo de " + V.MARGEM_BAIXA + "% (os negativos vendem com prejuízo). Confira o custo e o preço no Diamante.",
      semcusto: "Produtos sem custo no Diamante: o lucro deles não entra na conta. Cadastre o custo para a margem ficar certa."
    };
    if (!total) return '<p class="vazio">Nenhum produto nesta lista.</p>';
    return '<p class="suave mini">' + esc(textos[tipo]) + (total > LIMITE ? " Mostrando " + LIMITE + " de " + numeroBR(total) + "." : "") + "</p>" +
      '<ul class="produtos-lista">' + l.slice(0, LIMITE).map(function (x) {
        var m = V.margem(x), direita = tipo === "lucro" ? brl(x.lucro_centavos) : brl(x.total_centavos);
        var info = ["Cód. " + x.codigo, V.quantidadeBR(x.quantidade, x.unidade)];
        if (tipo === "lucro") info.push("vendeu " + brl(x.total_centavos));
        if (x.lucro_centavos != null && tipo !== "lucro") info.push("lucro " + brl(x.lucro_centavos));
        info.push(m == null ? "sem custo" : "margem " + pct(m));
        if (x.classe) info.push("curva " + x.classe);
        return '<li><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco' + (m != null && m < 0 ? " negativo" : "") + '">' +
          direita + '</div><div class="produto-info suave">' + esc(info.join(" · ")) + "</div></li>";
      }).join("") + "</ul>";
  }

  window.VendasTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      $("vendas-arquivo").addEventListener("change", function (ev) {
        var a = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (a) lerArquivo(a);
      });
      $("vendas-importar").addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("vendas-arquivo").click(); }
      });
      $("vendas-previa").addEventListener("click", function (ev) {
        if (ev.target.id === "vendas-cancelar") { previa = null; desenharPrevia(); }
        if (ev.target.id === "vendas-gravar") gravar();
      });
      $("vendas-mes").addEventListener("change", function (ev) {
        estado.mes = ev.target.value; estado.itens = null; estado.parados = null;
        carregar().catch(u.mostrarErro);
      });
      if (window.HistoricoTela) window.HistoricoTela.ligar($("vendas-conteudo"), u.db);
      $("vendas-comparativo").addEventListener("click", function (ev) { baixarComparativo(ev.currentTarget); });
      $("vendas-conteudo").addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-lista]");
        if (!b) return;
        estado.lista = b.dataset.lista;
        desenhar();
      });
    },
    mostrar: mostrar
  };
})();
