/*
 * Resumo do dia para o WhatsApp (funções puras, navegador e Node).
 * Junta os fechamentos do dia (cupons do Diamante) e o quadro do Conferir (Investigar.quadroDoDia):
 * vendido por forma, situação de cada caixa, dinheiro, cartões/PIX × Cielo, PIX Delivery × BB e pendências.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./calculos.js"));
  else raiz.Resumo = fabrica(raiz.Calculos);
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  // Ordem em que as formas aparecem no resumo (chaves do cupom do Diamante)
  var FORMAS = [
    { chave: "dinheiro", nome: "Dinheiro" },
    { chave: "pix", nome: "PIX maquininha" },
    { chave: "debito", nome: "Débito" },
    { chave: "credito", nome: "Crédito" },
    { chave: "pix_delivery", nome: "PIX Delivery" },
    { chave: "carteira", nome: "Carteira (fiado)" }
  ];
  var CIELO = [
    { chave: "debito", nome: "Débito" },
    { chave: "credito", nome: "Crédito" },
    { chave: "pix", nome: "PIX maquininha" }
  ];
  var SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

  function brl(c) { return C.formatarBRL(c); }

  function diaDaSemana(iso) {
    var p = String(iso).slice(0, 10).split("-").map(Number);
    return SEMANA[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  }

  // Dinheiro: + sobra, − falta
  function textoDinheiro(dif) {
    if (dif === 0) return "bateu ✅";
    return (dif > 0 ? "sobra de " : "falta de ") + brl(Math.abs(dif));
  }

  // Cartões e PIX: + a Cielo/BB tem a mais
  function textoConferido(dif, quem) {
    if (dif === 0) return "bateu ✅";
    return quem + " tem " + brl(Math.abs(dif)) + (dif > 0 ? " a mais" : " a menos");
  }

  /*
   * p = { data, caixas: [{id, curto}], conferencias (do dia), quadro (Investigar.quadroDoDia) }
   * Devolve { texto, vendido, pendencias: [texto] }.
   */
  function textoDoDia(p) {
    var data = p.data, q = p.quadro || null;
    var confs = (p.conferencias || []).filter(function (r) { return r.data === data; })
      .sort(function (a, b) { return String(a.hora).localeCompare(String(b.hora)); });
    var pend = [];
    var porForma = {}, receb = 0, sangria = 0, vendido = 0, cuponsLidos = 0;
    FORMAS.forEach(function (f) { porForma[f.chave] = 0; });

    var linhasCaixa = [], comDif = 0, faltamCupom = [];
    (p.caixas || []).forEach(function (cx) {
      var doCaixa = confs.filter(function (r) { return r.caixa === cx.id; });
      if (!doCaixa.length) return; // caixa sem movimento no dia: não aparece
      var nome = cx.curto || cx.id;
      var fechs = doCaixa.filter(function (r) { return r.tipo === "fechamento"; });
      var ultimo = doCaixa[doCaixa.length - 1];
      var vendeuCaixa = 0, temCupom = false, dif = null, semCupom = 0;
      fechs.forEach(function (r) {
        if (r.cupom && r.cupom.formas) {
          temCupom = true;
          cuponsLidos++;
          FORMAS.forEach(function (f) {
            var x = r.cupom.formas[f.chave] || {};
            porForma[f.chave] += x.vendas || 0;
            receb += x.receb || 0;
            vendeuCaixa += x.vendas || 0;
          });
          sangria += r.cupom.sangria || 0;
        }
        if (r.pendente === true) semCupom++;
        else if (r.diferenca_centavos != null) dif = (dif || 0) + r.diferenca_centavos;
      });
      vendido += vendeuCaixa;
      var partes = [];
      if (ultimo.tipo === "abertura") {
        partes.push("aberto, falta o fechamento");
        pend.push(nome + ": falta o fechamento");
      }
      if (semCupom) {
        partes.push("falta o cupom");
        if (!temCupom) faltamCupom.push(nome);
        pend.push(nome + ": falta o cupom do Diamante");
      }
      if (dif != null) comDif++;
      if (dif != null) partes.unshift("dinheiro " + textoDinheiro(dif));
      if (temCupom) partes.push("vendeu " + brl(vendeuCaixa));
      linhasCaixa.push("• " + nome + ": " + (partes.join(" · ") || "sem fechamento"));
    });

    var l = [];
    l.push("*Resumo do dia — Supermercado Veneza*");
    l.push(diaDaSemana(data) + ", " + C.dataBR(data));

    if (!linhasCaixa.length) {
      l.push("");
      l.push("Nenhum caixa foi aberto neste dia.");
      return { texto: l.join("\n"), vendido: 0, pendencias: [] };
    }

    l.push("");
    if (cuponsLidos) {
      l.push("*Vendido: " + brl(vendido) + "*" + (faltamCupom.length ? " (sem o " + faltamCupom.join(" e o ") + ", que está sem cupom)" : ""));
      FORMAS.forEach(function (f) {
        if (porForma[f.chave]) l.push(f.nome + ": " + brl(porForma[f.chave]));
      });
      if (receb) l.push("Recebimentos de fiado: " + brl(receb));
      if (sangria) l.push("Sangrias: " + brl(sangria));
    } else {
      l.push("Ainda não há cupom do Diamante neste dia, então não sei o total vendido.");
    }

    l.push("");
    l.push("*Caixas*");
    l = l.concat(linhasCaixa);
    if (q && q.dia && q.dia.dinheiro != null && comDif > 1) {
      l.push("Dinheiro no dia: " + textoDinheiro(q.dia.dinheiro));
    }

    if (q && cuponsLidos) {
      l.push("");
      l.push("*Cartões e PIX (Cielo × Diamante)*");
      if (!q.temCielo) {
        l.push("Cielo deste dia ainda não importada.");
        pend.push("Importar o CSV da Cielo");
      } else {
        CIELO.forEach(function (f) {
          var v = q.dia[f.chave];
          if (v != null) l.push(f.nome + ": " + textoConferido(v, "a Cielo"));
        });
        if (q.semCaixa) {
          l.push(q.semCaixa + (q.semCaixa === 1 ? " venda" : " vendas") + " em máquina sem caixa");
          pend.push("Ligar a máquina da Cielo a um caixa");
        }
      }
      if (porForma.pix_delivery || (q.pixDelivery && q.pixDelivery.encontrado)) {
        if (!q.temBanco) {
          l.push("PIX Delivery: extrato do BB ainda não importado.");
          pend.push("Importar o extrato do BB");
        } else if (q.pixDelivery) {
          l.push("PIX Delivery × BB: " + textoConferido(q.pixDelivery.diferenca, "o BB"));
        }
      }
    }

    l.push("");
    if (pend.length) {
      l.push("*Falta*");
      pend.forEach(function (t) { l.push("• " + t); });
    } else {
      l.push("Tudo conferido ✅");
    }
    return { texto: l.join("\n"), vendido: vendido, pendencias: pend };
  }

  // Link que abre o WhatsApp com o texto pronto (a pessoa escolhe o contato)
  function linkWhatsApp(texto) {
    return "https://wa.me/?text=" + encodeURIComponent(texto);
  }

  return { textoDoDia: textoDoDia, linkWhatsApp: linkWhatsApp, diaDaSemana: diaDaSemana };
});
