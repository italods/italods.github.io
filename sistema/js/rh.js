/*
 * RH: escala rotativa, dia de cada funcionário, resumo do mês para o contador. Funções puras (navegador e Node).
 * Datas "AAAA-MM-DD", horas "HH:MM". Dias da semana: 0 = domingo (loja fechada) ... 6 = sábado.
 *
 * Escala: cada turma tem uma ordem (0, 1, ...) e cada horário também. Na semana de referência
 * (segunda-feira guardada em configuracoes.rh_semana_ref) a turma de ordem 0 faz o horário de ordem 0,
 * a de ordem 1 o de ordem 1... A cada semana elas avançam um horário (com 2: trocam manhã/tarde).
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./feriados.js"));
  else raiz.RH = fabrica(raiz.Feriados);
})(typeof self !== "undefined" ? self : this, function (FE) {
  "use strict";

  var DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  var DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
    "outubro", "novembro", "dezembro"];
  // ponto facultativo: no comércio é dia normal (só aparece marcado)
  var FACULTATIVOS = /Carnaval|Corpus Christi/;

  function data(t) { var p = String(t).split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function diaDaSemana(t) { return data(t).getUTCDay(); }
  function segundaDaSemana(t) {
    var d = data(t), w = d.getUTCDay();
    d.setUTCDate(d.getUTCDate() - (w === 0 ? 6 : w - 1));
    return iso(d);
  }
  function semanasEntre(ref, t) {
    return Math.round((data(segundaDaSemana(t)) - data(segundaDaSemana(ref))) / (7 * 864e5));
  }
  function diasDoMes(ano, mes) {
    var n = new Date(Date.UTC(ano, mes, 0)).getUTCDate(), r = [];
    for (var i = 1; i <= n; i++) r.push(ano + "-" + (mes < 10 ? "0" : "") + mes + "-" + (i < 10 ? "0" : "") + i);
    return r;
  }
  function dataBR(t) { var p = String(t || "").split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; }

  // "7:00" / "07:00" / "700" -> "07:00" ; inválido -> null
  function lerHora(t) {
    var s = String(t == null ? "" : t).trim().replace(/h$/i, "");
    var m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(s);
    if (!m) return null;
    var h = +m[1], mi = m[2] == null ? 0 : +m[2];
    if (h > 23 || mi > 59) return null;
    return (h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi;
  }
  function minutos(h) { var p = String(h).split(":"); return +p[0] * 60 + +p[1]; }
  // Horas de um dia de trabalho ("07:00"–"13:00" -> 360 min); saída antes da entrada = passa da meia-noite
  function duracao(entrada, saida) {
    var d = minutos(saida) - minutos(entrada);
    return d <= 0 ? d + 1440 : d;
  }

  // Horário de uma turma numa data (pela rotação semanal). null = sem turma ou sem horários.
  // Minutos de trabalho de um dia da escala { entrada, saida, intervalo? } (desconta o almoço)
  function minutosDoDia(x) {
    if (!x || !x.entrada || !x.saida) return 0;
    return Math.max(0, duracao(x.entrada, x.saida) - (+x.intervalo || 0));
  }
  // Minutos por semana de um horário (segunda a sábado)
  function minutosDaSemana(h) {
    var t = 0;
    for (var i = 1; i <= 6; i++) t += minutosDoDia(h && h.dias && h.dias[String(i)]);
    return t;
  }

  function horarioDaTurma(turmas, horarios, ref, turmaId, t) {
    var ts = (turmas || []).slice().sort(porOrdem), hs = (horarios || []).slice().sort(porOrdem);
    var i = ts.map(function (x) { return x.id; }).indexOf(turmaId);
    if (i < 0 || !hs.length) return null;
    var k = ((i + semanasEntre(ref || t, t)) % hs.length + hs.length) % hs.length;
    return hs[k];
  }
  function porOrdem(a, b) { return (+a.ordem || 0) - (+b.ordem || 0) || String(a.nome).localeCompare(String(b.nome)); }

  // Feriado da data: { nome, facultativo } ou null. locais: [{ data, nome }]
  function feriadoDoDia(t, locais) {
    var local = (locais || []).filter(function (f) { return f.data === t; })[0];
    if (local) return { nome: local.nome, facultativo: false, local: true };
    var n = FE.nacionais(+String(t).slice(0, 4))[t];
    return n ? { nome: n, facultativo: FACULTATIVOS.test(n) } : null;
  }

  function atestadoCobre(o, t, tipo) {
    if (o.tipo !== (tipo || "atestado")) return false;
    var fim = FE.somarDias(o.data, Math.max(1, +o.dias || 1) - 1);
    return o.data <= t && t <= fim;
  }

  /*
   * O dia de um funcionário. ctx = { turmas, horarios, ref, ocorrencias, feriados, ferias? }.
   * tipo: fora (antes da admissão / depois do desligamento), domingo, ferias, atestado, suspensao, falta, folga,
   * feriado, trabalho, folga_escala (dia sem horário na escala), sem_escala (sem turma).
   */
  /*
   * Sábado por pessoa (rodízio de N semanas que se repete). ctx.sabado = { ref (segunda da semana 0),
   * horarios: { abertura: {entrada, saida, intervalo, almoco}, fechamento: {...} }, escala: [{ semana, funcionario, funcao }] }.
   * -> { funcao: "abertura" | "fechamento" | "folga", dia } ou null (pessoa fora do rodízio: vale o horário da turma)
   */
  function sabadoDoFuncionario(ctx, f, t) {
    var sb = ctx && ctx.sabado;
    if (!sb || !sb.ref || !(sb.escala || []).length || diaDaSemana(t) !== 6) return null;
    var n = sb.escala.reduce(function (m, e) { return Math.max(m, +e.semana + 1); }, 0);
    var k = ((semanasEntre(sb.ref, t) % n) + n) % n;
    var e = sb.escala.filter(function (x) { return +x.semana === k && x.funcionario === f.id; })[0];
    if (!e) return null;
    return { funcao: e.funcao, semana: k, dia: e.funcao === "folga" ? null : ((sb.horarios || {})[e.funcao] || null) };
  }

  // Monta ctx.sabado a partir das linhas de rh_sabado e do JSON de configuracoes.rh_sabado ({ ref, horarios })
  function lerSabado(linhas, texto) {
    var cfg = null;
    try { cfg = JSON.parse(texto || "null"); } catch (e) { cfg = null; }
    if (!cfg || !cfg.ref || !(linhas || []).length) return null;
    return { ref: cfg.ref, horarios: cfg.horarios || {}, escala: linhas };
  }

  // Horário que a escala manda a pessoa cumprir no dia (sem olhar ocorrências): { entrada, saida, intervalo, almoco } ou null
  function escalaDoDia(ctx, f, t) {
    var w = diaDaSemana(t);
    if (w === 0) return null;
    var sab = sabadoDoFuncionario(ctx, f, t);
    if (sab) return sab.dia && sab.dia.entrada && sab.dia.saida ? sab.dia : null;
    var h = horarioDaTurma(ctx.turmas, ctx.horarios, ctx.ref, f.turma, t);
    var d = h && h.dias && h.dias[String(w)];
    return d && d.entrada && d.saida ? d : null;
  }

  function diaDoFuncionario(ctx, f, t) {
    var r = { data: t, semana: diaDaSemana(t), tipo: "", feriado: feriadoDoDia(t, ctx.feriados), ocorrencia: null };
    if ((f.admissao && t < f.admissao) || (f.desligamento && t > f.desligamento)) { r.tipo = "fora"; return r; }
    if (r.semana === 0) { r.tipo = "domingo"; return r; }
    var fe = (ctx.ferias || []).filter(function (p) {
      return p.funcionario === f.id && p.inicio <= t && t <= FE.somarDias(p.inicio, (+p.dias || 1) - 1);
    })[0];
    if (fe) { r.tipo = "ferias"; r.periodoFerias = fe; return r; }
    var ocs = (ctx.ocorrencias || []).filter(function (o) { return o.funcionario === f.id; });
    var at = ocs.filter(function (o) { return atestadoCobre(o, t); })[0];
    if (at) { r.tipo = "atestado"; r.ocorrencia = at; return r; }
    var su = ocs.filter(function (o) { return atestadoCobre(o, t, "suspensao"); })[0];
    if (su) { r.tipo = "suspensao"; r.ocorrencia = su; return r; }
    var doDia = ocs.filter(function (o) { return o.data === t; });
    var falta = doDia.filter(function (o) { return o.tipo === "falta"; })[0];
    if (falta) { r.tipo = "falta"; r.ocorrencia = falta; return r; }
    var folga = doDia.filter(function (o) { return o.tipo === "folga"; })[0];
    if (folga) { r.tipo = "folga"; r.ocorrencia = folga; return r; }
    var trabalhou = doDia.filter(function (o) { return o.tipo === "feriado_trabalhado"; })[0];
    if (r.feriado && !r.feriado.facultativo && !trabalhou) { r.tipo = "feriado"; return r; }
    if (trabalhou) r.ocorrencia = trabalhou;
    var h = horarioDaTurma(ctx.turmas, ctx.horarios, ctx.ref, f.turma, t);
    var sab = sabadoDoFuncionario(ctx, f, t);
    if (!h && !sab) { r.tipo = "sem_escala"; return r; }
    r.horario = h;
    if (sab) r.funcaoSabado = sab.funcao;
    var d = sab ? sab.dia : h.dias && h.dias[String(r.semana)];
    if (!d || !d.entrada || !d.saida) { r.tipo = "folga_escala"; return r; }
    r.tipo = "trabalho";
    r.entrada = d.entrada;
    r.saida = d.saida;
    r.intervalo = +d.intervalo || 0;
    r.almoco = d.almoco || "";
    r.minutos = minutosDoDia(d);
    return r;
  }

  function mesDoFuncionario(ctx, f, ano, mes) {
    return diasDoMes(ano, mes).map(function (t) { return diaDoFuncionario(ctx, f, t); });
  }

  // Resumo do mês de um funcionário (para o contador)
  function resumoFuncionario(ctx, f, ano, mes, holerites) {
    var dias = mesDoFuncionario(ctx, f, ano, mes);
    var r = { funcionario: f, trabalhados: 0, minutos: 0, folgas: [], faltas: [], atestados: [], diasAtestado: 0,
      feriadosTrabalhados: [], holerite: null, diasFerias: 0, suspensoes: [], diasSuspensao: 0, advertencias: [], elogios: [] };
    var mesTxt = String(ano) + "-" + (mes < 10 ? "0" : "") + mes;
    var atVistos = {};
    dias.forEach(function (d) {
      if (d.tipo === "trabalho") {
        r.trabalhados++;
        r.minutos += d.minutos;
        if (d.ocorrencia && d.ocorrencia.tipo === "feriado_trabalhado") r.feriadosTrabalhados.push({ data: d.data, nome: d.feriado ? d.feriado.nome : "" });
      }
      if (d.tipo === "folga") r.folgas.push(d.ocorrencia);
      if (d.tipo === "falta") r.faltas.push(d.ocorrencia);
      if (d.tipo === "ferias") r.diasFerias++;
      if (d.tipo === "suspensao") { r.diasSuspensao++; if (r.suspensoes.indexOf(d.ocorrencia) < 0) r.suspensoes.push(d.ocorrencia); }
    });
    (ctx.ocorrencias || []).forEach(function (o) {
      if (o.funcionario !== f.id || String(o.data).slice(0, 7) !== mesTxt) return;
      if (o.tipo === "advertencia") r.advertencias.push(o);
      if (o.tipo === "elogio") r.elogios.push(o);
    });
    // atestado: dias corridos dentro do mês (domingo também conta)
    var ini = dias[0].data, fim = dias[dias.length - 1].data;
    (ctx.ocorrencias || []).forEach(function (o) {
      if (o.funcionario !== f.id || o.tipo !== "atestado" || atVistos[o.id]) return;
      var n = 0;
      for (var i = 0; i < Math.max(1, +o.dias || 1); i++) {
        var t = FE.somarDias(o.data, i);
        if (t >= ini && t <= fim) n++;
      }
      if (n) { atVistos[o.id] = true; r.atestados.push(o); r.diasAtestado += n; }
    });
    r.atestados.sort(function (a, b) { return a.data < b.data ? -1 : 1; });
    // feriado marcado como trabalhado sem escala naquele dia (ex.: sem turma) também conta
    (ctx.ocorrencias || []).forEach(function (o) {
      if (o.funcionario === f.id && o.tipo === "feriado_trabalhado" && o.data.slice(0, 7) === dias[0].data.slice(0, 7) &&
          !r.feriadosTrabalhados.some(function (x) { return x.data === o.data; })) {
        var fe = feriadoDoDia(o.data, ctx.feriados);
        r.feriadosTrabalhados.push({ data: o.data, nome: fe ? fe.nome : "" });
      }
    });
    r.feriadosTrabalhados.sort(function (a, b) { return a.data < b.data ? -1 : 1; });
    r.faltasJustificadas = r.faltas.filter(function (o) { return o.justificada; }).length;
    r.faltasSemJustificativa = r.faltas.length - r.faltasJustificadas;
    var ref = ano + "-" + (mes < 10 ? "0" : "") + mes + "-01";
    r.holerite = (holerites || []).filter(function (h) { return h.funcionario === f.id && h.referencia === ref; })[0] || null;
    return r;
  }

  // Funcionários que estiveram ativos em algum dia do mês
  function ativosNoMes(funcionarios, ano, mes) {
    var dias = diasDoMes(ano, mes), ini = dias[0], fim = dias[dias.length - 1];
    return (funcionarios || []).filter(function (f) {
      return (!f.admissao || f.admissao <= fim) && (!f.desligamento || f.desligamento >= ini);
    }).sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), "pt-BR"); });
  }

  function rotuloMes(ano, mes) { return MESES[mes - 1] + " de " + ano; }
  function horas(min) { var h = Math.floor(min / 60), m = min % 60; return h + "h" + (m ? (m < 10 ? "0" : "") + m : ""); }
  function diaMes(t) { return String(t).slice(8, 10) + "/" + String(t).slice(5, 7); }

  // Texto para o WhatsApp do contador
  function textoResumo(resumos, ano, mes) {
    var l = ["*Supermercado Veneza — RH de " + rotuloMes(ano, mes) + "*"];
    if (!resumos.length) { l.push("", "Nenhum funcionário ativo no mês."); return l.join("\n"); }
    resumos.forEach(function (r) {
      var f = r.funcionario;
      l.push("", "*" + f.nome + "*" + (f.funcao ? " (" + f.funcao + ")" : ""));
      if (f.desligamento && f.desligamento.slice(0, 7) === (ano + "-" + (mes < 10 ? "0" : "") + mes)) l.push("Desligado em " + dataBR(f.desligamento));
      if (f.admissao && f.admissao.slice(0, 7) === (ano + "-" + (mes < 10 ? "0" : "") + mes)) l.push("Admitido em " + dataBR(f.admissao));
      l.push("Faltas: " + (r.faltas.length ? r.faltas.length + " (" + r.faltas.map(function (o) {
        return diaMes(o.data) + (o.justificada ? " justificada" : " sem justificativa");
      }).join(", ") + ")" : "nenhuma"));
      l.push("Atestados: " + (r.atestados.length ? r.diasAtestado + (r.diasAtestado === 1 ? " dia" : " dias") + " (" + r.atestados.map(function (o) {
        return "a partir de " + diaMes(o.data) + ", " + o.dias + (+o.dias === 1 ? " dia" : " dias");
      }).join("; ") + ")" : "nenhum"));
      l.push("Folgas: " + (r.folgas.length ? r.folgas.length + " (" + r.folgas.map(function (o) { return diaMes(o.data); }).join(", ") + ")" : "nenhuma"));
      l.push("Feriados trabalhados: " + (r.feriadosTrabalhados.length ? r.feriadosTrabalhados.map(function (x) {
        return diaMes(x.data) + (x.nome ? " " + x.nome : "");
      }).join(", ") : "nenhum"));
      if (r.diasFerias) l.push("Férias: " + r.diasFerias + (r.diasFerias === 1 ? " dia" : " dias") + " no mês");
      if (r.suspensoes.length) l.push("Suspensão: " + r.diasSuspensao + (r.diasSuspensao === 1 ? " dia" : " dias") + " (" + r.suspensoes.map(function (o) {
        return "a partir de " + diaMes(o.data);
      }).join("; ") + ")");
      if (r.advertencias.length) l.push("Advertências: " + r.advertencias.map(function (o) { return diaMes(o.data); }).join(", "));
    });
    return l.join("\n");
  }

  // Equipe num dia: quem está na escala, quem faltou, atestado, folga (para a Visão geral)
  function equipeDoDia(ctx, funcionarios, t) {
    var r = { trabalhando: [], faltas: [], atestados: [], folgas: [], semEscala: [], ferias: [], suspensos: [] };
    (funcionarios || []).forEach(function (f) {
      var d = diaDoFuncionario(ctx, f, t);
      var x = { nome: f.nome, id: f.id, entrada: d.entrada, saida: d.saida, ocorrencia: d.ocorrencia };
      if (d.tipo === "trabalho") r.trabalhando.push(x);
      else if (d.tipo === "falta") r.faltas.push(x);
      else if (d.tipo === "atestado") r.atestados.push(x);
      else if (d.tipo === "folga") r.folgas.push(x);
      else if (d.tipo === "sem_escala") r.semEscala.push(x);
      else if (d.tipo === "ferias") r.ferias.push(x);
      else if (d.tipo === "suspensao") r.suspensos.push(x);
    });
    return r;
  }

  /*
   * Quem está na loja num dia, para a aba Pessoas: { fechado: texto|null, turnos: [{ texto "7–13h", classe, nomes }],
   * fora: [{ nome, texto, classe }] (folga, falta, atestado, férias...), descobertos: [{ de, ate }] em minutos }
   */
  function quadroDoDia(ctx, funcionarios, t) {
    var r = { fechado: null, turnos: [], fora: [], descobertos: [] }, por = {}, dias = [];
    (funcionarios || []).forEach(function (f) {
      var x = diaDoFuncionario(ctx, f, t), nome = String(f.nome || "").split(/\s+/)[0];
      if (x.tipo === "fora") return;
      if (x.tipo === "domingo") { r.fechado = "Domingo: loja fechada"; return; }
      if (x.tipo === "feriado") { r.fechado = "Feriado" + (x.feriado && x.feriado.nome ? ": " + x.feriado.nome : ""); return; }
      dias.push({ nome: nome, x: x });
      var c = celulaEscala(x);
      if (x.tipo === "trabalho") {
        var k = c.texto;
        if (!por[k]) { por[k] = { texto: c.texto + "h", classe: c.classe, nomes: [], ini: minutos(x.entrada) }; r.turnos.push(por[k]); }
        por[k].nomes.push(nome);
      } else {
        r.fora.push({ nome: nome, texto: x.tipo === "folga_escala" ? "não trabalha" : x.tipo === "sem_escala" ? "sem escala" : c.texto, classe: c.classe });
      }
    });
    if (r.turnos.length || r.fora.length) r.fechado = null;
    r.turnos.sort(function (a, b) { return a.ini - b.ini; });
    r.descobertos = horasDoDia(dias).descobertos;
    return r;
  }

  // " (almoço 12:00–13:00)" ou " (almoço 1h)" quando não há hora marcada
  function textoAlmoco(x) {
    if (!x.intervalo) return "";
    if (x.almoco) return " (almoço " + x.almoco + "–" + horaMais(x.almoco, x.intervalo) + ")";
    return " (almoço " + horas(x.intervalo) + ")";
  }
  function horaMais(h, min) {
    var m = (minutos(h) + min) % 1440;
    return (m < 600 ? "0" : "") + Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60);
  }

  // Texto curto do dia na escala
  function textoDia(x) {
    switch (x.tipo) {
      case "trabalho": return (x.funcaoSabado ? (x.funcaoSabado === "abertura" ? "Abertura " : "Fechamento ") : "") +
        x.entrada + "–" + x.saida + textoAlmoco(x) + (x.ocorrencia && x.ocorrencia.tipo === "feriado_trabalhado" ? " (feriado)" : "");
      case "folga": return "Folga";
      case "folga_escala": return x.funcaoSabado === "folga" ? "Folga do sábado" : "Não trabalha";
      case "falta": return x.ocorrencia.justificada ? "Falta justificada" : "Falta";
      case "atestado": return "Atestado";
      case "suspensao": return "Suspenso";
      case "ferias": return "Férias";
      case "feriado": return "Feriado";
      case "domingo": return "Fechado";
      case "sem_escala": return "Sem turma";
      default: return "—";
    }
  }

  /*
   * Banco de horas pela escala: em cada semana (segunda a sábado) entram as horas da escala menos a jornada
   * (ex.: 48h − 44h = +4h; 40h − 44h = −4h). Semanas com férias da pessoa não contam; antes da admissão também não.
   * -> [{ segunda, sabado, minutos, jornada, saldo, acumulado }]
   */
  function bancoDaEscala(ctx, f, de, ate) {
    var jornada = +f.jornada_semanal_min || 2640, r = [], acc = 0;
    for (var seg = segundaDaSemana(de); seg <= ate; seg = FE.somarDias(seg, 7)) {
      var sab = FE.somarDias(seg, 5);
      if ((f.admissao && sab < f.admissao) || (f.desligamento && seg > f.desligamento)) continue;
      var ferias = (ctx.ferias || []).some(function (p) {
        return p.funcionario === f.id && p.inicio <= sab && seg <= FE.somarDias(p.inicio, (+p.dias || 1) - 1);
      });
      if (ferias) continue;
      var min = 0;
      for (var i = 0; i < 6; i++) min += minutosDoDia(escalaDoDia(ctx, f, FE.somarDias(seg, i)));
      acc += min - jornada;
      r.push({ segunda: seg, sabado: sab, minutos: min, jornada: jornada, saldo: min - jornada, acumulado: acc });
    }
    return r;
  }

  // Escala da semana (segunda a sábado) para o WhatsApp da equipe
  function textoEscalaSemana(ctx, funcionarios, segunda) {
    var fim = FE.somarDias(segunda, 5);
    var l = ["*Escala do Supermercado Veneza*", "Semana de " + dataBR(segunda).slice(0, 5) + " a " + dataBR(fim).slice(0, 5)];
    var fs = (funcionarios || []).slice().sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), "pt-BR"); });
    for (var i = 0; i < 6; i++) {
      var t = FE.somarDias(segunda, i), fer = feriadoDoDia(t, ctx.feriados);
      var linhas = fs.map(function (f) {
        var x = diaDoFuncionario(ctx, f, t);
        return x.tipo === "fora" ? null : String(f.nome).split(/\s+/)[0] + ": " + textoDia(x);
      }).filter(Boolean);
      if (!linhas.length) continue;
      l.push("", "*" + DIAS[i + 1] + " " + dataBR(t).slice(0, 5) + "*" + (fer ? " (" + fer.nome + (fer.facultativo ? ", facultativo" : "") + ")" : ""));
      l = l.concat(linhas);
    }
    if (l.length === 2) l.push("", "Ninguém na escala.");
    return l.join("\n");
  }

  /* ---------- Quadro da semana e horas do dia (tela Escala) ---------- */

  // "07:00" -> "7", "07:30" -> "7:30"
  function horaQuadro(h) {
    var p = String(h || "").split(":");
    return String(+p[0]) + (+p[1] ? ":" + p[1] : "");
  }

  // Célula do quadro: { texto, classe } (classe: turno0, turno1, turno2, folga, falta, ausente, ferias, fechado, vazio)
  function celulaEscala(x) {
    switch (x.tipo) {
      case "trabalho":
        var ordem = x.horario ? Math.min(2, +x.horario.ordem || 0) : 0;
        if (x.funcaoSabado === "abertura") ordem = 0;
        if (x.funcaoSabado === "fechamento") ordem = 1;
        return { texto: horaQuadro(x.entrada) + "–" + horaQuadro(x.saida), classe: "turno" + ordem };
      case "folga": case "folga_escala": return { texto: "Folga", classe: "folga" };
      case "falta": return { texto: "Falta", classe: "falta" };
      case "atestado": return { texto: "Atest.", classe: "ausente" };
      case "suspensao": return { texto: "Susp.", classe: "falta" };
      case "ferias": return { texto: "Férias", classe: "ferias" };
      case "feriado": return { texto: "Feriado", classe: "fechado" };
      case "domingo": return { texto: "Fechado", classe: "fechado" };
      case "fora": return { texto: "", classe: "vazio" };
      default: return { texto: "—", classe: "vazio" };
    }
  }

  /*
   * Horas de um dia: dias = [{ nome, x (diaDoFuncionario) }] -> { de, ate (minutos), barras: [{ nome, ini, fim, texto, classe }],
   * descobertos: [{ de, ate }] (trechos entre a 1ª entrada e a última saída sem ninguém) }
   */
  function horasDoDia(dias) {
    var barras = [], de = 7 * 60, ate = 21 * 60;
    dias.forEach(function (d) {
      var c = celulaEscala(d.x);
      if (d.x.tipo !== "trabalho") { barras.push({ nome: d.nome, ini: null, fim: null, texto: textoDia(d.x), classe: c.classe }); return; }
      var ini = minutos(d.x.entrada), fim = ini + duracao(d.x.entrada, d.x.saida);
      de = Math.min(de, ini); ate = Math.max(ate, fim);
      barras.push({ nome: d.nome, ini: ini, fim: fim, texto: c.texto + "h", classe: c.classe });
    });
    var trab = barras.filter(function (b) { return b.ini != null; });
    var descobertos = [];
    if (trab.length) {
      var a = Math.min.apply(null, trab.map(function (b) { return b.ini; })), z = Math.max.apply(null, trab.map(function (b) { return b.fim; }));
      var buraco = null;
      for (var m = a; m < z; m += 15) {
        var alguem = trab.some(function (b) { return b.ini <= m && m < b.fim; });
        if (!alguem && !buraco) buraco = { de: m, ate: m + 15 };
        else if (!alguem) buraco.ate = m + 15;
        else if (buraco) { descobertos.push(buraco); buraco = null; }
      }
      if (buraco) descobertos.push(buraco);
    }
    return { de: de, ate: ate, barras: barras, descobertos: descobertos };
  }

  // Tempo de casa: "51 dias" (menos de 3 meses), "1 ano e 11 meses", "2 anos", "8 meses"
  function tempoDeCasa(admissao, hoje) {
    if (!admissao || !hoje || hoje < admissao) return "";
    var a = admissao.split("-").map(Number), h = hoje.split("-").map(Number);
    var meses = (h[0] - a[0]) * 12 + (h[1] - a[1]) - (h[2] < a[2] ? 1 : 0);
    if (meses < 3) {
      var dias = Math.round((Date.UTC(h[0], h[1] - 1, h[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
      return dias + (dias === 1 ? " dia" : " dias");
    }
    var an = Math.floor(meses / 12), m = meses % 12, p = [];
    if (an) p.push(an + (an === 1 ? " ano" : " anos"));
    if (m) p.push(m + (m === 1 ? " mês" : " meses"));
    return p.join(" e ");
  }

  return {
    horaQuadro: horaQuadro, celulaEscala: celulaEscala, horasDoDia: horasDoDia,
    DIAS: DIAS, DIAS_CURTOS: DIAS_CURTOS, MESES: MESES,
    diaDaSemana: diaDaSemana, segundaDaSemana: segundaDaSemana, semanasEntre: semanasEntre, diasDoMes: diasDoMes,
    lerHora: lerHora, duracao: duracao, minutosDoDia: minutosDoDia, minutosDaSemana: minutosDaSemana,
    horarioDaTurma: horarioDaTurma, feriadoDoDia: feriadoDoDia, textoDia: textoDia, textoEscalaSemana: textoEscalaSemana,
    sabadoDoFuncionario: sabadoDoFuncionario, escalaDoDia: escalaDoDia, bancoDaEscala: bancoDaEscala, lerSabado: lerSabado,
    diaDoFuncionario: diaDoFuncionario, mesDoFuncionario: mesDoFuncionario, resumoFuncionario: resumoFuncionario,
    ativosNoMes: ativosNoMes, equipeDoDia: equipeDoDia, quadroDoDia: quadroDoDia, textoResumo: textoResumo, rotuloMes: rotuloMes, horas: horas, dataBR: dataBR, tempoDeCasa: tempoDeCasa
  };
});
