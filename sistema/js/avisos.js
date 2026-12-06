/*
 * Avisos no celular (lembrete da noite). Funções puras (navegador, Node e a função "avisos" do Supabase).
 * A função supabase/functions/avisos usa uma CÓPIA deste arquivo (o teste confere): mudou aqui, copie
 * para lá e publique a função de novo.
 *
 * Às 21h (horário do Piauí) a função junta a situação do dia e chama Avisos.lembrete. Sem pendência,
 * não manda nada (nada de notificação à toa).
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Avisos = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function data(t) { var p = String(t).split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function iso(d) {
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }
  function somarDias(t, n) { var d = data(t); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function domingo(t) { return data(t).getUTCDay() === 0; }
  function curta(t) { var p = String(t).split("-"); return p[2] + "/" + p[1]; }

  // Último dia de loja aberta antes de "hoje" (a loja fecha no domingo)
  function diaAnterior(hoje) {
    var d = somarDias(hoje, -1);
    while (domingo(d)) d = somarDias(d, -1);
    return d;
  }

  // Data de hoje no horário do Piauí (UTC−3, sem horário de verão)
  function hojePiaui(agora) {
    var d = new Date((agora ? new Date(agora) : new Date()).getTime() - 3 * 3600 * 1000);
    return iso(d);
  }

  function nomeCaixa(caixas, id) {
    for (var i = 0; i < (caixas || []).length; i++) if (caixas[i].id === id) return caixas[i].curto || caixas[i].nome || id;
    return id;
  }

  /*
   * s = { hoje: "AAAA-MM-DD", caixas: [{id, curto}], conferencias: [{data, tipo, caixa, pendente, criado_em}]
   *       (dos últimos dias), cieloAte: "AAAA-MM-DD" | null, bancoAte: "AAAA-MM-DD" | null, dias: 7 }
   * Devolve null (nada pendente) ou { titulo, corpo, itens: [texto], url }.
   */
  function lembrete(s) {
    var hoje = s.hoje, itens = [], dias = s.dias || 7, inicio = somarDias(hoje, -dias);
    var confs = (s.conferencias || []).filter(function (c) { return c.data >= inicio && c.data <= hoje; });

    // 1) Caixa aberto sem fechamento depois da abertura (hoje e nos últimos dias)
    var ultimo = {};
    confs.slice().sort(function (a, b) { return String(a.criado_em || "").localeCompare(String(b.criado_em || "")); })
      .forEach(function (c) { ultimo[c.data + "|" + c.caixa] = c; });
    Object.keys(ultimo).map(function (k) { return ultimo[k]; })
      .filter(function (c) { return c.tipo === "abertura"; })
      .sort(function (a, b) { return a.data.localeCompare(b.data) || a.caixa.localeCompare(b.caixa); })
      .forEach(function (c) {
        itens.push(nomeCaixa(s.caixas, c.caixa) + (c.data === hoje ? ": falta o fechamento de hoje" : " " + curta(c.data) + ": falta o fechamento"));
      });

    // 2) Fechamentos sem cupom (últimos dias)
    var semCupom = confs.filter(function (c) { return c.tipo === "fechamento" && c.pendente; })
      .sort(function (a, b) { return a.data.localeCompare(b.data) || a.caixa.localeCompare(b.caixa); });
    if (semCupom.length === 1) {
      itens.push(nomeCaixa(s.caixas, semCupom[0].caixa) + " " + curta(semCupom[0].data) + ": falta o cupom do Diamante");
    } else if (semCupom.length > 1) {
      itens.push(semCupom.length + " fechamentos sem cupom (" + semCupom.map(function (c) {
        return nomeCaixa(s.caixas, c.caixa) + " " + curta(c.data);
      }).join(", ") + ")");
    }

    // 3) Arquivos atrasados: a Cielo e o extrato deviam ter chegado até o último dia de loja aberta
    var ate = diaAnterior(hoje);
    if (s.cieloAte !== undefined && (!s.cieloAte || s.cieloAte < ate)) {
      itens.push(s.cieloAte ? "Vendas da Cielo enviadas só até " + curta(s.cieloAte) : "Vendas da Cielo ainda não enviadas");
    }
    if (s.bancoAte !== undefined && (!s.bancoAte || s.bancoAte < ate)) {
      itens.push(s.bancoAte ? "Extrato do BB enviado só até " + curta(s.bancoAte) : "Extrato do BB ainda não enviado");
    }

    if (!itens.length) return null;
    var fechamento = itens.some(function (t) { return /falta o fechamento/.test(t); });
    return {
      titulo: itens.length === 1 ? "Sistema Veneza: 1 pendência" : "Sistema Veneza: " + itens.length + " pendências",
      corpo: itens.join("\n"),
      itens: itens,
      url: fechamento ? "/sistema/#caixa" : "/sistema/#importar"
    };
  }

  return { lembrete: lembrete, hojePiaui: hojePiaui, diaAnterior: diaAnterior };
});
