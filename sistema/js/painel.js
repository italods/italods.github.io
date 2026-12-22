/*
 * Visão geral: indicadores do dia e "O que precisa de atenção". Funções puras (navegador e Node), só com
 * dados reais do sistema (nada inventado: sem dado, o item simplesmente não aparece).
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./calculos.js"));
  else raiz.Painel = fabrica(raiz.Calculos);
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var ORDEM = { erro: 0, aviso: 1, info: 2 };

  function somarDias(t, n) {
    var p = String(t).split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  function diasEntre(de, ate) {
    var r = [];
    for (var t = de; t <= ate; t = somarDias(t, 1)) r.push(t);
    return r;
  }
  function diaMes(t) { return C.dataBR(t).slice(0, 5); }
  function lista(itens, max) {
    max = max || 3;
    return itens.length > max ? itens.slice(0, max).join(", ") + " e mais " + (itens.length - max) : itens.join(", ");
  }
  function nomeCaixa(caixas, id) { var c = (caixas || []).filter(function (x) { return x.id === id; })[0]; return c ? (c.curto || c.id) : id; }

  // Diferença do dinheiro por dia (soma dos fechamentos com diferença calculada; pendentes à parte)
  function diferencasPorDia(conferencias, de, ate) {
    return diasEntre(de, ate).map(function (t) {
      var f = (conferencias || []).filter(function (c) { return c.tipo === "fechamento" && c.data === t; });
      var calc = f.filter(function (c) { return c.pendente !== true && c.diferenca_centavos != null; });
      return { data: t, fechamentos: f.length, pendentes: f.length - calc.length,
        diferenca: calc.length ? calc.reduce(function (s, c) { return s + c.diferenca_centavos; }, 0) : null };
    });
  }

  // Números do alto da Visão geral
  function indicadores(p) {
    var sits = (p.caixas || []).map(function (cx) { return C.situacaoDoCaixa(p.conferencias, cx.id, p.hoje); });
    var dias = diferencasPorDia(p.conferencias, somarDias(p.hoje, -30), p.hoje).filter(function (d) { return d.diferenca != null; });
    var ultimo = dias[dias.length - 1] || null;
    return {
      caixas: { total: sits.length, fechados: sits.filter(function (s) { return s.estado === "fechado"; }).length,
        abertos: sits.filter(function (s) { return s.estado === "aberto"; }).length },
      ultimoDia: ultimo,
      escutaNovas: p.escutaNovas == null ? null : p.escutaNovas,
      equipe: p.equipe ? { naEscala: p.equipe.trabalhando.length, ausentes: p.equipe.faltas.length + p.equipe.atestados.length,
        folgas: p.equipe.folgas.length, ferias: (p.equipe.ferias || []).length } : null
    };
  }

  /*
   * "O que precisa de atenção": [{ nivel: erro|aviso|info, icone, titulo, detalhe, link, data? }]
   * p = { hoje, caixas, conferencias (últimos dias), cielo: {data: n}, banco: {data: n}, quadros: [{data, quadro}],
   *       escutaNovas, equipe (RH.equipeDoDia), holerites: { rotulo, faltando: [nomes] }, rhAvisos (RHFolha.avisos) }
   */
  function atencao(p) {
    var r = [], hoje = p.hoje, caixas = p.caixas || [], ign = p.ignoradas || {};
    // pendências que o Italo mandou ignorar (dia que não tem mais como ajustar) não aparecem
    var confs = p.conferencias || [];
    var brl = C.formatarBRL;
    // caixas abertos hoje
    caixas.forEach(function (cx) {
      var s = C.situacaoDoCaixa(confs, cx.id, hoje);
      if (s.estado === "aberto") {
        r.push({ nivel: "info", icone: "caixa", titulo: (cx.curto || cx.id) + " aberto desde " + C.horaCurta(s.ultima.hora),
          detalhe: "Feche o caixa no fim do turno.", link: "#caixa" });
      }
    });
    // caixas que ficaram abertos em dias anteriores
    var diasConf = {};
    confs.forEach(function (c) { if (c.data < hoje) diasConf[c.data] = true; });
    Object.keys(diasConf).sort().reverse().forEach(function (t) {
      caixas.forEach(function (cx) {
        var s = C.situacaoDoCaixa(confs, cx.id, t);
        if (s.estado === "aberto" && !ign[chaveIgnorar("a", cx.id, t)]) {
          r.push({ nivel: "aviso", icone: "relogio", chave: chaveIgnorar("a", cx.id, t), titulo: (cx.curto || cx.id) + " ficou aberto em " + diaMes(t),
            detalhe: "Tem abertura às " + C.horaCurta(s.ultima.hora) + " e nenhum fechamento depois.", link: "#historico" });
        }
      });
    });
    // fechamentos esperando o cupom
    var pend = confs.filter(function (c) { return C.ehPendente(c) && !ign[chaveIgnorar("c", c.caixa, c.data)]; })
      .sort(function (a, b) { return (b.data + b.hora).localeCompare(a.data + a.hora); });
    if (pend.length) {
      r.push({ nivel: "aviso", icone: "caixa", titulo: pend.length + (pend.length === 1 ? " fechamento sem o cupom do Diamante" : " fechamentos sem o cupom do Diamante"),
        detalhe: lista(pend.map(function (c) { return nomeCaixa(caixas, c.caixa) + " · " + diaMes(c.data); })) + ". Importe o PDF para ver a diferença.",
        link: "#importar" });
    }
    // cupons do Google Drive que não entraram sozinhos
    if (p.driveConferir > 0) {
      r.push({ nivel: "aviso", icone: "caixa", titulo: p.driveConferir + (p.driveConferir === 1 ? " cupom do Drive não entrou sozinho" : " cupons do Drive não entraram sozinhos"),
        detalhe: "Veja em Caixa > Pendências do caixa: gravar assim mesmo ou ignorar.", link: "#caixa" });
    }
    // diferenças do dinheiro nos últimos 3 dias
    confs.filter(function (c) {
      return c.tipo === "fechamento" && c.pendente !== true && c.diferenca_centavos && c.data >= somarDias(hoje, -2);
    }).sort(function (a, b) { return (b.data + b.hora).localeCompare(a.data + a.hora); }).forEach(function (c) {
      var d = c.diferenca_centavos;
      r.push({ nivel: d < 0 ? "erro" : "aviso", icone: "alerta",
        titulo: nomeCaixa(caixas, c.caixa) + " fechou com " + (d < 0 ? "falta" : "sobra") + " de " + brl(Math.abs(d)),
        detalhe: diaMes(c.data) + " · fechado às " + C.horaCurta(c.hora) + (c.operador ? " · " + c.operador : ""),
        link: "#conferir", data: c.data });
    });
    // arquivos que faltam importar (dias com fechamento com cupom)
    var comCupom = {};
    confs.forEach(function (c) { if (c.tipo === "fechamento" && c.cupom && c.data >= somarDias(hoje, -7)) comCupom[c.data] = true; });
    var dias = Object.keys(comCupom).sort().reverse();
    var semCielo = dias.filter(function (t) { return p.cielo && !p.cielo[t]; });
    var semBanco = dias.filter(function (t) { return p.banco && !p.banco[t] && t < hoje; });
    if (semCielo.length) r.push({ nivel: "aviso", icone: "cartao", titulo: "Vendas da Cielo não importadas",
      detalhe: "Dias com fechamento: " + lista(semCielo.map(diaMes)) + ".", link: "#importar" });
    if (semBanco.length) r.push({ nivel: "aviso", icone: "banco", titulo: "Extrato do Banco do Brasil não importado",
      detalhe: "Dias com fechamento: " + lista(semBanco.map(diaMes)) + ".", link: "#importar" });
    // cartões e PIX com diferença no dia
    (p.quadros || []).forEach(function (x) {
      var q = x.quadro, partes = [];
      if (!q || !q.temCielo) return;
      [["debito", "Débito"], ["credito", "Crédito"], ["pix", "PIX maquininha"]].forEach(function (f) {
        var v = q.dia[f[0]];
        if (v) partes.push(f[1] + ": Cielo " + brl(Math.abs(v)) + (v > 0 ? " a mais" : " a menos"));
      });
      if (q.pixDelivery && q.pixDelivery.diferenca) {
        partes.push("PIX Delivery: BB " + brl(Math.abs(q.pixDelivery.diferenca)) + (q.pixDelivery.diferenca > 0 ? " a mais" : " a menos"));
      }
      if (partes.length) r.push({ nivel: "aviso", icone: "cartao", titulo: "Cartões e PIX de " + diaMes(x.data) + " com diferença",
        detalhe: partes.join("; ") + ".", link: "#conferir", data: x.data });
    });
    // Veneza Escuta
    if (p.escutaNovas > 0) r.push({ nivel: "info", icone: "mensagem",
      titulo: p.escutaNovas + (p.escutaNovas === 1 ? " mensagem nova" : " mensagens novas") + " no Veneza Escuta",
      detalhe: "Sugestões, reclamações, elogios e produtos em falta.", link: "#escuta-mensagens" });
    // RH
    var e = p.equipe;
    if (e && e.faltas.length) r.push({ nivel: "aviso", icone: "pessoas", titulo: e.faltas.length + (e.faltas.length === 1 ? " falta hoje" : " faltas hoje"),
      detalhe: lista(e.faltas.map(function (x) { return x.nome; })) + ".", link: "#rh-ocorrencias" });
    if (e && e.atestados.length) r.push({ nivel: "info", icone: "pessoas", titulo: "Atestado hoje",
      detalhe: lista(e.atestados.map(function (x) { return x.nome; })) + ".", link: "#rh-ocorrencias" });
    if (p.holerites && p.holerites.faltando.length) r.push({ nivel: "info", icone: "pessoas",
      titulo: "Holerite de " + p.holerites.rotulo + " não registrado",
      detalhe: lista(p.holerites.faltando) + ".", link: "#rh-resumo" });
    (p.rhAvisos || []).forEach(function (x) { r.push(x); });
    return r.map(function (x, i) { x._i = i; return x; }).sort(function (a, b) { return ORDEM[a.nivel] - ORDEM[b.nivel] || a._i - b._i; })
      .map(function (x) { delete x._i; return x; });
  }

  /*
   * Pendências que o Italo pode ignorar (dia que não tem mais como ajustar): chave curta "a:caixa1:20261218"
   * (a = ficou aberto, c = fechamento sem cupom). Guardadas em configuracoes.pendencias_ignoradas (vale em todos os
   * aparelhos; máx. 500 caracteres): as de mais de 60 dias saem sozinhas (já não aparecem na lista).
   */
  function chaveIgnorar(tipo, caixa, data) { return tipo + ":" + caixa + ":" + String(data || "").replace(/-/g, ""); }
  function lerIgnoradas(texto) {
    var o = {};
    String(texto || "").split(",").forEach(function (k) { k = k.trim(); if (/^[a-z]:[a-z0-9_-]{1,20}:\d{8}$/i.test(k)) o[k] = true; });
    return o;
  }
  function gravarIgnoradas(ign, nova, hoje) {
    var limite = somarDias(hoje, -60).replace(/-/g, ""), lista = Object.keys(ign || {});
    if (nova && lista.indexOf(nova) < 0) lista.push(nova);
    lista = lista.filter(function (k) { return k.slice(-8) >= limite; }).sort(function (a, b) { return b.slice(-8).localeCompare(a.slice(-8)); });
    var texto = "";
    lista.forEach(function (k) { if ((texto + "," + k).length <= 500) texto = texto ? texto + "," + k : k; });
    return texto;
  }

  /*
   * Pendências do caixa, uma por ocorrência (tela Caixa): caixa que ficou aberto, fechamento sem cupom e cupom do
   * Drive que não entrou sozinho. p = { hoje, caixas, conferencias, drive (cupons_drive), ignoradas }
   * Devolve [{ chave, tipo, nivel, titulo, detalhe, data, caixa, arquivo? }], do mais novo para o mais velho.
   */
  function pendenciasDoCaixa(p) {
    var r = [], hoje = p.hoje, caixas = p.caixas || [], confs = p.conferencias || [], ign = p.ignoradas || {};
    var dias = {};
    confs.forEach(function (c) { if (c.data < hoje) dias[c.data] = true; });
    Object.keys(dias).forEach(function (t) {
      caixas.forEach(function (cx) {
        var s = C.situacaoDoCaixa(confs, cx.id, t), k = chaveIgnorar("a", cx.id, t);
        if (s.estado === "aberto" && !ign[k]) r.push({ chave: k, tipo: "aberto", nivel: "aviso", data: t, caixa: cx.id,
          titulo: (cx.curto || cx.id) + " ficou aberto em " + diaMes(t),
          detalhe: "Abertura às " + C.horaCurta(s.ultima.hora) + " e nenhum fechamento depois. Se não dá mais para contar, ignore." });
      });
    });
    var drivePorDia = {};
    (p.drive || []).forEach(function (x) { if (x.caixa && x.data) drivePorDia[x.caixa + "|" + x.data] = x; });
    confs.filter(function (c) { return C.ehPendente(c); }).forEach(function (c) {
      var k = chaveIgnorar("c", c.caixa, c.data);
      if (ign[k]) return;
      var d = drivePorDia[c.caixa + "|" + c.data];
      if (d && d.situacao === "conferir") return;   // o cupom está no Drive esperando você: aparece abaixo
      r.push({ chave: k, tipo: "sem_cupom", nivel: "aviso", data: c.data, caixa: c.caixa,
        titulo: nomeCaixa(caixas, c.caixa) + " de " + diaMes(c.data) + " sem o cupom do Diamante",
        detalhe: "Fechado às " + C.horaCurta(c.hora) + (c.operador ? " · " + c.operador : "") +
          ". Salve o PDF do cupom na pasta do Drive (ou envie em Enviar arquivo). Se o cupom não existe mais, ignore." });
    });
    (p.drive || []).forEach(function (x) {
      if (["conferir", "erro", "sem_fechamento"].indexOf(x.situacao) < 0) return;
      if (x.situacao === "sem_fechamento" && x.data && x.data < somarDias(hoje, -7)) return;   // velho: não incomoda
      r.push({ chave: "drive:" + x.arquivo_id, tipo: "drive_" + x.situacao, nivel: x.situacao === "erro" ? "erro" : "aviso",
        data: x.data || "", caixa: x.caixa || "", arquivo: x.arquivo_id,
        titulo: (x.situacao === "sem_fechamento" ? "Cupom sem contagem de fechamento: " : x.situacao === "erro" ? "Não consegui ler: " : "Cupom para conferir: ") +
          (x.caixa ? nomeCaixa(caixas, x.caixa) + " de " + diaMes(x.data) : x.arquivo_nome),
        detalhe: x.mensagem || "" });
    });
    return r.sort(function (a, b) { return String(b.data).localeCompare(String(a.data)); });
  }

  /* ---------- Início: números (vendido) e lista do que fazer ---------- */

  // Vendido no último dia (até "hoje") que tem fechamento com cupom: soma das vendas de todas as formas
  function vendidoNoDia(conferencias, hoje) {
    var dias = {};
    (conferencias || []).forEach(function (c) {
      if (c.tipo === "fechamento" && c.cupom && c.cupom.formas && c.data <= hoje) (dias[c.data] = dias[c.data] || []).push(c);
    });
    var data = Object.keys(dias).sort().pop();
    if (!data) return null;
    var total = 0, caixas = {};
    dias[data].forEach(function (c) {
      caixas[c.caixa] = true;
      Object.keys(c.cupom.formas).forEach(function (f) { total += (c.cupom.formas[f] || {}).vendas || 0; });
    });
    var semCupom = (conferencias || []).filter(function (c) { return c.data === data && C.ehPendente(c); }).length;
    return { data: data, total: total, caixas: Object.keys(caixas).length, semCupom: semCupom };
  }

  // Texto do botão de cada item, pelo lugar para onde ele leva
  function acaoDe(link) {
    if (/^#caixa/.test(link)) return "Contar";
    if (/^#importar/.test(link)) return "Enviar";
    if (/^#conferir/.test(link)) return "Conferir";
    if (/^#escuta/.test(link)) return "Ler";
    if (/^#compras/.test(link)) return "Lista";
    if (/^#inventario/.test(link)) return "Conferir";
    return "Ver";
  }

  /*
   * Lista do que fazer: "agora" = o que é do caixa e dos arquivos do dia (erro ou aviso) e caixa aberto;
   * "depois" = o resto (mensagens, RH, compras...). Cada item ganha "acao" (texto do botão).
   */
  function tarefas(itens) {
    var r = { agora: [], depois: [] };
    (itens || []).forEach(function (x) {
      var dia = /^#(caixa|importar|conferir|historico)/.test(x.link || "");
      var y = Object.assign({}, x, { acao: acaoDe(x.link || "") });
      if (x.agora || (dia && (x.nivel !== "info" || /^#caixa/.test(x.link)))) r.agora.push(y); else r.depois.push(y);
    });
    return r;
  }

  // Contagens do inventário que o funcionário terminou e ainda não foram fechadas: entram em "Agora" para conferir
  function contagensTerminadas(inventarios, nomeDe) {
    return (inventarios || []).filter(function (c) { return c.situacao === "terminada"; }).map(function (c) {
      var it = c.inventario_itens || [], contados = it.filter(function (x) { return x.contado != null && !x.nao_achou; }).length,
        nao = it.filter(function (x) { return x.nao_achou; }).length, quem = (nomeDe && nomeDe(c.responsavel)) || "O funcionário";
      return { nivel: "aviso", icone: "ok", agora: true, link: "#inventario", inventario: c.id, chave: "inv:" + c.id,
        titulo: quem + " terminou a contagem \u201c" + c.nome + "\u201d",
        detalhe: contados + (contados === 1 ? " produto contado" : " produtos contados") + (nao ? " · " + nao + " não achou" : "") + ". Veja o que bateu e o que ficou diferente." };
    });
  }

  /*
   * Itens que o Italo mandou para depois (três pontinhos): adiados = { chave: "AAAA-MM-DD" (volta nesse dia) ou "sempre" (ocultado) }.
   * A chave é x.chave ou o título (mudou o texto, é outra coisa e aparece de novo).
   */
  function chaveDe(x) { return x.chave || x.titulo; }
  function filtrarAdiados(itens, adiados, hoje) {
    var r = { mostrar: [], escondidos: [] };
    (itens || []).forEach(function (x) {
      var a = adiados && adiados[chaveDe(x)];
      if (a && (a === "sempre" || a > hoje)) r.escondidos.push(x); else r.mostrar.push(x);
    });
    return r;
  }
  // Limpa o que já venceu ou não existe mais (para o localStorage não crescer)
  function limparAdiados(adiados, itens, hoje) {
    var vivos = {}, o = {};
    (itens || []).forEach(function (x) { vivos[chaveDe(x)] = true; });
    Object.keys(adiados || {}).forEach(function (k) { if (vivos[k] && (adiados[k] === "sempre" || adiados[k] > hoje)) o[k] = adiados[k]; });
    return o;
  }

  // "Esconder valores": troca todo valor em reais do texto por R$ •••
  function ocultarValores(texto) {
    return String(texto == null ? "" : texto).replace(/R\$\s?-?[\d.]+(,\d{2})?( mil)?/g, "R$ •••");
  }

  // Feito hoje: fechamentos do dia (com a diferença, ou "falta o cupom")
  function feitosHoje(conferencias, caixas, hoje) {
    return (conferencias || []).filter(function (c) { return c.data === hoje && c.tipo === "fechamento"; })
      .sort(function (a, b) { return String(a.hora).localeCompare(String(b.hora)); })
      .map(function (c) {
        var nome = nomeCaixa(caixas, c.caixa), d = c.diferenca_centavos, t;
        if (C.ehPendente(c)) t = nome + " fechado: falta o cupom";
        else if (d == null) t = nome + " fechado";
        else t = nome + " fechado: " + (d === 0 ? "bateu" : (d < 0 ? "falta de " : "sobra de ") + C.formatarBRL(Math.abs(d)));
        return { titulo: t, detalhe: C.horaCurta(c.hora) + (c.operador ? " · " + c.operador : ""), pendente: C.ehPendente(c) };
      });
  }

  return { somarDias: somarDias, diasEntre: diasEntre, diferencasPorDia: diferencasPorDia, indicadores: indicadores, atencao: atencao,
    vendidoNoDia: vendidoNoDia, tarefas: tarefas, acaoDe: acaoDe, feitosHoje: feitosHoje, contagensTerminadas: contagensTerminadas,
    chaveIgnorar: chaveIgnorar, lerIgnoradas: lerIgnoradas, gravarIgnoradas: gravarIgnoradas, pendenciasDoCaixa: pendenciasDoCaixa,
    chaveDe: chaveDe, filtrarAdiados: filtrarAdiados, limparAdiados: limparAdiados, ocultarValores: ocultarValores };
});
