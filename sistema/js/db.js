/*
 * Acesso aos dados. Usa o Supabase; com ?demo=1 na URL usa um banco de mentira
 * guardado só neste aparelho (para testar as telas sem configurar nada).
 */
(function () {
  "use strict";
  var C = window.Calculos;
  var CFG = window.VENEZA_CONFIG || {};

  var CAMPOS_CONFERENCIA = ["tipo", "caixa", "operador", "data", "hora", "contagem", "fundo_centavos",
    "vendas_dinheiro_centavos", "recebimentos_dinheiro_centavos", "pix_centavos", "debito_centavos",
    "credito_centavos", "carteira_centavos", "troco_amanha_centavos", "observacao", "cupom", "pendente", "troco_separado"];
  var CAMPOS_MOVIMENTO = ["tipo", "caixa", "data", "hora", "valor_centavos", "motivo", "responsavel"];
  var CAMPOS_MAQUINA = ["numero", "apelido", "caixa", "ativa"];
  var CAMPOS_TROCA = ["data", "maquina", "caixa", "hora_de", "hora_ate", "observacao"];
  var CAMPOS_PRODUTO = ["codigo", "ean", "referencia", "descricao", "unidade", "preco_centavos", "estoque", "estoque_em"];
  var CAMPOS_NOTA = ["data", "serie", "nota", "forma", "caixa", "valor_centavos", "valor_nf_centavos", "cliente"];
  var CAMPOS_VENDA = ["codigo", "descricao", "unidade", "quantidade", "total_centavos", "lucro_centavos", "classe", "estoque"];
  var CAMPOS_BANCO = ["chave", "data", "hora", "data_lancamento", "tipo", "categoria", "pagador_tipo", "pagador",
    "documento", "valor_centavos"];
  var CAMPOS_TAXA = ["modalidade", "bandeira", "parcelas", "taxa", "prazo_dias_uteis"];
  var CAMPOS_RECEBIVEL = ["chave", "data_pagamento", "data_prevista", "data_venda", "hora_venda", "tipo", "forma_original",
    "modalidade", "parcela", "parcelas", "bandeira", "valor_bruto", "taxa", "valor_liquido", "status", "nsu", "autorizacao",
    "txid", "maquina", "descricao"];
  var CAMPOS_CIELO = ["chave", "data", "hora", "forma", "forma_original", "parcelas", "bandeira", "valor_centavos",
    "aprovada", "status", "maquina", "nsu", "autorizacao", "id_pix", "txid", "pagador"];

  // RH: tabela rh_<nome> e campos que a tela pode gravar
  var CAMPOS_RH = {
    funcionarios: ["nome", "funcao", "admissao", "desligamento", "telefone", "salario_centavos", "turma", "observacao",
      "nascimento", "cpf", "rg", "pis", "ctps", "endereco", "email", "estado_civil", "escolaridade", "dependentes",
      "contato_emergencia", "pix", "uniforme", "gratificacao_centavos", "jornada_semanal_min",
      "desligamento_tipo", "desligamento_aviso", "desligamento_motivo", "desligamento_passos", "fgts_saldo_centavos"],
    turmas: ["nome", "ordem"],
    horarios: ["nome", "ordem", "dias"],
    ocorrencias: ["funcionario", "tipo", "data", "dias", "justificada", "motivo", "banco"],
    feriados: ["data", "nome"],
    holerites: ["funcionario", "referencia", "recebido_em", "observacao"],
    banco_horas: ["funcionario", "data", "minutos", "motivo"],
    sabado: ["semana", "funcionario", "funcao"],
    ferias: ["funcionario", "aquisitivo_inicio", "inicio", "dias", "observacao"],
    historico: ["funcionario", "data", "campo", "antes", "depois", "observacao"],
    exames: ["funcionario", "tipo", "data", "validade", "apto", "observacao"],
    treinamentos: ["funcionario", "data", "nome", "horas", "validade", "observacao"],
    entregas: ["funcionario", "data", "item", "quantidade", "ca", "devolvido_em", "observacao"]
  };
  // tabelas do RH ligadas a um funcionário (funcionário com registros não se apaga)
  var RH_DO_FUNCIONARIO = ["ocorrencias", "holerites", "banco_horas", "ferias", "exames", "treinamentos", "entregas"];
  function camposRH(nome) {
    if (!CAMPOS_RH[nome]) throw new Error("tabela do RH desconhecida: " + nome);
    return CAMPOS_RH[nome];
  }

  function filtrarCampos(obj, campos) {
    var r = {};
    campos.forEach(function (c) { if (obj[c] !== undefined) r[c] = obj[c]; });
    return r;
  }

  // Transforma qualquer erro em uma mensagem clara em português
  function erroAmigavel(e, acao) {
    acao = acao || "concluir a operação";
    var msg = (e && (e.message || e.error_description || e.msg)) || String(e || "");
    var codigo = e && e.code;
    var status = e && e.status;
    var err = new Error();
    if ((typeof navigator !== "undefined" && navigator.onLine === false) ||
        /failed to fetch|networkerror|network request failed|load failed/i.test(msg)) {
      err.message = "Sem internet. Não foi possível " + acao + ". O que você digitou continua aqui; tente de novo quando a conexão voltar.";
      err.tipo = "rede";
    } else if (status === 401 || codigo === "PGRST301" || codigo === "PGRST303" || /jwt|token|session/i.test(msg)) {
      err.message = "Sua sessão expirou. Entre de novo para " + acao + ". O que você digitou não foi perdido.";
      err.tipo = "sessao";
    } else if (codigo === "23505" || /duplicate key/i.test(msg)) {
      err.message = "Não foi possível " + acao + ": esse registro já existe (mesma data/tipo ou mesmo mês).";
      err.tipo = "repetido";
    } else if (codigo === "23503" || /foreign key/i.test(msg)) {
      err.message = "Não foi possível " + acao + ": há outros registros ligados a este. Para um funcionário, preencha a data de desligamento em vez de apagar.";
      err.tipo = "ligado";
    } else if (codigo === "42501" || /row-level security|permission denied/i.test(msg)) {
      err.message = "Seu usuário não tem permissão. Confira se o seu e-mail está na lista de autorizados.";
      err.tipo = "permissao";
    } else if (/rate limit|only request this after|too many/i.test(msg) || status === 429) {
      err.message = "Muitos pedidos seguidos. Espere alguns minutos e tente de novo.";
      err.tipo = "limite";
    } else if (/should be different from the old/i.test(msg)) {
      err.message = "A senha nova precisa ser diferente da atual.";
      err.tipo = "senha";
    } else if (/password should|weak password|password is known|pwned/i.test(msg)) {
      err.message = "Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.";
      err.tipo = "senha";
    } else if (/email address not authorized|not authorized/i.test(msg)) {
      err.message = "O Supabase não envia e-mail para este endereço (limite do plano gratuito). Peça ao Italo para definir a senha pelo painel do Supabase.";
      err.tipo = "email";
    } else if (/invalid login credentials/i.test(msg)) {
      err.message = "E-mail ou senha incorretos.";
      err.tipo = "login";
    } else if (/email not confirmed/i.test(msg)) {
      err.message = "Este e-mail ainda não foi confirmado no Supabase.";
      err.tipo = "login";
    } else {
      err.message = "Não foi possível " + acao + ". Detalhe: " + msg;
      err.tipo = "outro";
    }
    err.original = e;
    return err;
  }

  /* ------------------------------ Supabase ------------------------------ */

  function criarSupabase() {
    var cliente = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "veneza-auth" }
    });

    function resultado(acao) {
      return function (r) {
        if (r.error) throw erroAmigavel(r.error, acao);
        return r.data;
      };
    }
    function falhaRede(acao) {
      return function (e) {
        if (e && e.tipo) throw e;
        throw erroAmigavel(e, acao);
      };
    }
    function consulta(tabela, f, ordem) {
      var q = cliente.from(tabela).select("*");
      if (f.de) q = q.gte("data", f.de);
      if (f.ate) q = q.lte("data", f.ate);
      if (f.caixa) q = q.eq("caixa", f.caixa);
      if (f.tipo) q = q.eq("tipo", f.tipo);
      return q.order("data", { ascending: false }).order("hora", { ascending: true }).limit(5000);
    }

    return {
      modo: "supabase",
      cliente: cliente,
      sessao: function () {
        return cliente.auth.getSession().then(function (r) { return r.data && r.data.session; });
      },
      aoMudarSessao: function (cb) {
        cliente.auth.onAuthStateChange(function (evento, sessao) { cb(evento, sessao); });
      },
      entrar: function (email, senha) {
        return cliente.auth.signInWithPassword({ email: email.trim(), password: senha })
          .then(resultado("entrar"), falhaRede("entrar"));
      },
      sair: function () {
        return cliente.auth.signOut().catch(function () {});
      },
      // Envia o e-mail "Esqueci minha senha". O link volta para esta mesma página.
      pedirNovaSenha: function (email) {
        var volta = location.origin + location.pathname;
        return cliente.auth.resetPasswordForEmail(email.trim(), { redirectTo: volta })
          .then(resultado("enviar o e-mail"), falhaRede("enviar o e-mail"));
      },
      // Entra com os dados que vieram no link do e-mail
      usarLinkSenha: function (tokens) {
        return cliente.auth.setSession({ access_token: tokens.access_token, refresh_token: tokens.refresh_token })
          .then(resultado("usar o link do e-mail"), falhaRede("usar o link do e-mail"));
      },
      trocarSenha: function (senha) {
        return cliente.auth.updateUser({ password: senha })
          .then(resultado("trocar a senha"), falhaRede("trocar a senha"));
      },
      autorizado: function () {
        return cliente.rpc("autorizado").then(resultado("verificar seu acesso"), falhaRede("verificar seu acesso"));
      },
      listarConferencias: function (f) {
        return consulta("conferencias", f || {}).then(resultado("carregar o histórico"), falhaRede("carregar o histórico"));
      },
      salvarConferencia: function (dados, id) {
        var d = filtrarCampos(dados, CAMPOS_CONFERENCIA);
        var q = id ? cliente.from("conferencias").update(d).eq("id", id) : cliente.from("conferencias").insert(d);
        return q.select().single().then(resultado("salvar a conferência"), falhaRede("salvar a conferência"));
      },
      apagarConferencia: function (id) {
        return cliente.from("conferencias").delete().eq("id", id)
          .then(resultado("apagar a conferência"), falhaRede("apagar a conferência"));
      },
      // Troco separado no fechamento para a próxima abertura
      salvarTroco: function (id, troco) {
        return cliente.from("conferencias").update({ troco_separado: troco }).eq("id", id).select().single()
          .then(resultado("guardar o troco separado"), falhaRede("guardar o troco separado"));
      },
      // Cupom importado depois (aba Importar): completa o fechamento que estava "falta o cupom"
      anexarCupom: function (id, cupom) {
        return cliente.from("conferencias").update({ cupom: cupom, pendente: false }).eq("id", id).select().single()
          .then(resultado("gravar o cupom no fechamento"), falhaRede("gravar o cupom no fechamento"));
      },
      // Histórico de edições: como cada registro estava antes de ser editado ou apagado
      listarVersoes: function (f) {
        f = f || {};
        var q = cliente.from("versoes").select("*").order("feito_em", { ascending: false }).limit(f.limite || 60);
        if (f.registro) q = q.eq("registro", f.registro);
        return q.then(resultado("carregar o histórico de edições"), falhaRede("carregar o histórico de edições"));
      },
      restaurarVersao: function (v) {
        var d = filtrarCampos(v.dados || {}, v.tabela === "movimentos" ? CAMPOS_MOVIMENTO : CAMPOS_CONFERENCIA);
        var t = cliente.from(v.tabela);
        var q = v.operacao === "apagado" ? t.insert(Object.assign({ id: v.registro }, d)) : t.update(d).eq("id", v.registro);
        return q.select().single().then(resultado("desfazer a alteração"), falhaRede("desfazer a alteração"));
      },
      /* ---- RH ---- */
      listarRH: function (nome) {
        camposRH(nome);
        return cliente.from("rh_" + nome).select("*").limit(5000).then(resultado("carregar o RH"), falhaRede("carregar o RH"));
      },
      salvarRH: function (nome, dados, id) {
        var d = filtrarCampos(dados, camposRH(nome));
        var t = cliente.from("rh_" + nome);
        var q = id ? t.update(d).eq("id", id) : t.insert(d);
        return q.select().single().then(resultado("salvar no RH"), falhaRede("salvar no RH"));
      },
      apagarRH: function (nome, id) {
        camposRH(nome);
        return cliente.from("rh_" + nome).delete().eq("id", id).then(resultado("apagar"), falhaRede("apagar"));
      },
      listarMovimentos: function (f) {
        return consulta("movimentos", f || {}).then(resultado("carregar sangrias e suprimentos"), falhaRede("carregar sangrias e suprimentos"));
      },
      salvarMovimento: function (dados, id) {
        var d = filtrarCampos(dados, CAMPOS_MOVIMENTO);
        var q = id ? cliente.from("movimentos").update(d).eq("id", id) : cliente.from("movimentos").insert(d);
        return q.select().single().then(resultado("salvar o lançamento"), falhaRede("salvar o lançamento"));
      },
      apagarMovimento: function (id) {
        return cliente.from("movimentos").delete().eq("id", id)
          .then(resultado("apagar o lançamento"), falhaRede("apagar o lançamento"));
      },

      /* ---- Cielo: máquinas, trocas e vendas ---- */
      listarMaquinas: function () {
        return cliente.from("maquinas").select("*").order("numero")
          .then(resultado("carregar as máquinas"), falhaRede("carregar as máquinas"));
      },
      salvarMaquina: function (m) {
        var d = filtrarCampos(m, CAMPOS_MAQUINA);
        return cliente.from("maquinas").upsert(d, { onConflict: "numero" }).select().single()
          .then(resultado("salvar a máquina"), falhaRede("salvar a máquina"));
      },
      listarTrocas: function (f) {
        f = f || {};
        var q = cliente.from("maquina_trocas").select("*");
        if (f.de) q = q.gte("data", f.de);
        if (f.ate) q = q.lte("data", f.ate);
        return q.order("data", { ascending: false }).limit(1000)
          .then(resultado("carregar as trocas de máquina"), falhaRede("carregar as trocas de máquina"));
      },
      salvarTroca: function (t, id) {
        var d = filtrarCampos(t, CAMPOS_TROCA);
        var q = id ? cliente.from("maquina_trocas").update(d).eq("id", id) : cliente.from("maquina_trocas").insert(d);
        return q.select().single().then(resultado("salvar a troca"), falhaRede("salvar a troca"));
      },
      apagarTroca: function (id) {
        return cliente.from("maquina_trocas").delete().eq("id", id)
          .then(resultado("apagar a troca"), falhaRede("apagar a troca"));
      },
      // Vendas lidas do CSV. Venda que já existe (mesma chave) é ignorada. Devolve quantas entraram.
      importarCielo: function (vendas) { return importarSemDuplicar("cielo_vendas", CAMPOS_CIELO, vendas, "gravar as vendas da Cielo"); },
      listarCielo: function (f) { return listarTudo("cielo_vendas", CAMPOS_CIELO, f, "carregar as vendas da Cielo").then(window.Cielo.corrigirForma); },
      importarBanco: function (l) { return importarSemDuplicar("banco_lancamentos", CAMPOS_BANCO, l, "gravar o extrato do banco"); },
      // Cadastro de produtos do Diamante: o mesmo código atualiza descrição, preço e estoque
      importarProdutos: function (lista, progresso) {
        var acao = "gravar os produtos", feitos = 0, lotes = [];
        for (var i = 0; i < lista.length; i += 1000) lotes.push(lista.slice(i, i + 1000));
        return lotes.reduce(function (p, lote) {
          return p.then(function () {
            return cliente.from("produtos").upsert(lote.map(function (v) { return filtrarCampos(v, CAMPOS_PRODUTO); }), { onConflict: "codigo" })
              .then(resultado(acao), falhaRede(acao))
              .then(function () { feitos += lote.length; if (progresso) progresso(feitos, lista.length); });
          });
        }, Promise.resolve()).then(function () { return { gravados: feitos }; });
      },
      buscarProdutos: function (termo, limite) {
        var acao = "buscar produtos", t = String(termo || "").trim();
        var q = cliente.from("produtos").select(CAMPOS_PRODUTO.join(","));
        if (/^\d+$/.test(t)) q = t.length <= 6 ? q.or("codigo.eq." + t + ",ean.like.*" + t) : q.like("ean", "%" + t);
        else t.split(/\s+/).forEach(function (p) { q = q.ilike("descricao", "%" + p.replace(/[%_,()]/g, "") + "%"); });
        return q.order("estoque", { ascending: false, nullsFirst: false }).order("descricao").limit(limite || 60)
          .then(resultado(acao), falhaRede(acao));
      },
      // Notas do dia por forma (Relatório de Vendas - Notas Fiscais): grava o dia inteiro e tira as que não vieram mais
      importarNotas: function (data, lista) {
        var acao = "gravar as notas do dia", agora = new Date().toISOString();
        return cliente.from("vendas_notas").upsert(lista.map(function (n) {
          return Object.assign(filtrarCampos(n, CAMPOS_NOTA), { data: data, importado_em: agora });
        }), { onConflict: "data,serie,nota,forma" }).then(resultado(acao), falhaRede(acao)).then(function () {
          return cliente.from("vendas_notas").delete().eq("data", data).lt("importado_em", agora).then(resultado(acao), falhaRede(acao));
        }).then(function () { return { gravadas: lista.length }; });
      },
      // Sem a tabela (notas.sql ainda não rodado) devolve lista vazia: o Conferir continua funcionando
      listarNotas: function (f) {
        f = f || {};
        var acao = "carregar as notas do dia", todas = [];
        function pagina(de) {
          var q = cliente.from("vendas_notas").select(CAMPOS_NOTA.join(","));
          if (f.de) q = q.gte("data", f.de);
          if (f.ate) q = q.lte("data", f.ate);
          return q.order("data").order("serie").order("nota").order("forma").range(de, de + 999).then(function (r) {
            if (r.error && /vendas_notas|PGRST205|42P01/.test((r.error.message || "") + (r.error.code || ""))) return [];
            return resultado(acao)(r);
          }, falhaRede(acao)).then(function (l) {
            todas = todas.concat(l || []);
            return l && l.length === 1000 ? pagina(de + 1000) : todas;
          });
        }
        return pagina(0);
      },
      // Vendas do mês (Curva ABC): grava o mês inteiro e tira os produtos que não estão mais no relatório
      importarVendas: function (mes, lista, progresso) {
        var acao = "gravar as vendas do mês", feitos = 0, lotes = [], agora = new Date().toISOString();
        for (var i = 0; i < lista.length; i += 1000) lotes.push(lista.slice(i, i + 1000));
        return lotes.reduce(function (p, lote) {
          return p.then(function () {
            return cliente.from("vendas_mensais").upsert(lote.map(function (v) {
              return Object.assign(filtrarCampos(v, CAMPOS_VENDA), { mes: mes, importado_em: agora });
            }), { onConflict: "mes,codigo" })
              .then(resultado(acao), falhaRede(acao))
              .then(function () { feitos += lote.length; if (progresso) progresso(feitos, lista.length); });
          });
        }, Promise.resolve()).then(function () {
          return cliente.from("vendas_mensais").delete().eq("mes", mes).lt("importado_em", agora).then(resultado(acao), falhaRede(acao));
        }).then(function () { return { gravados: feitos }; });
      },
      listarVendas: function (mes) {
        var acao = "carregar as vendas do mês", todas = [];
        function pagina(de) {
          return cliente.from("vendas_mensais").select(CAMPOS_VENDA.join(",")).eq("mes", mes).order("codigo").range(de, de + 999)
            .then(resultado(acao), falhaRede(acao)).then(function (l) {
              todas = todas.concat(l || []);
              return l && l.length === 1000 ? pagina(de + 1000) : todas;
            });
        }
        return pagina(0);
      },
      mesesVendas: function () {
        var acao = "carregar os meses de vendas", meses = [];
        function proximo(antes) {
          var q = cliente.from("vendas_mensais").select("mes").order("mes", { ascending: false }).limit(1);
          if (antes) q = q.lt("mes", antes);
          return q.then(resultado(acao), falhaRede(acao)).then(function (l) {
            if (!l || !l.length || meses.length >= 24) return meses;
            meses.push(l[0].mes);
            return proximo(l[0].mes);
          });
        }
        return proximo(null);
      },
      // Cadastro inteiro (só o necessário para reconhecer produtos na foto da prateleira)
      // Lista de compras: estoque dos produtos vendidos (em lotes) e os de estoque negativo
      estoqueDosProdutos: function (codigos) {
        var acao = "carregar o estoque", lotes = [], todos = [];
        for (var i = 0; i < codigos.length; i += 150) lotes.push(codigos.slice(i, i + 150));
        return lotes.reduce(function (p, lote) {
          return p.then(function () {
            return cliente.from("produtos").select("codigo, descricao, unidade, estoque, estoque_em, preco_centavos").in("codigo", lote)
              .then(resultado(acao), falhaRede(acao)).then(function (l) { todos = todos.concat(l || []); });
          });
        }, Promise.resolve()).then(function () { return todos; });
      },
      produtosNegativos: function () {
        var acao = "carregar o estoque negativo";
        return cliente.from("produtos").select("codigo, descricao, unidade, estoque, estoque_em, preco_centavos").lt("estoque", 0)
          .order("estoque").limit(2000).then(resultado(acao), falhaRede(acao));
      },
      catalogoProdutos: function (progresso) {
        var acao = "carregar o cadastro de produtos", todos = [];
        function pagina(de) {
          return cliente.from("produtos").select("codigo, descricao, ean, preco_centavos, unidade, estoque").order("codigo").range(de, de + 999)
            .then(resultado(acao), falhaRede(acao)).then(function (l) {
              todos = todos.concat(l || []);
              if (progresso) progresso(todos.length);
              return l && l.length === 1000 ? pagina(de + 1000) : todos;
            });
        }
        return pagina(0);
      },
      // Mapa da loja: anotações de cada lugar, produtos ligados e vendas por lugar
      mapaLocais: function () {
        return cliente.from("mapa_locais").select("*")
          .then(resultado("carregar o mapa"), falhaRede("carregar o mapa"));
      },
      salvarMapaLocal: function (l) {
        var linha = { id: l.id, setor: l.setor || "", prateleiras: l.prateleiras == null ? null : l.prateleiras, observacao: l.observacao || "" };
        if ("modulos" in l) { linha.modulos = l.modulos; linha.base = l.base !== false; linha.excecoes = l.excecoes || {}; }
        return cliente.from("mapa_locais").upsert(linha, { onConflict: "id" }).then(resultado("salvar o lugar"), falhaRede("salvar o lugar"));
      },
      mapaVendas: function (mes) {
        return cliente.rpc("mapa_vendas", { p_mes: mes || "1900-01-01" }).then(resultado("carregar as vendas do mapa"), falhaRede("carregar as vendas do mapa"));
      },
      mapaProdutosDoLocal: function (local, mes) {
        return cliente.rpc("mapa_produtos_do_local", { p_local: local, p_mes: mes || "1900-01-01" })
          .then(resultado("carregar os produtos do lugar"), falhaRede("carregar os produtos do lugar"));
      },
      ligarProdutos: function (local, codigos) {
        var acao = "ligar os produtos", lotes = [];
        for (var i = 0; i < codigos.length; i += 500) lotes.push(codigos.slice(i, i + 500));
        return lotes.reduce(function (p, lote) {
          return p.then(function () {
            return cliente.from("mapa_produtos").upsert(lote.map(function (c) { return { codigo: c, local: local }; }),
              { onConflict: "codigo,local", ignoreDuplicates: true }).then(resultado(acao), falhaRede(acao));
          });
        }, Promise.resolve());
      },
      // Põe produtos numa prateleira do lugar (liga se ainda não estavam; modulo/prateleira null = tira da prateleira)
      posicionarProdutos: function (local, codigos, modulo, prateleira) {
        var acao = "colocar os produtos na prateleira", lotes = [];
        for (var i = 0; i < codigos.length; i += 500) lotes.push(codigos.slice(i, i + 500));
        return lotes.reduce(function (p, lote) {
          return p.then(function () {
            return cliente.from("mapa_produtos").upsert(lote.map(function (c) { return { codigo: c, local: local, modulo: modulo, prateleira: prateleira }; }),
              { onConflict: "codigo,local" }).then(resultado(acao), falhaRede(acao));
          });
        }, Promise.resolve());
      },
      desligarProduto: function (local, codigo) {
        return cliente.from("mapa_produtos").delete().eq("local", local).eq("codigo", codigo)
          .then(resultado("tirar o produto do lugar"), falhaRede("tirar o produto do lugar"));
      },
      // Coletor: coletas enviadas e códigos fora do cadastro (com foto na pasta privada coletor-fotos)
      enviarColeta: function (linha) {
        return cliente.from("coletas").upsert(linha, { onConflict: "id" }).then(resultado("enviar a coleta"), falhaRede("enviar a coleta"));
      },
      enviarPendente: function (p, foto) {
        var acao = "enviar o produto fora do cadastro", caminho = foto ? "pendentes/" + p.id + ".jpg" : null;
        var envio = foto ? cliente.storage.from("coletor-fotos").upload(caminho, foto, { contentType: "image/jpeg", upsert: true })
          .then(resultado("enviar a foto"), falhaRede("enviar a foto")) : Promise.resolve();
        return envio.then(function () {
          return cliente.from("coletor_pendentes").upsert(Object.assign({}, p, { foto: caminho }), { onConflict: "id" })
            .then(resultado(acao), falhaRede(acao));
        });
      },
      coletasEnviadas: function (limite) {
        return cliente.from("coletas").select("id, nome, tipo, produtos, unidades, criada_em, enviada_em, enviada_por, drive_em, drive_pedido")
          .order("enviada_em", { ascending: false }).limit(limite || 30).then(resultado("carregar as coletas"), falhaRede("carregar as coletas"));
      },
      // Coleta já enviada: manda (de novo) o arquivo para a pasta do Drive; o script do Google leva em até 1 minuto
      coletaParaDrive: function (idColeta, arquivo) {
        return cliente.from("coletas").update({ drive_pedido: true, drive_em: null, arquivo_nome: arquivo.nome, arquivo_texto: arquivo.texto })
          .eq("id", idColeta).then(resultado("mandar para o Drive"), falhaRede("mandar para o Drive"));
      },
      coletaItens: function (idColeta) {
        return cliente.from("coletas").select("*").eq("id", idColeta).single().then(resultado("abrir a coleta"), falhaRede("abrir a coleta"));
      },
      pendentesColetor: function () {
        return cliente.from("coletor_pendentes").select("*").is("resolvido_em", null).order("criado_em", { ascending: false }).limit(200)
          .then(resultado("carregar os pendentes"), falhaRede("carregar os pendentes"));
      },
      fotoPendente: function (caminho) {
        return cliente.storage.from("coletor-fotos").createSignedUrl(caminho, 600).then(function (r) {
          if (r.error) throw erroAmigavel(r.error, "abrir a foto");
          return r.data.signedUrl;
        }, falhaRede("abrir a foto"));
      },
      resolverPendente: function (p) {
        var apagar = p.foto ? cliente.storage.from("coletor-fotos").remove([p.foto]).then(function () {}, function () {}) : Promise.resolve();
        return apagar.then(function () {
          return cliente.from("coletor_pendentes").update({ resolvido_em: new Date().toISOString(), foto: null }).eq("id", p.id)
            .then(resultado("marcar como lançado"), falhaRede("marcar como lançado"));
        });
      },
      // Inventário rotativo (Italo: tabelas com RLS; funcionário: só as funções inventario_* com as contagens dele)
      souFuncionario: function () {
        return cliente.rpc("inventario_quem_sou").then(resultado("verificar seu acesso"), falhaRede("verificar seu acesso"))
          .then(function (l) { return l && l[0] || null; }, function () { return null; });
      },
      acessosFuncionarios: function () {
        return cliente.from("acesso_funcionarios").select("*").order("nome").then(resultado("carregar quem pode contar"), falhaRede("carregar quem pode contar"));
      },
      // Cópia de segurança (função copia): devolve o arquivo .json.gz e o resumo
      baixarCopia: function () {
        var falha = "Não consegui fazer a cópia. Confira a internet e tente de novo.";
        return cliente.auth.getSession().then(function (r) {
          var sessao = r.data && r.data.session;
          if (!sessao) throw new Error("Sua sessão expirou. Entre de novo.");
          return fetch(CFG.SUPABASE_URL + "/functions/v1/copia", {
            method: "POST", headers: { Authorization: "Bearer " + sessao.access_token, apikey: CFG.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: "{}"
          }).catch(function () { throw new Error(falha); });
        }).then(function (resp) {
          if (!resp.ok) return resp.json().then(function (j) { throw new Error((j && j.erro) || falha); }, function () { throw new Error(falha); });
          var nome = (/filename="([^"]+)"/.exec(resp.headers.get("content-disposition") || "") || [])[1] || "copia-sistema-veneza.json.gz";
          return resp.blob().then(function (b) { return { arquivo: b, nome: nome }; });
        });
      },
      // Usuário e senha do funcionário (função acesso-funcionario: cria/atualiza o login no Supabase Auth)
      acessoFuncionario: function (corpo) {
        var falha = "Não consegui salvar o acesso. Confira a internet e tente de novo.";
        return cliente.functions.invoke("acesso-funcionario", { body: corpo }).then(function (r) {
          if (r.error) {
            var ctx = r.error.context;
            if (ctx && typeof ctx.json === "function") {
              return ctx.json().then(function (j) { throw new Error((j && j.erro) || falha); }, function () { throw new Error(falha); });
            }
            throw new Error(falha);
          }
          if (r.data && r.data.erro) throw new Error(r.data.erro);
          return r.data;
        }, function () { throw new Error(falha); });
      },
      inventarioSugerir: function (origem, local, de, ate, limite) {
        return cliente.rpc("inventario_sugerir", { p_origem: origem, p_local: local || null, p_mod_de: de || null, p_mod_ate: ate || null, p_limite: limite || 30 })
          .then(resultado("escolher os produtos"), falhaRede("escolher os produtos"));
      },
      inventarioCriar: function (c) {
        return cliente.rpc("inventario_criar", { p_nome: c.nome, p_origem: c.origem || "", p_responsavel: c.responsavel, p_prazo: c.prazo || null, p_codigos: c.codigos })
          .then(resultado("criar a contagem"), falhaRede("criar a contagem"));
      },
      inventarios: function () {
        return cliente.from("inventarios").select("*, inventario_itens(contado, nao_achou)").order("criado_em", { ascending: false }).limit(40)
          .then(resultado("carregar as contagens"), falhaRede("carregar as contagens"));
      },
      inventarioItens: function (idInv) {
        return cliente.from("inventario_itens").select("*, produtos(descricao, unidade, ean)").eq("inventario_id", idInv).order("ordem")
          .then(resultado("carregar a contagem"), falhaRede("carregar a contagem"));
      },
      inventarioSituacao: function (idInv, situacao) {
        var campos = { situacao: situacao };
        if (situacao === "fechada") campos.fechado_em = new Date().toISOString();
        if (situacao === "aberta") campos.terminado_em = null;
        return cliente.from("inventarios").update(campos).eq("id", idInv).then(resultado("mudar a contagem"), falhaRede("mudar a contagem"));
      },
      inventarioApagar: function (idInv) {
        return cliente.from("inventarios").delete().eq("id", idInv).then(resultado("apagar a contagem"), falhaRede("apagar a contagem"));
      },
      minhasContagens: function () {
        return cliente.rpc("inventario_minhas").then(resultado("carregar suas contagens"), falhaRede("carregar suas contagens"));
      },
      itensMeus: function (idInv) {
        return cliente.rpc("inventario_itens_meus", { p_inventario: idInv }).then(resultado("carregar a contagem"), falhaRede("carregar a contagem"));
      },
      contar: function (idInv, codigo, contado, naoAchou) {
        return cliente.rpc("inventario_contar", { p_inventario: idInv, p_codigo: codigo, p_contado: contado, p_nao_achou: !!naoAchou })
          .then(resultado("salvar a contagem"), falhaRede("salvar a contagem"));
      },
      terminarContagem: function (idInv) {
        return cliente.rpc("inventario_terminar", { p_inventario: idInv }).then(resultado("terminar a contagem"), falhaRede("terminar a contagem"));
      },
      // Vendas do SGC (sistema antigo) + Diamante, mês a mês
      produtoHistorico: function (codigo) {
        var acao = "carregar a venda mês a mês";
        return cliente.rpc("produto_historico", { p_codigo: codigo }).then(resultado(acao), falhaRede(acao));
      },
      sgcResumo: function (codigos) {
        var acao = "carregar as vendas do SGC";
        return cliente.rpc("sgc_resumo", { p_codigos: codigos }).then(resultado(acao), falhaRede(acao));
      },
      vendasComparativo: function () {
        var acao = "montar a planilha da venda mês a mês";
        return cliente.rpc("vendas_comparativo").then(resultado(acao), falhaRede(acao));
      },
      paradosVendas: function (mes, limite) {
        var acao = "carregar os produtos parados";
        return cliente.rpc("vendas_parados", { p_mes: mes, p_limite: limite || 60 }).then(resultado(acao), falhaRede(acao));
      },
      resumoProdutos: function () {
        var acao = "carregar o cadastro de produtos";
        return Promise.all([
          cliente.from("produtos").select("codigo", { count: "exact", head: true }),
          cliente.from("produtos").select("estoque_em, importado_em").order("importado_em", { ascending: false }).limit(1)
        ]).then(function (r) {
          if (r[0].error) throw erroAmigavel(r[0].error, acao);
          if (r[1].error) throw erroAmigavel(r[1].error, acao);
          var u = (r[1].data || [])[0] || {};
          return { total: r[0].count || 0, estoque_em: u.estoque_em || null, importado_em: u.importado_em || null };
        }, falhaRede(acao));
      },
      listarBanco: function (f) { return listarTudo("banco_lancamentos", CAMPOS_BANCO.concat(["caixa"]), f, "carregar o extrato do banco"); },
      // PIX de cliente: de qual caixa é ("fora" = não é venda; null = não sei)
      atribuirBanco: function (id, caixa) {
        return cliente.from("banco_lancamentos").update({ caixa: caixa || null }).eq("id", id)
          .then(resultado("marcar o PIX"), falhaRede("marcar o PIX"));
      },
      listarTaxas: function () {
        return cliente.from("cielo_taxas").select("*").order("modalidade").order("bandeira").order("parcelas")
          .then(resultado("carregar as taxas"), falhaRede("carregar as taxas"));
      },
      salvarTaxas: function (linhas) {
        return cliente.from("cielo_taxas").upsert(linhas.map(function (t) { return filtrarCampos(t, CAMPOS_TAXA); }),
          { onConflict: "modalidade,bandeira,parcelas" }).then(resultado("salvar as taxas"), falhaRede("salvar as taxas"));
      },
      apagarTaxa: function (id) {
        return cliente.from("cielo_taxas").delete().eq("id", id).then(resultado("apagar a taxa"), falhaRede("apagar a taxa"));
      },
      importarRecebiveis: function (l) { return importarSemDuplicar("cielo_recebiveis", CAMPOS_RECEBIVEL, l, "gravar os recebíveis"); },
      listarRecebiveis: function (f) { return listarTudo("cielo_recebiveis", CAMPOS_RECEBIVEL, f, "carregar os recebíveis", "data_pagamento", "hora_venda"); },
      // Cupons buscados no Google Drive (função cupons-drive)
      listarCuponsDrive: function () {
        return cliente.from("cupons_drive").select("arquivo_id, arquivo_nome, caixa, data, situacao, mensagem, lido_em, cupom")
          .order("data", { ascending: false, nullsFirst: false }).order("lido_em", { ascending: false }).limit(40)
          .then(resultado("carregar os cupons do Drive"), falhaRede("carregar os cupons do Drive"));
      },
      buscarDrive: function (corpo) {
        return cliente.functions.invoke("cupons-drive", { body: corpo || {} }).then(function (r) {
          if (r.error) {
            var ctx = r.error.context;
            if (ctx && typeof ctx.json === "function") {
              return ctx.json().then(function (j) { throw new Error((j && j.erro) || "A busca no Drive falhou."); },
                function () { throw new Error("A busca no Drive falhou. Confira a internet e tente de novo."); });
            }
            throw new Error("A busca no Drive falhou. Confira a internet e tente de novo.");
          }
          if (r.data && r.data.erro) throw new Error(r.data.erro);
          return r.data;
        });
      },
      obterConfiguracao: function (chave) {
        return cliente.from("configuracoes").select("valor").eq("chave", chave).maybeSingle()
          .then(resultado("carregar a configuração"), falhaRede("carregar a configuração"))
          .then(function (r) { return r ? r.valor : ""; });
      },
      salvarConfiguracao: function (chave, valor) {
        return cliente.from("configuracoes").upsert({ chave: chave, valor: valor }, { onConflict: "chave" })
          .then(resultado("salvar a configuração"), falhaRede("salvar a configuração"));
      }
    };

    function importarSemDuplicar(tabela, campos, linhas, acao) {
      var lotes = [];
      for (var i = 0; i < linhas.length; i += 500) lotes.push(linhas.slice(i, i + 500));
      var novas = 0;
      return lotes.reduce(function (p, lote) {
        return p.then(function () {
          return cliente.from(tabela)
            .upsert(lote.map(function (v) { return filtrarCampos(v, campos); }), { onConflict: "chave", ignoreDuplicates: true })
            .select("chave")
            .then(resultado(acao), falhaRede(acao))
            .then(function (r) { novas += (r || []).length; });
        });
      }, Promise.resolve()).then(function () { return { novas: novas, repetidas: linhas.length - novas }; });
    }

    // Linhas de um período (o Supabase devolve no máximo 1000 por vez: busca em páginas)
    function listarTudo(tabela, campos, f, acao, campoData, campoHora) {
      f = f || {};
      campoData = campoData || "data";
      var todas = [];
      function pagina(n) {
        var q = cliente.from(tabela).select(campos.join(",") + ",id");
        if (f.de) q = q.gte(campoData, f.de);
        if (f.ate) q = q.lte(campoData, f.ate);
        return q.order(campoData).order(campoHora || "hora").order("id").range(n * 1000, n * 1000 + 999)
          .then(resultado(acao), falhaRede(acao))
          .then(function (r) {
            todas = todas.concat(r || []);
            return r && r.length === 1000 && n < 50 ? pagina(n + 1) : todas;
          });
      }
      return pagina(0);
    }
  }

  /* ------------------- Demonstração (só neste aparelho) ------------------- */

  function criarDemo() {
    var EMAIL = "demonstracao@veneza";
    var produtosDemo = {};
    var vendasDemo = {};
    function ler(nome) {
      try { return JSON.parse(localStorage.getItem("veneza.demo." + nome)) || []; } catch (e) { return []; }
    }
    function gravar(nome, lista) {
      try { localStorage.setItem("veneza.demo." + nome, JSON.stringify(lista)); } catch (e) { /* sem espaço */ }
    }
    function id() {
      return "demo-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
    // Faz as mesmas contas que o gatilho do banco
    function calcular(c, movs) {
      var cont = C.calcularContagem(c.contagem);
      c.total_cedulas_centavos = cont.totalCedulas;
      c.total_moedas_centavos = cont.totalMoedas;
      c.total_centavos = cont.total;
      if (c.tipo === "fechamento") {
        var m = C.somarMovimentos(movs, c.data, c.caixa);
        var sangrias = m.sangrias;
        c.sangrias_lancadas_centavos = m.sangrias;
        // Igual ao gatilho do banco: com cupom, fundo, dinheiro e sangrias vêm dele
        var cp = c.cupom;
        if (cp && cp.formas) {
          var vr = function (f) { return ((cp.formas[f] || {}).vendas || 0) + ((cp.formas[f] || {}).receb || 0); };
          c.fundo_centavos = cp.fundo || 0;
          c.vendas_dinheiro_centavos = (cp.formas.dinheiro || {}).vendas || 0;
          c.recebimentos_dinheiro_centavos = (cp.formas.dinheiro || {}).receb || 0;
          c.pix_centavos = vr("pix"); c.debito_centavos = vr("debito"); c.credito_centavos = vr("credito");
          c.carteira_centavos = (cp.formas.carteira || {}).vendas || 0;
          sangrias = cp.sangria || 0;
          c.pendente = false;
        } else {
          c.cupom = null;
        }
        c.pendente = !!c.pendente;
        if (c.troco_separado) {
          var t = {};
          Object.keys(c.troco_separado).forEach(function (k) {
            var q = Math.min(+c.troco_separado[k] || 0, +(c.contagem || {})[k] || 0);
            if (q > 0) t[k] = q;
          });
          c.troco_separado = t;
        }
        c.fundo_centavos = c.fundo_centavos || 0;
        c.vendas_dinheiro_centavos = c.vendas_dinheiro_centavos || 0;
        c.recebimentos_dinheiro_centavos = c.recebimentos_dinheiro_centavos || 0;
        c.sangrias_centavos = sangrias;
        c.suprimentos_centavos = m.suprimentos;
        c.esperado_centavos = C.calcularEsperado({
          fundo: c.fundo_centavos, vendas: c.vendas_dinheiro_centavos,
          recebimentos: c.recebimentos_dinheiro_centavos, sangrias: sangrias, suprimentos: m.suprimentos,
          devolucoes: c.cupom ? c.cupom.devolucao || 0 : 0
        });
        c.diferenca_centavos = c.total_centavos - c.esperado_centavos;
        if (c.pendente) c.esperado_centavos = c.diferenca_centavos = null;
      } else {
        c.pendente = false;
        c.troco_separado = null;
        c.sangrias_centavos = c.suprimentos_centavos = c.esperado_centavos = c.diferenca_centavos = null;
        c.cupom = c.sangrias_lancadas_centavos = null;
      }
      return c;
    }
    function recalcularTudo() {
      var movs = ler("movimentos");
      gravar("conferencias", ler("conferencias").map(function (c) { return calcular(c, movs); }));
    }
    function filtrar(lista, f) {
      f = f || {};
      return lista.filter(function (x) {
        return (!f.de || x.data >= f.de) && (!f.ate || x.data <= f.ate) &&
          (!f.caixa || x.caixa === f.caixa) && (!f.tipo || x.tipo === f.tipo);
      }).sort(function (a, b) {
        return a.data === b.data ? String(a.hora).localeCompare(String(b.hora)) : (a.data < b.data ? 1 : -1);
      });
    }
    // Igual ao gatilho conferencia_regras: duas aberturas seguidas no mesmo caixa e dia são recusadas
    function regraAbertura(lista, c, idProprio) {
      if (c.tipo !== "abertura") return null;
      var h = function (x) { return String(x.hora || "").slice(0, 5); };
      var doDia = lista.filter(function (x) { return x.caixa === c.caixa && x.data === c.data && x.id !== idProprio; })
        .sort(function (a, b) { return h(a) < h(b) ? -1 : h(a) > h(b) ? 1 : String(a.criado_em).localeCompare(String(b.criado_em)); });
      var antes = doDia.filter(function (x) { return h(x) <= h(c); }).pop();
      if (antes && antes.tipo === "abertura") {
        return "Este caixa já está aberto (abertura das " + h(antes) + "). Feche o caixa antes de abrir de novo.";
      }
      var depois = doDia.filter(function (x) { return h(x) > h(c); })[0];
      if (depois && depois.tipo === "abertura") {
        return "Já existe uma abertura às " + h(depois) + " sem fechamento antes dela. Registre o fechamento primeiro.";
      }
      return null;
    }
    function guardarVersao(nome, antigo, operacao) {
      if (nome !== "conferencias" && nome !== "movimentos") return;
      var v = ler("versoes");
      v.unshift({ id: id(), tabela: nome, registro: antigo.id, operacao: operacao, dados: JSON.parse(JSON.stringify(antigo)),
        feito_por: EMAIL, feito_em: new Date().toISOString() });
      gravar("versoes", v.slice(0, 300));
    }
    function salvar(nome, campos, dados, idExistente, idNovo) {
      var lista = ler(nome);
      var d = filtrarCampos(dados, campos);
      var agora = new Date().toISOString();
      var reg;
      if (nome === "conferencias") {
        var atual = idExistente ? lista.filter(function (x) { return x.id === idExistente; })[0] : null;
        var regra = regraAbertura(lista, Object.assign({}, atual || {}, d), idExistente);
        var igual = atual && d.tipo === atual.tipo && d.caixa === atual.caixa && d.data === atual.data &&
          String(d.hora).slice(0, 5) === String(atual.hora).slice(0, 5);
        if (regra && !igual) return Promise.reject(erroAmigavel({ message: regra }, "salvar a conferência"));
      }
      if (idExistente) {
        reg = lista.filter(function (x) { return x.id === idExistente; })[0];
        if (!reg) return Promise.reject(erroAmigavel({ message: "registro não encontrado" }, "salvar"));
        var antes = JSON.parse(JSON.stringify(reg));
        Object.assign(reg, d);
        var mudou = Object.keys(d).some(function (k) { return JSON.stringify(antes[k]) !== JSON.stringify(reg[k]); });
        if (mudou) { guardarVersao(nome, antes, "editado"); reg.editado_por = EMAIL; reg.editado_em = agora; }
      } else {
        reg = Object.assign({ id: idNovo || id(), criado_por: EMAIL, criado_em: agora }, d);
        lista.push(reg);
      }
      gravar(nome, lista);
      recalcularTudo();
      return Promise.resolve(ler(nome).filter(function (x) { return x.id === reg.id; })[0]);
    }
    function apagar(nome, idApagar) {
      var velho = ler(nome).filter(function (x) { return x.id === idApagar; })[0];
      if (velho) guardarVersao(nome, velho, "apagado");
      gravar(nome, ler(nome).filter(function (x) { return x.id !== idApagar; }));
      recalcularTudo();
      return Promise.resolve(null);
    }
    var sessao = { user: { email: EMAIL } };
    return {
      modo: "demo",
      sessao: function () { return Promise.resolve(sessao); },
      aoMudarSessao: function () {},
      entrar: function () { return Promise.resolve(sessao); },
      sair: function () { return Promise.resolve(); },
      pedirNovaSenha: function () { return Promise.resolve({}); },
      usarLinkSenha: function () { return Promise.resolve({ session: sessao }); },
      trocarSenha: function () { return Promise.resolve({ user: sessao.user }); },
      autorizado: function () { return Promise.resolve(!/[?&]funcionario=1/.test(location.search)); },
      listarConferencias: function (f) { return Promise.resolve(filtrar(ler("conferencias"), f)); },
      salvarConferencia: function (d, i) { return salvar("conferencias", CAMPOS_CONFERENCIA, d, i); },
      apagarConferencia: function (i) { return apagar("conferencias", i); },
      listarRH: function (nome) { camposRH(nome); return Promise.resolve(ler("rh_" + nome)); },
      salvarRH: function (nome, dados, i) {
        var d = filtrarCampos(dados, camposRH(nome));
        var lista = ler("rh_" + nome).filter(function (x) { return x.id !== i; });
        var chaves = { ocorrencias: ["funcionario", "data", "tipo"], feriados: ["data"], holerites: ["funcionario", "referencia"], sabado: ["semana", "funcionario"] }[nome];
        var atual = i ? ler("rh_" + nome).filter(function (x) { return x.id === i; })[0] : {};
        var novo = Object.assign({}, atual, d);
        if (chaves && lista.some(function (x) { return chaves.every(function (k) { return String(x[k]) === String(novo[k]); }); })) {
          return Promise.reject(erroAmigavel({ code: "23505", message: "duplicate key" }, "salvar no RH"));
        }
        // igual ao gatilho rh_ferias_validar
        if (nome === "ferias" && lista.some(function (x) {
          if (x.funcionario !== novo.funcionario) return false;
          var fimX = window.Feriados.somarDias(x.inicio, (+x.dias || 1) - 1), fimN = window.Feriados.somarDias(novo.inicio, (+novo.dias || 1) - 1);
          return x.inicio <= fimN && novo.inicio <= fimX;
        })) return Promise.reject(erroAmigavel({ message: "Essas férias se cruzam com outro período do mesmo funcionário." }, "salvar as férias"));
        // igual ao gatilho rh_funcionario_historico
        if (nome === "funcionarios" && i) {
          var nomeTurma = function (t) { var x = ler("rh_turmas").filter(function (y) { return y.id === t; })[0]; return x ? x.nome : ""; };
          var hist = ler("rh_historico"), hojeH = new Date().toISOString().slice(0, 10);
          [["funcao", "funcao"], ["salario", "salario_centavos"], ["gratificacao", "gratificacao_centavos"], ["turma", "turma"]].forEach(function (c) {
            if (d[c[1]] === undefined) return;
            var antes = atual[c[1]], depois = d[c[1]];
            if (c[0] === "gratificacao") { antes = +antes || 0; depois = +depois || 0; }
            if (String(antes == null ? "" : antes) === String(depois == null ? "" : depois)) return;
            if (c[0] === "turma") { antes = nomeTurma(antes); depois = nomeTurma(depois); }
            hist.push({ id: id(), funcionario: i, data: hojeH, campo: c[0], antes: antes == null ? "" : String(antes),
              depois: depois == null ? "" : String(depois), observacao: "", criado_por: EMAIL, criado_em: new Date().toISOString() });
          });
          gravar("rh_historico", hist);
        }
        return salvar("rh_" + nome, camposRH(nome), d, i);
      },
      apagarRH: function (nome, i) {
        camposRH(nome);
        if (nome === "funcionarios" && RH_DO_FUNCIONARIO.some(function (n) { return ler("rh_" + n).some(function (x) { return x.funcionario === i; }); })) {
          return Promise.reject(erroAmigavel({ code: "23503", message: "foreign key" }, "apagar"));
        }
        if (nome === "funcionarios") gravar("rh_historico", ler("rh_historico").filter(function (x) { return x.funcionario !== i; }));
        if (nome === "turmas") {
          gravar("rh_funcionarios", ler("rh_funcionarios").map(function (f) { if (f.turma === i) f.turma = null; return f; }));
        }
        return apagar("rh_" + nome, i);
      },
      salvarTroco: function (i, troco) { return salvar("conferencias", CAMPOS_CONFERENCIA, { troco_separado: troco }, i); },
      anexarCupom: function (i, cupom) { return salvar("conferencias", CAMPOS_CONFERENCIA, { cupom: cupom, pendente: false }, i); },
      listarVersoes: function (f) {
        f = f || {};
        return Promise.resolve(ler("versoes").filter(function (v) { return !f.registro || v.registro === f.registro; })
          .slice(0, f.limite || 60));
      },
      restaurarVersao: function (v) {
        var campos = v.tabela === "movimentos" ? CAMPOS_MOVIMENTO : CAMPOS_CONFERENCIA;
        return v.operacao === "apagado" ? salvar(v.tabela, campos, v.dados, null, v.registro)
          : salvar(v.tabela, campos, v.dados, v.registro);
      },
      listarMovimentos: function (f) { return Promise.resolve(filtrar(ler("movimentos"), f)); },
      salvarMovimento: function (d, i) { return salvar("movimentos", CAMPOS_MOVIMENTO, d, i); },
      apagarMovimento: function (i) { return apagar("movimentos", i); },
      listarMaquinas: function () {
        return Promise.resolve(ler("maquinas").sort(function (a, b) { return a.numero.localeCompare(b.numero); }));
      },
      salvarMaquina: function (m) {
        var lista = ler("maquinas"), d = filtrarCampos(m, CAMPOS_MAQUINA);
        var reg = lista.filter(function (x) { return x.numero === d.numero; })[0];
        if (reg) Object.assign(reg, d); else { reg = Object.assign({ ativa: true, apelido: "" }, d); lista.push(reg); }
        gravar("maquinas", lista);
        return Promise.resolve(reg);
      },
      listarTrocas: function (f) { return Promise.resolve(filtrar(ler("trocas"), f || {})); },
      salvarTroca: function (t, i) { return salvar("trocas", CAMPOS_TROCA, t, i); },
      apagarTroca: function (i) { return apagar("trocas", i); },
      importarBanco: function (l) { return importarDemo("banco", CAMPOS_BANCO, l); },
      // Na demonstração o cadastro fica só na memória (é grande demais para o localStorage)
      importarProdutos: function (lista, progresso) {
        lista.forEach(function (p) { produtosDemo[p.codigo] = Object.assign(filtrarCampos(p, CAMPOS_PRODUTO), { importado_em: new Date().toISOString() }); });
        if (progresso) progresso(lista.length, lista.length);
        return Promise.resolve({ gravados: lista.length });
      },
      buscarProdutos: function (termo, limite) {
        var t = String(termo || "").trim().toUpperCase(), partes = t.split(/\s+/);
        var l = Object.keys(produtosDemo).map(function (k) { return produtosDemo[k]; }).filter(function (p) {
          if (/^\d+$/.test(t)) return String(p.codigo) === t || (p.ean || "").indexOf(t) >= 0;
          return partes.every(function (x) { return p.descricao.toUpperCase().indexOf(x) >= 0; });
        });
        return Promise.resolve(l.slice(0, limite || 60));
      },
      importarNotas: function (data, lista) {
        gravar("notas", ler("notas").filter(function (n) { return n.data !== data; })
          .concat(lista.map(function (n) { return Object.assign(filtrarCampos(n, CAMPOS_NOTA), { data: data }); })));
        return Promise.resolve({ gravadas: lista.length });
      },
      listarNotas: function (f) { return listarDemo("notas", f); },
      importarVendas: function (mes, lista, progresso) {
        vendasDemo[mes] = lista.map(function (v) { return filtrarCampos(v, CAMPOS_VENDA); });
        if (progresso) progresso(lista.length, lista.length);
        return Promise.resolve({ gravados: lista.length });
      },
      listarVendas: function (mes) { return Promise.resolve((vendasDemo[mes] || []).slice()); },
      mesesVendas: function () { return Promise.resolve(Object.keys(vendasDemo).sort().reverse()); },
      estoqueDosProdutos: function (codigos) {
        return Promise.resolve(codigos.filter(function (c) { return produtosDemo[c]; }).map(function (c) { return produtosDemo[c]; }));
      },
      produtosNegativos: function () {
        return Promise.resolve(Object.keys(produtosDemo).map(function (k) { return produtosDemo[k]; })
          .filter(function (p) { return p.estoque != null && Number(p.estoque) < 0; }));
      },
      catalogoProdutos: function () {
        return Promise.resolve(Object.keys(produtosDemo).map(function (k) {
          var p = produtosDemo[k];
          return { codigo: p.codigo, descricao: p.descricao, ean: p.ean, preco_centavos: p.preco_centavos, unidade: p.unidade, estoque: p.estoque };
        }));
      },
      mapaLocais: function () { return Promise.resolve(ler("mapa_locais")); },
      salvarMapaLocal: function (l) {
        var lista = ler("mapa_locais").filter(function (x) { return x.id !== l.id; });
        lista.push({ id: l.id, setor: l.setor || "", prateleiras: l.prateleiras, observacao: l.observacao || "",
          modulos: l.modulos == null ? null : l.modulos, base: l.base !== false, excecoes: l.excecoes || {} });
        gravar("mapa_locais", lista);
        return Promise.resolve(null);
      },
      mapaVendas: function (mes) {
        var vendas = vendasDemo[mes] || [], r = {};
        var porCod = {}; vendas.forEach(function (v) { porCod[v.codigo] = v; });
        ler("mapa_produtos").forEach(function (g) {
          var x = r[g.local] || (r[g.local] = { local: g.local, produtos: 0, vendidos: 0, total_centavos: 0, lucro_centavos: 0 });
          x.produtos++;
          var v = porCod[g.codigo];
          if (v) { x.vendidos++; x.total_centavos += v.total_centavos; x.lucro_centavos += v.lucro_centavos || 0; }
        });
        return Promise.resolve(Object.keys(r).map(function (k) { return r[k]; }));
      },
      mapaProdutosDoLocal: function (local, mes) {
        var porCod = {}; (vendasDemo[mes] || []).forEach(function (v) { porCod[v.codigo] = v; });
        var l = ler("mapa_produtos").filter(function (g) { return g.local === local && produtosDemo[g.codigo]; }).map(function (g) {
          var p = produtosDemo[g.codigo], v = porCod[g.codigo] || {};
          return { codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, preco_centavos: p.preco_centavos, estoque: p.estoque,
            quantidade: v.quantidade == null ? null : v.quantidade, total_centavos: v.total_centavos == null ? null : v.total_centavos,
            lucro_centavos: v.lucro_centavos == null ? null : v.lucro_centavos, classe: v.classe || null,
            modulo: g.modulo == null ? null : g.modulo, prateleira: g.prateleira == null ? null : g.prateleira };
        });
        l.sort(function (a, b) { return (b.total_centavos || 0) - (a.total_centavos || 0) || a.descricao.localeCompare(b.descricao); });
        return Promise.resolve(l);
      },
      ligarProdutos: function (local, codigos) {
        var lista = ler("mapa_produtos"), tem = {};
        lista.forEach(function (g) { tem[g.codigo + "|" + g.local] = true; });
        codigos.forEach(function (c) { if (!tem[c + "|" + local]) lista.push({ codigo: c, local: local }); });
        gravar("mapa_produtos", lista);
        return Promise.resolve(null);
      },
      posicionarProdutos: function (local, codigos, modulo, prateleira) {
        var lista = ler("mapa_produtos"), tem = {};
        lista.forEach(function (g) { if (g.local === local) tem[g.codigo] = g; });
        codigos.forEach(function (c) {
          if (tem[c]) { tem[c].modulo = modulo; tem[c].prateleira = prateleira; }
          else lista.push({ codigo: c, local: local, modulo: modulo, prateleira: prateleira });
        });
        gravar("mapa_produtos", lista);
        return Promise.resolve(null);
      },
      desligarProduto: function (local, codigo) {
        gravar("mapa_produtos", ler("mapa_produtos").filter(function (g) { return !(g.local === local && g.codigo === codigo); }));
        return Promise.resolve(null);
      },
      enviarColeta: function (linha) {
        var l = ler("coletas").filter(function (x) { return x.id !== linha.id; });
        // demonstração: finge que o script do Google já levou o arquivo para o Drive
        l.unshift(Object.assign({}, linha, { enviada_em: new Date().toISOString(), enviada_por: EMAIL, drive_em: linha.drive_pedido ? new Date().toISOString() : null }));
        gravar("coletas", l.slice(0, 50));
        return Promise.resolve(null);
      },
      coletaParaDrive: function (idColeta, arquivo) {
        gravar("coletas", ler("coletas").map(function (x) {
          return x.id === idColeta ? Object.assign({}, x, { drive_pedido: true, drive_em: new Date().toISOString(), arquivo_nome: arquivo.nome, arquivo_texto: arquivo.texto }) : x;
        }));
        return Promise.resolve(null);
      },
      enviarPendente: function (p, foto) {
        function salvar(dados) {
          var l = ler("coletor_pendentes").filter(function (x) { return x.id !== p.id; });
          l.unshift(Object.assign({}, p, { foto: dados, criado_em: new Date().toISOString(), criado_por: EMAIL, resolvido_em: null }));
          gravar("coletor_pendentes", l);
          return null;
        }
        if (!foto) return Promise.resolve(salvar(null));
        return new Promise(function (ok) { var r = new FileReader(); r.onload = function () { ok(salvar(r.result)); }; r.readAsDataURL(foto); });
      },
      coletasEnviadas: function (limite) {
        return Promise.resolve(ler("coletas").slice(0, limite || 30).map(function (x) { var y = Object.assign({}, x); delete y.itens; return y; }));
      },
      coletaItens: function (idColeta) { return Promise.resolve(ler("coletas").filter(function (x) { return x.id === idColeta; })[0] || null); },
      pendentesColetor: function () { return Promise.resolve(ler("coletor_pendentes").filter(function (x) { return !x.resolvido_em; })); },
      fotoPendente: function (caminho) { return Promise.resolve(caminho); },
      resolverPendente: function (p) {
        gravar("coletor_pendentes", ler("coletor_pendentes").map(function (x) {
          return x.id === p.id ? Object.assign({}, x, { resolvido_em: new Date().toISOString(), foto: null }) : x;
        }));
        return Promise.resolve(null);
      },
      souFuncionario: function () {
        return Promise.resolve(/[?&]funcionario=1/.test(location.search) ? { email: "func@demo", nome: "Funcionário (demo)" } : null);
      },
      acessosFuncionarios: function () { return Promise.resolve(ler("acesso_funcionarios")); },
      baixarCopia: function () {
        var tabelas = {};
        Object.keys(localStorage).filter(function (k) { return /^veneza\.demo\./.test(k); }).forEach(function (k) { tabelas[k] = localStorage.getItem(k); });
        var txt = JSON.stringify({ sistema: "Sistema Veneza (demonstração)", criado_em: new Date().toISOString(), tabelas: tabelas });
        var resumo = { quando: new Date().toISOString(), origem: "baixada", kb: Math.round(txt.length / 1024), tabelas: Object.keys(tabelas).length, linhas: 0 };
        var cfg = ler("config")[0] || {}; cfg.copia_ultima = JSON.stringify(resumo); gravar("config", [cfg]);
        return Promise.resolve({ arquivo: new Blob([txt], { type: "application/json" }), nome: "copia-demonstracao.json" });
      },
      acessoFuncionario: function (c) {
        var l = ler("acesso_funcionarios"), atual = l.filter(function (x) { return x.funcionario_id === c.funcionario_id; })[0];
        var email = c.usuario + "@func.italods.com.br";
        if (l.some(function (x) { return x.email === email && x.funcionario_id !== c.funcionario_id; })) return Promise.reject(new Error("Esse usuário já é de outra pessoa. Escolha outro."));
        if (!atual && !c.senha) return Promise.reject(new Error("Defina uma senha para o primeiro acesso."));
        l = l.filter(function (x) { return x !== atual; });
        l.push({ email: email, nome: c.nome, usuario: c.usuario, funcionario_id: c.funcionario_id, ativo: c.ativo !== false });
        gravar("acesso_funcionarios", l);
        return Promise.resolve({ ok: true });
      },
      inventarioSugerir: function (origem, local, de, ate, limite) {
        var mes = Object.keys(vendasDemo).sort().pop(), vend = {};
        (vendasDemo[mes] || []).forEach(function (v) { vend[v.codigo] = v; });
        var lugar = {};
        ler("mapa_produtos").forEach(function (g) { if (!lugar[g.codigo] || g.local === local) lugar[g.codigo] = g; });
        var l = Object.keys(produtosDemo).map(function (k) {
          var p = produtosDemo[k], g = lugar[k] || {}, v = vend[k] || {};
          return { codigo: p.codigo, descricao: p.descricao, estoque: p.estoque, local: g.local || null, modulo: g.modulo == null ? null : g.modulo,
            prateleira: g.prateleira == null ? null : g.prateleira, vendido: v.total_centavos || 0, classe: v.classe };
        }).filter(function (x) {
          if (origem === "lugar") return x.local === local && (!de || x.modulo >= de) && (!ate || x.modulo <= ate);
          if (origem === "curva_a") return x.classe === "A";
          if (origem === "negativo") return x.estoque < 0;
          if (origem === "sem_contar") return (x.estoque || 0) !== 0 || x.vendido > 0;
          return false;
        });
        l.sort(function (a, b) {
          if (origem === "lugar") return (a.modulo || 99) - (b.modulo || 99) || ((a.prateleira || 98) - (b.prateleira || 98));
          return b.vendido - a.vendido;
        });
        return Promise.resolve(l.slice(0, limite || 30));
      },
      inventarioCriar: function (c) {
        var idInv = id(), lugar = {};
        ler("mapa_produtos").forEach(function (g) { if (!lugar[g.codigo]) lugar[g.codigo] = g; });
        var invs = ler("inventarios");
        invs.unshift({ id: idInv, nome: c.nome, origem: c.origem || "", responsavel: c.responsavel, prazo: c.prazo || null, situacao: "aberta",
          criado_em: new Date().toISOString(), criado_por: EMAIL, terminado_em: null, fechado_em: null });
        gravar("inventarios", invs);
        var itens = ler("inventario_itens");
        c.codigos.forEach(function (cod, i) {
          var p = produtosDemo[cod] || { descricao: "Cód. " + cod }, g = lugar[cod] || {};
          itens.push({ inventario_id: idInv, codigo: cod, ordem: i + 1, local: g.local || null, modulo: g.modulo == null ? null : g.modulo,
            prateleira: g.prateleira == null ? null : g.prateleira, estoque_sistema: p.estoque == null ? null : p.estoque, estoque_em: p.importado_em || null,
            custo_centavos: null, preco_centavos: p.preco_centavos == null ? null : p.preco_centavos, contado: null, nao_achou: false, contado_em: null,
            produtos: { descricao: p.descricao, unidade: p.unidade || "", ean: p.ean || "" } });
        });
        gravar("inventario_itens", itens);
        return Promise.resolve(idInv);
      },
      inventarios: function () {
        var itens = ler("inventario_itens");
        return Promise.resolve(ler("inventarios").map(function (i) {
          return Object.assign({}, i, { inventario_itens: itens.filter(function (t) { return t.inventario_id === i.id; })
            .map(function (t) { return { contado: t.contado, nao_achou: t.nao_achou }; }) });
        }));
      },
      inventarioItens: function (idInv) {
        return Promise.resolve(ler("inventario_itens").filter(function (t) { return t.inventario_id === idInv; })
          .sort(function (a, b) { return a.ordem - b.ordem; }));
      },
      inventarioSituacao: function (idInv, situacao) {
        gravar("inventarios", ler("inventarios").map(function (i) { return i.id === idInv ? Object.assign({}, i, { situacao: situacao }) : i; }));
        return Promise.resolve(null);
      },
      inventarioApagar: function (idInv) {
        gravar("inventarios", ler("inventarios").filter(function (i) { return i.id !== idInv; }));
        gravar("inventario_itens", ler("inventario_itens").filter(function (t) { return t.inventario_id !== idInv; }));
        return Promise.resolve(null);
      },
      minhasContagens: function () {
        var itens = ler("inventario_itens");
        return Promise.resolve(ler("inventarios").filter(function (i) { return i.situacao === "aberta"; }).map(function (i) {
          var t = itens.filter(function (x) { return x.inventario_id === i.id; });
          return { id: i.id, nome: i.nome, prazo: i.prazo, situacao: i.situacao, criado_em: i.criado_em, total: t.length,
            contados: t.filter(function (x) { return x.contado != null || x.nao_achou; }).length };
        }));
      },
      itensMeus: function (idInv) {
        return Promise.resolve(ler("inventario_itens").filter(function (t) { return t.inventario_id === idInv; })
          .sort(function (a, b) { return a.ordem - b.ordem; }).map(function (t) {
            return { codigo: t.codigo, descricao: t.produtos.descricao, ean: t.produtos.ean, unidade: t.produtos.unidade, ordem: t.ordem, local: t.local,
              modulo: t.modulo, prateleira: t.prateleira, contado: t.contado, nao_achou: t.nao_achou };
          }));
      },
      contar: function (idInv, codigo, contado, naoAchou) {
        gravar("inventario_itens", ler("inventario_itens").map(function (t) {
          return t.inventario_id === idInv && t.codigo === codigo ? Object.assign({}, t, { contado: naoAchou ? null : contado, nao_achou: !!naoAchou,
            contado_em: contado == null && !naoAchou ? null : new Date().toISOString() }) : t;
        }));
        return Promise.resolve(null);
      },
      terminarContagem: function (idInv) {
        gravar("inventarios", ler("inventarios").map(function (i) { return i.id === idInv ? Object.assign({}, i, { situacao: "terminada", terminado_em: new Date().toISOString() }) : i; }));
        return Promise.resolve(null);
      },
      // Demonstração: SGC inventado (12 meses até set/26) a partir do código do produto
      produtoHistorico: function (codigo) {
        var p = produtosDemo[codigo], sgc = [], meses = [];
        for (var i = 0; i < 12; i++) {
          var d = new Date(2025, 9 + i, 1), m = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-01";
          meses.push(m);
          var q = (codigo * 7 + i * 3) % 9 - 2;
          if (q > 0 && codigo % 4) sgc.push({ mes: m, q: q, t: q * ((p && p.preco_centavos) || 500) });
        }
        var mesesD = Object.keys(vendasDemo).sort(), dia = [];
        mesesD.forEach(function (m) { (vendasDemo[m] || []).forEach(function (v) { if (v.codigo === codigo) dia.push({ mes: m, q: v.quantidade, t: v.total_centavos }); }); });
        return Promise.resolve({ chave: p && p.ean ? p.ean.replace(/^0+/, "") : null, meses_sgc: meses, meses_diamante: mesesD, sgc: sgc, diamante: dia });
      },
      sgcResumo: function (codigos) {
        return Promise.all(codigos.map(function (c) { return this.produtoHistorico(c); }, this)).then(function (lista) {
          return lista.map(function (h, i) {
            var com = h.sgc.filter(function (x) { return x.q > 0; });
            return { codigo: codigos[i], ultima: com.length ? com[com.length - 1].mes : null, meses_com_venda: com.length,
              quantidade: com.reduce(function (s, x) { return s + x.q; }, 0), meses_sgc: h.meses_sgc.length };
          });
        });
      },
      vendasComparativo: function () {
        var self = this, lista = Object.keys(produtosDemo).map(function (k) { return produtosDemo[k]; });
        return Promise.all(lista.map(function (p) { return self.produtoHistorico(p.codigo); })).then(function (hs) {
          function mapa(l) { var o = {}; l.forEach(function (x) { o[x.mes.slice(0, 7)] = x.q; }); return o; }
          return { meses_sgc: hs[0] ? hs[0].meses_sgc : [], meses_diamante: hs[0] ? hs[0].meses_diamante : [], so_sgc: [],
            produtos: lista.map(function (p, i) { return [p.codigo, hs[i].chave, p.descricao, p.unidade, p.estoque, p.preco_centavos, mapa(hs[i].sgc), mapa(hs[i].diamante)]; }) };
        });
      },
      paradosVendas: function (mes, limite) {
        var vendidos = {};
        (vendasDemo[mes] || []).forEach(function (v) { vendidos[v.codigo] = true; });
        var l = Object.keys(produtosDemo).map(function (k) { return produtosDemo[k]; })
          .filter(function (p) { return p.estoque > 0 && !vendidos[p.codigo]; })
          .map(function (p) { return { codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, estoque: p.estoque,
            preco_centavos: p.preco_centavos, valor_centavos: Math.round(p.estoque * (p.preco_centavos || 0)) }; })
          .sort(function (a, b) { return b.valor_centavos - a.valor_centavos; });
        var soma = l.reduce(function (s, p) { return s + p.valor_centavos; }, 0);
        return Promise.resolve(l.slice(0, limite || 60).map(function (p) { return Object.assign(p, { total: l.length, valor_total: soma }); }));
      },
      resumoProdutos: function () {
        var l = Object.keys(produtosDemo).map(function (k) { return produtosDemo[k]; });
        return Promise.resolve({ total: l.length, estoque_em: l.length ? l[0].estoque_em : null, importado_em: l.length ? l[0].importado_em : null });
      },
      atribuirBanco: function (idLanc, caixa) {
        var lista = ler("banco");
        lista.forEach(function (l) { if (l.id === idLanc) l.caixa = caixa || null; });
        gravar("banco", lista);
        return Promise.resolve(null);
      },
      listarBanco: function (f) { return listarDemo("banco", f); },
      listarCuponsDrive: function () { return Promise.resolve([]); },
      buscarDrive: function () { return Promise.reject(new Error("A busca no Google Drive não funciona na demonstração.")); },
      obterConfiguracao: function (chave) { return Promise.resolve((ler("config")[0] || {})[chave] || ""); },
      salvarConfiguracao: function (chave, valor) {
        var c = ler("config")[0] || {}; c[chave] = valor; gravar("config", [c]); return Promise.resolve(null);
      },
      importarCielo: function (vendas) { return importarDemo("cielo", CAMPOS_CIELO, vendas); },
      listarTaxas: function () { return Promise.resolve(ler("taxas")); },
      salvarTaxas: function (linhas) {
        var lista = ler("taxas");
        linhas.forEach(function (t) {
          var d = filtrarCampos(t, CAMPOS_TAXA);
          var reg = lista.filter(function (x) { return x.modalidade === d.modalidade && x.bandeira === d.bandeira && +x.parcelas === +d.parcelas; })[0];
          if (reg) Object.assign(reg, d); else lista.push(Object.assign({ id: id() }, d));
        });
        gravar("taxas", lista);
        return Promise.resolve(null);
      },
      apagarTaxa: function (i) { gravar("taxas", ler("taxas").filter(function (x) { return x.id !== i; })); return Promise.resolve(null); },
      importarRecebiveis: function (l) { return importarDemo("recebiveis", CAMPOS_RECEBIVEL, l); },
      listarRecebiveis: function (f) {
        f = f || {};
        return Promise.resolve(ler("recebiveis").filter(function (v) {
          return (!f.de || v.data_pagamento >= f.de) && (!f.ate || v.data_pagamento <= f.ate);
        }));
      },
      listarCielo: function (f) { return listarDemo("cielo", f).then(window.Cielo.corrigirForma); }
    };
    function importarDemo(nome, campos, vendas) {
        var lista = ler(nome), chaves = {};
        lista.forEach(function (v) { chaves[v.chave] = true; });
        var novas = 0;
        vendas.forEach(function (v) {
          if (chaves[v.chave]) return;
          chaves[v.chave] = true;
          lista.push(Object.assign({ id: id() }, filtrarCampos(v, campos)));
          novas++;
        });
        gravar(nome, lista);
        return Promise.resolve({ novas: novas, repetidas: vendas.length - novas });
    }
    function listarDemo(nome, f) {
        f = f || {};
        return Promise.resolve(ler(nome).filter(function (v) {
          return (!f.de || v.data >= f.de) && (!f.ate || v.data <= f.ate);
        }).sort(function (a, b) { return (a.data + (a.hora || "")).localeCompare(b.data + (b.hora || "")); }));
    }
  }

  function configurado() {
    return /^https:\/\//.test(CFG.SUPABASE_URL || "") && (CFG.SUPABASE_ANON_KEY || "").length > 20 &&
      !/COLE_AQUI/.test(CFG.SUPABASE_ANON_KEY);
  }

  window.BancoVeneza = {
    erroAmigavel: erroAmigavel,
    configurado: configurado,
    criar: function (demo) {
      if (demo) return criarDemo();
      if (!configurado()) return null;
      if (!window.supabase || !window.supabase.createClient) {
        throw erroAmigavel({ message: "Failed to fetch" }, "carregar o sistema");
      }
      return criarSupabase();
    }
  };
})();
