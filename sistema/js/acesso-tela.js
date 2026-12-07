/*
 * Sistema Veneza — "Acesso ao inventário" no painel da pessoa (Funcionários > Pessoas > tocar na pessoa).
 * O Italo define o usuário e a senha; o funcionário entra só com eles e vê só "Minhas contagens".
 * Grava pela função acesso-funcionario (db.acessoFuncionario). Contas em inventario.js (usuarioValido, usuarioSugerido).
 */
(function () {
  "use strict";
  var u = null, I = window.Inventario;
  var acessos = null, carregando = false, el = null, func = null, editando = false;

  function esc(t) { return u.escapar(t); }
  function $(id) { return document.getElementById(id); }
  function erroTabela(e) {
    return /acesso_funcionarios|usuario/i.test(e && e.message || "") ? new Error("Falta atualizar o banco: cole o supabase/inventario.sql no SQL Editor e rode.") : e;
  }
  function doFuncionario(f) { return (acessos || []).filter(function (a) { return a.funcionario_id === f.id; })[0] || null; }

  function carregar() {
    if (carregando) return;
    carregando = true;
    u.db.acessosFuncionarios().then(function (l) { acessos = l || []; }, function () { acessos = []; })
      .then(function () { carregando = false; desenharAqui(); });
  }

  // Chamado pelo rh-admin.js a cada vez que desenha o painel da pessoa
  function desenhar(alvo, f) {
    if (!u) return;
    if (!func || func.id !== f.id) editando = false;
    el = alvo; func = f;
    if (acessos === null) { el.innerHTML = '<p class="suave mini">Carregando o acesso…</p>'; carregar(); return; }
    desenharAqui();
  }

  function desenharAqui() {
    if (!el || !func || !el.isConnected) return;
    var a = doFuncionario(func), html = '<h3 class="acesso-titulo">Acesso ao inventário</h3>';
    if (a && !editando) {
      html += '<div class="acesso-linha"><span>Usuário <strong>' + esc(a.usuario || I.usuarioDoEmail(a.email)) + '</strong></span>' +
        '<label class="marcar"><input type="checkbox" data-acesso-ativo' + (a.ativo ? " checked" : "") + " /> " + (a.ativo ? "Pode entrar" : "Sem acesso") + "</label></div>" +
        '<p class="suave mini">' + (a.ativo ? 'Entra em italods.com.br/sistema com esse usuário e a senha e só vê "Minhas contagens".' : "Não consegue entrar enquanto estiver desligado.") + "</p>" +
        '<div class="acoes"><button type="button" class="botao fantasma pequeno" data-acesso-editar>Trocar usuário ou senha</button></div>';
    } else {
      var sug = a ? (a.usuario || "") : I.usuarioSugerido(func.nome);
      html += '<p class="suave mini">' + (a ? "Deixe a senha em branco para manter a atual." : "Crie um usuário e uma senha para " + esc(func.nome.split(" ")[0]) +
        ' contar o estoque pelo celular. Ele só vê "Minhas contagens": nada de caixa, vendas ou RH.') + "</p>" +
        '<div class="dupla"><label class="campo"><span>Usuário</span><input type="text" id="acesso-usuario" maxlength="30" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(sug) + '" /></label>' +
        '<label class="campo"><span>Senha' + (a ? " nova" : "") + '</span><input type="text" id="acesso-senha" maxlength="60" autocomplete="new-password" autocapitalize="none" spellcheck="false" placeholder="pelo menos 6 letras ou números" /></label></div>' +
        '<div class="acoes"><button type="button" class="botao primario" data-acesso-salvar>' + (a ? "Salvar" : "Dar acesso") + "</button>" +
        (a ? '<button type="button" class="botao fantasma" data-acesso-cancelar>Cancelar</button>' : "") + "</div>";
    }
    el.innerHTML = html;
  }

  function salvar(b, ativo) {
    var a = doFuncionario(func);
    var usuario = $("acesso-usuario") ? $("acesso-usuario").value.trim().toLowerCase() : (a.usuario || I.usuarioDoEmail(a.email));
    var senha = $("acesso-senha") ? $("acesso-senha").value : "";
    if (!I.usuarioValido(usuario)) { u.mostrarErro(new Error("Usuário: de 3 a 30 letras minúsculas ou números, sem espaço nem acento (pode ponto ou traço). Ex.: everton")); return; }
    if (!a && !senha) { u.mostrarErro(new Error("Defina uma senha para o primeiro acesso.")); return; }
    if (senha && senha.length < 6) { u.mostrarErro(new Error("A senha precisa ter pelo menos 6 caracteres.")); return; }
    var corpo = { funcionario_id: func.id, nome: func.nome, usuario: usuario, ativo: ativo };
    if (senha) corpo.senha = senha;
    if (b) u.ocupado(b, true, "Salvando…");
    u.db.acessoFuncionario(corpo).then(function () {
      u.toast(!a ? "Pronto: " + func.nome.split(" ")[0] + " entra com o usuário " + usuario + "." : ativo === false ? "Acesso desligado." : "Acesso salvo.");
      editando = false; acessos = null; desenhar(el, func);
    }, function (e) {
      u.mostrarErro(erroTabela(e));
      if (b) u.ocupado(b, false); else desenharAqui();
    });
  }

  function clique(ev) {
    if (!el || !el.contains(ev.target)) return;
    var t = ev.target;
    if (t.closest("[data-acesso-editar]")) { editando = true; desenharAqui(); return; }
    if (t.closest("[data-acesso-cancelar]")) { editando = false; desenharAqui(); return; }
    var b = t.closest("[data-acesso-salvar]");
    if (b) { var a = doFuncionario(func); salvar(b, a ? a.ativo : true); }
  }
  function mudou(ev) {
    if (!el || !el.contains(ev.target) || !ev.target.hasAttribute("data-acesso-ativo")) return;
    salvar(null, ev.target.checked);
  }

  window.AcessoTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      document.addEventListener("click", clique);
      document.addEventListener("change", mudou);
    },
    desenhar: desenhar,
    recarregar: function () { acessos = null; }
  };
})();
