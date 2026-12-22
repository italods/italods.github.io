/*
 * Venda mês a mês de um produto (SGC + Diamante), aberta ao tocar no produto em Produtos e na lista de Parados.
 * Contas em sgc.js (Sgc.historico); aqui só o desenho. Qualquer <li data-historico="<código do Diamante>"> abre/fecha.
 */
(function () {
  "use strict";
  var S = window.Sgc;
  var cache = {};

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function qtd(n) { return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }

  function desenhar(h) {
    if (!h.meses.length) return '<p class="mini suave">Ainda não há vendas importadas.</p>';
    var max = Math.max.apply(null, h.meses.map(function (m) { return m.quantidade; }).concat([1]));
    return '<p class="mini hist-situacao hist-' + esc(h.situacao.tipo) + '">' + esc(h.situacao.texto) + "</p>" +
      '<div class="hist-meses" role="list">' + h.meses.map(function (m) {
        var alt = Math.round(m.quantidade * 100 / max);
        return '<div class="hist-mes hist-' + m.fonte + (m.quantidade > 0 ? "" : " hist-zero") + '" role="listitem" title="' +
          esc(S.nomeMes(m.mes) + (m.fonte === "sgc" ? " (SGC)" : " (Diamante)") + ": " + qtd(m.quantidade)) + '">' +
          '<span class="hist-barra"><span style="height:' + alt + '%"></span></span><span class="hist-q">' + qtd(m.quantidade) +
          '</span><span class="hist-rot">' + esc(S.nomeMes(m.mes)) + "</span></div>";
      }).join("") + "</div>" +
      '<p class="mini suave">Cinza = SGC (sistema antigo) · verde = Diamante. out/26 foi a implantação: mês incompleto.' +
      (h.mediaSgc != null ? " Média no SGC: " + qtd(h.mediaSgc) + " por mês." : "") + "</p>";
  }

  // Abre/fecha o painel do produto dentro do <li>
  function alternar(li, db) {
    var painel = li.querySelector(".hist-painel");
    if (painel) { painel.remove(); li.classList.remove("hist-aberto"); return; }
    var codigo = +li.dataset.historico;
    painel = document.createElement("div");
    painel.className = "hist-painel";
    painel.innerHTML = '<p class="mini suave">Carregando a venda mês a mês…</p>';
    li.appendChild(painel);
    li.classList.add("hist-aberto");
    (cache[codigo] ? Promise.resolve(cache[codigo]) : db.produtoHistorico(codigo)).then(function (r) {
      cache[codigo] = r;
      painel.innerHTML = desenhar(S.historico(r || {}));
      var faixa = painel.querySelector(".hist-meses");
      if (faixa) faixa.scrollLeft = faixa.scrollWidth;   // começa nos meses mais novos
    }, function (e) {
      painel.innerHTML = '<p class="mini">Não deu para carregar: ' + esc(e && e.message ? e.message : e) + "</p>";
    });
  }

  // Liga o toque nos <li data-historico> de um contêiner
  function ligar(conteiner, db) {
    conteiner.addEventListener("click", function (ev) {
      if (ev.target.closest(".hist-painel") || ev.target.closest("button,a,input,select")) return;
      var li = ev.target.closest("li[data-historico]");
      if (li && conteiner.contains(li)) alternar(li, db);
    });
    conteiner.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      var li = ev.target.closest && ev.target.closest("li[data-historico]");
      if (li && ev.target === li) { ev.preventDefault(); alternar(li, db); }
    });
  }

  window.HistoricoTela = { ligar: ligar, limpar: function () { cache = {}; } };
})();
