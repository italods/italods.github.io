/*
 * Tela "Coletor" (#coletor): bipar com a câmera (BarcodeDetector, o mesmo do mapa) ou com leitor Bluetooth/digitando,
 * quantidade por bipe ou digitada, lista da coleta e, no fim, enviar ao sistema ou baixar o TXT. A coleta fica no celular
 * (localStorage "veneza.coletas") até enviar: funciona sem internet. O cadastro também fica guardado ("veneza.catalogo").
 * Código fora do cadastro: foto reduzida (~60 KB) + quantidade → coletor_pendentes, para o Italo lançar no Diamante.
 * "Enviar e salvar no Drive": a coleta vai com o TXT do Diamante pronto e o script do Google (supabase/apps-script/coletor.gs)
 * grava o arquivo na pasta "Coletor Veneza" do Drive em até 1 minuto. Contas em coletor.js.
 */
(function () {
  "use strict";
  var K = window.Coletor, P = window.Prateleira;
  var u = null, indice = null, carregando = null;
  var CHAVE = "veneza.coletas", CHAVE_CAT = "veneza.catalogo";
  // origem = de onde veio o último bipe ("camera" ou "teclado": digitado/leitor Bluetooth), para saber para onde volta o cursor
  var estado = { vista: "inicio", atual: null, foco: null, aguardando: null, aviso: null, enviadas: null, pendentes: null, tipo: "balanco", modo: "soma", origem: "camera" };
  var video = null, fluxo = null, rodando = false, detector = null, ultimo = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR"); }
  function q(n) { return K.qtdTexto(n); }
  function dataHora(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function erroTabela(e) {
    if (/arquivo_nome|arquivo_texto|drive_arquivo/i.test(e && e.message || ""))
      return new Error("Falta atualizar o coletor no banco para o arquivo do Drive: cole o supabase/coletor.sql no SQL Editor e rode. A coleta continua no celular.");
    return /coletas|coletor_pendentes|coletor-fotos|Bucket not found/i.test(e && e.message || "")
      ? new Error("Falta criar o coletor no banco: cole o supabase/coletor.sql no SQL Editor e rode.") : e;
  }

  // ---------------------------------------------------------------- guardado no celular
  function lerLocal() { try { return JSON.parse(localStorage.getItem(CHAVE)) || []; } catch (e) { return []; } }
  function gravarLocal(lista) {
    try { localStorage.setItem(CHAVE, JSON.stringify(lista)); return true; }
    catch (e) { u.mostrarErro(new Error("A memória do navegador encheu (muitas fotos). Envie as coletas prontas para liberar espaço.")); return false; }
  }
  function salvarAtual() {
    if (!estado.atual) return;
    var l = lerLocal().filter(function (c) { return c.id !== estado.atual.id; });
    l.unshift(estado.atual);
    gravarLocal(l);
  }

  // Cadastro: usa o guardado (funciona sem internet) e atualiza por trás quando passa de 12 horas
  function carregarCadastro(progresso) {
    if (indice) return Promise.resolve(indice);
    if (carregando) return carregando;
    var guardado = null;
    try { guardado = JSON.parse(localStorage.getItem(CHAVE_CAT)); } catch (e) { guardado = null; }
    function baixar() {
      return u.db.catalogoProdutos(progresso).then(function (lista) {
        var curto = lista.map(function (p) { return [p.codigo, p.descricao, p.ean || "", p.preco_centavos, p.unidade || "", p.estoque == null ? null : Number(p.estoque)]; });
        try { localStorage.setItem(CHAVE_CAT, JSON.stringify({ em: Date.now(), l: curto })); } catch (e) { /* sem espaço: só não guarda */ }
        return lista;
      });
    }
    function montar(l) {
      return P.indice(l.map(function (x) { return { codigo: x[0], descricao: x[1], ean: x[2], preco_centavos: x[3], unidade: x[4], estoque: x[5] }; }));
    }
    if (guardado && guardado.l && guardado.l.length) {
      indice = montar(guardado.l);
      if (Date.now() - guardado.em > 12 * 3600 * 1000) baixar().then(function (l) { indice = P.indice(l); }, function () { /* sem internet: fica o guardado */ });
      return Promise.resolve(indice);
    }
    carregando = baixar().then(function (l) { indice = P.indice(l); return indice; }, function (e) { carregando = null; throw e; });
    return carregando;
  }

  // ---------------------------------------------------------------- telas
  function desenhar() {
    var el = $("coletor-conteudo");
    if (estado.vista === "bipando") el.innerHTML = telaBipando();
    else if (estado.vista === "fim") el.innerHTML = telaFim();
    else el.innerHTML = telaInicio();
    // Esperando a quantidade: a câmera recolhe e o teclado da tela fica no lugar dela (sem o teclado do celular)
    el.classList.toggle("col-esperando", estado.vista === "bipando" && !!estado.aguardando);
    if (estado.vista === "bipando" && estado.aguardando) {
      if (document.activeElement && document.activeElement.blur && document.activeElement !== document.body) document.activeElement.blur();
      paraOTopo();
    }
  }

  function chips(nome, opcoes, atual) {
    return '<div class="col-chips" role="radiogroup">' + Object.keys(opcoes).map(function (k) {
      return '<button type="button" class="vendas-filtro" role="radio" data-' + nome + '="' + k + '" aria-checked="' + (k === atual) + '" aria-pressed="' + (k === atual) + '">' + esc(opcoes[k]) + "</button>";
    }).join("") + "</div>";
  }

  function telaInicio() {
    var locais = lerLocal();
    var html = '<div class="bloco"><h2>Nova coleta</h2>' +
      '<label class="campo"><span>Nome</span><input type="text" id="col-nome" maxlength="80" placeholder="Ex.: Balanço perfumaria" /></label>' +
      '<p class="suave mini">Para quê?</p>' + chips("tipo", K.TIPOS, estado.tipo) +
      '<p class="suave mini">Cada bipe</p>' + chips("modo", { soma: "Soma 1", pergunta: "Pergunta a quantidade" }, estado.modo) +
      '<div class="acoes"><button type="button" class="botao primario" data-acao="comecar">Começar a bipar</button></div></div>';
    if (locais.length) {
      html += '<div class="bloco"><h2>No celular (ainda não enviadas)</h2><ul class="produtos-lista">' + locais.map(function (c) {
        var r = K.resumo(c);
        return '<li class="clicavel" role="button" tabindex="0" data-abrir="' + c.id + '"><div class="produto-nome">' + esc(c.nome) +
          '</div><div class="produto-preco">' + numeroBR(r.produtos) + ' itens</div><div class="produto-info suave">' + esc(K.TIPOS[c.tipo]) + " · " + dataHora(c.criada_em) + "</div></li>";
      }).join("") + "</ul></div>";
    }
    html += '<div class="bloco"><h2>Fora do cadastro (para lançar)</h2>';
    if (estado.pendentes === null) html += '<p class="vazio">Carregando…</p>';
    else if (estado.pendentes === "erro") html += '<p class="suave mini">Não consegui carregar agora.</p>';
    else if (!estado.pendentes.length) html += '<p class="suave mini">Nenhum produto pendente.</p>';
    else html += '<p class="suave mini">Produtos bipados que não estão no cadastro do Diamante. Lance no Diamante e toque em "Já lancei": a foto é apagada.</p>' +
      '<ul class="produtos-lista">' + estado.pendentes.map(function (p) {
        return '<li class="col-pendente">' + (p.foto ? '<button type="button" class="col-foto" data-foto="' + esc(p.foto) + '" aria-label="Ver a foto"><img alt="" data-carregar="' + esc(p.foto) + '" /></button>' : '<span class="col-foto vazia">sem foto</span>') +
          '<div><div class="produto-nome">' + esc(p.ean) + '</div><div class="produto-info suave">Quantidade ' + q(p.quantidade) + (p.coleta_nome ? " · " + esc(p.coleta_nome) : "") +
          " · " + dataHora(p.criado_em) + (p.observacao ? " · " + esc(p.observacao) : "") + '</div></div><button type="button" class="botao" data-resolver="' + p.id + '">Já lancei</button></li>';
      }).join("") + "</ul>";
    html += "</div>";
    html += '<div class="bloco"><h2>Enviadas</h2>';
    if (estado.enviadas === null) html += '<p class="vazio">Carregando…</p>';
    else if (estado.enviadas === "erro") html += '<p class="suave mini">Não consegui carregar agora.</p>';
    else if (!estado.enviadas.length) html += '<p class="suave mini">Nenhuma coleta enviada ainda.</p>';
    else html += '<ul class="produtos-lista">' + estado.enviadas.map(function (c) {
      var sit = K.situacaoDrive(c), drive = sit === "no_drive" ? '<span class="etiqueta sit-resolvido">No Drive · ' + dataHora(c.drive_em) + "</span>"
        : sit === "indo" ? '<span class="etiqueta sit-pendente">Indo para o Drive…</span>'
        : '<button type="button" class="botao pequeno" data-drive="' + c.id + '">Mandar para o Drive</button>';
      return '<li><div class="produto-nome">' + esc(c.nome) + '</div><div class="produto-preco"><button type="button" class="botao fantasma pequeno" data-baixar="' + c.id + '">Baixar TXT</button></div>' +
        '<div class="produto-info suave">' + esc(K.TIPOS[c.tipo] || c.tipo) + " · " + numeroBR(c.produtos) + " itens · " + q(c.unidades) + " unidades · enviada " + dataHora(c.enviada_em) + "</div>" +
        '<div class="col-drive">' + drive + (sit === "no_drive" ? ' <button type="button" class="botao fantasma pequeno" data-drive="' + c.id + '">Mandar de novo</button>' : "") + "</div></li>";
    }).join("") + "</ul>";
    return html + "</div>";
  }

  function telaBipando() {
    var c = estado.atual, r = K.resumo(c);
    var html = '<div class="col-topo"><div><h2>' + esc(c.nome) + '</h2><p class="suave mini">' + esc(K.TIPOS[c.tipo]) + " · " + numeroBR(r.produtos) + " itens · " + q(r.unidades) +
      ' unidades</p></div><button type="button" class="botao primario" data-acao="terminar">Terminar</button></div>';
    // O produto da vez fica no topo (visível com o teclado aberto); a câmera e o código vêm depois
    if (estado.aguardando) {
      var a = estado.aguardando;
      html += '<div class="col-atual col-pedindo' + (a.produto ? "" : " fora") + '"><b>' + esc(a.produto ? a.produto.descricao : "Fora do cadastro") + '</b><span class="suave mini">' + esc(a.lido) +
        (a.produto && a.produto.preco != null ? " · " + u.brl(a.produto.preco) : "") + "</span>" +
        '<div class="col-visor" id="col-visor" role="status" aria-label="Quantidade">' + visor() + "</div>" +
        '<div class="col-teclado">' + ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "apagar"].map(function (k) {
          return '<button type="button" class="botao" data-tecla="' + k + '"' + (k === "apagar" ? ' aria-label="Apagar">⌫' : ">" + k) + "</button>";
        }).join("") + "</div>" +
        '<div class="col-teclado-fim"><button type="button" class="botao fantasma" data-acao="cancelar-qtd">Cancelar</button>' +
        '<button type="button" class="botao primario" data-acao="ok-qtd">OK</button></div></div>';
    } else if (estado.foco) {
      var it = c.itens.filter(function (x) { return K.chave(x) === estado.foco; })[0];
      if (it) html += cartaoItem(it);
    }
    if (estado.aviso) html += '<div class="resultado aviso"><p class="mini">' + esc(estado.aviso) + "</p></div>";
    html += '<div class="prat-camera col-camera" id="col-camera"><video id="col-video" playsinline muted></video><div class="prat-mira"></div>' +
      '<p class="col-camera-msg" id="col-camera-msg">Abrindo a câmera…</p></div>';
    html += '<form class="col-digitar" id="col-form" autocomplete="off"><label class="campo"><span>Digitar o código (ou leitor Bluetooth)</span>' +
      '<input type="text" id="col-codigo" inputmode="numeric" enterkeyhint="go" placeholder="Código de barras ou código do produto" /></label><button type="submit" class="botao">OK</button></form>';
    if (c.itens.length) {
      html += '<ul class="produtos-lista col-lista">' + c.itens.map(function (it) {
        var k = K.chave(it);
        return '<li class="clicavel' + (k === estado.foco ? " ativo" : "") + '" role="button" tabindex="0" data-foco="' + esc(k) + '"><div class="produto-nome">' +
          esc(it.codigo == null ? "Fora do cadastro" + (it.foto ? " · com foto" : "") : it.descricao) + '</div><div class="produto-preco">' + q(it.qtd) +
          '</div><div class="produto-info suave">' + esc(it.ean || "Cód. " + it.codigo) + "</div></li>";
      }).join("") + "</ul>";
    } else html += '<p class="suave mini">Nada bipado ainda. Aponte a câmera para o código de barras ou digite o código.</p>';
    return html;
  }

  function cartaoItem(it) {
    var p = it.codigo != null && indice ? indice.produtos[it.codigo] : null, k = K.chave(it);
    var info = [it.ean || "Cód. " + it.codigo];
    if (p && p.preco != null) info.push(u.brl(p.preco));
    if (p && p.estoque != null) info.push("estoque no sistema: " + q(p.estoque));
    var html = '<div class="col-atual' + (it.codigo == null ? " fora" : "") + '"><b>' + esc(it.codigo == null ? "Código fora do cadastro" : it.descricao) + '</b><span class="suave mini">' + esc(info.join(" · ")) + "</span>" +
      '<div class="col-linha"><span class="suave mini">Quantidade</span><div class="col-qtd"><button type="button" class="botao" data-menos="' + esc(k) + '" aria-label="Menos 1">−</button>' +
      '<form class="col-form-edit" data-chave="' + esc(k) + '" autocomplete="off"><input type="text" inputmode="decimal" enterkeyhint="done" value="' + q(it.qtd) + '" data-qtd="' + esc(k) + '" aria-label="Quantidade" /></form>' +
      '<button type="button" class="botao" data-mais="' + esc(k) + '" aria-label="Mais 1">+</button></div></div>';
    if (it.codigo == null) {
      html += '<p class="suave mini">Tire uma foto do produto para lançar no Diamante depois. Fica em "Fora do cadastro" até você marcar que lançou.</p>' +
        (it.foto ? '<img class="col-foto-grande" src="' + it.foto + '" alt="Foto do produto" />' : "") +
        '<div class="acoes"><label class="botao' + (it.foto ? "" : " primario") + '" for="col-foto-arq" role="button" tabindex="0">' + (it.foto ? "Tirar outra foto" : "Tirar foto do produto") + "</label>" +
        '<input type="file" id="col-foto-arq" accept="image/*" capture="environment" hidden data-chave="' + esc(k) + '" /></div>';
    }
    return html + '<div class="acoes col-acoes-item"><button type="button" class="botao fantasma pequeno" data-tirar="' + esc(k) + '">Tirar da lista</button></div></div>';
  }

  function telaFim() {
    var c = estado.atual, r = K.resumo(c);
    var html = '<div class="bloco"><h2>' + esc(c.nome) + '</h2><p class="suave mini">' + esc(K.TIPOS[c.tipo]) + " · começou " + dataHora(c.criada_em) + "</p>" +
      '<div class="kpis"><div class="kpi"><span class="kpi-rotulo">Itens</span><span class="kpi-valor">' + numeroBR(r.produtos) + '</span><span class="kpi-sub"></span></div>' +
      '<div class="kpi"><span class="kpi-rotulo">Unidades</span><span class="kpi-valor">' + q(r.unidades) + '</span><span class="kpi-sub"></span></div></div>';
    if (r.desconhecidos) html += '<div class="resultado aviso"><p class="mini">' + numeroBR(r.desconhecidos) + (r.desconhecidos === 1 ? " código não está" : " códigos não estão") +
      " no cadastro" + (r.semFoto ? " (" + numeroBR(r.semFoto) + " sem foto)" : "") + '. Vão para "Fora do cadastro" para você lançar no Diamante.</p></div>';
    var linhas = K.txt(c).split("\r\n").filter(Boolean).length;
    html += '<p class="suave mini">Arquivo para importar no Diamante: <strong>' + esc(K.nomeArquivo(c)) + "</strong> · " + numeroBR(linhas) + (linhas === 1 ? " linha" : " linhas") + "</p>";
    if (r.desconhecidos) html += '<p class="suave mini">Os códigos fora do cadastro também vão no arquivo: cadastre no Diamante antes de importar.</p>';
    html += '<div class="acoes col-acoes-fim"><button type="button" class="botao primario" data-acao="enviar-drive"' + (r.produtos ? "" : " disabled") + '>Enviar e salvar no Drive</button>' +
      '<button type="button" class="botao" data-acao="baixar"' + (r.produtos ? "" : " disabled") + '>Baixar o TXT neste aparelho</button>' +
      '<button type="button" class="botao" data-acao="continuar">Continuar bipando</button>' +
      '<button type="button" class="botao fantasma" data-acao="enviar"' + (r.produtos ? "" : " disabled") + '>Só enviar para o sistema (sem arquivo)</button>' +
      '<button type="button" class="botao fantasma" data-acao="descartar">Apagar esta coleta</button></div>' +
      '<p class="suave mini">"Enviar e salvar no Drive": o arquivo aparece na pasta <strong>Coletor Veneza</strong> do Drive da loja em até 1 minuto ' +
      "e chega ao computador pelo Google Drive. A coleta sai do celular e fica em \"Enviadas\". Sem internet agora? Ela continua no celular até conseguir.</p></div>";
    return html;
  }

  // ---------------------------------------------------------------- câmera
  function abrirCamera() {
    var msg = function (t) { var m = $("col-camera-msg"); if (m) { m.textContent = t; m.hidden = !t; } };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg("Este navegador não abre a câmera. Digite o código."); return; }
    Promise.all([window.PrateleiraTela.criarDetector(),
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
    ]).then(function (r) {
      detector = r[0];
      if (estado.vista !== "bipando" || !$("col-video")) { r[1].getTracks().forEach(function (t) { t.stop(); }); return; }
      fluxo = r[1]; video = $("col-video"); video.srcObject = fluxo;
      return video.play().then(function () { msg(""); rodando = true; laco(); });
    }).catch(function (e) {
      pararCamera();
      msg(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "Sem permissão para a câmera. Libere nas configurações do navegador ou digite o código."
        : e && e.name === "NotReadableError" ? "A câmera está sendo usada por outro aplicativo." : "Não consegui abrir a câmera. Digite o código.");
    });
  }
  function pararCamera() {
    rodando = false;
    if (fluxo) { fluxo.getTracks().forEach(function (t) { t.stop(); }); fluxo = null; }
    video = null;
  }
  function digitandoQtd() {
    var a = document.activeElement;
    return !!estado.aguardando || !!(a && a.dataset && a.dataset.qtd);
  }
  function visor() {
    return estado.digitado ? esc(estado.digitado) : '<span class="suave">Quantidade</span>';
  }
  function tecla(k) {
    estado.digitado = K.digitar(estado.digitado, k);
    var v = $("col-visor"); if (v) v.innerHTML = visor();
  }
  function laco() {
    if (!rodando || !video) return;
    if (digitandoQtd()) { setTimeout(laco, 250); return; }
    detector.detect(video).then(function (achados) {
      (achados || []).slice(0, 1).forEach(function (b) {
        var agora = Date.now();
        if (ultimo[b.rawValue] && agora - ultimo[b.rawValue] < 2500) return;
        ultimo[b.rawValue] = agora;
        bipou(b.rawValue, "camera");
      });
    }, function () { /* quadro ruim */ }).then(function () { if (rodando) setTimeout(laco, 250); });
  }
  // A câmera fica no lugar quando a lista é redesenhada
  function redesenharBipando() {
    var cam = $("col-camera");
    if (cam && cam.parentNode) cam.parentNode.removeChild(cam);
    desenhar();
    var novo = $("col-camera");
    if (cam && novo) novo.parentNode.replaceChild(cam, novo);
  }

  // ---------------------------------------------------------------- bipar
  // Volta a tela para o começo da coleta (o produto da vez fica logo abaixo do nome)
  function paraOTopo() {
    var t = document.querySelector("#coletor-conteudo .col-topo");
    if (!t) return;
    var y = t.getBoundingClientRect().top + window.pageYOffset - 70;
    if (Math.abs(window.pageYOffset - y) > 4) window.scrollTo(0, Math.max(0, y));
  }
  // Depois de confirmar uma quantidade: pelo teclado/leitor, o cursor volta para o código; pela câmera, fecha o teclado
  function proximoBipe() {
    if (estado.origem === "teclado") { var c = $("col-codigo"); if (c) c.focus(); }
    else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    paraOTopo();
  }

  function bipou(lido, origem) {
    if (estado.vista !== "bipando" || estado.aguardando) return;
    estado.origem = origem === "teclado" ? "teclado" : "camera";
    var d = K.soDigitos(lido);
    if (!d) return;
    var prod = indice ? K.achar(indice, d) : null;
    if (navigator.vibrate) navigator.vibrate(prod ? 60 : [60, 80, 60]);
    estado.aviso = prod ? null : "O código " + d + " não está no cadastro. Ficou na lista: tire uma foto do produto.";
    if (estado.atual.modo === "pergunta") { estado.aguardando = { lido: d, produto: prod }; estado.digitado = ""; redesenharBipando(); return; }
    var r = K.adicionar(estado.atual, d, prod, 1);
    estado.atual = r.coleta; estado.foco = K.chave(r.item);
    salvarAtual(); redesenharBipando();
    if (estado.origem === "camera") paraOTopo();
  }

  function confirmarQtd() {
    var n = K.lerQtd(estado.digitado);
    if (n == null) { u.mostrarErro(new Error("Digite a quantidade (ex.: 12 ou 1,5).")); return; }
    estado.digitado = "";
    var a = estado.aguardando, r = K.adicionar(estado.atual, a.lido, a.produto, n);
    estado.atual = r.coleta; estado.foco = K.chave(r.item); estado.aguardando = null;
    salvarAtual(); redesenharBipando(); proximoBipe();
  }

  // Quantidade mudada no cartão do produto (OK do teclado ou ao sair do campo)
  function aplicarQtd(campo, depois) {
    var n = K.lerQtd(campo.value);
    if (n == null) { u.mostrarErro(new Error("Quantidade inválida.")); redesenharBipando(); return; }
    estado.atual = K.mudarQtd(estado.atual, campo.dataset.qtd, n); salvarAtual(); redesenharBipando();
    if (depois) proximoBipe();
  }

  // Foto do produto fora do cadastro: até 800 px, JPEG, ~60 KB
  function reduzirFoto(arquivo) {
    return new Promise(function (ok, falha) {
      var img = new Image(), url = URL.createObjectURL(arquivo);
      img.onload = function () {
        var fator = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
        var cv = document.createElement("canvas");
        cv.width = Math.round(img.naturalWidth * fator); cv.height = Math.round(img.naturalHeight * fator);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var qualidade = 0.6, dados = cv.toDataURL("image/jpeg", qualidade);
        while (dados.length > 110000 && qualidade > 0.3) { qualidade -= 0.1; dados = cv.toDataURL("image/jpeg", qualidade); }
        ok(dados);
      };
      img.onerror = function () { URL.revokeObjectURL(url); falha(new Error("Não consegui abrir a foto.")); };
      img.src = url;
    });
  }
  function dadosParaBlob(dados) {
    var b = atob(dados.split(",")[1]), a = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return new Blob([a], { type: "image/jpeg" });
  }

  // ---------------------------------------------------------------- enviar / baixar
  function baixar(nome, texto) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([texto], { type: "text/plain;charset=utf-8" }));
    a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function enviar(botao, drive) {
    var c = estado.atual;
    u.ocupado(botao, true, "Enviando…");
    u.db.enviarColeta(K.paraBanco(c, { drive: !!drive, quando: new Date() })).then(function () {
      var fora = c.itens.filter(function (it) { return it.codigo == null; });
      return fora.reduce(function (p, it) {
        return p.then(function () {
          return u.db.enviarPendente({ id: it.pendente_id || (it.pendente_id = K.uuid()), coleta_id: c.id, coleta_nome: c.nome, ean: it.ean, quantidade: it.qtd,
            observacao: "" }, it.foto ? dadosParaBlob(it.foto) : null);
        });
      }, Promise.resolve());
    }).then(function () {
      gravarLocal(lerLocal().filter(function (x) { return x.id !== c.id; }));
      u.toast(drive ? "Coleta enviada. O arquivo vai para o Drive em até 1 minuto." : "Coleta enviada.");
      estado.atual = null; estado.vista = "inicio"; estado.enviadas = null; estado.pendentes = null;
      desenhar(); carregarListas();
    }, function (e) {
      salvarAtual();
      u.ocupado(botao, false);
      u.mostrarErro(erroTabela(e));
    });
  }

  // Enquanto alguma coleta está "Indo para o Drive", olha de novo a cada 20 s (até 5 minutos)
  var espera = null;
  function verificarDrive(vezes) {
    clearTimeout(espera);
    var n = vezes == null ? 15 : vezes;
    if (n <= 0 || !Array.isArray(estado.enviadas) || !estado.enviadas.some(function (c) { return K.situacaoDrive(c) === "indo"; })) return;
    espera = setTimeout(function () {
      if (estado.vista !== "inicio" || !$("coletor-conteudo") || !$("coletor-conteudo").offsetParent) return;
      u.db.coletasEnviadas(20).then(function (l) {
        estado.enviadas = l || [];
        if (estado.vista === "inicio") { desenharMantendoNome(); verificarDrive(n - 1); }
      }, function () { verificarDrive(n - 1); });
    }, 20000);
  }

  function carregarListas() {
    u.db.coletasEnviadas(20).then(function (l) { estado.enviadas = l || []; verificarDrive(); }, function (e) { estado.enviadas = "erro"; if (!/internet|rede/i.test(e.message)) u.mostrarErro(erroTabela(e)); })
      .then(function () { return u.db.pendentesColetor(); })
      .then(function (l) { estado.pendentes = l || []; }, function () { estado.pendentes = "erro"; })
      .then(function () { if (estado.vista === "inicio") { desenhar(); carregarFotos(); } });
  }
  function carregarFotos() {
    Array.prototype.forEach.call(document.querySelectorAll("#coletor-conteudo img[data-carregar]"), function (img) {
      u.db.fotoPendente(img.getAttribute("data-carregar")).then(function (url) { img.src = url; }, function () {});
    });
  }

  function ir(vista) {
    if (vista !== "bipando") pararCamera();
    estado.vista = vista;
    desenhar();
    if (vista === "bipando") {
      if (!indice) {
        estado.aviso = "Carregando o cadastro de produtos…"; redesenharBipando();
        carregarCadastro(function (n) { estado.aviso = "Carregando o cadastro… " + numeroBR(n) + " produtos"; redesenharBipando(); })
          .then(function () { estado.aviso = null; redesenharBipando(); }, function (e) { estado.aviso = "Sem o cadastro (" + e.message + "). Os códigos ficam na lista mesmo assim."; redesenharBipando(); });
      }
      abrirCamera();
    }
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- eventos
  function aoClicar(ev) {
    var b = ev.target.closest("button, [data-abrir], [data-foco]");
    if (!b) return;
    var d = b.dataset;
    if (d.tipo) { estado.tipo = d.tipo; desenharMantendoNome(); return; }
    if (d.modo) { estado.modo = d.modo; desenharMantendoNome(); return; }
    if (d.acao === "comecar") {
      var nome = $("col-nome").value.trim();
      if (!nome) { u.mostrarErro(new Error("Dê um nome para a coleta (ex.: Balanço perfumaria).")); $("col-nome").focus(); return; }
      estado.atual = K.novaColeta(nome, estado.tipo, estado.modo); estado.foco = null; estado.aviso = null; estado.aguardando = null;
      salvarAtual(); ir("bipando"); return;
    }
    if (d.abrir) {
      estado.atual = lerLocal().filter(function (c) { return c.id === d.abrir; })[0] || null;
      if (estado.atual) { estado.foco = null; estado.aviso = null; estado.aguardando = null; ir("bipando"); }
      return;
    }
    if (d.acao === "terminar") { salvarAtual(); ir("fim"); return; }
    if (d.acao === "continuar") { ir("bipando"); return; }
    if (d.acao === "cancelar-qtd") { estado.aguardando = null; estado.digitado = ""; redesenharBipando(); proximoBipe(); return; }
    if (d.acao === "ok-qtd") { confirmarQtd(); return; }
    if (d.tecla) { tecla(d.tecla); return; }
    if (d.acao === "baixar") { baixar(K.nomeArquivo(estado.atual), K.txt(estado.atual)); return; }
    if (d.acao === "enviar") { enviar(b, false); return; }
    if (d.acao === "enviar-drive") { enviar(b, true); return; }
    if (d.acao === "descartar") {
      if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "Tocar de novo para apagar"; return; }
      gravarLocal(lerLocal().filter(function (x) { return x.id !== estado.atual.id; }));
      estado.atual = null; ir("inicio"); carregarListas(); return;
    }
    if (d.foco) { estado.foco = d.foco; estado.aguardando = null; redesenharBipando(); paraOTopo(); return; }
    if (d.menos || d.mais) {
      var k = d.menos || d.mais, it = estado.atual.itens.filter(function (x) { return K.chave(x) === k; })[0];
      if (!it) return;
      var n = Math.round((Number(it.qtd) + (d.mais ? 1 : -1)) * 1000) / 1000;
      if (n <= 0) return;
      estado.atual = K.mudarQtd(estado.atual, k, n); salvarAtual(); redesenharBipando(); return;
    }
    if (d.tirar) { estado.atual = K.remover(estado.atual, d.tirar); estado.foco = null; salvarAtual(); redesenharBipando(); return; }
    if (d.baixar) {
      u.ocupado(b, true, "…");
      u.db.coletaItens(d.baixar).then(function (c) {
        if (c.arquivo_nome && c.arquivo_texto) baixar(c.arquivo_nome, c.arquivo_texto);
        else baixar(K.nomeArquivo(c, new Date(c.enviada_em)), K.txt(c));
      }, function (e) { u.mostrarErro(erroTabela(e)); }).then(function () { u.ocupado(b, false); });
      return;
    }
    if (d.drive) {
      u.ocupado(b, true, "…");
      u.db.coletaItens(d.drive).then(function (c) {
        var arq = c.arquivo_nome && c.arquivo_texto ? { nome: c.arquivo_nome, texto: c.arquivo_texto } : { nome: K.nomeArquivo(c, new Date()), texto: K.txt(c) };
        if (!arq.texto) throw new Error("Esta coleta não tem itens para o arquivo.");
        return u.db.coletaParaDrive(c.id, arq);
      }).then(function () {
        u.toast("O arquivo vai para o Drive em até 1 minuto.");
        estado.enviadas = (estado.enviadas || []).map(function (x) { return x.id === d.drive ? Object.assign({}, x, { drive_pedido: true, drive_em: null }) : x; });
        desenhar(); carregarFotos(); verificarDrive();
      }, function (e) { u.ocupado(b, false); u.mostrarErro(erroTabela(e)); });
      return;
    }
    if (d.foto) { u.db.fotoPendente(d.foto).then(function (url) { window.open(url, "_blank", "noopener"); }, u.mostrarErro); return; }
    if (d.resolver) {
      var p = (estado.pendentes || []).filter(function (x) { return x.id === d.resolver; })[0];
      if (!p) return;
      u.ocupado(b, true, "…");
      u.db.resolverPendente(p).then(function () {
        estado.pendentes = estado.pendentes.filter(function (x) { return x.id !== p.id; });
        u.toast("Marcado como lançado. A foto foi apagada."); desenhar(); carregarFotos();
      }, function (e) { u.ocupado(b, false); u.mostrarErro(erroTabela(e)); });
    }
  }
  function desenharMantendoNome() { var v = $("col-nome") ? $("col-nome").value : ""; desenhar(); if ($("col-nome")) $("col-nome").value = v; carregarFotos(); }

  window.ColetorTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      var el = $("coletor-conteudo");
      el.addEventListener("click", aoClicar);
      document.addEventListener("keydown", function (ev) { window.ColetorTela.teclaFisica(ev); });
      // Digitando a quantidade: a câmera recolhe para o produto e o campo caberem acima do teclado
      el.addEventListener("focusin", function (ev) {
        var t = ev.target;
        // e no código também, quando os bipes estão vindo do teclado/leitor (sem usar a câmera)
        if ((t.dataset && t.dataset.qtd) || (t.id === "col-codigo" && estado.origem === "teclado")) {
          el.classList.add("col-digitando"); paraOTopo();
        }
      });
      el.addEventListener("focusout", function (ev) {
        setTimeout(function () {
          var a = document.activeElement;
          if (!digitandoQtd() && !(a && a.id === "col-codigo" && estado.origem === "teclado")) el.classList.remove("col-digitando");
        }, 50);
      });
      el.addEventListener("keydown", function (ev) {
        // OK/Enter do teclado no campo de quantidade do cartão: grava e já volta para o próximo bipe
        if (ev.key === "Enter" && ev.target.dataset && ev.target.dataset.qtd) { ev.preventDefault(); aplicarQtd(ev.target, true); return; }
        var r = ev.target.closest && ev.target.closest("[data-abrir], [data-foco], label[for='col-foto-arq']");
        if (r && (ev.key === "Enter" || ev.key === " ") && ev.target === r) { ev.preventDefault(); r.click(); }
      });
      el.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (ev.target.id === "col-form") {
          var i = $("col-codigo"), v = i.value; i.value = ""; bipou(v, "teclado");
          if (!estado.aguardando) { var j = $("col-codigo"); if (j) j.focus(); }
        }
        if (ev.target.classList.contains("col-form-edit")) { var campo = ev.target.querySelector("[data-qtd]"); if (campo) aplicarQtd(campo, true); }
      });
      el.addEventListener("change", function (ev) {
        var t = ev.target;
        if (t.dataset.qtd) { aplicarQtd(t, false); return; }
        if (t.id === "col-foto-arq" && t.files && t.files[0]) {
          var k = t.dataset.chave;
          reduzirFoto(t.files[0]).then(function (dados) {
            estado.atual = K.anotar(estado.atual, k, { foto: dados }); estado.aviso = null;
            salvarAtual(); redesenharBipando();
          }, u.mostrarErro);
        }
      });
    },
    // Teclado físico (computador, teclado Bluetooth) enquanto espera a quantidade
    teclaFisica: function (ev) {
      if (estado.vista !== "bipando" || !estado.aguardando || !$("col-visor") || !$("col-visor").offsetParent) return;
      var alvo = ev.target, tag = alvo && alvo.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      var k = ev.key;
      if (/^[0-9]$/.test(k) || k === "," || k === ".") tecla(k);
      else if (k === "Backspace") tecla("apagar");
      else if (k === "Enter") confirmarQtd();
      else if (k === "Escape") { estado.aguardando = null; estado.digitado = ""; redesenharBipando(); proximoBipe(); }
      else return;
      ev.preventDefault();
    },
    mostrar: function () {
      if (estado.vista === "inicio") { estado.enviadas = null; estado.pendentes = null; desenhar(); carregarListas(); }
      else ir(estado.vista);
      carregarCadastro().catch(function () { /* tenta de novo ao bipar */ });
    },
    sair: pararCamera
  };
})();
