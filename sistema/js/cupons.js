/*
 * Aba "Importar" > "Cupons do Diamante": um ou vários PDFs de "Fechamento de turno" de uma vez.
 * Cada cupom vai para o fechamento salvo do seu caixa (pelo terminal) e dia, de preferência o que está
 * "falta o cupom" (Diamante.fechamentoDoCupom). O PDF é lido no aparelho; nada é gravado antes de "Gravar".
 */
(function () {
  "use strict";
  var Dm = window.Diamante;
  var C = window.Calculos;
  var u = null;        // utilidades do app (db, toast, mostrarErro, lerTextoPdf, ...)
  var itens = [];      // { nome, cupom, erros, destino, erro, marcado, resultado }

  function $(id) { return document.getElementById(id); }
  function esc(s) { return u.escapar(s); }

  function lerArquivos(lista) {
    u.limparErro();
    var arquivos = Array.prototype.slice.call(lista || []);
    if (!arquivos.length) return;
    var ehPdf = function (a) { return /\.pdf$/i.test(a.name || "") || a.type === "application/pdf"; };
    var ehFoto = function (a) { return /^image\//.test(a.type || "") || /\.(jpe?g|png|webp|heic|heif)$/i.test(a.name || ""); };
    var ruins = arquivos.filter(function (a) { return !ehPdf(a) && !ehFoto(a); });
    if (ruins.length) { u.mostrarErro({ message: "Escolha PDFs ou fotos dos cupons de \"Fechamento de turno\" (" + ruins[0].name + " não é PDF nem foto)." }); return; }
    if (arquivos.length > 20) { u.mostrarErro({ message: "Escolha no máximo 20 cupons de uma vez." }); return; }
    var rotulo = $("cupons-importar");
    rotulo.classList.add("ocupado");
    $("cupons-previa").hidden = false;
    $("cupons-previa").innerHTML = '<p class="vazio" id="cupons-progresso">Lendo ' + arquivos.length + (arquivos.length === 1 ? " cupom" : " cupons") + "…</p>";
    // um de cada vez (o leitor de PDF é pesado no celular)
    var lidos = [];
    arquivos.reduce(function (p, arq) {
      return p.then(function () {
        var foto = !ehPdf(arq);
        if (!foto && arq.size > 10 * 1024 * 1024) { lidos.push({ nome: arq.name, erro: "Arquivo grande demais para um cupom." }); return; }
        var ler = foto ? window.FotoCupom.lerTexto(arq, function (msg) {
          var el = $("cupons-progresso"); if (el) el.textContent = arq.name + ": " + msg;
        }) : u.lerTextoPdf(arq);
        return ler.then(function (texto) {
          var r = foto ? Dm.lerCupomFoto(texto) : Dm.lerCupom(texto);
          if (!r.cupom || r.erros.some(function (e) { return /resumo das formas|Fechamento de turno/.test(e); })) {
            lidos.push({ nome: arq.name, erro: r.erros[0] || "Não consegui ler o cupom." });
          } else {
            lidos.push({ nome: arq.name, cupom: r.cupom, avisosLeitura: r.erros });
          }
        }, function (e) { lidos.push({ nome: arq.name, erro: e.message || "Não consegui ler o arquivo." }); });
      });
    }, Promise.resolve()).then(function () {
      var datas = lidos.filter(function (x) { return x.cupom && x.cupom.data; }).map(function (x) { return x.cupom.data; }).sort();
      if (!datas.length) return [];
      return u.db.listarConferencias({ de: datas[0], ate: datas[datas.length - 1] });
    }).then(function (confs) {
      itens = distribuir(lidos, confs || []);
      desenhar();
    }).catch(function (e) {
      itens = [];
      $("cupons-previa").hidden = true;
      u.mostrarErro(e);
    }).then(function () {
      rotulo.classList.remove("ocupado");
      $("cupons-arquivo").value = "";
    });
  }

  // Liga cada cupom a um fechamento; dois cupons do mesmo lote não vão para o mesmo fechamento
  function distribuir(lidos, confs) {
    var copia = confs.map(function (c) { return Object.assign({}, c); });
    return lidos.map(function (x) {
      if (!x.cupom) return { nome: x.nome, erro: x.erro, marcado: false };
      var m = Dm.fechamentoDoCupom(u.caixas, copia, x.cupom);
      var somas = Dm.conferirCupom(x.cupom);
      var it = { nome: x.nome, cupom: x.cupom, caixa: m.caixa, destino: m.conferencia || null, erro: m.erro || "",
        avisos: (x.avisosLeitura || []).map(function (t) { return { nivel: "aviso", texto: t }; }).concat(somas) };
      if (it.destino) {
        var ab = C.aberturaAntes(copia, it.destino);
        if (ab && ab.total_centavos !== x.cupom.fundo) {
          it.avisos.push({ nivel: "aviso", texto: "A abertura das " + u.horaCurta(ab.hora) + " contou " + u.brl(ab.total_centavos) +
            ", mas o fundo no cupom é " + u.brl(x.cupom.fundo) + "." });
        }
        it.destino.cupom = { turno: x.cupom.turno };   // ocupado neste lote
        it.destino = confs.filter(function (c) { return c.id === it.destino.id; })[0];
      }
      it.marcado = !!it.destino && !somas.some(function (a) { return a.nivel === "erro"; });
      return it;
    });
  }

  function desenhar() {
    var el = $("cupons-previa");
    if (!itens.length) { el.hidden = true; el.innerHTML = ""; return; }
    var podem = itens.filter(function (x) { return x.destino && !x.resultado; });
    el.hidden = false;
    el.innerHTML = '<ul class="lista-cupons">' + itens.map(function (x, i) {
      var c = x.cupom;
      var cab = c ? esc((x.caixa ? x.caixa.curto : "Terminal " + (c.terminal || "?")) + " · " + u.dataBR(c.data) +
        (c.turno ? " · turno " + c.turno : "") + (c.encerramento ? " · encerrado " + u.horaCurta(c.encerramento) : "")) : esc(x.nome);
      var corpo;
      if (x.resultado) {
        corpo = '<p class="' + (x.resultado.erro ? "msg-erro" : "msg-ok") + '">' + esc(x.resultado.erro || x.resultado.texto) + "</p>";
      } else if (x.destino) {
        var d = x.destino;
        corpo = '<label class="marcar"><input type="checkbox" data-item="' + i + '"' + (x.marcado ? " checked" : "") + " /> " +
          "Gravar no fechamento das " + esc(u.horaCurta(d.hora)) + " (contado " + esc(u.brl(d.total_centavos)) +
          (C.ehPendente(d) ? ", falta o cupom" : "") + ")</label>";
      } else {
        corpo = '<p class="msg-erro">' + esc(x.erro) + "</p>";
      }
      var avisos = (x.avisos || []).filter(function () { return !x.resultado; }).map(function (a) {
        return '<li class="' + (a.nivel === "erro" ? "msg-erro" : "msg-aviso") + '">' + esc(a.texto) + "</li>";
      }).join("");
      return '<li><p><strong>' + cab + "</strong>" + (c ? '<br><small class="suave">' + esc(x.nome) + "</small>" : "") + "</p>" + corpo +
        (avisos ? '<ul class="cupom-avisos">' + avisos + "</ul>" : (c && x.destino && !x.resultado ? '<p class="msg-ok mini">As somas do cupom batem.</p>' : "")) +
        "</li>";
    }).join("") + "</ul>" +
      '<div class="acoes">' +
      '<button type="button" class="botao" id="cupons-cancelar">' + (podem.length ? "Cancelar" : "Fechar") + "</button>" +
      (podem.length ? '<button type="button" class="botao primario" id="cupons-gravar">Gravar cupons marcados</button>' : "") +
      "</div>";
  }

  function gravar() {
    var marcados = itens.filter(function (x) { return x.destino && x.marcado && !x.resultado; });
    if (!marcados.length) { u.toast("Marque pelo menos um cupom."); return; }
    var botao = $("cupons-gravar");
    u.ocupado(botao, true, "Gravando…");
    marcados.reduce(function (p, x) {
      return p.then(function () {
        return u.db.anexarCupom(x.destino.id, x.cupom).then(function (salvo) {
          x.resultado = { texto: "Gravado: " + u.nomeCaixa(salvo.caixa) + " · " + u.dataBR(salvo.data) + " · " +
            window.Formatos.linhaDiferenca(salvo.diferenca_centavos) };
        }, function (e) { x.resultado = { erro: e.message }; });
      });
    }, Promise.resolve()).then(function () {
      var ok = marcados.filter(function (x) { return !x.resultado.erro; }).length;
      u.toast(ok + (ok === 1 ? " cupom gravado." : " cupons gravados."));
      if (u.aoGravar) u.aoGravar();
      desenhar();
    });
  }

  /* ---------- Pasta do Google Drive (função cupons-drive) ---------- */
  var SITUACOES = {
    gravado: { texto: "Gravado", classe: "tipo-elogio" },
    ja_tinha: { texto: "Já estava gravado", classe: "tipo-falta" },
    sem_fechamento: { texto: "Esperando a contagem", classe: "tipo-sugestao" },
    conferir: { texto: "Confira", classe: "tipo-sugestao" },
    erro: { texto: "Não li", classe: "tipo-reclamacao" },
    ignorado: { texto: "Ignorado", classe: "tipo-falta" }
  };
  var driveLista = [];
  var driveOcupado = false;

  function caixasParaDrive() {
    return (u.caixas || []).map(function (c) { return { id: c.id, curto: c.curto || c.id, terminal: String(c.terminal || "") }; })
      .filter(function (c) { return c.terminal; });
  }

  function textoResumo(r) {
    var partes = [];
    if (r.gravado) partes.push(r.gravado + (r.gravado === 1 ? " gravado" : " gravados"));
    if (r.conferir) partes.push(r.conferir + " para conferir");
    if (r.sem_fechamento) partes.push(r.sem_fechamento + " esperando a contagem");
    if (r.erro) partes.push(r.erro + (r.erro === 1 ? " não lido" : " não lidos"));
    if (r.ja_tinha) partes.push(r.ja_tinha + " já estavam gravados");
    return partes.length ? partes.join(", ") : "nenhum cupom novo";
  }

  function desenharUltima(valor) {
    var el = $("drive-ultima");
    var r = null;
    try { r = valor ? JSON.parse(valor) : null; } catch (e) { r = null; }
    if (!r || !r.quando) { el.textContent = "Nenhuma busca no Drive ainda."; return; }
    var d = new Date(r.quando);
    el.textContent = "Última busca: " + d.toLocaleDateString("pt-BR") + " às " +
      d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + (r.origem === "noite" ? " (automática)" : "") +
      " · " + textoResumo(r) + ".";
  }

  function desenharDrive() {
    var el = $("drive-lista");
    if (!driveLista.length) { el.innerHTML = ""; return; }
    var precisa = driveLista.filter(function (x) { return x.situacao === "conferir" || x.situacao === "sem_fechamento" || x.situacao === "erro"; });
    var resto = driveLista.filter(function (x) { return precisa.indexOf(x) < 0; }).slice(0, 12);
    function item(x) {
      var s = SITUACOES[x.situacao] || { texto: x.situacao, classe: "" };
      var cab = x.caixa ? u.nomeCaixa(x.caixa) : "Arquivo";
      var acoes = "";
      if (x.situacao === "conferir" && x.cupom) {
        acoes += '<button type="button" class="botao" data-drive="gravar" data-arquivo="' + esc(x.arquivo_id) + '">Gravar assim mesmo</button>';
      }
      if (x.situacao === "conferir" || x.situacao === "sem_fechamento" || x.situacao === "erro") {
        acoes += '<button type="button" class="botao" data-drive="ignorar" data-arquivo="' + esc(x.arquivo_id) + '">Ignorar</button>';
      }
      return "<li><p><strong>" + esc(cab + (x.data ? " · " + u.dataBR(x.data) : "")) + '</strong> <span class="etiqueta ' + s.classe + '">' +
        esc(s.texto) + '</span><br><small class="suave">' + esc(x.arquivo_nome) + "</small></p>" +
        (x.mensagem ? '<p class="mini">' + esc(x.mensagem) + "</p>" : "") +
        (acoes ? '<div class="acoes">' + acoes + "</div>" : "") + "</li>";
    }
    // os que precisam de você aparecem em "Pendências do caixa" (pendencias-tela.js); aqui só os últimos que deram certo
    el.innerHTML = resto.length ? '<ul class="lista-cupons">' + resto.map(item).join("") + "</ul>" : '<p class="vazio">Nenhum cupom lido ainda.</p>';
  }

  function carregarDrive() {
    return Promise.all([u.db.listarCuponsDrive(), u.db.obterConfiguracao("drive_ultima_busca")]).then(function (r) {
      driveLista = r[0] || [];
      desenharUltima(r[1]);
      desenharDrive();
      if (window.PendenciasTela) window.PendenciasTela.atualizar();
    }, function () {
      // tabela ainda não criada (cupons-drive.sql) ou sem internet: a parte do Drive só fica vazia
      $("drive-ultima").textContent = "";
      driveLista = [];
      desenharDrive();
    });
  }

  // O botão deixa um pedido; o script do Google (a cada 5 min) vê o pedido e manda os PDFs novos.
  // Aqui esperamos a "última busca" mudar e mostramos o resultado.
  function buscarDrive() {
    if (driveOcupado) return;
    driveOcupado = true;
    u.limparErro();
    var botao = $("drive-buscar");
    u.ocupado(botao, true, "Pedindo…");
    var inicio = 0, voltas = 0;
    function terminar(texto) {
      driveOcupado = false;
      u.ocupado(botao, false);
      botao.textContent = "Buscar cupons no Drive agora";
      if (texto) u.toast(texto);
      return carregarDrive();
    }
    function esperar() {
      voltas++;
      return new Promise(function (ok) { setTimeout(ok, 20000); }).then(function () {
        return u.db.obterConfiguracao("drive_ultima_busca");
      }).then(function (valor) {
        var r = null;
        try { r = JSON.parse(valor || "null"); } catch (e) { r = null; }
        var chegou = r && r.rodada && Date.parse(r.rodada) >= inicio - 60000 && Date.parse(r.quando) >= inicio;
        if (chegou) desenharUltima(valor);
        if (chegou && !r.faltam && !r.restantes) {
          if (r.gravado && u.aoGravar) u.aoGravar();
          return terminar("Drive: " + textoResumo(r) + ".");
        }
        if (chegou && r.faltam === 0 && r.restantes && voltas < 30) {
          botao.textContent = "Lendo… faltam " + r.restantes;
          return esperar();
        }
        if (voltas >= 21) return terminar("O Drive ainda não respondeu. Os cupons entram assim que o script do Google rodar.");
        botao.textContent = chegou ? "Lendo os cupons…" : "Esperando o Drive (até 5 min)…";
        return esperar();
      });
    }
    u.db.buscarDrive({ caixas: caixasParaDrive() }).then(function (r) {
      inicio = Date.parse(r.pedido) || Date.now();
      if (r.gravado && u.aoGravar) u.aoGravar();
      carregarDrive();
      botao.textContent = "Esperando o Drive (até 5 min)…";
      return esperar();
    }).catch(function (e) {
      u.mostrarErro(e);
      return terminar();
    });
  }

  function decidirDrive(botao) {
    var acao = botao.dataset.drive;
    if (acao === "gravar" && !window.confirm("Gravar este cupom no fechamento mesmo com o aviso?")) return;
    u.limparErro();
    u.ocupado(botao, true, acao === "gravar" ? "Gravando…" : "…");
    u.db.buscarDrive({ acao: acao, arquivo_id: botao.dataset.arquivo, caixas: caixasParaDrive() }).then(function (r) {
      if (acao === "gravar") {
        u.toast(r.situacao === "gravado" ? "Cupom gravado." : "Não gravei: " + (r.mensagem || "confira o fechamento."));
        if (r.situacao === "gravado" && u.aoGravar) u.aoGravar();
      } else u.toast("Cupom ignorado.");
    }, function (e) { u.mostrarErro(e); }).then(carregarDrive);
  }

  function mostrar() {
    if (u) carregarDrive();
  }

  function iniciar(utilidades) {
    u = utilidades;
    $("cupons-arquivo").addEventListener("change", function (ev) { lerArquivos(ev.target.files); });
    $("cupons-importar").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); $("cupons-arquivo").click(); }
    });
    $("cupons-previa").addEventListener("change", function (ev) {
      if (ev.target.dataset.item == null) return;
      itens[+ev.target.dataset.item].marcado = ev.target.checked;
    });
    $("cupons-previa").addEventListener("click", function (ev) {
      if (ev.target.id === "cupons-gravar") gravar();
      if (ev.target.id === "cupons-cancelar") { itens = []; desenhar(); }
    });
    $("drive-buscar").addEventListener("click", buscarDrive);
    $("drive-lista").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-drive]");
      if (b) decidirDrive(b);
    });
  }

  window.CuponsDiamante = { iniciar: iniciar, mostrar: mostrar, caixasParaDrive: function () { return caixasParaDrive(); } };
})();
