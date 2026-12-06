/*
 * Configurações > "Avisos no celular": liga/desliga a notificação do lembrete da noite neste aparelho
 * (Web Push com sw.js), mostra o que o lembrete diria agora e manda um teste. A conta fica em avisos.js e
 * o envio na função "avisos" do Supabase (às 21h do Piauí, pelo pg_cron).
 */
(function () {
  "use strict";
  var u = null;
  function $(id) { return document.getElementById(id); }

  var suporta = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var instalado = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  function base64ParaBytes(b64) {
    var s = (b64 + "===".slice((b64.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/");
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function chamar(corpo) {
    if (u.demo) return Promise.reject(new Error("Os avisos no celular não funcionam na demonstração."));
    return u.db.cliente.functions.invoke("avisos", { body: corpo }).then(function (r) {
      if (r.error) {
        var ctx = r.error.context;
        if (ctx && typeof ctx.json === "function") {
          return ctx.json().then(function (j) { throw new Error((j && j.erro) || "Os avisos não responderam."); },
            function () { throw new Error("Os avisos não responderam. Confira a internet e tente de novo."); });
        }
        throw new Error("Os avisos não responderam. Confira a internet e tente de novo.");
      }
      if (r.data && r.data.erro) throw new Error(r.data.erro);
      return r.data;
    });
  }

  function registro() {
    return navigator.serviceWorker.register("/sistema/sw.js", { scope: "/sistema/" })
      .then(function () { return navigator.serviceWorker.ready; });
  }

  function inscricaoAtual() {
    if (!suporta) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration("/sistema/").then(function (reg) {
      return reg ? reg.pushManager.getSubscription() : null;
    });
  }

  function nomeAparelho() {
    var a = navigator.userAgent;
    var so = /android/i.test(a) ? "Android" : ios ? "iPhone" : /windows/i.test(a) ? "Windows" : /mac/i.test(a) ? "Mac" : "Aparelho";
    var nav = /edg\//i.test(a) ? "Edge" : /chrome|crios/i.test(a) ? "Chrome" : /firefox|fxios/i.test(a) ? "Firefox" : /safari/i.test(a) ? "Safari" : "";
    return (so + (nav ? " · " + nav : "")).slice(0, 80);
  }

  function desenhar(ligado) {
    var st = $("avisos-situacao"), lig = $("avisos-ligar"), des = $("avisos-desligar"), tes = $("avisos-testar");
    lig.hidden = des.hidden = tes.hidden = true;
    if (!suporta && ios && !instalado) {
      st.className = "msg-aviso";
      st.innerHTML = "No iPhone, os avisos só funcionam com o sistema na tela inicial: toque em <b>Compartilhar</b> " +
        "e depois em <b>Adicionar à Tela de Início</b>. Abra o Sistema Veneza pelo ícone e volte aqui.";
      return;
    }
    if (!suporta) {
      st.className = "msg-aviso";
      st.textContent = "Este navegador não recebe avisos. No celular, use o Chrome (Android) ou o sistema pela tela inicial (iPhone).";
      return;
    }
    if (Notification.permission === "denied") {
      st.className = "msg-aviso";
      st.textContent = "Os avisos estão bloqueados para este site. Libere em Configurações do navegador > Notificações e volte aqui.";
      return;
    }
    if (ligado) {
      st.className = "msg-ok";
      st.textContent = "Avisos ligados neste aparelho. Às 21h, se faltar alguma coisa do dia, chega uma notificação.";
      des.hidden = tes.hidden = false;
    } else {
      st.className = "suave mini";
      st.textContent = "Avisos desligados neste aparelho.";
      lig.hidden = false;
    }
  }

  function atualizar() {
    if (!$("avisos-situacao")) return;
    inscricaoAtual().then(function (s) { desenhar(!!s); }, function () { desenhar(false); });
    if (u.demo) { $("avisos-previa").textContent = "Na demonstração, os avisos ficam desligados."; return; }
    $("avisos-previa").textContent = "Conferindo o dia…";
    chamar({ acao: "previa" }).then(function (r) {
      var m = r && r.mensagem;
      $("avisos-previa").innerHTML = m ? "<b>Se fosse agora, o aviso diria:</b><br>" + m.itens.map(u.escapar).join("<br>")
        : "Se fosse agora, não teria aviso: está tudo em dia.";
    }, function () {
      $("avisos-previa").textContent = "";
    });
  }

  function ligar() {
    var b = $("avisos-ligar");
    u.limparErro();
    u.ocupado(b, true, "Ligando…");
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error("Sem permissão para notificar. Toque em \"Permitir\" quando o navegador perguntar.");
      return Promise.all([registro(), chamar({ acao: "chave" })]);
    }).then(function (r) {
      var reg = r[0], chave = r[1].chave;
      return reg.pushManager.getSubscription().then(function (velha) {
        return velha || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ParaBytes(chave) });
      });
    }).then(function (sub) {
      var j = sub.toJSON();
      return u.db.cliente.from("push_inscricoes").upsert({
        endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparelho: nomeAparelho()
      }, { onConflict: "endpoint" }).then(function (r) {
        if (r.error) {
          if (/push_inscricoes/.test(r.error.message || "")) throw new Error("Falta criar a tabela dos avisos no banco (supabase/avisos.sql).");
          throw new Error("Não consegui guardar o aparelho: " + r.error.message);
        }
      });
    }).then(function () {
      u.toast("Avisos ligados neste aparelho.");
      atualizar();
    }).catch(function (e) { u.mostrarErro(e); desenhar(false); })
      .then(function () { u.ocupado(b, false); });
  }

  function desligar() {
    var b = $("avisos-desligar");
    u.ocupado(b, true, "Desligando…");
    inscricaoAtual().then(function (s) {
      if (!s) return;
      var ep = s.endpoint;
      return s.unsubscribe().then(function () {
        return u.db.cliente.from("push_inscricoes").delete().eq("endpoint", ep);
      });
    }).then(function () { u.toast("Avisos desligados neste aparelho."); atualizar(); }, u.mostrarErro)
      .then(function () { u.ocupado(b, false); });
  }

  function testar() {
    var b = $("avisos-testar");
    u.ocupado(b, true, "Mandando…");
    chamar({ acao: "teste" }).then(function (r) {
      if (r.ok) u.toast("Aviso de teste enviado. Deve chegar em alguns segundos.");
      else u.mostrarErro({ message: "O aviso de teste não foi entregue. Desligue e ligue os avisos de novo." });
    }, u.mostrarErro).then(function () { u.ocupado(b, false); });
  }

  window.AvisosTela = {
    iniciar: function (utilidades) {
      u = utilidades;
      $("avisos-ligar").addEventListener("click", ligar);
      $("avisos-desligar").addEventListener("click", desligar);
      $("avisos-testar").addEventListener("click", testar);
      // o service worker já registrado continua recebendo; registrar de novo atualiza o sw.js
      if (suporta && !u.demo) inscricaoAtual().then(function (s) { if (s) registro(); });
    },
    mostrar: atualizar
  };
})();
