/*
 * Tela "Inventário" (#inventario, Gestão): montar uma contagem (de um lugar do mapa, curva A, estoque negativo ou sem
 * contar há 30 dias), mandar para um funcionário, acompanhar e ver o resultado (bateu, diferente em unidades e R$,
 * não achou). Mostra quem pode contar (o acesso é dado em Funcionários, acesso-tela.js). Contas em inventario.js; o funcionário usa contagens-tela.js.
 */
(function () {
  "use strict";
  var I = window.Inventario, M = window.Mapa;
  var u = null, abrirDepois = null;
  var estado = { vista: "lista", origem: "lugar", local: "G1-a", de: "", ate: "", limite: 30, responsavel: "", prazo: "", nome: "",
    previa: null, marcados: {}, busca: null, termo: "", contagens: null, acessos: null, aberta: null, itens: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 }); }
  function dataHora(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function erroTabela(e) {
    return /inventari|acesso_funcionarios/i.test(e && e.message || "") ? new Error("Falta criar o inventário no banco: cole o supabase/inventario.sql no SQL Editor e rode.") : e;
  }
  function nomePessoa(email) {
    var a = (estado.acessos || []).filter(function (x) { return x.email === email; })[0];
    return a ? a.nome : email;
  }

  // ---------------------------------------------------------------- carregar
  function mostrar() {
    estado.vista = "lista"; estado.aberta = null;
    desenhar();
    Promise.all([u.db.acessosFuncionarios(), u.db.inventarios()]).then(function (r) {
      estado.acessos = r[0] || []; estado.contagens = r[1] || [];
      if (abrirDepois) { var id = abrirDepois; abrirDepois = null; if (estado.contagens.some(function (c) { return c.id === id; })) { abrir(id); return; } }
      var ativos = estado.acessos.filter(function (a) { return a.ativo; });
      if (!estado.responsavel && ativos.length) estado.responsavel = ativos[0].email;
      desenhar();
    }, function (e) { estado.acessos = estado.acessos || []; estado.contagens = estado.contagens || []; desenhar(); u.mostrarErro(erroTabela(e)); });
  }

  function desenhar() {
    $("inventario-conteudo").innerHTML = estado.vista === "resultado" ? telaResultado() : telaLista();
  }

  // ---------------------------------------------------------------- lista
  function telaLista() {
    var html = '<div class="bloco"><h2>Nova contagem</h2><p class="suave mini">Escolha de onde vêm os produtos e para quem. O funcionário conta pelo celular, ' +
      "sem ver o estoque do sistema.</p>";
    html += '<div class="col-chips" role="radiogroup" aria-label="Quais produtos">' + Object.keys(I.ORIGENS).map(function (k) {
      return '<button type="button" class="vendas-filtro" role="radio" data-origem="' + k + '" aria-checked="' + (k === estado.origem) + '" aria-pressed="' + (k === estado.origem) + '">' + esc(I.ORIGENS[k]) + "</button>";
    }).join("") + "</div>";
    if (estado.origem === "lugar") {
      html += '<label class="campo"><span>Lugar</span><select id="inv-local">' + M.locais().map(function (l) {
        return '<option value="' + l.id + '"' + (l.id === estado.local ? " selected" : "") + ">" + esc(l.nome.replace(" (de frente para os caixas)", "")) + "</option>";
      }).join("") + "</select></label>" +
        '<div class="dupla"><label class="campo"><span>Do módulo</span><input type="number" id="inv-de" min="1" max="40" inputmode="numeric" value="' + esc(estado.de) + '" placeholder="todos" /></label>' +
        '<label class="campo"><span>Até o módulo</span><input type="number" id="inv-ate" min="1" max="40" inputmode="numeric" value="' + esc(estado.ate) + '" placeholder="todos" /></label></div>';
    }
    var ativos = (estado.acessos || []).filter(function (a) { return a.ativo; });
    var escolher = estado.origem === "escolher";
    if (escolher) html += telaEscolher();
    html += '<div class="dupla">' + (escolher ? "" : '<label class="campo"><span>Quantos produtos</span><input type="number" id="inv-limite" min="1" max="500" inputmode="numeric" value="' + esc(estado.limite) + '" /></label>') +
      '<label class="campo"><span>Para quem</span><select id="inv-resp"' + (ativos.length ? "" : " disabled") + ">" + (ativos.length ? ativos.map(function (a) {
        return '<option value="' + esc(a.email) + '"' + (a.email === estado.responsavel ? " selected" : "") + ">" + esc(a.nome) + "</option>";
      }).join("") : "<option>Ninguém cadastrado</option>") + "</select></label></div>" +
      '<label class="campo"><span>Até quando (opcional)</span><input type="datetime-local" id="inv-prazo" value="' + esc(estado.prazo) + '" /></label>';
    if (!ativos.length && estado.acessos) html += '<div class="resultado aviso"><p class="mini">Dê acesso a alguém primeiro: Funcionários &gt; toque na pessoa &gt; Acesso ao inventário.</p></div>';
    if (!escolher) html += '<div class="acoes"><button type="button" class="botao" data-acao="previa">Ver os produtos</button></div>';
    if (estado.previa) html += telaPrevia(ativos.length);
    html += "</div>";

    html += '<div class="bloco"><h2>Contagens</h2>';
    if (estado.contagens === null) html += '<p class="vazio">Carregando…</p>';
    else if (!estado.contagens.length) html += '<p class="suave mini">Nenhuma contagem ainda.</p>';
    else html += '<ul class="produtos-lista">' + estado.contagens.map(function (c) {
      var p = I.progresso(c.inventario_itens || []);
      var tag = c.situacao === "aberta" ? (p.contados ? "contando" : "não começou") : c.situacao === "terminada" ? "ver resultado" : "fechada";
      return '<li class="clicavel" role="button" tabindex="0" data-abrir="' + c.id + '"><div class="produto-nome">' + esc(c.nome) + '</div><div class="produto-preco"><span class="etiqueta' +
        (c.situacao === "terminada" ? " ok" : "") + '">' + tag + '</span></div><div class="produto-info suave">' + esc(nomePessoa(c.responsavel)) + " · " + p.contados + " de " + p.total +
        (c.prazo && c.situacao === "aberta" ? " · até " + dataHora(c.prazo) : "") + '</div><div class="inv-barra" aria-hidden="true"><i style="width:' + p.pct + '%"></i></div></li>';
    }).join("") + "</ul>";
    html += "</div>";

    html += '<div class="bloco"><h2>Quem pode contar</h2><p class="suave mini">Para dar ou tirar o acesso: <a href="#rh">Funcionários</a> &gt; toque na pessoa &gt; ' +
      '"Acesso ao inventário" (usuário e senha). Quem tem acesso só vê "Minhas contagens".</p>';
    if (estado.acessos && estado.acessos.length) {
      html += '<ul class="produtos-lista">' + estado.acessos.map(function (a) {
        return '<li><div class="produto-nome">' + esc(a.nome) + '</div><div class="produto-preco"><span class="etiqueta' + (a.ativo ? " ok" : "") + '">' +
          (a.ativo ? "pode entrar" : "sem acesso") + '</span></div><div class="produto-info suave">usuário ' + esc(a.usuario || I.usuarioDoEmail(a.email)) + "</div></li>";
      }).join("") + "</ul>";
    }
    html += "</div>";
    return html;
  }

  // "Eu escolho os produtos": busca por nome/código ou bipe (leitor Bluetooth digita e dá Enter) e cada um entra na lista
  function telaEscolher() {
    var html = '<form class="inv-busca" data-busca="1"><label class="campo"><span>Buscar ou bipar o produto</span><input type="search" id="inv-busca" ' +
      'autocomplete="off" enterkeyhint="search" placeholder="nome, código ou código de barras" value="' + esc(estado.termo) + '" /></label>' +
      '<button type="submit" class="botao">Buscar</button></form>';
    var b = estado.busca;
    if (b && !b.length) html += '<p class="suave mini">Nada encontrado com "' + esc(estado.termo) + '".</p>';
    if (b && b.length) {
      html += '<ul class="produtos-lista">' + b.map(function (x) {
        var ja = !!estado.marcados[x.codigo];
        return '<li><div class="produto-nome">' + esc(x.descricao) + '</div><div class="produto-preco"><button type="button" class="botao' + (ja ? " fantasma" : "") +
          '" data-por="' + x.codigo + '"' + (ja ? " disabled" : "") + ">" + (ja ? "Na lista" : "Pôr na lista") + '</button></div><div class="produto-info suave">cód. ' +
          x.codigo + (x.estoque != null ? " · estoque " + numeroBR(x.estoque) : "") + "</div></li>";
      }).join("") + "</ul>";
    }
    return html;
  }

  function buscar() {
    var t = ($("inv-busca") && $("inv-busca").value || "").trim();
    lerFormulario(); estado.termo = t;
    if (!t) return;
    u.db.buscarProdutos(t, 12).then(function (l) {
      l = l || [];
      // bipou (só números) e achou um só: já põe na lista e limpa o campo para o próximo
      if (/^\d{6,}$/.test(t) && l.length === 1) { por(l[0]); estado.busca = null; estado.termo = ""; u.toast(l[0].descricao + " na lista."); }
      else estado.busca = l;
      desenhar();
      var c = $("inv-busca"); if (c) c.focus();
    }, function (e) { u.mostrarErro(e); });
  }

  function por(x) {
    if (!estado.previa) estado.previa = [];
    if (!estado.marcados[x.codigo]) {
      if (!estado.previa.some(function (y) { return y.codigo === x.codigo; })) estado.previa.unshift(x);
      estado.marcados[x.codigo] = true;
    }
    if (!estado.nome) estado.nome = I.nomeSugerido("escolher");
  }

  function telaPrevia(temResp) {
    var l = estado.previa, n = Object.keys(estado.marcados).length;
    if (!l.length && estado.origem === "escolher") return '<p class="suave mini">Busque ou bipe os produtos acima e toque em "Pôr na lista".</p>';
    if (!l.length) return '<p class="suave mini">Nenhum produto encontrado com essa escolha.' + (estado.origem === "lugar" ? " Ligue produtos a esse lugar no Mapa da loja primeiro." : "") + "</p>";
    return '<label class="campo"><span>Nome da contagem</span><input type="text" id="inv-nome" maxlength="80" value="' + esc(estado.nome) + '" /></label>' +
      '<p class="suave mini">' + (estado.origem === "escolher" ? numeroBR(l.length) + " na lista. Desmarque para tirar." : numeroBR(l.length) + " produtos encontrados. Desmarque os que não quer contar agora.") + "</p>" +
      '<ul class="produtos-lista inv-previa">' + l.map(function (x) {
        return '<li><label class="marcar"><input type="checkbox" data-marca="' + x.codigo + '"' + (estado.marcados[x.codigo] ? " checked" : "") + " /> <span>" + esc(x.descricao) +
          '<span class="produto-info suave">' + esc(x.local || estado.origem !== "escolher" ? I.lugarTexto(x.local, x.modulo, x.prateleira) : "cód. " + x.codigo) + (x.estoque != null ? " · estoque " + numeroBR(x.estoque) : "") + "</span></span></label></li>";
      }).join("") + "</ul>" +
      '<div class="acoes"><button type="button" class="botao primario" data-acao="criar"' + (n && temResp ? "" : " disabled") + ">Mandar " + numeroBR(n) + " para " +
      esc(nomePessoa(estado.responsavel) || "…") + "</button></div>";
  }

  function lerFormulario() {
    if ($("inv-local")) estado.local = $("inv-local").value;
    if ($("inv-de")) estado.de = $("inv-de").value;
    if ($("inv-ate")) estado.ate = $("inv-ate").value;
    if ($("inv-limite")) estado.limite = Math.max(1, Math.min(500, parseInt($("inv-limite").value, 10) || 30));
    if ($("inv-resp") && !$("inv-resp").disabled) estado.responsavel = $("inv-resp").value;
    if ($("inv-prazo")) estado.prazo = $("inv-prazo").value;
    if ($("inv-nome")) estado.nome = $("inv-nome").value;
  }

  function previa(botao) {
    lerFormulario();
    u.ocupado(botao, true, "Procurando…");
    u.db.inventarioSugerir(estado.origem, estado.local, parseInt(estado.de, 10) || null, parseInt(estado.ate, 10) || null, estado.limite).then(function (l) {
      estado.previa = l || []; estado.marcados = {};
      estado.previa.forEach(function (x) { estado.marcados[x.codigo] = true; });
      estado.nome = I.nomeSugerido(estado.origem, estado.local, parseInt(estado.de, 10) || null, parseInt(estado.ate, 10) || null);
      desenhar();
    }, function (e) { u.mostrarErro(erroTabela(e)); u.ocupado(botao, false); });
  }

  function criar(botao, codigos, nome, responsavel) {
    lerFormulario();
    var c = { nome: (nome || estado.nome || "Contagem").trim(), origem: codigos ? "recontagem" : I.ORIGENS[estado.origem], responsavel: responsavel || estado.responsavel,
      prazo: !codigos && estado.prazo ? new Date(estado.prazo).toISOString() : null,
      codigos: codigos || Object.keys(estado.marcados).map(Number) };
    u.ocupado(botao, true, "Mandando…");
    return u.db.inventarioCriar(c).then(function () {
      u.toast("Contagem mandada para " + nomePessoa(c.responsavel) + ".");
      estado.previa = estado.origem === "escolher" ? [] : null; estado.marcados = {}; estado.busca = null; estado.termo = ""; estado.nome = "";
      mostrar();
    }, function (e) { u.mostrarErro(erroTabela(e)); u.ocupado(botao, false); });
  }

  // ---------------------------------------------------------------- resultado
  function abrir(id) {
    estado.aberta = (estado.contagens || []).filter(function (c) { return c.id === id; })[0] || null;
    if (!estado.aberta) return;
    estado.vista = "resultado"; estado.itens = null;
    desenhar(); window.scrollTo(0, 0);
    u.db.inventarioItens(id).then(function (l) { estado.itens = l || []; desenhar(); }, function (e) { u.mostrarErro(erroTabela(e)); });
  }

  function linhaItem(x, direita, extra) {
    var p = x.produtos || {};
    return '<li><div class="produto-nome">' + esc(p.descricao || "Cód. " + x.codigo) + '</div><div class="produto-preco">' + direita + '</div><div class="produto-info suave">' +
      esc(I.lugarTexto(x.local, x.modulo, x.prateleira)) + (extra ? " · " + extra : "") + "</div></li>";
  }

  function telaResultado() {
    var c = estado.aberta;
    var html = '<div class="mapa-painel-topo"><h2>' + esc(c.nome) + '</h2><button type="button" class="botao fantasma" data-acao="voltar">‹ Voltar</button></div>' +
      '<p class="suave mini">' + esc(nomePessoa(c.responsavel)) + " · criada " + dataHora(c.criado_em) + (c.terminado_em ? " · terminou " + dataHora(c.terminado_em) : "") +
      " · " + esc(c.situacao) + "</p>";
    if (estado.itens === null) return html + '<p class="vazio">Carregando…</p>';
    var r = I.resultado(estado.itens);
    var kpi = function (rot, val, sub, cls) { return '<div class="kpi"><span class="kpi-rotulo">' + rot + '</span><span class="kpi-valor ' + (cls || "") + '">' + val + '</span><span class="kpi-sub">' + (sub || "") + "</span></div>"; };
    html += '<div class="kpis">' + kpi("Bateram", r.bateram.length, "de " + r.total) + kpi("Diferentes", r.diferentes.length, r.falta ? "sumiu " + u.brl(r.falta) : "", r.diferentes.length ? "texto-falta" : "") +
      kpi("Não achou", r.naoAchou.length) + kpi("Falta contar", r.faltam.length) + "</div>";
    var em = estado.itens.map(function (x) { return x.estoque_em; }).filter(Boolean).sort()[0];
    html += '<p class="suave mini">Comparado com o estoque do cadastro' + (em ? " de " + dataHora(em) : "") + ". Vendas e notas depois disso mudam o número: se a diferença for " +
      "pequena, confira a data. Valores pelo custo estimado" + (r.peloPreco ? " (ou pelo preço de venda, quando não tem custo)" : "") + ".</p>";
    if (r.diferentes.length) {
      html += '<h3 class="ficha-sub">Diferentes' + (r.sobra ? " · sobrou " + u.brl(r.sobra) : "") + '</h3><ul class="produtos-lista">' + r.diferentes.map(function (x) {
        var sinal = x.diferenca > 0 ? "+" : "";
        return linhaItem(x, '<span class="' + (x.diferenca < 0 ? "texto-falta" : "texto-ok") + '">' + sinal + numeroBR(x.diferenca) + (x.valor != null ? " · " + u.brl(Math.abs(x.valor)) : "") + "</span>",
          "sistema " + numeroBR(x.estoque_sistema == null ? 0 : x.estoque_sistema) + " · contado " + numeroBR(x.contado) + (x.peloPreco ? " · pelo preço" : ""));
      }).join("") + "</ul>";
    }
    if (r.naoAchou.length) html += '<h3 class="ficha-sub">Não achou</h3><ul class="produtos-lista">' + r.naoAchou.map(function (x) {
      return linhaItem(x, "—", "sistema " + numeroBR(x.estoque_sistema == null ? 0 : x.estoque_sistema));
    }).join("") + "</ul>";
    if (r.faltam.length) html += '<details class="ajustes"><summary>Falta contar (' + r.faltam.length + ')</summary><ul class="produtos-lista">' + r.faltam.map(function (x) { return linhaItem(x, ""); }).join("") + "</ul></details>";
    if (r.bateram.length) html += '<details class="ajustes"><summary>Bateram (' + r.bateram.length + ')</summary><ul class="produtos-lista">' + r.bateram.map(function (x) {
      return linhaItem(x, '<span class="texto-ok">' + numeroBR(x.contado) + "</span>");
    }).join("") + "</ul></details>";
    var recontar = r.diferentes.length + r.naoAchou.length;
    html += '<div class="acoes col-acoes-fim">' +
      (recontar ? '<button type="button" class="botao primario" data-acao="recontar">Recontar ' + recontar + (recontar === 1 ? " produto" : " produtos") + " (diferentes e não achados)</button>" : "") +
      '<button type="button" class="botao" data-acao="ajuste"' + (r.contados ? "" : " disabled") + ">Baixar o arquivo de ajuste (TXT)</button>" +
      (c.situacao !== "fechada" ? '<button type="button" class="botao" data-acao="fechar">Fechar (já ajustei no Diamante)</button>' : "") +
      (c.situacao !== "aberta" ? '<button type="button" class="botao" data-acao="reabrir">Reabrir para continuar contando</button>' : "") +
      '<button type="button" class="botao fantasma" data-acao="apagar">Apagar esta contagem</button></div>' +
      '<p class="suave mini">O arquivo de ajuste sai como código;quantidade contada até chegar o formato do Diamante.</p>';
    return html;
  }

  function baixar(nome, texto) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([texto], { type: "text/plain;charset=utf-8" }));
    a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  // ---------------------------------------------------------------- eventos
  function aoClicar(ev) {
    var b = ev.target.closest("button, [data-abrir]");
    if (!b) return;
    var d = b.dataset;
    if (d.origem) { lerFormulario(); estado.origem = d.origem; estado.previa = d.origem === "escolher" ? [] : null; estado.marcados = {}; estado.busca = null; estado.termo = ""; estado.nome = ""; desenhar(); return; }
    if (d.por) { var x = (estado.busca || []).filter(function (y) { return String(y.codigo) === d.por; })[0]; if (x) { por(x); desenhar(); } return; }
    if (d.acao === "previa") { previa(b); return; }
    if (d.acao === "criar") { criar(b); return; }
    if (d.abrir) { abrir(d.abrir); return; }
    if (d.acao === "voltar") { mostrar(); return; }
    var c = estado.aberta;
    if (!c) return;
    if (d.acao === "recontar") {
      var r = I.resultado(estado.itens);
      criar(b, r.diferentes.concat(r.naoAchou).map(function (x) { return x.codigo; }), "Recontagem · " + c.nome.replace(/^Recontagem · /, ""), c.responsavel);
      return;
    }
    if (d.acao === "ajuste") {
      baixar("AJUSTE-" + c.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + ".txt", I.txtAjuste(estado.itens));
      return;
    }
    if (d.acao === "fechar" || d.acao === "reabrir") {
      u.db.inventarioSituacao(c.id, d.acao === "fechar" ? "fechada" : "aberta").then(function () {
        u.toast(d.acao === "fechar" ? "Contagem fechada." : "Contagem reaberta."); mostrar();
      }, function (e) { u.mostrarErro(erroTabela(e)); });
      return;
    }
    if (d.acao === "apagar") {
      if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "Tocar de novo para apagar"; return; }
      u.db.inventarioApagar(c.id).then(function () { u.toast("Contagem apagada."); mostrar(); }, function (e) { u.mostrarErro(erroTabela(e)); });
    }
  }

  window.InventarioTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      var el = $("inventario-conteudo");
      el.addEventListener("click", aoClicar);
      el.addEventListener("change", function (ev) {
        var c = ev.target.dataset && ev.target.dataset.marca;
        if (c) {
          if (ev.target.checked) estado.marcados[c] = true; else delete estado.marcados[c];
          var n = Object.keys(estado.marcados).length, b = el.querySelector('[data-acao="criar"]');
          if (b) { b.disabled = !n || !estado.responsavel; b.textContent = "Mandar " + numeroBR(n) + " para " + nomePessoa(estado.responsavel); }
          return;
        }
        if (ev.target.id === "inv-resp") { estado.responsavel = ev.target.value; var bb = el.querySelector('[data-acao="criar"]'); if (bb) bb.textContent = bb.textContent.replace(/para .*$/, "para " + nomePessoa(estado.responsavel)); }
        if (ev.target.id === "inv-local") { estado.local = ev.target.value; estado.previa = null; lerFormulario(); desenhar(); }
      });
      el.addEventListener("submit", function (ev) {
        if (ev.target.dataset && ev.target.dataset.busca) { ev.preventDefault(); buscar(); }
      });
      el.addEventListener("keydown", function (ev) {
        var r = ev.target.closest && ev.target.closest("[data-abrir]");
        if (r && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); abrir(r.dataset.abrir); }
      });
    },
    mostrar: mostrar,
    // Início > "terminou a contagem": abre o resultado dela quando a tela carregar
    abrirAoMostrar: function (id) { abrirDepois = id; }
  };
})();
