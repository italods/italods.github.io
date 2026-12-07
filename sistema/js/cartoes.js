/*
 * Área "Cartões": conciliação dos recebíveis da Cielo (taxa, prazo, vendas sem pagamento, repasse no BB)
 * e cadastro das taxas do contrato. As taxas ficam só no banco (nunca no código); na tela "1,23%".
 */
(function () {
  "use strict";
  var RC = window.Recebiveis, CI = window.Cielo;
  var u = null;
  var taxas = [];
  var previa = null;

  var MODALIDADES = { debito: "Débito", credito: "Crédito à vista", parcelado: "Crédito parcelado", pix: "PIX", outro: "Outros lançamentos" };
  var BANDEIRAS = ["visa", "mastercard", "elo", "amex", "diners", "hipercard"];
  var NOME_BANDEIRA = { visa: "Visa", mastercard: "Mastercard", elo: "Elo", amex: "Amex", diners: "Diners", hipercard: "Hipercard", "*": "Todas" };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }
  function brl(c) { return u.brl(c); }

  /* ------------------------------ Importar ------------------------------ */

  function lerArquivo(arquivo) {
    u.limparErro();
    if (!arquivo) return;
    arquivo.arrayBuffer().then(function (buf) {
      var r = RC.lerCsv(CI.decodificar(buf));
      if (r.erros.length) throw new Error(r.erros.join(" "));
      if (!r.lancamentos.length) throw new Error("O relatório não tem nenhum lançamento.");
      previa = { nome: arquivo.name, leitura: r };
      desenharPrevia();
    }).catch(function (e) { previa = null; desenharPrevia(); u.mostrarErro({ message: e.message || "Não consegui ler o relatório." }); });
  }

  function desenharPrevia() {
    var el = $("rec-previa");
    if (!previa) { el.hidden = true; el.innerHTML = ""; return; }
    var r = previa.leitura, tot = RC.conferirTotalizador(r), s = RC.resumo(r.lancamentos, taxas);
    var periodo = r.de === r.ate ? u.dataBR(r.de) : u.dataBR(r.de) + " a " + u.dataBR(r.ate);
    el.innerHTML = '<h3 class="mini">Prévia: ' + esc(previa.nome) + "</h3>" +
      '<p class="mini">Pagamentos de <strong>' + esc(periodo) + "</strong> · " + r.lancamentos.length + " lançamentos · bruto " +
      brl(s.total.bruto) + " · taxas " + brl(s.total.taxa) + " · líquido " + brl(s.total.liquido) + "</p>" +
      '<p class="' + (tot.ok === false ? "msg-erro" : tot.ok ? "msg-ok" : "suave mini") + '">' + esc(tot.texto) + "</p>" +
      (taxas.length ? "" : '<p class="msg-aviso">Nenhuma taxa cadastrada ainda: cadastre na aba Taxas para conferir.</p>') +
      '<div class="acoes"><button type="button" class="botao" id="rec-cancelar">Cancelar</button>' +
      '<button type="button" class="botao primario" id="rec-gravar">Gravar no sistema</button></div>';
    el.hidden = false;
  }

  function gravar() {
    var b = $("rec-gravar");
    u.ocupado(b, true, "Gravando…");
    u.db.importarRecebiveis(previa.leitura.lancamentos).then(function (r) {
      u.toast(r.novas + (r.novas === 1 ? " lançamento novo gravado" : " lançamentos novos gravados") +
        (r.repetidas ? "; " + r.repetidas + " já estavam no sistema" : "") + ".");
      var de = previa.leitura.de, ate = previa.leitura.ate;
      previa = null; desenharPrevia();
      // mostra o período importado
      if (de < $("rec-de").value || ate > $("rec-ate").value) {
        $("rec-de").value = de < $("rec-de").value ? de : $("rec-de").value;
        $("rec-ate").value = ate > $("rec-ate").value ? ate : $("rec-ate").value;
        periodoAtual = "personalizado"; desenharPeriodos();
      }
      return conciliar();
    }, function (e) { u.ocupado(b, false); u.mostrarErro(e); });
  }

  /* ------------------------------ Conciliação ------------------------------ */

  function tabela(cab, linhas, classe) {
    return linhas.length ? '<div class="tabela-rolagem"><table class="tabela-inv ' + (classe || "") + '"><thead><tr>' +
      cab.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" + linhas.join("") + "</tbody></table></div>"
      : '<p class="suave mini">Nada.</p>';
  }

  var periodoAtual = "mes", repDias = {}, diaAberto = null, ultimo = null;

  function desenharPeriodos() {
    $("rec-periodos").innerHTML = window.Formatos.PERIODOS.map(function (p) {
      var on = p[0] === periodoAtual;
      return '<button type="button" class="vendas-filtro" role="radio" aria-checked="' + on + '" aria-pressed="' + on + '" data-periodo="' + p[0] + '">' + esc(p[1]) + "</button>";
    }).join("");
    $("rec-datas").hidden = periodoAtual !== "personalizado";
  }

  function escolherPeriodo(chave) {
    periodoAtual = chave;
    if (chave !== "personalizado") {
      var p = window.Formatos.periodo(chave, u.hojeISO());
      $("rec-de").value = p.de; $("rec-ate").value = p.ate;
    }
    desenharPeriodos();
    diaAberto = null;
    return conciliar();
  }

  function conciliar() {
    var de = $("rec-de").value, ate = $("rec-ate").value, el = $("rec-conteudo");
    if (!de || !ate || de > ate) { el.innerHTML = '<p class="msg-erro">Escolha um período válido.</p>'; return Promise.resolve(); }
    el.innerHTML = '<p class="suave mini">Carregando…</p>';
    // vendas de até 40 dias antes (o pagamento pode ser de venda antiga)
    var antes = window.Feriados.somarDias(de, -40);
    return Promise.all([u.db.listarRecebiveis({ de: de, ate: ate }), u.db.listarTaxas(),
      u.db.listarBanco({ de: de, ate: ate }), u.db.listarCielo({ de: antes, ate: ate })]).then(function (r) {
      taxas = r[1] || [];
      ultimo = [RC.corrigirPix(r[0] || []), r[2] || [], r[3] || [], de, ate];
      desenhar.apply(null, ultimo);
    }, function (e) { el.innerHTML = '<p class="msg-erro">Não foi possível carregar (' + esc(e.message) + ").</p>"; });
  }

  function textoDif(v) { return v > 0 ? brl(v) + " a mais no BB" : "faltou " + brl(-v); }

  function detalheDia(d) {
    if (!d) return "";
    var linhas = '<div class="linha-info"><span>Cartões: Cielo pagou</span><strong>' + brl(d.esperado) + "</strong></div>" +
      '<div class="linha-info"><span>Caiu no BB ("CIELO S.A")</span><strong>' + (d.recebido ? brl(d.recebido) : "—") + "</strong></div>";
    if (d.recebido && d.diferenca) linhas += '<div class="linha-info"><span class="texto-falta">Cartões</span><strong class="texto-falta">' + textoDif(d.diferenca) + "</strong></div>";
    linhas += '<div class="linha-info"><span>PIX: Cielo pagou' + (d.pixQtd ? " (" + d.pixQtd + ")" : "") + '</span><strong>' + (d.pixEsperado ? brl(d.pixEsperado) : "—") + "</strong></div>" +
      '<div class="linha-info"><span>PIX que caíram no BB</span><strong>' + (d.pixRecebido ? brl(d.pixRecebido) : "—") + "</strong></div>";
    if (d.pixRecebido && d.pixDiferenca) linhas += '<div class="linha-info"><span class="texto-falta">PIX</span><strong class="texto-falta">' + textoDif(d.pixDiferenca) + "</strong></div>";
    if (d.situacao === "sem_extrato") linhas += '<p class="suave mini">O extrato do BB desse dia ainda não foi enviado.</p>';
    return '<div class="rec-dia"><h3>' + esc(["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(d.data + "T12:00:00Z").getUTCDay()] + ", ") + esc(u.dataBR(d.data)) + "</h3>" + linhas + "</div>";
  }

  function desenhar(lanc, banco, vendas, de, ate) {
    var el = $("rec-conteudo");
    if (!lanc.length) { el.innerHTML = '<div class="bloco"><p class="vazio">Ainda não há recebíveis neste período. Toque em "Enviar recebíveis".</p></div>'; return; }
    var s = RC.resumo(lanc, taxas);
    var difTaxa = s.total.taxa - s.total.esperada;
    var rep = RC.repassePorDia(lanc, banco);
    repDias = {};
    rep.forEach(function (d) { repDias[d.data] = d; });
    var comExtrato = rep.filter(function (d) { return d.situacao !== "sem_extrato"; });
    var bateram = comExtrato.filter(function (d) { return d.situacao === "bateu"; }).length;
    var problemas = comExtrato.length - bateram;
    var html = '<div class="kpis rec-kpis">' +
      '<div class="kpi"><span class="kpi-rotulo">Cielo pagou (líquido)</span><span class="kpi-valor">' + brl(s.total.liquido) + '</span><span class="kpi-sub">bruto ' + brl(s.total.bruto) + "</span></div>" +
      '<div class="kpi"><span class="kpi-rotulo">Taxas pagas</span><span class="kpi-valor">' + brl(s.total.taxa) + '</span><span class="kpi-sub">' + RC.mostrarTaxaEfetiva(s.total.taxa, s.total.bruto) + " do vendido</span></div>" +
      '<div class="kpi' + (!taxas.length ? "" : difTaxa > 0 ? " kpi-ruim" : " kpi-bom") + '"><span class="kpi-rotulo">Taxas do contrato</span><span class="kpi-valor">' +
        (!taxas.length ? "Sem taxas" : difTaxa > 0 ? brl(difTaxa) + " a mais" : "Certas ✓") + '</span><span class="kpi-sub">' +
        (!taxas.length ? '<a href="#cartoes-taxas">cadastrar</a>' : difTaxa > 0 ? "a Cielo cobrou acima do contrato" : difTaxa < 0 ? "cobraram " + brl(-difTaxa) + " a menos" : "igual ao contrato") + "</span></div>" +
      '<div class="kpi' + (problemas ? " kpi-ruim" : comExtrato.length ? " kpi-bom" : "") + '"><span class="kpi-rotulo">Caiu no BB</span><span class="kpi-valor">' +
        (comExtrato.length ? bateram + " de " + comExtrato.length + " dias" : "—") + '</span><span class="kpi-sub">' +
        (!comExtrato.length ? "envie o extrato do BB" : problemas ? problemas + (problemas === 1 ? " dia com diferença" : " dias com diferença") : "todos bateram") + "</span></div></div>";

    // calendário
    var cal = RC.calendario(rep, de, ate);
    html += '<div class="bloco"><h2>Caiu no Banco do Brasil</h2><p class="suave mini">Toque num dia para ver o que a Cielo pagou e o que caiu no BB (cartões e PIX).</p>' +
      '<div class="rec-cal" role="grid"><div class="rec-cab">S</div><div class="rec-cab">T</div><div class="rec-cab">Q</div><div class="rec-cab">Q</div><div class="rec-cab">S</div><div class="rec-cab">S</div><div class="rec-cab">D</div>' +
      cal.map(function (sem) {
        return sem.map(function (c) {
          if (!c) return '<div class="rec-d fora"></div>';
          var rot = { bateu: "bateu", falta: "faltou dinheiro", sobra: "caiu a mais", sem_extrato: "falta o extrato", vazio: "nada a receber" }[c.situacao];
          return '<button type="button" class="rec-d ' + c.situacao + (c.data === diaAberto ? " aberto" : "") + '" data-dia="' + c.data + '" aria-label="' +
            esc(u.dataBR(c.data) + ": " + rot) + '"' + (c.situacao === "vazio" ? " disabled" : "") + ">" + (c.dia === 1 && de.slice(0, 7) !== ate.slice(0, 7) ? "<small>" + c.data.slice(5, 7) + "/</small>" : "") + c.dia + "</button>";
        }).join("");
      }).join("") + "</div>" +
      '<div class="rec-leg"><span><i class="bateu"></i>bateu</span><span><i class="falta"></i>diferença</span><span><i class="sem_extrato"></i>falta o extrato</span></div>' +
      '<div id="rec-dia">' + (diaAberto && repDias[diaAberto] ? detalheDia(repDias[diaAberto]) : "") + "</div></div>";

    // para olhar
    var alertas = s.alertas;
    var cob = { de: lanc.reduce(function (m, l) { return !m || l.data_pagamento < m ? l.data_pagamento : m; }, ""),
      ate: lanc.reduce(function (m, l) { return l.data_pagamento > m ? l.data_pagamento : m; }, "") };
    var sem = vendas.length ? RC.vendasSemPagamento(vendas, lanc, taxas, u.hojeISO(), null, cob) : null;
    html += '<div class="bloco"><h2>Para olhar</h2>';
    html += '<details class="rec-olhar"' + (alertas.length ? "" : "") + '><summary><span>Taxa acima do contrato, atraso ou cobrança</span><span class="etiqueta' + (alertas.length ? " sit-falta" : " ok") + '">' +
      (alertas.length ? alertas.length : "nenhum") + "</span></summary>" +
      (alertas.length ? tabela(["Pagamento", "Lançamento", "O que houve"], alertas.map(function (a) {
        var l = a.lancamento, c = a.conferencia, txt = [];
        if (c.situacao === "taxa_maior") txt.push("taxa " + brl(l.taxa) + ", o contrato dá " + brl(c.taxaEsperada) + " (" + RC.mostrarTaxa(c.taxaContrato) + ")");
        if (c.situacao === "sem_taxa") txt.push("sem taxa cadastrada para " + (MODALIDADES[l.modalidade] || l.modalidade) + " " + (l.bandeira || ""));
        if (c.atraso > 0) txt.push("pago " + c.atraso + (c.atraso === 1 ? " dia útil" : " dias úteis") + " depois do prazo (" + u.dataBR(c.prazoEsperado) + ")");
        if (c.situacao === "outro") txt.push("cobrança: " + (l.tipo || l.descricao || "lançamento") + " " + brl(l.valor_bruto));
        return "<tr><td>" + esc(u.dataBR(l.data_pagamento)) + "</td><td>" + esc((MODALIDADES[l.modalidade] || l.modalidade) + " " + (l.bandeira || "") +
          (l.data_venda ? " · venda " + u.dataBR(l.data_venda) + (l.hora_venda ? " " + u.horaCurta(l.hora_venda) : "") : "") + " · " + brl(l.valor_bruto)) +
          "</td><td>" + esc(txt.join("; ")) + "</td></tr>";
      })) : '<p class="msg-ok">Taxas iguais às do contrato e pagamentos no prazo.</p>') + "</details>";
    html += '<details class="rec-olhar"><summary><span>Vendas sem pagamento</span><span class="etiqueta' + (sem && sem.length ? " sit-pendente" : sem ? " ok" : "") + '">' +
      (sem ? (sem.length || "nenhuma") : "sem vendas") + "</span></summary>" +
      '<p class="suave mini">Vendas aprovadas na Cielo cujo pagamento deveria ter caído entre ' + esc(u.dataBR(cob.de)) + " e " + esc(u.dataBR(cob.ate)) + " e não aparecem nos recebíveis.</p>" +
      (!sem ? '<p class="suave mini">Envie as vendas da Cielo (Enviar arquivo) para conferir.</p>' : sem.length ? tabela(["Venda", "Valor", "Deveria pagar", "Pagas"], sem.map(function (x) {
        var v = x.venda;
        return "<tr><td>" + esc(u.dataBR(v.data) + " " + u.horaCurta(v.hora) + " · " + (MODALIDADES[v.forma] || v.forma) + " " + (v.bandeira || "")) + "</td><td>" +
          brl(v.valor_centavos) + "</td><td>" + esc(u.dataBR(x.prazo)) + "</td><td>" + x.pagas + "/" + x.parcelas + "</td></tr>";
      })) : '<p class="msg-ok">Todas as vendas do período foram pagas.</p>') + "</details>";
    html += '<details class="rec-olhar"><summary><span>Por forma de pagamento</span><span class="etiqueta">ver</span></summary>' +
      tabela(["Forma", "Bruto", "Taxa", "Efetiva"], Object.keys(MODALIDADES).filter(function (k) { return s.por[k]; }).map(function (k) {
        var m = s.por[k], dif = m.taxa - m.esperada;
        return "<tr><td>" + esc(MODALIDADES[k]) + '<br><small class="suave">' + m.qtd + (m.qtd === 1 ? " lançamento" : " lançamentos") + "</small></td><td>" +
          brl(m.bruto) + "</td><td>" + brl(m.taxa) + (k !== "outro" && dif ? '<br><small class="msg-erro">contrato ' + brl(m.esperada) + "</small>" : "") +
          "</td><td>" + (k === "outro" ? "—" : RC.mostrarTaxaEfetiva(m.taxa, m.bruto)) + "</td></tr>";
      }), "tabela-numeros") + "</details></div>";
    el.innerHTML = html;
  }

  /* ------------------------------ Taxas ------------------------------ */

  function ordenarTaxas(lista) {
    var ordem = { debito: 1, credito: 2, parcelado: 3, pix: 4 };
    return lista.slice().sort(function (a, b) {
      return (ordem[a.modalidade] - ordem[b.modalidade]) || String(a.bandeira).localeCompare(String(b.bandeira)) || (a.parcelas - b.parcelas);
    });
  }

  function desenharTaxas() {
    var el = $("taxas-lista");
    if (!taxas.length) {
      el.innerHTML = '<p class="vazio">Nenhuma taxa cadastrada. Inclua abaixo (as taxas ficam só no banco do sistema).</p>';
      return;
    }
    el.innerHTML = tabela(["Forma", "Taxa", "Prazo", ""], ordenarTaxas(taxas).map(function (t) {
      return '<tr data-id="' + esc(t.id) + '"><td>' + esc(MODALIDADES[t.modalidade]) + '<br><small class="suave">' + esc(NOME_BANDEIRA[t.bandeira] || t.bandeira) +
        (t.modalidade === "parcelado" ? " · " + t.parcelas + "x" : "") + '</small></td><td><input type="text" inputmode="decimal" class="taxa-campo" data-taxa="' + esc(t.id) +
        '" value="' + esc(RC.mostrarTaxa(t.taxa)) + '" aria-label="Taxa" /></td><td><input type="number" min="0" max="60" class="prazo-campo" data-prazo="' + esc(t.id) +
        '" value="' + t.prazo_dias_uteis + '" aria-label="Prazo em dias úteis" /></td><td><button type="button" class="botao pequeno perigo" data-apagar-taxa="' + esc(t.id) +
        '" aria-label="Apagar taxa">×</button></td></tr>';
    }), "tabela-taxas");
  }

  var periodoTaxas = "mes", lancTaxas = [];

  function desenharPeriodosTaxas() {
    $("taxas-periodos").innerHTML = window.Formatos.PERIODOS.map(function (p) {
      var on = p[0] === periodoTaxas;
      return '<button type="button" class="vendas-filtro" role="radio" aria-checked="' + on + '" aria-pressed="' + on + '" data-periodo-taxas="' + p[0] + '">' + esc(p[1]) + "</button>";
    }).join("");
    $("taxas-datas").hidden = periodoTaxas !== "personalizado";
  }

  function carregarTaxas() {
    var de = $("taxas-de").value, ate = $("taxas-ate").value;
    return Promise.all([u.db.listarTaxas(), de && ate && de <= ate ? u.db.listarRecebiveis({ de: de, ate: ate }) : Promise.resolve([])]).then(function (r) {
      taxas = r[0] || []; lancTaxas = RC.corrigirPix(r[1] || []);
      desenharUsoTaxas(); desenharQuadroTaxas(); desenharTaxas();
    }, function (e) {
      $("taxas-uso").innerHTML = '<p class="msg-erro">Não foi possível carregar (' + esc(e.message) + ").</p>";
    });
  }

  function nomeGrupo(x) {
    return (x.modalidade === "pix" ? "PIX" : (MODALIDADES[x.modalidade] || x.modalidade).replace(" à vista", "").replace("Crédito parcelado", "Parcelado") + " " +
      (NOME_BANDEIRA[x.bandeira] || x.nomeBandeira || x.bandeira));
  }

  function desenharUsoTaxas() {
    var el = $("taxas-uso"), uso = RC.usoTaxas(lancTaxas, taxas);
    if (!uso.length) { el.innerHTML = '<div class="bloco"><p class="vazio">Nenhum recebível neste período. Envie os recebíveis na aba Conciliação.</p></div>'; return; }
    var tot = uso.reduce(function (s, x) { s.taxa += x.taxa; s.bruto += x.bruto; s.esp += x.esperada; return s; }, { taxa: 0, bruto: 0, esp: 0 });
    var dif = tot.taxa - tot.esp, maior = uso[0].taxa || 1;
    var html = '<div class="kpis">' +
      '<div class="kpi"><span class="kpi-rotulo">Taxas pagas</span><span class="kpi-valor">' + brl(tot.taxa) + '</span><span class="kpi-sub">' + RC.mostrarTaxaEfetiva(tot.taxa, tot.bruto) + " do vendido</span></div>" +
      '<div class="kpi' + (!taxas.length ? "" : dif > 0 ? " kpi-ruim" : " kpi-bom") + '"><span class="kpi-rotulo">Igual ao contrato?</span><span class="kpi-valor">' +
        (!taxas.length ? "Sem taxas" : dif > 0 ? brl(dif) + " a mais" : "Sim ✓") + '</span><span class="kpi-sub">' +
        (!taxas.length ? "cadastre o contrato abaixo" : dif > 0 ? "a Cielo cobrou acima do contrato" : "a Cielo cobrou certo") + "</span></div></div>";
    html += '<div class="bloco"><h2>Para onde foram as taxas</h2>' + uso.map(function (x) {
      var ruim = x.taxa > x.esperada;
      return '<div class="taxa-uso"><div class="linha-info"><span>' + esc(nomeGrupo(x)) + " · " + RC.mostrarTaxaEfetiva(x.taxa, x.bruto) +
        '<br><small class="suave">' + x.qtd + (x.qtd === 1 ? " venda" : " vendas") + (ruim ? ' · <span class="texto-falta">contrato: ' + brl(x.esperada) + "</span>" : "") +
        "</small></span><strong>" + brl(x.taxa) + '</strong></div><div class="taxa-barra" aria-hidden="true"><i style="width:' + Math.max(2, Math.round(x.taxa * 100 / maior)) + '%"></i></div></div>';
    }).join("") + dica(uso) + "</div>";
    el.innerHTML = html;
  }

  // Dica: a mesma forma custando mais numa bandeira do que nas outras
  function dica(uso) {
    var deb = uso.filter(function (x) { return x.modalidade === "debito" && x.bruto > 0; });
    if (deb.length < 2) return "";
    deb.sort(function (a, b) { return b.taxa / b.bruto - a.taxa / a.bruto; });
    var caro = deb[0], barato = deb[deb.length - 1];
    if (caro.taxa / caro.bruto - barato.taxa / barato.bruto < 0.002) return "";
    return '<p class="suave mini">Dica: débito ' + esc(NOME_BANDEIRA[caro.bandeira] || caro.bandeira) + " custa " + RC.mostrarTaxaEfetiva(caro.taxa, caro.bruto) +
      ", mais que " + esc(NOME_BANDEIRA[barato.bandeira] || barato.bandeira) + " (" + RC.mostrarTaxaEfetiva(barato.taxa, barato.bruto) + ").</p>";
  }

  function desenharQuadroTaxas() {
    var el = $("taxas-quadro");
    if (!taxas.length) { el.innerHTML = '<p class="vazio">Nenhuma taxa cadastrada. Inclua abaixo.</p>'; return; }
    var q = RC.quadroTaxas(taxas, RC.usoTaxas(lancTaxas, taxas));
    function cel(t) {
      return t ? '<td><input type="text" inputmode="decimal" class="taxa-campo" data-taxa="' + esc(t.id) + '" value="' + esc(RC.mostrarTaxa(t.taxa)) + '" aria-label="Taxa" /></td>' : '<td class="suave">—</td>';
    }
    function linha(l) { return "<tr><th scope=\"row\">" + esc(l.rotulo) + "</th>" + l.celulas.map(cel).join("") + "</tr>"; }
    var poucas = q.linhas.filter(function (l) { return l.modalidade !== "parcelado" || l.parcelas <= 3; });
    var resto = q.linhas.filter(function (l) { return l.modalidade === "parcelado" && l.parcelas > 3; });
    var cab = "<tr><th></th>" + q.bandeiras.map(function (b) {
      return "<th>" + esc(NOME_BANDEIRA[b.chave] || b.chave) + (b.qtd ? '<br><small class="suave">' + b.qtd + " vendas</small>" : '<br><small class="suave">sem uso</small>') + "</th>";
    }).join("") + "</tr>";
    el.innerHTML = (q.pix ? '<div class="linha-info"><span><strong>PIX</strong></span><span><input type="text" inputmode="decimal" class="taxa-campo" data-taxa="' +
      esc(q.pix.id) + '" value="' + esc(RC.mostrarTaxa(q.pix.taxa)) + '" aria-label="Taxa do PIX" /></span></div>' : "") +
      '<div class="tabela-rolagem"><table class="quadro-taxas"><thead>' + cab + "</thead><tbody>" + poucas.map(linha).join("") + "</tbody>" +
      (resto.length ? '<tbody class="taxas-resto" id="taxas-resto" hidden>' + resto.map(linha).join("") + "</tbody>" : "") + "</table></div>" +
      (resto.length ? '<button type="button" class="botao-texto" id="taxas-mais">Mostrar 4x a ' + resto[resto.length - 1].parcelas + "x</button>" : "");
  }

  function salvarTaxaLinha(id, el) {
    var t = taxas.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    var inp = el && el.dataset.taxa ? el : document.querySelector('#taxas-lista [data-taxa="' + id + '"]');
    var pr = document.querySelector('#taxas-lista [data-prazo="' + id + '"]');
    var v = RC.lerTaxa(inp.value), p = pr ? parseInt(pr.value, 10) : +t.prazo_dias_uteis;
    if (v == null) { inp.setAttribute("aria-invalid", "true"); u.mostrarErro({ message: "Taxa inválida. Use, por exemplo, 1,23%." }); return; }
    if (!(p >= 0 && p <= 60)) { u.mostrarErro({ message: "Prazo inválido (0 a 60 dias úteis)." }); return; }
    inp.removeAttribute("aria-invalid");
    u.db.salvarTaxas([{ modalidade: t.modalidade, bandeira: t.bandeira, parcelas: t.parcelas, taxa: v, prazo_dias_uteis: p }]).then(function () {
      u.toast("Taxa salva: " + MODALIDADES[t.modalidade] + " " + (NOME_BANDEIRA[t.bandeira] || t.bandeira) + (t.modalidade === "parcelado" ? " " + t.parcelas + "x" : "") + " " + RC.mostrarTaxa(v));
      return carregarTaxas();
    }, u.mostrarErro);
  }

  function incluirTaxa() {
    u.limparErro();
    var mod = $("taxa-modalidade").value, band = mod === "pix" ? "*" : $("taxa-bandeira").value;
    var parc = mod === "parcelado" ? parseInt($("taxa-parcelas").value, 10) : 1;
    var v = RC.lerTaxa($("taxa-valor").value), p = parseInt($("taxa-prazo").value, 10);
    if (v == null) { u.mostrarErro({ message: "Taxa inválida. Use, por exemplo, 1,23%." }); return; }
    if (mod === "parcelado" && !(parc >= 2 && parc <= 24)) { u.mostrarErro({ message: "Parcelas de 2 a 24." }); return; }
    if (!(p >= 0 && p <= 60)) { u.mostrarErro({ message: "Prazo inválido (0 a 60 dias úteis)." }); return; }
    u.db.salvarTaxas([{ modalidade: mod, bandeira: band, parcelas: parc, taxa: v, prazo_dias_uteis: p }]).then(function () {
      u.toast("Taxa incluída.");
      $("taxa-valor").value = "";
      return carregarTaxas();
    }, u.mostrarErro);
  }

  function ajustarFormTaxa() {
    var mod = $("taxa-modalidade").value;
    $("taxa-bandeira-campo").hidden = mod === "pix";
    $("taxa-parcelas-campo").hidden = mod !== "parcelado";
    if (mod === "pix") $("taxa-prazo").value = "0";
  }

  /* ------------------------------ Início ------------------------------ */

  function mostrar(aba) {
    if (aba === "cartoes-taxas") return carregarTaxas();
    return conciliar();
  }

  function iniciar(utilidades) {
    u = utilidades;
    var hoje = u.hojeISO();
    var p0 = window.Formatos.periodo("mes", hoje);
    $("rec-de").value = p0.de; $("rec-ate").value = p0.ate;
    desenharPeriodos();
    $("rec-periodos").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-periodo]");
      if (b) escolherPeriodo(b.dataset.periodo);
    });
    $("rec-conteudo").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-dia]");
      if (!b) return;
      diaAberto = diaAberto === b.dataset.dia ? null : b.dataset.dia;
      document.querySelectorAll(".rec-d.aberto").forEach(function (x) { x.classList.remove("aberto"); });
      if (diaAberto) b.classList.add("aberto");
      $("rec-dia").innerHTML = diaAberto ? detalheDia(repDias[diaAberto]) : "";
    });
    $("taxa-bandeira").innerHTML = BANDEIRAS.map(function (b) { return '<option value="' + b + '">' + NOME_BANDEIRA[b] + "</option>"; }).join("") +
      '<option value="*">Todas as bandeiras</option>';
    $("rec-arquivo").addEventListener("change", function (ev) { var a = ev.target.files && ev.target.files[0]; ev.target.value = ""; lerArquivo(a); });
    $("rec-importar").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("rec-arquivo").click(); }
    });
    $("rec-previa").addEventListener("click", function (ev) {
      if (ev.target.id === "rec-cancelar") { previa = null; desenharPrevia(); }
      if (ev.target.id === "rec-gravar") gravar();
    });
    $("rec-de").addEventListener("change", conciliar);
    $("rec-ate").addEventListener("change", conciliar);
    $("taxas-lista").addEventListener("change", function (ev) {
      var id = ev.target.dataset.taxa || ev.target.dataset.prazo;
      if (id) salvarTaxaLinha(id, ev.target);
    });
    $("taxas-quadro").addEventListener("change", function (ev) {
      if (ev.target.dataset.taxa) salvarTaxaLinha(ev.target.dataset.taxa, ev.target);
    });
    $("taxas-quadro").addEventListener("click", function (ev) {
      if (ev.target.id !== "taxas-mais") return;
      var r = $("taxas-resto"); r.hidden = !r.hidden;
      ev.target.textContent = r.hidden ? ev.target.textContent.replace("Esconder", "Mostrar") : ev.target.textContent.replace("Mostrar", "Esconder");
    });
    var pt = window.Formatos.periodo("mes", hoje);
    $("taxas-de").value = pt.de; $("taxas-ate").value = pt.ate;
    desenharPeriodosTaxas();
    $("taxas-periodos").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-periodo-taxas]");
      if (!b) return;
      periodoTaxas = b.dataset.periodoTaxas;
      if (periodoTaxas !== "personalizado") { var p = window.Formatos.periodo(periodoTaxas, u.hojeISO()); $("taxas-de").value = p.de; $("taxas-ate").value = p.ate; }
      desenharPeriodosTaxas(); carregarTaxas();
    });
    $("taxas-de").addEventListener("change", carregarTaxas);
    $("taxas-ate").addEventListener("change", carregarTaxas);
    $("taxas-lista").addEventListener("click", function (ev) {
      var id = ev.target.dataset.apagarTaxa;
      if (!id || !confirm("Apagar esta taxa?")) return;
      u.db.apagarTaxa(id).then(function () { u.toast("Taxa apagada."); return carregarTaxas(); }, u.mostrarErro);
    });
    $("taxa-modalidade").addEventListener("change", ajustarFormTaxa);
    $("taxa-incluir").addEventListener("click", incluirTaxa);
    ajustarFormTaxa();
  }

  window.Cartoes = { iniciar: iniciar, mostrar: mostrar };
})();
