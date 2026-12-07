/*
 * Mapa da loja > lugar > "Fotografar a prateleira" e "Bipar os produtos".
 * Tudo no aparelho: a foto não é enviada. O texto é lido com o Tesseract (FotoCupom.lerTextoLivre) e os códigos de
 * barras com o BarcodeDetector do navegador (ou o leitor zxing por CDN quando o aparelho não tem). As sugestões vêm de
 * Prateleira.sugerir; o Italo marca e toca em "Ligar" (nada é ligado sozinho).
 */
(function () {
  "use strict";
  var P = window.Prateleira;
  var u = null, indice = null, carregandoIndice = null, detector = null;
  var estado = { local: null, pos: null, sugestoes: [], marcados: {}, bipados: [], desconhecidos: [], aoLigar: null };
  var video = null, fluxo = null, rodando = false, ultimo = {};
  var FORMATOS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"];
  var POLYFILL = "https://cdn.jsdelivr.net/npm/barcode-detector@3.2.5/dist/es/ponyfill.js/+esm";

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function numeroBR(n) { return Number(n).toLocaleString("pt-BR"); }

  function abrirJanela() { var d = $("prateleira"); if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute("open", ""); } }
  function fecharJanela() { pararCamera(); var d = $("prateleira"); if (d.close) d.close(); else d.removeAttribute("open"); }
  function corpo(html) { $("prateleira-corpo").innerHTML = html; }
  function progresso(t) { var p = $("prateleira-progresso"); if (p) p.textContent = t; }

  function carregarIndice() {
    if (indice) return Promise.resolve(indice);
    if (!carregandoIndice) {
      carregandoIndice = u.db.catalogoProdutos(function (n) { progresso("Carregando o cadastro… " + numeroBR(n) + " produtos"); })
        .then(function (l) { indice = P.indice(l); return indice; }, function (e) { carregandoIndice = null; throw e; });
    }
    return carregandoIndice;
  }

  function criarDetector() {
    if (detector) return Promise.resolve(detector);
    var nativo = window.BarcodeDetector && window.BarcodeDetector.getSupportedFormats
      ? window.BarcodeDetector.getSupportedFormats().then(function (f) { return f.indexOf("ean_13") >= 0 ? new window.BarcodeDetector({ formats: FORMATOS }) : null; })
        .catch(function () { return null; })
      : Promise.resolve(null);
    return nativo.then(function (d) {
      if (d) return d;
      return import(POLYFILL).then(function (m) { return new m.BarcodeDetector({ formats: FORMATOS }); });
    }).then(function (d) { detector = d; return d; });
  }

  // ---------------------------------------------------------------- foto
  // pos = {modulo, prateleira}: liga direto naquela prateleira (opcional)
  function lerFotos(arquivos, local, aoLigar, pos) {
    estado.local = local; estado.pos = pos || null; estado.aoLigar = aoLigar; estado.sugestoes = []; estado.marcados = {};
    $("prateleira-titulo").textContent = "Produtos na foto";
    corpo('<p class="vazio" id="prateleira-progresso">Preparando…</p>');
    abrirJanela();
    var lista = Array.prototype.slice.call(arquivos || [], 0, 6), textos = [], codigos = [];
    carregarIndice().then(function () {
      return lista.reduce(function (p, arq, i) {
        return p.then(function () {
          var pre = lista.length > 1 ? "Foto " + (i + 1) + " de " + lista.length + ": " : "";
          return window.FotoCupom.lerTextoLivre(arq, function (m) { progresso(pre + m); }).then(function (r) {
            textos.push(r.texto);
            progresso(pre + "procurando códigos de barras…");
            return criarDetector().then(function (d) { return d.detect(r.imagem); })
              .then(function (achados) { (achados || []).forEach(function (b) { codigos.push(b.rawValue); }); }, function () { /* sem leitor de código: fica só o texto */ });
          });
        });
      }, Promise.resolve());
    }).then(function () {
      estado.sugestoes = P.sugerir(indice, { texto: textos.join("\n"), codigos: codigos });
      estado.sugestoes.forEach(function (s) { if (s.pontos >= 0.8) estado.marcados[s.codigo] = true; });
      desenharSugestoes(textos.join(" ").trim().length);
    }).catch(function (e) { fecharJanela(); u.mostrarErro(e); });
  }

  function desenharSugestoes(leuTexto) {
    var s = estado.sugestoes;
    if (!s.length) {
      corpo('<div class="resultado aviso"><p class="mini">' + (leuTexto ? "Li a foto, mas não reconheci nenhum produto do cadastro."
        : "Não consegui ler texto nesta foto.") + " Dicas: chegue mais perto, um trecho da prateleira por vez, com as etiquetas de preço " +
        "bem visíveis e sem reflexo. Ou use \"Bipar os produtos\".</p></div>" + '<div class="acoes"><button type="button" class="botao" data-prat="fechar">Fechar</button></div>');
      return;
    }
    var n = Object.keys(estado.marcados).length;
    corpo('<p class="suave mini">Achei ' + numeroBR(s.length) + (s.length === 1 ? " produto" : " produtos") + ". Os mais certos já vêm marcados: confira e toque em Ligar.</p>" +
      '<ul class="produtos-lista prat-lista">' + s.map(function (x) {
        return '<li><label class="prat-item"><input type="checkbox" data-marca="' + x.codigo + '"' + (estado.marcados[x.codigo] ? " checked" : "") + " />" +
          '<span><span class="produto-nome">' + esc(x.descricao) + '</span><span class="produto-info suave">' + esc(x.motivo === "código de barras" ? "pelo código de barras" :
            "pelo " + x.motivo + " · " + Math.round(x.pontos * 100) + "% parecido") + "</span></span></label></li>";
      }).join("") + "</ul>" +
      '<div class="acoes"><button type="button" class="botao primario" data-prat="ligar"' + (n ? "" : " disabled") + ">Ligar " + numeroBR(n) +
      (n === 1 ? " produto" : " produtos") + '</button><button type="button" class="botao" data-prat="fechar">Cancelar</button></div>');
  }

  // ---------------------------------------------------------------- bipar
  function bipar(local, aoLigar, pos) {
    estado.local = local; estado.pos = pos || null; estado.aoLigar = aoLigar; estado.bipados = []; estado.desconhecidos = []; ultimo = {};
    $("prateleira-titulo").textContent = "Bipar os produtos";
    corpo('<p class="vazio" id="prateleira-progresso">Abrindo a câmera…</p>');
    abrirJanela();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { corpo('<div class="resultado aviso"><p class="mini">Este navegador não abre a câmera. Use "Fotografar a prateleira".</p></div>'); return; }
    Promise.all([carregarIndice(), criarDetector(),
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
    ]).then(function (r) {
      fluxo = r[2];
      corpo('<div class="prat-camera"><video id="prat-video" playsinline muted></video><div class="prat-mira"></div></div>' +
        '<p class="suave mini">Aponte para o código de barras de cada produto, um por vez. Cada produto achado entra na lista.</p>' +
        '<div id="prat-bipados"></div><div class="acoes"><button type="button" class="botao primario" data-prat="ligar-bipados" disabled>Ligar 0 produtos</button>' +
        '<button type="button" class="botao" data-prat="fechar">Fechar</button></div>');
      video = $("prat-video");
      video.srcObject = fluxo;
      return video.play();
    }).then(function () { rodando = true; laco(); }).catch(function (e) {
      pararCamera();
      var msg = e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "Sem permissão para usar a câmera. Libere a câmera para este site nas configurações do navegador."
        : e && (e.name === "NotFoundError" || e.name === "OverconstrainedError") ? "Não achei a câmera neste aparelho."
        : e && e.name === "NotReadableError" ? "A câmera está sendo usada por outro aplicativo. Feche-o e tente de novo."
        : (e && e.message) || "Não consegui abrir a câmera.";
      corpo('<div class="resultado aviso"><p class="mini">' + esc(msg) + '</p></div><div class="acoes"><button type="button" class="botao" data-prat="fechar">Fechar</button></div>');
    });
  }

  function laco() {
    if (!rodando || !video) return;
    detector.detect(video).then(function (achados) {
      (achados || []).forEach(function (b) { bipou(b.rawValue); });
    }, function () { /* quadro ruim: tenta o próximo */ }).then(function () { if (rodando) setTimeout(laco, 250); });
  }

  function bipou(codigo) {
    var agora = Date.now();
    if (ultimo[codigo] && agora - ultimo[codigo] < 3000) return;
    ultimo[codigo] = agora;
    var achados = (indice.porEan[P.semZeros(codigo)] || []);
    if (!achados.length) {
      if (estado.desconhecidos.indexOf(codigo) < 0) estado.desconhecidos.push(codigo);
    } else {
      achados.forEach(function (c) { if (estado.bipados.indexOf(c) < 0) estado.bipados.unshift(c); });
      if (navigator.vibrate) navigator.vibrate(80);
    }
    desenharBipados();
  }

  function desenharBipados() {
    var el = $("prat-bipados");
    if (!el) return;
    el.innerHTML = (estado.bipados.length ? '<ul class="produtos-lista">' + estado.bipados.map(function (c) {
      var p = indice.produtos[c];
      return '<li class="mapa-item"><div class="produto-nome">' + esc(p ? p.descricao : "Cód. " + c) + '</div><div class="produto-info suave">Cód. ' + esc(c) +
        '</div><button type="button" class="botao fantasma mapa-tirar" data-desbipar="' + c + '" aria-label="Tirar da lista">×</button></li>';
    }).join("") + "</ul>" : "") +
      (estado.desconhecidos.length ? '<p class="suave mini">Fora do cadastro: ' + esc(estado.desconhecidos.slice(0, 5).join(", ")) +
        (estado.desconhecidos.length > 5 ? "…" : "") + "</p>" : "");
    var b = document.querySelector('[data-prat="ligar-bipados"]');
    if (b) { b.disabled = !estado.bipados.length; b.textContent = "Ligar " + numeroBR(estado.bipados.length) + (estado.bipados.length === 1 ? " produto" : " produtos"); }
  }

  function pararCamera() {
    rodando = false;
    if (fluxo) { fluxo.getTracks().forEach(function (t) { t.stop(); }); fluxo = null; }
    video = null;
  }

  function ligar(codigos, botao) {
    if (!codigos.length) return;
    u.ocupado(botao, true, "Ligando…");
    (estado.pos ? u.db.posicionarProdutos(estado.local, codigos, estado.pos.modulo, estado.pos.prateleira)
      : u.db.ligarProdutos(estado.local, codigos)).then(function () {
      u.toast(numeroBR(codigos.length) + (codigos.length === 1 ? " produto ligado." : " produtos ligados."));
      fecharJanela();
      if (estado.aoLigar) estado.aoLigar();
    }, function (e) { u.ocupado(botao, false); u.mostrarErro(e); });
  }

  window.PrateleiraTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      $("prateleira-fechar").addEventListener("click", fecharJanela);
      $("prateleira").addEventListener("close", pararCamera);
      $("prateleira-corpo").addEventListener("change", function (ev) {
        var c = ev.target.dataset && ev.target.dataset.marca;
        if (!c) return;
        if (ev.target.checked) estado.marcados[c] = true; else delete estado.marcados[c];
        var n = Object.keys(estado.marcados).length, b = document.querySelector('[data-prat="ligar"]');
        if (b) { b.disabled = !n; b.textContent = "Ligar " + numeroBR(n) + (n === 1 ? " produto" : " produtos"); }
      });
      $("prateleira-corpo").addEventListener("click", function (ev) {
        var b = ev.target.closest("button");
        if (!b) return;
        if (b.dataset.prat === "fechar") fecharJanela();
        if (b.dataset.prat === "ligar") ligar(Object.keys(estado.marcados).map(Number), b);
        if (b.dataset.prat === "ligar-bipados") ligar(estado.bipados.slice(), b);
        if (b.dataset.desbipar) { estado.bipados = estado.bipados.filter(function (c) { return String(c) !== b.dataset.desbipar; }); desenharBipados(); }
      });
    },
    lerFotos: lerFotos,
    bipar: bipar,
    criarDetector: criarDetector
  };
})();
