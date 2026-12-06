// Sistema Veneza — avisos no celular (Web Push).
//
// Quem chama:
//   pg_cron às 21h do Piauí (supabase/avisos.sql), com a senha de segredos_internos no cabeçalho x-cron:
//     acao "noite": confere o dia (avisos.js) e, se houver pendência, notifica todos os aparelhos;
//   o sistema (usuário autorizado, Authorization: Bearer <token>):
//     acao "chave": devolve a chave pública VAPID (criada aqui na primeira vez, guardada em segredos_internos);
//     acao "previa": devolve o que o lembrete diria agora (sem mandar);
//     acao "teste": manda uma notificação de teste para os aparelhos do próprio usuário.
//
// Publicar: copiar sistema/js/avisos.js para esta pasta (o teste confere) e fazer o deploy com
// verify_jwt = false (a função confere sozinha quem chamou).
import "./avisos.js";
import { createClient } from "npm:@supabase/supabase-js@2.109.0";
import webpush from "npm:web-push@3.6.7";

// deno-lint-ignore no-explicit-any
const Av = (globalThis as any).Avisos;
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// deno-lint-ignore no-explicit-any
type SB = any;

async function segredo(sb: SB, nome: string): Promise<string | null> {
  const { data } = await sb.from("segredos_internos").select("valor").eq("nome", nome).maybeSingle();
  return data && data.valor ? data.valor : null;
}

// Chaves VAPID: criadas uma vez e guardadas só no banco
async function chaves(sb: SB) {
  let pub = await segredo(sb, "vapid_publica");
  let priv = await segredo(sb, "vapid_privada");
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    await sb.from("segredos_internos").upsert([
      { nome: "vapid_publica", valor: k.publicKey },
      { nome: "vapid_privada", valor: k.privateKey },
    ], { onConflict: "nome", ignoreDuplicates: true });
    pub = await segredo(sb, "vapid_publica");
    priv = await segredo(sb, "vapid_privada");
  }
  webpush.setVapidDetails("https://italods.com.br", pub!, priv!);
  return pub!;
}

// Quem chamou: "noite" (pg_cron com a senha) ou o e-mail do usuário autorizado
async function quemChamou(req: Request, sb: SB): Promise<string | null> {
  const cron = req.headers.get("x-cron");
  if (cron) {
    const senha = await segredo(sb, "cupons_drive_cron");
    return senha && senha === cron ? "noite" : null;
  }
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const usuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: ok, error } = await usuario.rpc("autorizado");
  if (error || ok !== true) return null;
  const { data } = await usuario.auth.getUser(auth.slice(7));
  return data && data.user && data.user.email ? data.user.email.toLowerCase() : null;
}

async function situacao(sb: SB) {
  const hoje = Av.hojePiaui();
  const inicio = new Date(Date.parse(hoje + "T00:00:00Z") - 8 * 86400000).toISOString().slice(0, 10);
  const [confs, cielo, banco, cx] = await Promise.all([
    sb.from("conferencias").select("data, tipo, caixa, pendente, criado_em").gte("data", inicio).limit(500),
    sb.from("cielo_vendas").select("data").order("data", { ascending: false }).limit(1),
    sb.from("banco_lancamentos").select("data").order("data", { ascending: false }).limit(1),
    sb.from("configuracoes").select("valor").eq("chave", "drive_caixas").maybeSingle(),
  ]);
  let caixas = [];
  try { caixas = JSON.parse((cx.data && cx.data.valor) || "[]"); } catch { caixas = []; }
  return Av.lembrete({
    hoje,
    caixas,
    conferencias: confs.data || [],
    cieloAte: cielo.data && cielo.data[0] ? cielo.data[0].data : null,
    bancoAte: banco.data && banco.data[0] ? banco.data[0].data : null,
  });
}

// Manda para as inscrições; apaga as que o navegador cancelou (404/410)
async function enviar(sb: SB, inscricoes: { endpoint: string; p256dh: string; auth: string; falhas: number }[], msg: unknown) {
  let ok = 0, erro = 0;
  const corpo = JSON.stringify(msg);
  for (const i of inscricoes) {
    try {
      await webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } }, corpo,
        { TTL: 12 * 3600, urgency: "high" });
      ok++;
      await sb.from("push_inscricoes").update({ ultimo_envio: new Date().toISOString(), falhas: 0 }).eq("endpoint", i.endpoint);
    } catch (e) {
      erro++;
      // deno-lint-ignore no-explicit-any
      const st = (e as any) && (e as any).statusCode;
      if (st === 404 || st === 410 || i.falhas >= 5) await sb.from("push_inscricoes").delete().eq("endpoint", i.endpoint);
      else await sb.from("push_inscricoes").update({ falhas: i.falhas + 1 }).eq("endpoint", i.endpoint);
      console.error("push falhou", st || String(e));
    }
  }
  return { ok, erro };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ erro: "Use POST." }, 405);
  const sb = createClient(URL_SB, SERVICO, { auth: { persistSession: false } });
  try {
    const quem = await quemChamou(req, sb);
    if (!quem) return resposta({ erro: "Sem permissão." }, 401);
    let corpo: { acao?: string } = {};
    try { corpo = await req.json(); } catch { corpo = {}; }
    const acao = corpo.acao || "";
    const chavePublica = await chaves(sb);
    const campos = "endpoint, p256dh, auth, falhas";

    if (quem === "noite") {
      const msg = await situacao(sb);
      if (!msg) return resposta({ enviado: false, motivo: "nada pendente" });
      const { data } = await sb.from("push_inscricoes").select(campos);
      return resposta({ enviado: true, mensagem: msg, ...(await enviar(sb, data || [], msg)) });
    }
    if (acao === "chave") return resposta({ chave: chavePublica });
    if (acao === "previa") return resposta({ mensagem: await situacao(sb) });
    if (acao === "teste") {
      const { data } = await sb.from("push_inscricoes").select(campos).eq("email", quem);
      if (!data || !data.length) return resposta({ erro: "Nenhum aparelho com avisos ligados." }, 400);
      const msg = (await situacao(sb)) || { titulo: "Sistema Veneza", corpo: "Teste: os avisos estão funcionando. Hoje está tudo em dia.", url: "/sistema/" };
      return resposta(await enviar(sb, data, { ...msg, titulo: "Teste · " + msg.titulo }));
    }
    return resposta({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return resposta({ erro: "Erro na função de avisos." }, 500);
  }
});
