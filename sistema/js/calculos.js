/*
 * Cálculos do Sistema Veneza.
 * Funções puras, sem tela e sem banco: rodam no navegador e no Node (testes).
 * Todo valor em dinheiro é um número inteiro de CENTAVOS. Nunca usar float para somar.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.Calculos = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Valores em centavos
  var CEDULAS = [200, 500, 1000, 2000, 5000, 10000];
  var MOEDAS = [5, 10, 25, 50, 100];
  var FUNDO_PADRAO = 30000; // R$ 300,00
  var TROCO_PADRAO = 50000; // R$ 500,00 (cada caixa pode ter o seu em configuracoes.troco_caixas)

  function inteiro(n) {
    n = Number(n);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }

  // Quantidade digitada: só inteiros >= 0
  function quantidade(n) {
    var q = inteiro(n);
    return q > 0 ? q : 0;
  }

  // contagem = { "200": 25, "5000": 9, ... } (chave = valor em centavos)
  function calcularContagem(contagem) {
    contagem = contagem || {};
    function linhas(valores) {
      return valores.map(function (v) {
        var q = quantidade(contagem[v]);
        return { valor: v, quantidade: q, subtotal: v * q };
      });
    }
    function soma(ls) {
      return ls.reduce(function (s, l) { return s + l.subtotal; }, 0);
    }
    var cedulas = linhas(CEDULAS);
    var moedas = linhas(MOEDAS);
    var totalCedulas = soma(cedulas);
    var totalMoedas = soma(moedas);
    return {
      cedulas: cedulas,
      moedas: moedas,
      totalCedulas: totalCedulas,
      totalMoedas: totalMoedas,
      total: totalCedulas + totalMoedas
    };
  }

  // Esperado = Fundo + Vendas em dinheiro + Recebimentos em dinheiro + Suprimentos − Sangrias
  //            − Devoluções (dinheiro devolvido ao cliente, vem do cupom do Diamante)
  function calcularEsperado(p) {
    return inteiro(p.fundo) + inteiro(p.vendas) + inteiro(p.recebimentos) +
      inteiro(p.suprimentos) - inteiro(p.sangrias) - inteiro(p.devolucoes);
  }

  // Diferença = Contado − Esperado (positivo = sobra, negativo = falta)
  function calcularDiferenca(contado, esperado) {
    return inteiro(contado) - inteiro(esperado);
  }

  function classificarDiferenca(dif) {
    dif = inteiro(dif);
    if (dif > 0) return "sobra";
    if (dif < 0) return "falta";
    return "bateu";
  }

  // Quanto vai para o cofre depois de separar o troco de amanhã
  function calcularCofre(contado, trocoAmanha) {
    return inteiro(contado) - inteiro(trocoAmanha);
  }

  // Soma sangrias e suprimentos de uma lista, opcionalmente filtrando por data e caixa
  function somarMovimentos(movimentos, data, caixa) {
    var r = { sangrias: 0, suprimentos: 0 };
    (movimentos || []).forEach(function (m) {
      if (data && m.data !== data) return;
      if (caixa && m.caixa !== caixa) return;
      if (m.tipo === "sangria") r.sangrias += inteiro(m.valor_centavos);
      else if (m.tipo === "suprimento") r.suprimentos += inteiro(m.valor_centavos);
    });
    return r;
  }

  // Fundo do fechamento = total da última abertura do mesmo caixa no mesmo dia (ou padrão)
  function fundoDoDia(conferencias, data, caixa) {
    var aberturas = (conferencias || []).filter(function (c) {
      return c.tipo === "abertura" && c.data === data && c.caixa === caixa;
    });
    if (!aberturas.length) return FUNDO_PADRAO;
    aberturas.sort(function (a, b) { return String(a.hora).localeCompare(String(b.hora)); });
    return inteiro(aberturas[aberturas.length - 1].total_centavos);
  }

  // Calcula um fechamento completo a partir dos dados digitados
  function calcularFechamento(p) {
    var cont = calcularContagem(p.contagem);
    var contado = p.contado != null ? inteiro(p.contado) : cont.total;
    var esperado = calcularEsperado(p);
    var diferenca = calcularDiferenca(contado, esperado);
    return {
      contado: contado,
      esperado: esperado,
      diferenca: diferenca,
      situacao: classificarDiferenca(diferenca),
      cofre: calcularCofre(contado, p.trocoAmanha == null ? TROCO_PADRAO : p.trocoAmanha)
    };
  }

  /*
   * Converte texto digitado em centavos. Aceita "1.037,08", "1037,08", "1037.08",
   * "R$ 17", "17,5". Devolve null se não for um valor válido (ou negativo).
   */
  function reaisParaCentavos(texto) {
    if (typeof texto === "number") {
      if (!Number.isFinite(texto) || texto < 0) return null;
      texto = texto.toFixed(2);
    }
    var s = String(texto == null ? "" : texto).replace(/R\$/gi, "").replace(/[\s ]/g, "");
    if (s === "") return null;
    var inteiraParte, fracao;
    if (s.indexOf(",") >= 0) {
      if (!/^\d{1,3}(\.\d{3})*(,\d{0,2})?$|^\d+(,\d{0,2})?$/.test(s)) return null;
      var partes = s.replace(/\./g, "").split(",");
      inteiraParte = partes[0];
      fracao = partes[1] || "";
    } else if (/^\d+\.\d{1,2}$/.test(s)) {
      var p2 = s.split(".");
      inteiraParte = p2[0];
      fracao = p2[1];
    } else if (/^\d{1,3}(\.\d{3})+$|^\d+$/.test(s)) {
      inteiraParte = s.replace(/\./g, "");
      fracao = "";
    } else {
      return null;
    }
    fracao = (fracao + "00").slice(0, 2);
    return parseInt(inteiraParte || "0", 10) * 100 + parseInt(fracao, 10);
  }

  // Formata centavos como moeda brasileira (só para mostrar; a conta já foi feita em inteiros)
  function formatarBRL(centavos) {
    return (inteiro(centavos) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      .replace(/ /g, " ");
  }

  // Valor da cédula/moeda: R$ 2 / R$ 0,25 / R$ 1,00 (como no modelo do WhatsApp)
  function rotuloValor(centavos) {
    if (centavos >= 200) return "R$ " + centavos / 100;
    return formatarBRL(centavos);
  }

  // Data ISO (2026-10-23) -> 23/10/2026
  function dataBR(iso) {
    if (!iso) return "";
    var p = String(iso).slice(0, 10).split("-");
    return p[2] + "/" + p[1] + "/" + p[0];
  }

  // Hora "19:18:00" -> "19:18"
  function horaCurta(h) {
    return String(h || "").slice(0, 5);
  }

  /*
   * Situação de um caixa num dia, pela ordem das contagens (hora):
   * "sem_registro" (nada no dia), "aberto" (a última é uma abertura) ou "fechado" (a última é um fechamento).
   * Fechamento que ainda espera o cupom (pendente) já conta como fechado.
   */
  function ordemConferencia(a, b) {
    var x = String(a.hora || "").slice(0, 8), y = String(b.hora || "").slice(0, 8);
    if (x !== y) return x < y ? -1 : 1;
    return String(a.criado_em || "").localeCompare(String(b.criado_em || ""));
  }
  function situacaoDoCaixa(conferencias, caixa, data) {
    var doDia = (conferencias || []).filter(function (c) { return c.caixa === caixa && c.data === data; })
      .sort(ordemConferencia);
    var ultima = doDia[doDia.length - 1] || null;
    return {
      estado: !ultima ? "sem_registro" : ultima.tipo === "abertura" ? "aberto" : "fechado",
      ultima: ultima,
      registros: doDia,
      aberturas: doDia.filter(function (c) { return c.tipo === "abertura"; }).length,
      fechamentos: doDia.filter(function (c) { return c.tipo === "fechamento"; }).length,
      pendentes: doDia.filter(ehPendente).length
    };
  }

  // Pode registrar esta contagem? { ok, motivo } (ok = false bloqueia) ou { ok: true, aviso }
  function podeRegistrar(situacao, tipo) {
    var u = situacao && situacao.ultima;
    if (tipo === "abertura") {
      if (situacao && situacao.estado === "aberto") {
        return { ok: false, motivo: "Este caixa já está aberto (abertura das " + horaCurta(u.hora) + "). Feche antes de abrir de novo." };
      }
      return { ok: true };
    }
    if (!situacao || situacao.estado === "sem_registro") {
      return { ok: true, aviso: "Não há abertura deste caixa no dia. Dá para fechar assim mesmo." };
    }
    if (situacao.estado === "fechado") {
      return { ok: true, aviso: "Este caixa já foi fechado às " + horaCurta(u.hora) + " e não tem abertura depois. Dá para fechar assim mesmo." };
    }
    return { ok: true };
  }

  // Fechamento salvo só com a contagem, esperando o cupom do Diamante
  function ehPendente(c) {
    return !!c && c.tipo === "fechamento" && c.pendente === true;
  }

  // Abertura do mesmo caixa e dia logo antes deste fechamento (para comparar com o fundo do cupom)
  function aberturaAntes(conferencias, fechamento) {
    var antes = (conferencias || []).filter(function (c) {
      return c.tipo === "abertura" && c.caixa === fechamento.caixa && c.data === fechamento.data &&
        c.id !== fechamento.id && (!fechamento.hora || String(c.hora).slice(0, 5) <= String(fechamento.hora).slice(0, 5));
    }).sort(ordemConferencia);
    return antes[antes.length - 1] || null;
  }

  /*
   * Separa o troco de amanhã a partir da contagem do fechamento (o que fica na gaveta e o que vai para o cofre).
   * p = { contagem, alvo (centavos), ideal (contagem desejada: a abertura do dia; opcional),
   *       notas50 (quantas de R$ 50 deixar, padrão 2), cofreSempre (padrão R$ 100 e R$ 200) }
   * Regras: deixa exatamente o alvo; moedas ficam (só saem os centavos que não fecham o valor redondo, ou se
   * passarem do alvo); R$ 50 = notas50; R$ 100 e R$ 200 nunca ficam; cédulas pequenas o mais perto do ideal
   * (sem ideal: ficam todas e saem primeiro as maiores). Sem dinheiro suficiente: deixa o que der e diz quanto falta.
   * Devolve { deixar, cofre, totalDeixar, totalCofre, exato, falta }.
   */
  function separarTroco(p) {
    var cont = {};
    Object.keys(p.contagem || {}).forEach(function (k) { var q = quantidade(p.contagem[k]); if (q > 0) cont[k] = q; });
    var alvo = Math.max(0, inteiro(p.alvo));
    var n50 = p.notas50 == null ? 2 : quantidade(p.notas50);
    var proibidas = (p.cofreSempre || [10000, 20000]).map(String);
    var ideal = p.ideal || null;
    var U = 5;                                   // menor moeda: tudo em múltiplos de 5 centavos
    var A = Math.floor(alvo / U);
    var valores = Object.keys(cont).map(Number).filter(function (v) { return v % U === 0; }).sort(function (a, b) { return a - b; });
    function custo(v, k) {
      var f = cont[v];
      if (proibidas.indexOf(String(v)) >= 0) return k ? Infinity : 0;
      if (v < 200) return (f - k) * 5;           // tirar moeda custa caro
      if (v === 5000) return Math.abs(k - Math.min(n50, f)) * 4;
      if (ideal) { var i = quantidade(ideal[v]); return k < i ? (i - k) * 2 : k - i; }   // ficar abaixo da abertura custa mais
      return (f - k) * (1 - v / 100000);         // sem ideal: tira primeiro as maiores
    }
    var dp = new Float64Array(A + 1).fill(Infinity);
    dp[0] = 0;
    var escolhas = [];
    valores.forEach(function (v) {
      var u = v / U, f = cont[v], novo = new Float64Array(A + 1).fill(Infinity), esc = new Int32Array(A + 1).fill(-1);
      for (var a = 0; a <= A; a++) {
        if (dp[a] === Infinity) continue;
        for (var k = 0; k <= f && a + k * u <= A; k++) {
          var c = dp[a] + custo(v, k);
          if (c < novo[a + k * u]) { novo[a + k * u] = c; esc[a + k * u] = k; }
        }
      }
      escolhas.push({ v: v, u: u, esc: esc, antes: dp });
      dp = novo;
    });
    // exato, ou o maior valor possível abaixo do alvo
    var fim = A;
    while (fim > 0 && dp[fim] === Infinity) fim--;
    var deixar = {}, cofre = {}, a = fim;
    for (var i = escolhas.length - 1; i >= 0; i--) {
      var e = escolhas[i], k = e.esc[a];
      if (k < 0) k = 0;
      deixar[e.v] = k;
      a -= k * e.u;
    }
    var totalDeixar = 0, totalCofre = 0;
    Object.keys(cont).forEach(function (v) {
      var d = deixar[v] || 0;
      deixar[v] = d;
      cofre[v] = cont[v] - d;
      totalDeixar += d * +v;
      totalCofre += (cont[v] - d) * +v;
    });
    Object.keys(deixar).forEach(function (v) { if (!deixar[v]) delete deixar[v]; });
    Object.keys(cofre).forEach(function (v) { if (!cofre[v]) delete cofre[v]; });
    return { deixar: deixar, cofre: cofre, totalDeixar: totalDeixar, totalCofre: totalCofre,
      exato: totalDeixar === alvo, falta: Math.max(0, alvo - totalDeixar) };
  }

  // Diferenças entre duas contagens (ex.: troco separado × abertura contada): [{ valor, a, b }]
  function compararContagens(a, b) {
    var ks = {};
    Object.keys(a || {}).concat(Object.keys(b || {})).forEach(function (k) { ks[k] = true; });
    return Object.keys(ks).map(Number).sort(function (x, y) { return y - x; }).map(function (v) {
      return { valor: v, a: quantidade((a || {})[v]), b: quantidade((b || {})[v]) };
    }).filter(function (x) { return x.a !== x.b; });
  }

  // Último fechamento do caixa antes desta abertura (para puxar o troco separado ou a sugestão)
  function ultimoFechamento(conferencias, caixa, data, hora) {
    var l = (conferencias || []).filter(function (c) {
      return c.tipo === "fechamento" && c.caixa === caixa &&
        (c.data < data || (c.data === data && (!hora || String(c.hora).slice(0, 5) <= String(hora).slice(0, 5))));
    }).sort(function (x, y) { return (x.data + String(x.hora)).localeCompare(y.data + String(y.hora)); });
    return l[l.length - 1] || null;
  }

  /*
   * Resumo do mês. Recebe conferências e movimentos já filtrados pelo mês.
   * Só fechamentos contam para sobras/faltas.
   */
  function resumoMensal(conferencias, movimentos) {
    function novoGrupo(nome) {
      return { nome: nome, fechamentos: 0, sobras: 0, faltas: 0, saldo: 0, maiorFalta: 0, maiorSobra: 0 };
    }
    function acumular(g, dif) {
      g.fechamentos += 1;
      if (dif > 0) g.sobras += dif;
      if (dif < 0) g.faltas += -dif;
      g.saldo += dif;
      if (dif > g.maiorSobra) g.maiorSobra = dif;
      if (-dif > g.maiorFalta) g.maiorFalta = -dif;
    }

    var porCaixa = {}, porOperador = {}, porDia = {};
    var totais = { sangrias: 0, suprimentos: 0, vendasDinheiro: 0, fechamentos: 0, saldo: 0, pendentes: 0 };

    (conferencias || []).forEach(function (c) {
      if (c.tipo !== "fechamento") return;
      if (ehPendente(c)) { totais.pendentes += 1; return; }
      var dif = inteiro(c.diferenca_centavos);
      var op = (c.operador || "").trim() || "(sem operador)";
      acumular(porCaixa[c.caixa] = porCaixa[c.caixa] || novoGrupo(c.caixa), dif);
      acumular(porOperador[op] = porOperador[op] || novoGrupo(op), dif);
      totais.vendasDinheiro += inteiro(c.vendas_dinheiro_centavos);
      totais.fechamentos += 1;
      totais.saldo += dif;
      var d = porDia[c.data] = porDia[c.data] || { data: c.data, caixas: {}, diferenca: 0, vendasDinheiro: 0, sangrias: 0, suprimentos: 0 };
      d.caixas[c.caixa] = (d.caixas[c.caixa] || 0) + dif;
      d.diferenca += dif;
      d.vendasDinheiro += inteiro(c.vendas_dinheiro_centavos);
    });

    (movimentos || []).forEach(function (m) {
      var v = inteiro(m.valor_centavos);
      var d = porDia[m.data] = porDia[m.data] || { data: m.data, caixas: {}, diferenca: 0, vendasDinheiro: 0, sangrias: 0, suprimentos: 0 };
      if (m.tipo === "sangria") { totais.sangrias += v; d.sangrias += v; }
      if (m.tipo === "suprimento") { totais.suprimentos += v; d.suprimentos += v; }
    });

    function lista(obj) {
      return Object.keys(obj).sort().map(function (k) { return obj[k]; });
    }
    return {
      porCaixa: lista(porCaixa),
      porOperador: lista(porOperador),
      porDia: lista(porDia),
      totais: totais
    };
  }

  return {
    CEDULAS: CEDULAS,
    MOEDAS: MOEDAS,
    FUNDO_PADRAO: FUNDO_PADRAO,
    TROCO_PADRAO: TROCO_PADRAO,
    calcularContagem: calcularContagem,
    calcularEsperado: calcularEsperado,
    calcularDiferenca: calcularDiferenca,
    classificarDiferenca: classificarDiferenca,
    calcularCofre: calcularCofre,
    calcularFechamento: calcularFechamento,
    somarMovimentos: somarMovimentos,
    fundoDoDia: fundoDoDia,
    situacaoDoCaixa: situacaoDoCaixa,
    podeRegistrar: podeRegistrar,
    ehPendente: ehPendente,
    aberturaAntes: aberturaAntes,
    separarTroco: separarTroco,
    compararContagens: compararContagens,
    ultimoFechamento: ultimoFechamento,
    reaisParaCentavos: reaisParaCentavos,
    formatarBRL: formatarBRL,
    rotuloValor: rotuloValor,
    dataBR: dataBR,
    horaCurta: horaCurta,
    resumoMensal: resumoMensal
  };
});
