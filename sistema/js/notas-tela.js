/*
 * Enviar arquivo > "Vendas por forma (notas)": lê o "Relatório de Vendas - Notas Fiscais" do Diamante (.xlsx de um
 * dia, por forma de pagamento) no aparelho, mostra o total de cada forma por caixa e grava as notas do dia.
 * As contas ficam em notas.js; o uso das notas no Conferir fica em conferir.js.
 */
(function () {
  "use strict";
  var N = window.Notas;
  var u = null;
  var previa = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function brl(c) { return u.brl(c); }
  function dataBR(d) { return d.split("-").reverse().join("/"); }

  function lerArquivo(arquivo) {
    u.limparErro();
    var caixa = $("notas-previa");
    caixa.hidden = false;
    caixa.innerHTML = '<p class="vazio">Lendo a planilha…</p>';
    arquivo.arrayBuffer().then(window.Produtos.lerXlsx).then(function (linhas) {
      previa = N.lerRelatorio(linhas, u.caixas);
      desenharPrevia();
    }).catch(function (e) {
      previa = null;
      caixa.hidden = true;
      u.mostrarErro(e);
    });
  }

  // Quadro forma × caixa (+ dia)
  function quadro(notas) {
    var t = N.totaisPorCaixa(notas), cols = u.caixas.filter(function (c) { return t[c.id]; });
    if (t.sem_caixa) cols.push({ id: "sem_caixa", curto: "Sem caixa" });
    var dia = N.somarPorForma(notas);
    var linhas = N.ORDEM.filter(function (f) { return dia[f]; }).map(function (f) {
      return "<tr><th>" + esc(N.NOMES[f]) + "</th>" + cols.map(function (c) { return "<td>" + brl(t[c.id][f] || 0) + "</td>"; }).join("") +
        "<td><strong>" + brl(dia[f]) + "</strong></td></tr>";
    });
    var total = notas.reduce(function (s, n) { return s + n.valor_centavos; }, 0);
    linhas.push('<tr class="total"><th>Total</th>' + cols.map(function (c) { return "<td><strong>" + brl(t[c.id].total) + "</strong></td>"; }).join("") +
      "<td><strong>" + brl(total) + "</strong></td></tr>");
    return '<div class="tabela-rolagem"><table class="tabela-conferir"><thead><tr><th></th>' +
      cols.map(function (c) { return "<th>" + esc(c.curto) + "</th>"; }).join("") + "<th>Dia</th></tr></thead><tbody>" + linhas.join("") + "</tbody></table></div>";
  }

  function desenharPrevia() {
    var caixa = $("notas-previa");
    if (!previa) { caixa.hidden = true; caixa.innerHTML = ""; return; }
    var r = previa, t = N.totaisPorCaixa(r.notas);
    var qtd = Object.keys(t).reduce(function (s, k) { return s + t[k].quantidade; }, 0);
    var html = '<div class="resultado ok"><p><strong>' + esc(dataBR(r.data)) + ": " + qtd + " notas, " + brl(r.total) + "</strong></p>" +
      (r.totalRelatorio === r.total ? '<p class="mini">Bate com o total do relatório.</p>' : "") + "</div>";
    if (r.avisos.length) html += '<div class="resultado aviso"><p class="mini">' + r.avisos.map(esc).join("<br>") + "</p></div>";
    html += quadro(r.notas);
    html += '<div class="acoes"><button type="button" class="botao primario" id="notas-gravar">Gravar as notas de ' + esc(dataBR(r.data)) +
      '</button><button type="button" class="botao" id="notas-cancelar">Cancelar</button></div>';
    caixa.innerHTML = html;
  }

  function gravar() {
    var botao = $("notas-gravar"), d = previa.data;
    u.ocupado(botao, true, "Gravando…");
    u.db.importarNotas(d, previa.notas).then(function () {
      u.toast("Notas de " + dataBR(d) + " gravadas.");
      previa = null;
      desenharPrevia();
      window.Conferir.irPara(d);
    }, function (e) {
      u.ocupado(botao, false);
      if (/vendas_notas/.test(e && e.message || "")) e = { message: "A tabela das notas ainda não existe no banco: cole o arquivo supabase/notas.sql no SQL Editor do Supabase e clique em Run." };
      u.mostrarErro(e);
    });
  }

  window.NotasTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      $("notas-arquivo").addEventListener("change", function (ev) {
        var a = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (a) lerArquivo(a);
      });
      $("notas-importar").addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("notas-arquivo").click(); }
      });
      $("notas-previa").addEventListener("click", function (ev) {
        if (ev.target.id === "notas-cancelar") { previa = null; desenharPrevia(); }
        if (ev.target.id === "notas-gravar") gravar();
      });
    }
  };
})();
