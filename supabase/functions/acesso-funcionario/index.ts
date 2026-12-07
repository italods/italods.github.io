// Sistema Veneza — acesso do funcionário ao inventário ("Minhas contagens").
//
// Quem chama: o sistema, com o login do Italo (Authorization: Bearer <token>); a função confere que ele é autorizado.
// Corpo: { funcionario_id, nome, usuario, senha?, ativo }
//   - usuario: só letras minúsculas, números, ponto, traço e sublinhado (3 a 30). Vira o e-mail interno
//     <usuario>@func.italods.com.br (nenhum e-mail é mandado: o usuário é criado já confirmado).
//   - senha: obrigatória na primeira vez; depois só se for trocar (mínimo 6).
//   - ativo false: o acesso fica desligado (e o login é bloqueado no Supabase Auth).
// Grava em acesso_funcionarios (email, nome, usuario, user_id, funcionario_id, ativo).
//
// Publicar com verify_jwt = false (a função confere sozinha quem chamou).
import { createClient } from "npm:@supabase/supabase-js@2.109.0";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DOMINIO = "func.italods.com.br";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
function erro(msg: string, status = 400) { return resposta({ erro: msg }, status); }

async function autorizado(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const usuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await usuario.rpc("autorizado");
  return !error && data === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return erro("Use POST.", 405);
  if (!(await autorizado(req))) return erro("Sem permissão.", 403);

  // deno-lint-ignore no-explicit-any
  let corpo: any;
  try { corpo = await req.json(); } catch { return erro("Corpo inválido."); }
  const funcionarioId = String(corpo.funcionario_id || "");
  const nome = String(corpo.nome || "").trim().slice(0, 60);
  const usuario = String(corpo.usuario || "").trim().toLowerCase();
  const senha = corpo.senha == null ? "" : String(corpo.senha);
  const ativo = corpo.ativo !== false;
  if (!/^[0-9a-f-]{36}$/.test(funcionarioId)) return erro("Funcionário inválido.");
  if (!nome) return erro("Falta o nome.");
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(usuario)) return erro("Usuário inválido: use de 3 a 30 letras minúsculas, números, ponto ou traço, sem espaço.");
  if (senha && senha.length < 6) return erro("A senha precisa ter pelo menos 6 caracteres.");
  const email = usuario + "@" + DOMINIO;

  const sb = createClient(URL_SB, SERVICO, { auth: { persistSession: false } });
  const { data: atual } = await sb.from("acesso_funcionarios").select("*").eq("funcionario_id", funcionarioId).maybeSingle();
  const { data: dono } = await sb.from("acesso_funcionarios").select("funcionario_id").eq("email", email).maybeSingle();
  if (dono && dono.funcionario_id !== funcionarioId) return erro("Esse usuário já é de outra pessoa. Escolha outro.");

  let userId: string | null = atual && atual.user_id ? atual.user_id : null;
  const ban = ativo ? "none" : "876000h";
  if (!userId) {
    if (!senha) return erro("Defina uma senha para o primeiro acesso.");
    const { data, error } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } });
    if (error || !data.user) return erro(/already|registered|exists/i.test(error?.message || "") ? "Esse usuário já existe no login. Escolha outro." : "Não consegui criar o login: " + (error?.message || ""));
    userId = data.user.id;
    if (!ativo) await sb.auth.admin.updateUserById(userId, { ban_duration: ban });
  } else {
    // deno-lint-ignore no-explicit-any
    const mudar: any = { ban_duration: ban, user_metadata: { nome } };
    if (atual.email !== email) { mudar.email = email; mudar.email_confirm = true; }
    if (senha) mudar.password = senha;
    const { error } = await sb.auth.admin.updateUserById(userId, mudar);
    if (error) return erro("Não consegui atualizar o login: " + error.message);
  }

  const linha = { email, nome, usuario, user_id: userId, funcionario_id: funcionarioId, ativo };
  const r = atual
    ? await sb.from("acesso_funcionarios").update(linha).eq("funcionario_id", funcionarioId)
    : await sb.from("acesso_funcionarios").insert(linha);
  if (r.error) return erro("Não consegui salvar o acesso: " + r.error.message);
  return resposta({ ok: true, usuario, ativo });
});
