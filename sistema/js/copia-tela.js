/*
 * Sistema Veneza — Configurações > "Cópia de segurança": quando foi a última cópia e "Baixar uma cópia agora".
 * A cópia semanal é feita pelo Google Apps Script da loja (função copia, guarda no Drive). Texto em Formatos.situacaoCopia.
 */
(function () {
  "use strict";
  var u = null;
  function $(id) { return document.getElementById(id); }

  function mostrar() {
    var el = $("copia-situacao");
    if (!el || !u) return;
    u.db.obterConfiguracao("copia_ultima").then(function (v) {
      var s = window.Formatos.situacaoCopia(v, new Date());
      el.textContent = s.texto + (s.atrasada ? " Confira se a cópia semanal está ligada no script do Drive." : "");
      el.className = s.atrasada ? "mini texto-falta" : "suave mini";
    }, function () { el.textContent = "Não consegui ver a última cópia."; });
  }

  function baixar() {
    var b = $("copia-baixar");
    u.ocupado(b, true, "Fazendo a cópia…");
    u.db.baixarCopia().then(function (r) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(r.arquivo);
      a.download = r.nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      u.toast("Cópia baixada: " + r.nome);
      mostrar();
    }, u.mostrarErro).then(function () { u.ocupado(b, false); });
  }

  window.CopiaTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      var b = $("copia-baixar");
      if (b) b.addEventListener("click", baixar);
    },
    mostrar: mostrar
  };
})();
