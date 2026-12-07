/*
 * Ordem do menu lateral (dez/2026, pedido do Italo): Configurações > "Ordem do menu" sobe/desce cada item, inclusive de um
 * grupo para outro. A ordem é uma lista de "fichas": "g:<nome do grupo>" ou o href do item ("#caixa"). Fica em
 * configuracoes.menu_ordem (vale no PC e no celular) e numa cópia no aparelho (localStorage "veneza.menu.ordem") para
 * aparecer certa já ao abrir. Contas puras aqui (com teste); a parte de tela só roda no navegador.
 */
(function (raiz, fabrica) {
  var M = fabrica();
  if (typeof module === "object" && module.exports) module.exports = M;
  else raiz.MenuOrdem = M;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Junta a ordem salva com a padrão: o que não existe mais sai; item novo entra depois do vizinho de cima na padrão
  function ordenar(padrao, salvo) {
    if (!Array.isArray(salvo) || !salvo.length) return padrao.slice();
    var existe = {};
    padrao.forEach(function (f) { existe[f] = true; });
    var r = [], visto = {};
    salvo.forEach(function (f) { if (existe[f] && !visto[f]) { r.push(f); visto[f] = true; } });
    padrao.forEach(function (f, i) {
      if (visto[f]) return;
      var ant = i ? padrao[i - 1] : null, pos = ant ? r.indexOf(ant) + 1 : 0;
      r.splice(pos, 0, f); visto[f] = true;
    });
    if (r[0] && r[0].indexOf("g:") !== 0) {      // o primeiro sempre é um título de grupo
      var g = padrao[0];
      if (g && g.indexOf("g:") === 0) { r.splice(r.indexOf(g), 1); r.unshift(g); }
    }
    return r;
  }

  // Sobe (-1) ou desce (+1) um item uma posição; passar por um título muda o item de grupo. Títulos não se mexem.
  function mover(ordem, ficha, dir) {
    var r = ordem.slice(), i = r.indexOf(ficha), j = i + dir;
    if (i < 0 || ficha.indexOf("g:") === 0 || j < 1 || j >= r.length) return r;
    r[i] = r[j]; r[j] = ficha;
    return r;
  }

  function ehPadrao(ordem, padrao) { return ordem.join("|") === padrao.join("|"); }

  // ------------------------------------------------------------------ tela (navegador)
  var u = null, padrao = null, ordem = null, CHAVE = "veneza.menu.ordem";

  function nav() { return document.getElementById("menu-areas"); }
  function fichaDe(el) { return el.classList.contains("nav-grupo") ? "g:" + el.textContent.trim() : el.getAttribute("href"); }
  function elementos() {
    var o = {};
    Array.prototype.forEach.call(nav().children, function (el) { if (el.matches("p.nav-grupo, a[href]")) o[fichaDe(el)] = el; });
    return o;
  }
  function lerLocal() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch (e) { return null; } }

  function aplicar(lista) {
    ordem = ordenar(padrao, lista);
    var els = elementos(), n = nav();
    ordem.forEach(function (f) { if (els[f]) n.appendChild(els[f]); });
    desenhar();
  }

  function rotulo(f, els) {
    var el = els[f];
    if (!el) return f;
    var r = el.querySelector(".nav-rotulo");
    return (r ? r.textContent : el.textContent).trim();
  }

  function desenhar() {
    var caixa = document.getElementById("menu-ordem");
    if (!caixa || !ordem) return;
    var els = elementos(), esc = u.escapar;
    caixa.innerHTML = '<ol class="menu-ordem">' + ordem.map(function (f, i) {
      if (f.indexOf("g:") === 0) return '<li class="menu-ordem-grupo">' + esc(f.slice(2)) + "</li>";
      return '<li><span>' + esc(rotulo(f, els)) + '</span><button type="button" class="botao" data-subir="' + esc(f) + '" aria-label="Subir ' +
        esc(rotulo(f, els)) + '"' + (i <= 1 ? " disabled" : "") + '>↑</button><button type="button" class="botao" data-descer="' + esc(f) +
        '" aria-label="Descer ' + esc(rotulo(f, els)) + '"' + (i >= ordem.length - 1 ? " disabled" : "") + ">↓</button></li>";
    }).join("") + "</ol>" +
      (ehPadrao(ordem, padrao) ? "" : '<div class="acoes"><button type="button" class="botao fantasma" data-padrao>Voltar à ordem original</button></div>');
  }

  function salvar(nova) {
    var foco = document.activeElement && document.activeElement.dataset;
    var f = foco && (foco.subir || foco.descer), qual = foco && (foco.subir ? "subir" : foco.descer ? "descer" : "");
    try { localStorage.setItem(CHAVE, JSON.stringify(nova)); } catch (e) { /* segue */ }
    aplicar(nova);
    if (f) {   // mantém o foco no botão que foi tocado (para tocar várias vezes)
      var b = document.querySelector('#menu-ordem [data-' + qual + '="' + f + '"]');
      if (b && !b.disabled) b.focus();
    }
    u.db.salvarConfiguracao("menu_ordem", JSON.stringify(ehPadrao(nova, padrao) ? [] : nova)).then(null, function (e) { u.mostrarErro(e); });
  }

  function iniciar(utilidades) {
    u = utilidades;
    if (!nav()) return;
    padrao = Array.prototype.map.call(nav().querySelectorAll("p.nav-grupo, a[href]"), fichaDe);
    aplicar(lerLocal());
    var caixa = document.getElementById("menu-ordem");
    if (caixa) caixa.addEventListener("click", function (ev) {
      var b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.subir) salvar(mover(ordem, b.dataset.subir, -1));
      else if (b.dataset.descer) salvar(mover(ordem, b.dataset.descer, 1));
      else if (b.dataset.padrao != null) salvar(padrao.slice());
    });
    u.db.obterConfiguracao("menu_ordem").then(function (v) {
      var l = null;
      try { l = v ? JSON.parse(v) : []; } catch (e) { l = null; }
      if (!Array.isArray(l)) return;
      try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch (e) { /* segue */ }
      aplicar(l);
    }, function () { /* sem a configuração: fica a do aparelho */ });
  }

  return { ordenar: ordenar, mover: mover, ehPadrao: ehPadrao, iniciar: iniciar };
});
