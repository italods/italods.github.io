/*
 * Vendas antigas do SGC (o sistema da loja antes do Diamante, até set/2026) e a venda mês a mês de cada produto.
 * Funções puras (navegador + Node), com testes em tests/sgc.test.js. CÓPIA em supabase/functions/sgc-vendas/ (o teste confere).
 *
 * O relatório é o "Relatorio de Itens Vendidos Por Vendedor" do SGC, em PDF, um mês por relatório (o mesmo PDF pode ter
 * vários meses seguidos, cada um com o seu "Periodo Solicitado"). Cada linha da tabela:
 *   |7898331012570|AB MIST BOLO CHOCOMOUSSE EXTCREMOSO|UND | 14.500| 10,15| 147,18|
 * Codigo (código de barras; sem código de barras, o código interno do SGC), Descricao, Unid, Qtd (ponto = decimal,
 * 3 casas), Val. Medio e Val. Total (vírgula = decimal). Só entram relatórios de um mês inteiro (do dia 1 ao último dia).
 *
 * Produto do SGC = produto do Diamante pelo código de barras sem os zeros da frente (chave com 8 dígitos ou mais;
 * código curto é interno e não liga). Quando o mesmo mês existe nos dois, vale o Diamante (decisão do Italo).
 * Outubro/2026 foi a implantação do Diamante: mês incompleto nos dois sistemas.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Sgc = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  // Itens do pdf.js (str + posição) em linhas de texto, de cima para baixo (mesma ideia do cupom do Diamante)
  function textoDeItensPdf(itens) {
    var pedacos = (itens || []).filter(function (i) { return i && String(i.str || "").trim(); }).map(function (i) {
      return { x: +i.transform[4], y: +i.transform[5], s: String(i.str) };
    });
    pedacos.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var linhas = [];
    pedacos.forEach(function (p) {
      var l = null;
      for (var k = 0; k < linhas.length; k++) if (Math.abs(linhas[k].y - p.y) <= 3) { l = linhas[k]; break; }
      if (l) l.p.push(p); else linhas.push({ y: p.y, p: [p] });
    });
    return linhas.map(function (l) {
      return l.p.sort(function (a, b) { return a.x - b.x; }).map(function (p) { return p.s; }).join(" ").replace(/\s+/g, " ").trim();
    }).join("\n");
  }

  // Quantidade do SGC: "14.500" = 14,5 ("1.234,500" também é aceito)
  function quantidade(s) {
    var t = String(s || "").trim();
    if (!/^-?[\d.,]+$/.test(t)) return null;
    if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
    else { var p = t.split("."); if (p.length > 2) t = p.slice(0, -1).join("") + "." + p[p.length - 1]; }
    var n = Number(t);
    return isFinite(n) ? Math.round(n * 10000) / 10000 : null;
  }

  // Valor do SGC: "1.234,56" -> 123456 centavos
  function centavos(s) {
    var t = String(s || "").trim();
    if (!/^-?[\d.]*,\d{1,2}$|^-?\d+$/.test(t)) return null;
    var n = Number(t.replace(/\./g, "").replace(",", "."));
    return isFinite(n) ? Math.round(n * 100) : null;
  }

  function iso(d, m, a) { return a + "-" + m + "-" + d; }
  function ultimoDia(ano, mes) { return new Date(Date.UTC(+ano, +mes, 0)).getUTCDate(); }

  var RE_PERIODO = /Per[ií]odo\s+Solicitado\.*\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})\s*a\s*(\d{2})\/(\d{2})\/(\d{4})/i;
  var RE_ITEM = /^\|?\s*(\d{1,14})\s*\|\s*(.+?)\s*\|\s*([A-Za-z]{1,4})\s*\|\s*(-?[\d.,]+)\s*\|\s*(-?[\d.,]+)\s*\|\s*(-?[\d.,]+)\s*\|?\s*$/;

  /*
   * Lê o texto do PDF. Devolve { ehSgc, meses: [{ mes: "2026-08-01", itens: [{codigo, descricao, unidade, quantidade,
   * total_centavos}], vendido }], ignorados: [{ periodo, motivo, itens }], naoLidas: [até 5 linhas com "|" que não deram] }.
   * Mesmo código duas vezes no mês (duas unidades) soma numa linha só.
   */
  function lerRelatorio(texto) {
    var linhas = String(texto || "").split(/\r?\n/);
    var ehSgc = /Itens\s+Vendidos/i.test(texto) && RE_PERIODO.test(texto);
    var secoes = [], atual = null, naoLidas = [], porChave = {};
    linhas.forEach(function (bruta) {
      var l = bruta.trim();
      var p = l.match(RE_PERIODO);
      if (p) {
        var ini = iso(p[1], p[2], p[3]), fim = iso(p[4], p[5], p[6]);
        if (!atual || atual.inicio !== ini || atual.fim !== fim) {
          atual = porChave[ini + fim];
          if (!atual) { atual = { inicio: ini, fim: fim, itens: {} }; porChave[ini + fim] = atual; secoes.push(atual); }
        }
        return;
      }
      if (l.indexOf("|") < 0) return;
      var m = l.match(RE_ITEM);
      if (!m) {
        if (/\d/.test(l) && !/C[oó]digo\s*\|/i.test(l) && !/^[+\-|=\s]+$/.test(l) && naoLidas.length < 5) naoLidas.push(l.slice(0, 120));
        return;
      }
      var q = quantidade(m[4]), t = centavos(m[6]);
      if (q == null || t == null || !atual) { if (naoLidas.length < 5) naoLidas.push(l.slice(0, 120)); return; }
      var cod = m[1], it = atual.itens[cod];
      if (!it) it = atual.itens[cod] = { codigo: cod, descricao: m[2].replace(/\s+/g, " ").slice(0, 120), unidade: m[3].toUpperCase().slice(0, 6), quantidade: 0, total_centavos: 0 };
      else if (it.unidade.indexOf(m[3].toUpperCase()) < 0) it.unidade = (it.unidade + "/" + m[3].toUpperCase()).slice(0, 6);
      it.quantidade = Math.round((it.quantidade + q) * 10000) / 10000;
      it.total_centavos += t;
    });
    var meses = [], ignorados = [];
    secoes.forEach(function (s) {
      var itens = Object.keys(s.itens).map(function (k) { return s.itens[k]; });
      var a = s.inicio.split("-"), b = s.fim.split("-");
      var inteiro = a[2] === "01" && a[0] === b[0] && a[1] === b[1] && +b[2] === ultimoDia(b[0], b[1]);
      if (!itens.length) return;
      if (!inteiro) { ignorados.push({ periodo: s.inicio + " a " + s.fim, motivo: "não é um mês inteiro", itens: itens.length }); return; }
      meses.push({ mes: a[0] + "-" + a[1] + "-01", itens: itens, vendido: itens.reduce(function (x, i) { return x + i.total_centavos; }, 0) });
    });
    return { ehSgc: ehSgc, meses: meses, ignorados: ignorados, naoLidas: naoLidas };
  }

  // Chave de ligação SGC × Diamante: código de barras sem os zeros da frente, com 8 dígitos ou mais
  function chave(codigo) {
    var c = String(codigo || "").replace(/\D/g, "").replace(/^0+/, "");
    return c.length >= 8 ? c : null;
  }

  function nomeMes(mes) {          // "2026-08-01" -> "ago/26"
    var p = String(mes || "").split("-");
    return p.length < 2 ? String(mes || "") : MESES[+p[1] - 1] + "/" + p[0].slice(2);
  }
  function mesCurto(mes) { return String(mes || "").slice(0, 7); }

  /*
   * Linha do tempo de um produto. h = { meses_sgc, meses_diamante, sgc: [{mes, q, t}], diamante: [{mes, q, t}], chave }.
   * Devolve { meses: [{ mes, fonte: "sgc"|"diamante", quantidade, total_centavos }] (0 = mês importado sem venda),
   * ultimaVenda, mediaSgc (por mês, nos meses do SGC), vendeuDiamante, vendeuSgc, situacao: { tipo, texto } }.
   */
  function historico(h) {
    h = h || {};
    var porMes = {};
    function por(lista) { var o = {}; (lista || []).forEach(function (x) { o[mesCurto(x.mes)] = x; }); return o; }
    var s = por(h.sgc), d = por(h.diamante);
    (h.meses_sgc || []).forEach(function (m) { porMes[mesCurto(m)] = "sgc"; });
    (h.meses_diamante || []).forEach(function (m) { porMes[mesCurto(m)] = "diamante"; });   // o Diamante vale mais
    var meses = Object.keys(porMes).sort().map(function (k) {
      var x = porMes[k] === "diamante" ? d[k] : s[k];
      return { mes: k + "-01", fonte: porMes[k], quantidade: x ? Number(x.q) || 0 : 0, total_centavos: x ? Number(x.t) || 0 : 0 };
    });
    var ultima = null, somaSgc = 0, nSgc = 0, vendeuD = false, vendeuS = false;
    meses.forEach(function (m) {
      if (m.quantidade > 0 || m.total_centavos > 0) { ultima = m.mes; if (m.fonte === "diamante") vendeuD = true; else vendeuS = true; }
      if (m.fonte === "sgc") { somaSgc += m.quantidade; nSgc++; }
    });
    var media = nSgc ? Math.round(somaSgc / nSgc * 100) / 100 : null;
    var r = { meses: meses, ultimaVenda: ultima, mediaSgc: media, vendeuDiamante: vendeuD, vendeuSgc: vendeuS };
    r.situacao = situacao(r, h.chave !== undefined && h.chave === null, meses.filter(function (m) { return m.fonte === "sgc"; }));
    return r;
  }

  function numeroBR(n) { return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }

  function situacao(r, semCodigo, mesesSgc) {
    if (r.vendeuDiamante) return { tipo: "vendendo", texto: "Vendendo no Diamante" };
    if (r.vendeuSgc) {
      var comVenda = mesesSgc.filter(function (m) { return m.quantidade > 0; }).length;
      return { tipo: "vendia", texto: "Vendia no SGC: última venda " + nomeMes(r.ultimaVenda) + ", vendeu em " + comVenda + " de " +
        mesesSgc.length + " meses (média " + numeroBR(r.mediaSgc) + " por mês)" };
    }
    if (semCodigo) return { tipo: "sem_codigo", texto: "Sem código de barras: não dá para achar no SGC" };
    if (!mesesSgc.length) return { tipo: "sem_venda", texto: "Sem venda no Diamante (SGC ainda não importado)" };
    return { tipo: "sem_venda", texto: "Sem venda no SGC (" + nomeMes(mesesSgc[0].mes) + " a " + nomeMes(mesesSgc[mesesSgc.length - 1].mes) +
      ") nem no Diamante" };
  }

  /*
   * Planilha do comparativo (CSV com ";" e vírgula decimal, abre no Excel). c = resposta de vendas_comparativo:
   * { meses_sgc, meses_diamante, produtos: [[codigo, chave, descricao, unidade, estoque, preco_centavos, {mes: q} sgc,
   *   {mes: q} diamante]], so_sgc: [[codigo_sgc, descricao, unidade, {mes: q}]] }. Um produto por linha, um mês por coluna.
   */
  function comparativoCsv(c) {
    c = c || {};
    var ms = (c.meses_sgc || []).map(mesCurto), md = (c.meses_diamante || []).map(mesCurto);
    var colunas = ms.filter(function (m) { return md.indexOf(m) < 0; }).map(function (m) { return { m: m, f: "sgc" }; })
      .concat(md.map(function (m) { return { m: m, f: "diamante" }; }))
      .sort(function (a, b) { return a.m < b.m ? -1 : 1; });
    function cel(v) {
      if (v == null) return "";
      if (typeof v === "number") return String(Math.round(v * 1000) / 1000).replace(".", ",");
      var s = String(v);
      return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var cab = ["Código", "Código de barras", "Descrição", "Unid.", "Estoque", "Preço"].concat(colunas.map(function (x) {
      return nomeMes(x.m + "-01") + (x.f === "sgc" ? " (SGC)" : "");
    })).concat(["Média SGC por mês", "Última venda", "Situação"]);
    var linhas = [cab.join(";")];
    function linha(base, sgc, dia, semCodigo) {
      var h = historico({ meses_sgc: ms, meses_diamante: md, chave: semCodigo ? null : "x",
        sgc: Object.keys(sgc || {}).map(function (k) { return { mes: k, q: sgc[k] }; }),
        diamante: Object.keys(dia || {}).map(function (k) { return { mes: k, q: dia[k] }; }) });
      var por = {}; h.meses.forEach(function (m) { por[mesCurto(m.mes)] = m.quantidade; });
      return base.concat(colunas.map(function (x) { return por[x.m] || 0; }))
        .concat([h.mediaSgc, h.ultimaVenda ? nomeMes(h.ultimaVenda) : "", h.situacao.texto]).map(cel).join(";");
    }
    (c.produtos || []).forEach(function (p) {
      linhas.push(linha([p[0], p[1] || "", p[2], p[3] || "", p[4] == null ? null : Number(p[4]), p[5] == null ? null : p[5] / 100], p[6], p[7], !p[1]));
    });
    (c.so_sgc || []).forEach(function (p) {
      var l = linha(["", p[0], p[1], p[2] || "", null, null], p[3], null, false);
      linhas.push(l.replace(/;[^;]*$/, ";" + cel("Só no SGC (não achado no cadastro do Diamante)")));
    });
    return "\ufeff" + linhas.join("\r\n") + "\r\n";
  }

  return { textoDeItensPdf: textoDeItensPdf, quantidade: quantidade, centavos: centavos, lerRelatorio: lerRelatorio, chave: chave,
    nomeMes: nomeMes, historico: historico, comparativoCsv: comparativoCsv };
});
