// Sistema Veneza — cópia de segurança do banco (o plano grátis do Supabase não guarda backup para baixar).
//
// Quem chama:
//   - o Google Apps Script da loja, toda semana, com a senha de segredos_internos no cabeçalho x-cron
//     (a mesma do cupons-drive); o script grava o arquivo na pasta "Cópias do Sistema Veneza" do Drive;
//   - o Italo, em Configurações > "Baixar uma cópia agora" (Authorization: Bearer <token>; confere autorizado()).
// Resposta: arquivo .json.gz com todas as tabelas do esquema public (menos segredos e dados passageiros).
// As fotos (Storage) não entram. Grava o resumo em configuracoes.copia_ultima.
//
// Publicar com verify_jwt = false (a função confere sozinha quem chamou).
import { createClient } from "npm:@supabase/supabase-js@2.109.0";
import postgres from "npm:postgres@3.4.5";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DB_URL = Deno.env.get("SUPABASE_DB_URL")!;

// Fora da cópia: senhas internas, aparelhos dos avisos (chaves que não servem em outro banco) e o limite de envios do Escuta
const FORA = new Set(["segredos_internos", "push_inscricoes", "escuta_limites"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "content-disposition, x-copia-resumo",
};
function erro(msg: string, status = 400) {
  return new Response(JSON.stringify({ erro: msg }), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return erro("Use POST.", 405);

  const sb = createClient(URL_SB, SERVICO, { auth: { persistSession: false } });
  let origem = "";
  const cron = req.headers.get("x-cron");
  if (cron) {
    const { data } = await sb.from("segredos_internos").select("valor").eq("nome", "cupons_drive_cron").maybeSingle();
    if (data && data.valor && data.valor === cron) origem = "drive";
  } else {
    const auth = req.headers.get("Authorization") || "";
    if (auth.startsWith("Bearer ")) {
      const usuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const { data, error } = await usuario.rpc("autorizado");
      if (!error && data === true) origem = "baixada";
    }
  }
  if (!origem) return erro("Sem permissão.", 403);

  const sql = postgres(DB_URL, { max: 1, prepare: false });
  try {
    const tabelas = await sql<{ nome: string }[]>`
      select table_name as nome from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`;
    const dados: Record<string, unknown[]> = {};
    const linhas: Record<string, number> = {};
    for (const t of tabelas) {
      if (FORA.has(t.nome)) continue;
      const [r] = await sql.unsafe(`select coalesce(json_agg(t), '[]'::json) as l from public."${t.nome.replace(/"/g, '""')}" t`);
      dados[t.nome] = r.l as unknown[];
      linhas[t.nome] = (r.l as unknown[]).length;
    }
    const agora = new Date();
    const texto = JSON.stringify({ sistema: "Sistema Veneza", versao: 1, criado_em: agora.toISOString(), linhas, tabelas: dados });
    const gz = await new Response(new Blob([texto]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();

    const total = Object.values(linhas).reduce((a, b) => a + b, 0);
    const resumo = { quando: agora.toISOString(), origem, kb: Math.round(gz.byteLength / 1024), tabelas: Object.keys(linhas).length, linhas: total };
    await sb.from("configuracoes").upsert({ chave: "copia_ultima", valor: JSON.stringify(resumo) }, { onConflict: "chave" });

    const dia = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Fortaleza" }).format(agora);
    return new Response(gz, {
      headers: {
        ...CORS,
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="copia-sistema-veneza-${dia}.json.gz"`,
        "x-copia-resumo": JSON.stringify(resumo),
      },
    });
  } catch (e) {
    return erro("Não consegui fazer a cópia: " + (e instanceof Error ? e.message : String(e)), 500);
  } finally {
    await sql.end({ timeout: 2 });
  }
});
