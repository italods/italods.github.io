/*
 * Pendências dentro de cada módulo (pedido do Italo, dez/2026: "não só no Início").
 * (1) Caixa > "Pendências do caixa": uma linha por ocorrência (caixa que ficou aberto, fechamento sem cupom, cupom do
 *     Drive que não entrou sozinho), com o botão que resolve e "Ignorar" para o dia que não tem mais como ajustar
 *     (nada é apagado; fica em configuracoes.pendencias_ignoradas e some também do Início). Contas em painel.js.
 * (2) Nos outros módulos, uma faixa no alto ("N pendências aqui") com os itens do Início que levam para aquele módulo.
 */
(function () {
  "use strict";
  var P = window.Painel, C = window.Calculos;
  var u = null, moduloDe = null, carregando = 0, ign = {}, itens = [];
  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }

  /* ---------------- (1) Caixa ---------------- */

  function atualizar() {
    if (!u || !$("caixa-pend-lista")) return Promise.resolve();
    var hoje = u.hojeISO(), meu = ++carregando;
    function seguro(pr, padrao) { return pr.then(function (x) { return x; }, function () { return padrao; }); }
    return Promise.all([
      u.db.listarConferencias({ de: P.somarDias(hoje, -45), ate: hoje }),
      seguro(u.db.listarCuponsDrive(), []),
      seguro(u.db.obterConfiguracao("pendencias_ignoradas"), "")
    ]).then(function (r) {
      if (meu !== carregando) return;
      ign = P.lerIgnoradas(r[2]);
      itens = P.pendenciasDoCaixa({ hoje: hoje, caixas: u.caixas, conferencias: r[0] || [], drive: r[1] || [], ignoradas: ign });
      desenhar();
    }, function () {
      if (meu !== carregando) return;
      $("caixa-pend-lista").innerHTML = '<p class="vazio">Não foi possível carregar as pendências.</p>';
    });
  }

  function botoes(x) {
    var b = [];
    if (x.tipo === "drive_conferir") b.push('<button type="button" class="botao primario" data-pend="gravar" data-k="' + esc(x.chave) + '">Gravar assim mesmo</button>');
    if (x.tipo === "sem_cupom") b.push('<button type="button" class="botao primario" data-pend="enviar" data-k="' + esc(x.chave) + '">Enviar o cupom</button>');
    if (x.data && x.tipo !== "sem_cupom") b.push('<button type="button" class="botao" data-pend="dia" data-k="' + esc(x.chave) + '">Ver o dia</button>');
    b.push('<button type="button" class="botao fantasma" data-pend="ignorar" data-k="' + esc(x.chave) + '">Ignorar</button>');
    return '<div class="acoes">' + b.join("") + "</div>";
  }

  function desenhar() {
    var el = $("caixa-pend-lista"), n = itens.length, qtdIgn = Object.keys(ign).length;
    var badge = $("caixa-pend-n");
    badge.textContent = String(n);
    badge.hidden = !n;
    el.innerHTML = (n ? '<ul class="atencao pend-lista">' + itens.map(function (x) {
      return '<li class="pend-item nivel-borda-' + x.nivel + '"><p><strong>' + esc(x.titulo) + "</strong></p>" +
        (x.detalhe ? '<p class="mini suave">' + esc(x.detalhe) + "</p>" : "") + botoes(x) + "</li>";
    }).join("") + "</ul>"
      : '<div class="tudo-certo"><div><strong>Nada pendente no caixa</strong><p class="muted small">Nenhum caixa aberto de dias anteriores, ' +
        "nenhum fechamento sem cupom e nenhum cupom do Drive esperando você (últimos 45 dias).</p></div></div>") +
      (qtdIgn ? '<p class="muted small">' + qtdIgn + (qtdIgn === 1 ? " pendência ignorada. " : " pendências ignoradas. ") +
        '<button type="button" class="link-botao" data-pend="desfazer">Mostrar de novo</button></p>' : "");
  }

  function acao(t) {
    var x = itens.filter(function (i) { return i.chave === t.dataset.k; })[0], a = t.dataset.pend;
    if (a === "desfazer") {
      if (!window.confirm("Mostrar de novo todas as pendências ignoradas?")) return;
      return u.db.salvarConfiguracao("pendencias_ignoradas", "").then(atualizarTudo, u.mostrarErro);
    }
    if (!x) return;
    if (a === "enviar") { location.hash = "#importar"; return; }
    if (a === "dia") {
      $("inicio-data").value = x.data;
      $("inicio-data").dispatchEvent(new Event("change"));
      window.scrollTo(0, 0);
      return;
    }
    if (a === "gravar") {
      if (!window.confirm("Gravar este cupom no fechamento mesmo com o aviso?\n\n" + x.detalhe)) return;
      u.ocupado(t, true, "Gravando…");
      return u.db.buscarDrive({ acao: "gravar", arquivo_id: x.arquivo, caixas: window.CuponsDiamante.caixasParaDrive() }).then(function (r) {
        u.toast(r.situacao === "gravado" ? "Cupom gravado." : "Não gravei: " + (r.mensagem || "confira o fechamento."));
      }, u.mostrarErro).then(atualizarTudo);
    }
    if (a === "ignorar") {
      var drive = x.tipo.indexOf("drive_") === 0;
      if (!window.confirm("Ignorar \u201c" + x.titulo + "\u201d?\n\nEla sai das pendências (aqui e no Início). Nada é apagado" +
        (drive ? ": o cupom só não é mais gravado." : " e dá para mostrar de novo depois."))) return;
      u.ocupado(t, true, "…");
      var feito = drive
        ? u.db.buscarDrive({ acao: "ignorar", arquivo_id: x.arquivo, caixas: window.CuponsDiamante.caixasParaDrive() })
        : u.db.salvarConfiguracao("pendencias_ignoradas", P.gravarIgnoradas(ign, x.chave, u.hojeISO()));
      return feito.then(function () { u.toast("Pendência ignorada."); }, u.mostrarErro).then(atualizarTudo);
    }
  }

  function atualizarTudo() {
    window.CuponsDiamante.mostrar();   // recarrega a lista do Drive (e chama atualizar)
    if (window.Visao) window.Visao.mostrar();   // o Início e os números do menu também mudam
  }

  /* ---------------- (2) Faixa nos outros módulos ---------------- */

  var abertaFaixa = false;
  function faixa(modulo, aba) {
    var el = $("pendencias-modulo");
    if (!el) return;
    var lista = (window.Visao && window.Visao.itens ? window.Visao.itens() : null);
    if (modulo === "visao" || aba === "caixa" || !lista) { el.hidden = true; el.innerHTML = ""; return; }
    var meus = lista.filter(function (x) { return x.link && moduloDe(String(x.link).replace(/^#/, "").split(/[?&]/)[0]) === modulo; });
    if (!meus.length) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.innerHTML = '<button type="button" class="pend-faixa" aria-expanded="' + abertaFaixa + '" data-faixa>' +
      '<span class="nav-badge">' + meus.length + "</span>" + (meus.length === 1 ? "1 pendência neste módulo" : meus.length + " pendências neste módulo") +
      '<span class="pend-faixa-ver">' + (abertaFaixa ? "Esconder" : "Ver") + "</span></button>" +
      (abertaFaixa ? '<ul class="atencao tarefas">' + meus.map(function (x) {
        return '<li><a class="atencao-item" href="' + esc(x.link) + '"' + (x.data ? ' data-ir-data="' + esc(x.data) + '"' : "") + '>' +
          '<span class="atencao-texto"><strong>' + esc(x.titulo) + "</strong><span>" + esc(x.detalhe || "") + "</span></span>" +
          '<span class="tarefa-acao">' + esc(P.acaoDe(x.link)) + "</span></a></li>";
      }).join("") + "</ul>" : "");
  }
  var ultimaFaixa = null;
  function mostrarFaixa(modulo, aba) {
    ultimaFaixa = [modulo, aba];
    if (window.Visao && window.Visao.itens && !window.Visao.itens() && modulo !== "visao") window.Visao.mostrar();
    faixa(modulo, aba);
  }

  function iniciar(utilidades, fnModulo) {
    u = utilidades;
    moduloDe = fnModulo;
    $("caixa-pend-lista").addEventListener("click", function (ev) {
      var t = ev.target.closest("[data-pend]");
      if (t) acao(t);
    });
    var el = $("pendencias-modulo");
    if (el) el.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-faixa]")) { abertaFaixa = !abertaFaixa; if (ultimaFaixa) faixa(ultimaFaixa[0], ultimaFaixa[1]); return; }
      var a = ev.target.closest("[data-ir-data]");
      if (a && a.getAttribute("href") === "#conferir") { ev.preventDefault(); window.Conferir.irPara(a.dataset.irData); }
    });
    // o Início terminou de carregar: refaz a faixa do módulo aberto
    if (window.Visao && window.Visao.aoCarregar) window.Visao.aoCarregar(function () { if (ultimaFaixa) faixa(ultimaFaixa[0], ultimaFaixa[1]); });
  }

  window.PendenciasTela = { iniciar: iniciar, atualizar: atualizar, faixa: mostrarFaixa };
})();
