/*
 * "Relatório de Vendas - Notas Fiscais" do ERP Diamante, agrupado por forma de pagamento (.xlsx de um dia).
 * Cada nota vem com Nota, Série (série = caixa: config CAIXAS[].serie), Cliente, Valor NF e Vl.Pgto.
 * Nota paga com duas formas aparece nas duas, cada uma com a sua parte em Vl.Pgto (é o que vale aqui).
 * Funções puras (navegador + Node), centavos inteiros. Testes em tests/notas.test.js.
 *
 * Usos: (1) vendas de cada forma por caixa no Conferir (quando falta o cupom, é o que o Diamante esperava);
 * (2) casar nota por nota com a Cielo (débito, crédito, PIX da maquininha) e o PIX Externo com o BB,
 * mostrando qual nota (nº e valor) ficou sem par e o que pode explicar.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Notas = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Forma escrita no relatório → chave usada no sistema (as mesmas do cupom em diamante.js)
  var FORMAS = {
    "DINHEIRO": "dinheiro", "CARTEIRA": "carteira", "CARTAO CREDITO": "credito", "CARTAO DEBITO": "debito",
    "PIX": "pix", "PIX EXTERNO": "pix_delivery", "PIX DELIVERY": "pix_delivery"
  };
  var ORDEM = ["dinheiro", "debito", "credito", "pix", "pix_delivery", "carteira"];
  var NOMES = { dinheiro: "Dinheiro", debito: "Débito", credito: "Crédito", pix: "PIX maquininha", pix_delivery: "PIX Externo", carteira: "Carteira (fiado)" };
  var NA_CIELO = ["debito", "credito", "pix"];

  function chave(t) {
    return String(t == null ? "" : t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  }
  function texto(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }
  function numero(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).trim().replace(/\s/g, "").replace(/^R\$/, "");
    if (/,\d{1,10}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    var n = Number(s);
    return s !== "" && isFinite(n) ? n : null;
  }
  function centavos(v) { var n = numero(v); return n === null ? null : Math.round(n * 100); }
  function brl(c) { return (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function vazio(v) { return v === null || v === undefined || texto(v) === ""; }

  var PARTICULAS = { DA: 1, DE: 1, DI: 1, DO: 1, DU: 1, DAS: 1, DOS: 1, E: 1 };
  // "MARIA APARECIDA DE CARVALHO" → "MARIA A." (igual ao diamante.js); "DIVERSOS1" (consumidor) → ""
  function abreviarCliente(nome) {
    var t = texto(nome);
    if (!t || /^DIVERSOS\d*$/i.test(t) || /^CONSUMIDOR/i.test(t)) return "";
    var partes = t.replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ").trim().split(/\s+/)
      .filter(function (p) { return p && p !== "-"; });
    if (!partes.length) return "";
    var primeiro = partes[0].toUpperCase().slice(0, 20);
    var resto = partes.slice(1).filter(function (p) { return !PARTICULAS[p.toUpperCase()]; });
    return resto.length ? primeiro + " " + resto[0].charAt(0).toUpperCase() + "." : primeiro;
  }

  var COLUNAS = { forma: ["formapagto", "formapagamento", "forma"], nota: ["nota", "nf", "numero"], serie: ["ser", "serie"],
    modelo: ["mod", "modelo"], cliente: ["cliente"], valor_nf: ["valornf", "valor"], pgto: ["vlpgto", "valorpgto", "pago", "vlpago"] };
  function acharCabecalho(linhas) {
    for (var i = 0; i < linhas.length && i < 100; i++) {
      var mapa = {};
      (linhas[i] || []).forEach(function (cel, col) {
        var k = chave(cel);
        Object.keys(COLUNAS).forEach(function (campo) {
          if (mapa[campo] === undefined && COLUNAS[campo].indexOf(k) >= 0) mapa[campo] = col;
        });
      });
      if (mapa.forma !== undefined && mapa.nota !== undefined && mapa.serie !== undefined && mapa.pgto !== undefined) return { linha: i, colunas: mapa };
    }
    return null;
  }

  // "Data Inicial : 11/12/2026 Data Final : 11/12/2026" → { inicio, fim } (ISO)
  function periodo(linhas, ate) {
    for (var i = 0; i < ate; i++) {
      var cels = linhas[i] || [];
      for (var j = 0; j < cels.length; j++) {
        var d = String(cels[j] == null ? "" : cels[j]).match(/(\d{2})\/(\d{2})\/(\d{4})/g);
        if (d && d.length >= 2 && /inicial/i.test(cels[j])) {
          var a = d[0].split("/"), b = d[1].split("/");
          return { inicio: a[2] + "-" + a[1] + "-" + a[0], fim: b[2] + "-" + b[1] + "-" + b[0] };
        }
      }
    }
    return null;
  }

  // Série da nota → id do caixa (CAIXAS[].serie, ou o terminal quando a série não está escrita)
  function caixaDaSerie(serie, caixas) {
    var s = String(serie == null ? "" : serie).trim().replace(/^0+(?=\d)/, "");
    var c = (caixas || []).filter(function (x) { return String(x.serie != null ? x.serie : x.terminal) === s; })[0];
    return c ? c.id : null;
  }

  /*
   * Linhas da planilha (Produtos.lerXlsx) → { data, notas, porForma, total, totalRelatorio, avisos, semCaixa }
   * notas = [{ nota, serie, caixa, forma, valor_nf_centavos, valor_centavos, cliente }]
   */
  function lerRelatorio(linhas, caixas) {
    var cab = acharCabecalho(linhas);
    if (!cab) throw new Error("Não achei as colunas \"Forma Pagto\", \"Nota\", \"Sér.\" e \"Vl.Pgto\". É o Relatório de Vendas - Notas Fiscais do Diamante, por forma de pagamento?");
    var per = periodo(linhas, cab.linha);
    if (!per) throw new Error("Não achei a data (Data Inicial e Data Final) no relatório.");
    if (per.inicio !== per.fim) throw new Error("O relatório é de mais de um dia (" + per.inicio.split("-").reverse().join("/") + " a " +
      per.fim.split("-").reverse().join("/") + "). No Diamante, gere o relatório de um dia só.");
    var c = cab.colunas, forma = null, formaTexto = "", notas = [], avisos = [], semCaixa = {}, totalRelatorio = null;
    var subtotais = {}, desconhecidas = {}, esperandoTotal = false;
    for (var i = cab.linha + 1; i < linhas.length; i++) {
      var l = linhas[i] || [];
      if (!l.some(function (x) { return !vazio(x); })) continue;
      var f = texto(l[c.forma]);
      if (f) {
        formaTexto = f.toUpperCase();
        forma = FORMAS[formaTexto] || null;
        if (!forma) desconhecidas[formaTexto] = true;
        continue;
      }
      if (l.some(function (x) { return /^totais?\s*:?$/i.test(texto(x)); })) { esperandoTotal = true; continue; }
      var pg = centavos(l[c.pgto]);
      if (esperandoTotal) { if (pg !== null) { totalRelatorio = pg; esperandoTotal = false; } continue; }
      var serie = texto(l[c.serie]), nota = numero(l[c.nota]);
      if (!serie) {
        // linha de subtotal da forma (a coluna "Nota" traz a soma dos números, sem sentido)
        if (pg !== null && formaTexto) subtotais[formaTexto] = (subtotais[formaTexto] || 0) + pg;
        continue;
      }
      if (nota === null || pg === null) continue;
      if (!forma) continue;
      var cx = caixaDaSerie(serie, caixas);
      if (!cx) semCaixa[serie] = (semCaixa[serie] || 0) + 1;
      notas.push({ nota: Math.round(nota), serie: serie, caixa: cx, forma: forma,
        valor_nf_centavos: centavos(l[c.valor_nf]), valor_centavos: pg, cliente: c.cliente !== undefined ? abreviarCliente(l[c.cliente]) : "" });
    }
    if (!notas.length) throw new Error("O relatório não tem nenhuma nota.");
    Object.keys(desconhecidas).forEach(function (k) { avisos.push("Forma de pagamento que o sistema não conhece: \"" + k + "\" (as notas dela ficaram de fora)."); });
    var porForma = somarPorForma(notas);
    Object.keys(subtotais).forEach(function (k) {
      var f = FORMAS[k];
      if (f && subtotais[k] !== porForma[f]) avisos.push("A soma das notas em " + NOMES[f] + " (" + brl(porForma[f]) + ") não bate com o subtotal do relatório (" + brl(subtotais[k]) + ").");
    });
    var total = notas.reduce(function (s, n) { return s + n.valor_centavos; }, 0);
    if (totalRelatorio !== null && totalRelatorio !== total && !Object.keys(desconhecidas).length) {
      avisos.push("A soma das notas (" + brl(total) + ") não bate com o total do relatório (" + brl(totalRelatorio) + ").");
    }
    Object.keys(semCaixa).forEach(function (s) {
      avisos.push(semCaixa[s] + (semCaixa[s] === 1 ? " nota" : " notas") + " da série " + s + ", que não é de nenhum caixa cadastrado (ficam só no total do dia).");
    });
    return { data: per.inicio, notas: notas, porForma: porForma, total: total, totalRelatorio: totalRelatorio, avisos: avisos };
  }

  function somarPorForma(notas) {
    var r = {};
    ORDEM.forEach(function (f) { r[f] = 0; });
    (notas || []).forEach(function (n) { r[n.forma] = (r[n.forma] || 0) + n.valor_centavos; });
    return r;
  }

  // { caixa1: { dinheiro, debito, ..., total, quantidade }, ... } (quantidade = notas diferentes)
  function totaisPorCaixa(notas) {
    var r = {}, vistas = {};
    (notas || []).forEach(function (n) {
      var k = n.caixa || "sem_caixa";
      var t = r[k] || (r[k] = Object.assign(somarPorForma([]), { total: 0, quantidade: 0 }));
      t[n.forma] = (t[n.forma] || 0) + n.valor_centavos;
      t.total += n.valor_centavos;
      var id = k + "/" + n.serie + "/" + n.nota;
      if (!vistas[id]) { vistas[id] = true; t.quantidade++; }
    });
    return r;
  }

  // "Cupom" só com as vendas por forma das notas de um caixa: serve onde o sistema espera um cupom (Cielo.compararComCupom)
  function cupomDasNotas(notas, caixa) {
    var t = totaisPorCaixa((notas || []).filter(function (n) { return n.caixa === caixa; }))[caixa];
    if (!t) return null;
    var formas = {};
    ORDEM.forEach(function (f) { formas[f] = { vendas: t[f] || 0, receb: 0 }; });
    return { formas: formas, fundo: 0, sangria: 0, devolucao: 0, recebimentos: [], sangrias: [], origem: "notas" };
  }

  /*
   * Cupom × relatório de notas: as vendas de cada forma do cupom do caixa devem ser iguais às das notas.
   * Devolve [{ forma, nome, cupom, notas, diferenca }] só das formas que não batem.
   */
  function compararComCupom(cupom, notas, caixa) {
    if (!cupom || !cupom.formas) return [];
    var t = totaisPorCaixa((notas || []).filter(function (n) { return n.caixa === caixa; }))[caixa] || somarPorForma([]);
    return ORDEM.map(function (f) {
      var vc = (cupom.formas[f] || {}).vendas || 0, vn = t[f] || 0;
      return { forma: f, nome: NOMES[f], cupom: vc, notas: vn, diferenca: vn - vc };
    }).filter(function (x) { return x.diferenca !== 0; });
  }

  function descNota(n) { return "nota " + n.nota + " de " + brl(n.valor_centavos) + (n.cliente ? " (" + n.cliente + ")" : ""); }
  function hora(h) { return String(h || "").slice(0, 5); }
  function descVenda(v) { return brl(v.valor_centavos) + " às " + hora(v.hora); }

  // Tira de "lista" o primeiro item com o valor e devolve ele (ou null)
  function tirar(lista, valor, teste) {
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].valor_centavos === valor && (!teste || teste(lista[i]))) return lista.splice(i, 1)[0];
    }
    return null;
  }
  // Par de itens da lista que soma "alvo" (ou null)
  function parQueSoma(lista, alvo) {
    for (var i = 0; i < lista.length; i++) {
      for (var j = i + 1; j < lista.length; j++) {
        if (lista[i].valor_centavos + lista[j].valor_centavos === alvo) return [lista[i], lista[j]];
      }
    }
    return null;
  }

  /*
   * Casa as notas de débito, crédito e PIX da maquininha de cada caixa com as vendas aprovadas da Cielo
   * do mesmo caixa e forma, pelo valor exato. O que sobra passa por explicações, na ordem:
   *  nota sem venda: outra forma no mesmo caixa, mesma forma no outro caixa, duas vendas que somam a nota,
   *                  venda não aprovada com o valor, PIX de cliente no BB (PIX caiu na chave);
   *  venda sem nota: recebimento (fiado pago no cartão/PIX) do cupom do caixa, duas notas pagas juntas.
   * p = { data, notas, vendas (Cielo, todas do dia), caixas: [{id}], caixaDaVenda: fn(venda) → id,
   *       cupons: { caixa: cupom } (opcional), bbTerceiros: [lançamentos pix_terceiro] (opcional) }
   * Devolve { caixas: { id: { forma: { notas, vendas, totalNotas, totalCielo, casadas, soNotas, soCielo } } },
   *           problemas: quantidade de notas/vendas sem par }
   * soNotas = [{ nota, explicacao }]; soCielo = [{ venda, explicacao }]
   */
  function casarComCielo(p) {
    var data = p.data, caixas = (p.caixas || []).map(function (c) { return c.id; });
    var aprovadas = (p.vendas || []).filter(function (v) { return v.data === data && v.aprovada; });
    var naoAprovadas = (p.vendas || []).filter(function (v) { return v.data === data && !v.aprovada; });
    var bb = (p.bbTerceiros || []).slice();
    var sobra = {};        // sobra[caixa][forma] = { notas: [], vendas: [] }
    var r = { caixas: {}, problemas: 0 };
    caixas.forEach(function (cx) {
      sobra[cx] = {}; r.caixas[cx] = {};
      NA_CIELO.forEach(function (f) {
        var ns = (p.notas || []).filter(function (n) { return n.caixa === cx && n.forma === f; })
          .sort(function (a, b) { return b.valor_centavos - a.valor_centavos; });
        var vs = aprovadas.filter(function (v) { return v.forma === f && p.caixaDaVenda(v) === cx; });
        var livres = vs.slice(), soN = [];
        ns.forEach(function (n) { if (!tirar(livres, n.valor_centavos)) soN.push(n); });
        sobra[cx][f] = { notas: soN, vendas: livres };
        r.caixas[cx][f] = {
          notas: ns.length, vendas: vs.length, casadas: ns.length - soN.length,
          totalNotas: ns.reduce(function (s, n) { return s + n.valor_centavos; }, 0),
          totalCielo: vs.reduce(function (s, v) { return s + v.valor_centavos; }, 0),
          soNotas: [], soCielo: []
        };
      });
    });
    // explicações: primeiro as que usam a sobra dos dois lados (não deixar a mesma venda explicar duas notas)
    caixas.forEach(function (cx) {
      NA_CIELO.forEach(function (f) {
        var s = sobra[cx][f], saida = r.caixas[cx][f];
        s.notas.slice().forEach(function (n) {
          var exp = null, v;
          // outra forma, mesmo caixa
          NA_CIELO.some(function (g) {
            if (g === f) return false;
            v = tirar(sobra[cx][g].vendas, n.valor_centavos);
            if (v) exp = { tipo: "forma_trocada", venda: v, texto: "Na Cielo passou como " + NOMES[g] + " (" + descVenda(v) + "), mas a nota está em " + NOMES[f] + "." };
            return !!v;
          });
          // mesma forma, outro caixa
          if (!exp) caixas.some(function (outro) {
            if (outro === cx) return false;
            v = tirar(sobra[outro][f].vendas, n.valor_centavos);
            if (v) exp = { tipo: "outro_caixa", venda: v, caixa: outro, texto: "Passou na máquina do outro caixa (" + descVenda(v) + ")." };
            return !!v;
          });
          // duas passadas na máquina que somam a nota
          if (!exp) {
            var par = parQueSoma(s.vendas, n.valor_centavos);
            if (par) {
              s.vendas.splice(s.vendas.indexOf(par[0]), 1); s.vendas.splice(s.vendas.indexOf(par[1]), 1);
              exp = { tipo: "duas_vezes", vendas: par, texto: "Foi pago em duas passadas na máquina: " + par.map(descVenda).join(" + ") + "." };
            }
          }
          if (!exp) {
            v = tirar(naoAprovadas.slice(), n.valor_centavos, function (x) { return x.forma === f && p.caixaDaVenda(x) === cx; });
            if (v) exp = { tipo: "nao_aprovada", venda: v, texto: "Na Cielo esse valor NÃO FOI APROVADO (" + descVenda(v) + "): o cliente pode ter pago de outro jeito." };
          }
          if (!exp && f === "pix") {
            v = tirar(bb, n.valor_centavos);
            if (v) exp = { tipo: "pix_chave", venda: v, texto: "Um PIX de cliente com esse valor caiu direto na conta (" + descVenda(v) + "): foi PIX na chave, não na maquininha." };
          }
          if (!exp) exp = { tipo: "nada", texto: "Não achei na Cielo nenhuma venda com esse valor." };
          saida.soNotas.push({ nota: n, explicacao: exp });
          r.problemas++;
        });
      });
    });
    caixas.forEach(function (cx) {
      var receb = ((p.cupons || {})[cx] || {}).recebimentos || [];
      var recLivres = receb.map(function (x) { return { valor_centavos: x.valor, forma: x.forma, nome: x.nome }; });
      NA_CIELO.forEach(function (f) {
        var s = sobra[cx][f], saida = r.caixas[cx][f];
        var notasLivres = s.notas.filter(function (n) {
          return !saida.soNotas.some(function (x) { return x.nota === n && x.explicacao.tipo !== "nada"; });
        });
        s.vendas.forEach(function (v) {
          var exp = null;
          var rec = tirar(recLivres, v.valor_centavos, function (x) { return x.forma === f; });
          if (rec) exp = { tipo: "recebimento", texto: "É o recebimento de fiado" + (rec.nome ? " de " + rec.nome : "") + " (está no cupom, não tem nota)." };
          if (!exp) {
            var par = parQueSoma(notasLivres, v.valor_centavos);
            if (par) exp = { tipo: "notas_juntas", texto: "Duas notas pagas juntas: " + par.map(descNota).join(" + ") + "." };
          }
          if (!exp) exp = { tipo: "nada", texto: "Não achei nota com esse valor: pode ser venda não registrada no Diamante (ou registrada em outra forma)." };
          if (exp.tipo !== "recebimento") r.problemas++;
          saida.soCielo.push({ venda: v, explicacao: exp });
        });
      });
    });
    return r;
  }

  /*
   * PIX Externo (PIX Delivery) das notas × PIX de clientes no BB, no dia (o BB não diz o caixa).
   * Valor exato primeiro, depois valor próximo (até R$ 2,00 ou 1%). O PIX do BB que sobra pode ser
   * recebimento de fiado do cupom (recebimentos em PIX Delivery).
   * Devolve { notas, casadas, proximos: [{ nota, bb, diferenca }], soNotas: [nota], soBB: [{ bb, recebimento }], totalNotas, totalBB }
   */
  function casarPixExterno(notas, bbTerceiros, recebimentos) {
    var ns = (notas || []).filter(function (n) { return n.forma === "pix_delivery"; })
      .sort(function (a, b) { return b.valor_centavos - a.valor_centavos; });
    var bb = (bbTerceiros || []).slice(), pend = [], proximos = [], soNotas = [], casadas = 0;
    ns.forEach(function (n) { if (tirar(bb, n.valor_centavos)) casadas++; else pend.push(n); });
    pend.forEach(function (n) {
      var lim = Math.max(200, Math.round(n.valor_centavos * 0.01)), melhor = -1, dif = Infinity;
      bb.forEach(function (l, k) {
        var d = Math.abs(l.valor_centavos - n.valor_centavos);
        if (d <= lim && d < dif) { melhor = k; dif = d; }
      });
      if (melhor >= 0) { var l = bb.splice(melhor, 1)[0]; proximos.push({ nota: n, bb: l, diferenca: l.valor_centavos - n.valor_centavos }); }
      else soNotas.push(n);
    });
    var rec = (recebimentos || []).filter(function (x) { return x.forma === "pix_delivery"; })
      .map(function (x) { return { valor_centavos: x.valor, nome: x.nome }; });
    var soBB = bb.map(function (l) { return { bb: l, recebimento: tirar(rec, l.valor_centavos) }; });
    return {
      notas: ns.length, casadas: casadas, proximos: proximos, soNotas: soNotas, soBB: soBB,
      totalNotas: ns.reduce(function (s, n) { return s + n.valor_centavos; }, 0),
      totalBB: (bbTerceiros || []).reduce(function (s, l) { return s + l.valor_centavos; }, 0)
    };
  }

  return {
    FORMAS: FORMAS, ORDEM: ORDEM, NOMES: NOMES,
    abreviarCliente: abreviarCliente,
    caixaDaSerie: caixaDaSerie,
    lerRelatorio: lerRelatorio,
    somarPorForma: somarPorForma,
    totaisPorCaixa: totaisPorCaixa,
    cupomDasNotas: cupomDasNotas,
    compararComCupom: compararComCupom,
    casarComCielo: casarComCielo,
    casarPixExterno: casarPixExterno,
    descNota: descNota
  };
});
