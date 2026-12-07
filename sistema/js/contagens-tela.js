/*
 * "Minhas contagens": a tela do funcionário (login que não está em usuarios_autorizados, só em acesso_funcionarios).
 * Ele vê só as contagens abertas dele (funções inventario_* do banco), sem o estoque do sistema. Digita a quantidade de
 * cada produto (ou "Não achei"), bipa para achar o produto na lista e termina. O que não salvou (sem internet) fica no
 * aparelho ("veneza.contagens.fila") e é mandado de novo.
 */
(function () {
  "use strict";
  var I = window.Inventario, K = window.Coletor;
  var u = null, iniciado = false;
  var FILA = "veneza.contagens.fila";
  var estado = { lista: null, aberta: null, itens: null, foco: null, aviso: null };
  var video = null, fluxo = null, rodando = false, detector = null, ultimo = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function q(n) { return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 }); }
  function dataHora(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  // ---------------------------------------------------------------- fila (sem internet)
  function lerFila() { try { return JSON.parse(localStorage.getItem(FILA)) || []; } catch (e) { return []; } }
  function gravarFila(l) { try { localStorage.setItem(FILA, JSON.stringify(l)); } catch (e) { /* sem espaço */ } }
  function mandarFila() {
    var fila = lerFila();
    if (!fila.length) return Promise.resolve();
    var x = fila[0];
    return u.db.contar(x.inv, x.codigo, x.contado, x.nao).then(function () {
      gravarFila(lerFila().filter(function (y) { return !(y.inv === x.inv && y.codigo === x.codigo && y.em === x.em); }));
      return mandarFila();
    }, function (e) {
      if (!/internet|rede/i.test(e.message)) {   // recusado pelo banco (contagem fechada...): descarta
        gravarFila(lerFila().filter(function (y) { return !(y.inv === x.inv && y.codigo === x.codigo && y.em === x.em); }));
        u.mostrarErro(e);
      }
    });
  }

  function salvar(it, contado, nao) {
    it.contado = nao ? null : contado; it.nao_achou = !!nao;
    var fila = lerFila().filter(function (y) { return !(y.inv === estado.aberta.id && y.codigo === it.codigo); });
    fila.push({ inv: estado.aberta.id, codigo: it.codigo, contado: it.contado, nao: it.nao_achou, em: Date.now() });
    gravarFila(fila);
    return mandarFila();
  }
  function pendente(it) { return lerFila().some(function (y) { return y.inv === (estado.aberta && estado.aberta.id) && y.codigo === it.codigo; }); }

  // ---------------------------------------------------------------- telas
  function carregarLista() {
    estado.aberta = null; estado.itens = null; pararCamera();
    estado.lista = null; desenhar();
    mandarFila().then(function () { return u.db.minhasContagens(); }).then(function (l) { estado.lista = l || []; desenhar(); },
      function (e) { estado.lista = []; desenhar(); u.mostrarErro(e); });
  }

  function desenhar() {
    var el = $("func-conteudo");
    if (estado.aberta) { el.innerHTML = telaContagem(); return; }
    var html = "<h2>Minhas contagens</h2>";
    if (estado.lista === null) html += '<p class="vazio">Carregando…</p>';
    else if (!estado.lista.length) html += '<div class="bloco"><p>Nenhuma contagem para você agora. 👍</p><p class="suave mini">Quando o Italo mandar uma lista, ela aparece aqui.</p>' +
      '<div class="acoes"><button type="button" class="botao" data-acao="atualizar">Atualizar</button></div></div>';
    else html += estado.lista.map(function (c) {
      var pct = c.total ? Math.round(c.contados * 100 / c.total) : 0;
      return '<button type="button" class="bloco func-contagem" data-abrir="' + c.id + '"><strong>' + esc(c.nome) + '</strong><span class="suave mini">' + c.contados + " de " + c.total +
        " contados" + (c.prazo ? " · até " + dataHora(c.prazo) : "") + '</span><span class="inv-barra" aria-hidden="true"><i style="width:' + pct + '%"></i></span></button>';
    }).join("");
    el.innerHTML = html;
  }

  function telaContagem() {
    var c = estado.aberta, l = estado.itens;
    var html = '<div class="mapa-painel-topo"><h2>' + esc(c.nome) + '</h2><button type="button" class="botao fantasma" data-acao="voltar">‹ Voltar</button></div>';
    if (l === null) return html + '<p class="vazio">Carregando…</p>';
    var p = I.progresso(l);
    html += '<p class="suave mini">' + p.contados + " de " + p.total + ' contados · na ordem da gôndola</p><div class="inv-barra" aria-hidden="true"><i style="width:' + p.pct + '%"></i></div>';
    html += '<div class="prat-camera col-camera" id="func-camera"' + (rodando || fluxo ? "" : " hidden") + '><video id="func-video" playsinline muted></video><div class="prat-mira"></div>' +
      '<p class="col-camera-msg" id="func-camera-msg"></p></div>' +
      '<div class="acoes"><button type="button" class="botao" data-acao="camera">' + (fluxo ? "Fechar a câmera" : "Bipar para achar o produto") + "</button></div>";
    if (estado.aviso) html += '<div class="resultado aviso"><p class="mini">' + esc(estado.aviso) + "</p></div>";
    html += '<ul class="produtos-lista func-itens">' + l.map(function (it) {
      var feito = it.contado != null || it.nao_achou;
      return '<li class="func-item' + (feito ? " feito" : "") + (estado.foco === it.codigo ? " ativo" : "") + '" id="fi-' + it.codigo + '"><div class="func-nome"><strong>' + esc(it.descricao) +
        '</strong><span class="suave mini">' + esc(I.lugarTexto(it.local, it.modulo, it.prateleira)) + (it.ean ? " · " + esc(it.ean) : "") + (pendente(it) ? " · ⏳ não enviado" : "") + "</span></div>" +
        '<div class="func-campos"><input type="text" inputmode="decimal" aria-label="Quantidade de ' + esc(it.descricao) + '" data-qtd="' + it.codigo + '" value="' +
        (it.contado != null ? q(it.contado) : "") + '" placeholder="' + (it.nao_achou ? "não achei" : "qtd") + '"' + (it.nao_achou ? " disabled" : "") + " />" +
        '<button type="button" class="botao fantasma pequeno" data-nao="' + it.codigo + '" aria-pressed="' + !!it.nao_achou + '">' + (it.nao_achou ? "Achei" : "Não achei") + "</button></div></li>";
    }).join("") + "</ul>";
    var faltam = p.total - p.contados;
    html += '<div class="acoes col-acoes-fim"><button type="button" class="botao primario" data-acao="terminar">' +
      (faltam ? "Terminar (faltam " + faltam + ")" : "Terminar a contagem") + "</button></div>";
    return html;
  }

  function abrir(id) {
    estado.aberta = (estado.lista || []).filter(function (c) { return c.id === id; })[0];
    if (!estado.aberta) return;
    estado.itens = null; estado.foco = null; estado.aviso = null;
    desenhar(); window.scrollTo(0, 0);
    u.db.itensMeus(id).then(function (l) {
      // o que ainda está na fila vale mais do que o do banco
      var fila = lerFila().filter(function (y) { return y.inv === id; });
      estado.itens = (l || []).map(function (it) {
        var f = fila.filter(function (y) { return y.codigo === it.codigo; })[0];
        return f ? Object.assign({}, it, { contado: f.contado, nao_achou: f.nao }) : it;
      });
      desenhar();
    }, function (e) { u.mostrarErro(e); carregarLista(); });
  }

  // ---------------------------------------------------------------- câmera: acha o produto na lista
  function abrirCamera() {
    $("func-camera").hidden = false;
    var msg = function (t) { var m = $("func-camera-msg"); if (m) m.textContent = t; };
    msg("Abrindo a câmera…");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg("Este navegador não abre a câmera."); return; }
    Promise.all([window.PrateleiraTela.criarDetector(),
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
    ]).then(function (r) {
      detector = r[0]; fluxo = r[1]; video = $("func-video"); video.srcObject = fluxo;
      var b = document.querySelector('#func-conteudo [data-acao="camera"]'); if (b) b.textContent = "Fechar a câmera";
      return video.play().then(function () { msg(""); rodando = true; laco(); });
    }).catch(function (e) {
      pararCamera();
      msg(e && e.name === "NotAllowedError" ? "Sem permissão para a câmera. Libere nas configurações do navegador." : "Não consegui abrir a câmera.");
    });
  }
  function pararCamera() {
    rodando = false;
    if (fluxo) { fluxo.getTracks().forEach(function (t) { t.stop(); }); fluxo = null; }
    video = null;
  }
  function laco() {
    if (!rodando || !video) return;
    detector.detect(video).then(function (a) { if (a && a[0]) bipou(a[0].rawValue); }, function () {})
      .then(function () { if (rodando) setTimeout(laco, 250); });
  }
  function bipou(lido) {
    var agora = Date.now();
    if (ultimo[lido] && agora - ultimo[lido] < 2500) return;
    ultimo[lido] = agora;
    var d = K.soDigitos(lido).replace(/^0+/, "");
    var it = (estado.itens || []).filter(function (x) { return x.ean && String(x.ean).replace(/\D/g, "").replace(/^0+/, "") === d; })[0];
    if (navigator.vibrate) navigator.vibrate(it ? 60 : [60, 80, 60]);
    if (!it) { estado.aviso = "Esse produto (" + lido + ") não está nesta lista."; trocarLista(); return; }
    estado.aviso = null; estado.foco = it.codigo; trocarLista();
    var li = $("fi-" + it.codigo), inp = li && li.querySelector("input");
    if (li && li.scrollIntoView) li.scrollIntoView({ behavior: "smooth", block: "center" });
    if (inp && !inp.disabled) inp.focus();
  }
  // redesenha sem perder a câmera
  function trocarLista() {
    var cam = $("func-camera"); if (cam) cam.parentNode.removeChild(cam);
    desenhar();
    var novo = $("func-camera"); if (cam && novo) novo.parentNode.replaceChild(cam, novo);
  }

  // ---------------------------------------------------------------- eventos
  function iniciar(utilidades) {
    u = utilidades;
    if (iniciado) return;
    iniciado = true;
    var el = $("func-conteudo");
    el.addEventListener("click", function (ev) {
      var b = ev.target.closest("button");
      if (!b) return;
      var d = b.dataset;
      if (d.abrir) { abrir(d.abrir); return; }
      if (d.acao === "atualizar") { carregarLista(); return; }
      if (d.acao === "voltar") { carregarLista(); return; }
      if (d.acao === "camera") { if (fluxo || rodando) { pararCamera(); trocarLista(); $("func-camera").hidden = true; } else abrirCamera(); return; }
      if (d.nao) {
        var it = estado.itens.filter(function (x) { return x.codigo === Number(d.nao); })[0];
        if (!it) return;
        salvar(it, null, !it.nao_achou).then(trocarLista); trocarLista();
        return;
      }
      if (d.acao === "terminar") {
        var p = I.progresso(estado.itens), faltam = p.total - p.contados;
        if (faltam && b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "Faltam " + faltam + ". Tocar de novo para terminar assim"; return; }
        u.ocupado(b, true, "Terminando…");
        mandarFila().then(function () {
          if (lerFila().some(function (y) { return y.inv === estado.aberta.id; })) throw new Error("Ainda tem contagem não enviada (sem internet). Tente de novo quando a internet voltar.");
          return u.db.terminarContagem(estado.aberta.id);
        }).then(function () { u.toast("Contagem terminada. Obrigado!"); carregarLista(); }, function (e) { u.ocupado(b, false); u.mostrarErro(e); });
      }
    });
    el.addEventListener("change", function (ev) {
      var cod = ev.target.dataset && ev.target.dataset.qtd;
      if (!cod) return;
      var it = estado.itens.filter(function (x) { return x.codigo === Number(cod); })[0], v = ev.target.value.trim();
      if (!it) return;
      if (v === "") { salvar(it, null, false).then(trocarLista); return; }
      var n = v === "0" ? 0 : K.lerQtd(v);
      if (n == null) { u.mostrarErro(new Error("Quantidade inválida: " + v)); ev.target.value = it.contado != null ? q(it.contado) : ""; return; }
      salvar(it, n, false).then(function () {
        var li = $("fi-" + it.codigo); if (li) { li.classList.add("feito"); var s = li.querySelector(".func-nome .mini"); if (s) s.textContent = s.textContent.replace(" · ⏳ não enviado", "") + (pendente(it) ? " · ⏳ não enviado" : ""); }
        var p = I.progresso(estado.itens), barra = document.querySelector("#func-conteudo .inv-barra i"); if (barra) barra.style.width = p.pct + "%";
      });
    });
    el.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" || !ev.target.dataset || !ev.target.dataset.qtd) return;
      ev.preventDefault();
      // Enter passa para o próximo produto
      var ins = Array.prototype.slice.call(el.querySelectorAll("input[data-qtd]:not([disabled])")), i = ins.indexOf(ev.target);
      ev.target.blur();
      if (ins[i + 1]) ins[i + 1].focus();
    });
    window.addEventListener("online", function () { mandarFila(); });
    $("func-sair").addEventListener("click", function () { pararCamera(); u.sair(); });
  }

  window.ContagensTela = {
    iniciar: iniciar,
    mostrar: function (quem) { $("func-nome").textContent = quem && quem.nome ? "Olá, " + quem.nome : ""; carregarLista(); },
    parar: pararCamera
  };
})();
