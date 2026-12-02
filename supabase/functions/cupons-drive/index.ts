// Sistema Veneza — busca os cupons "Fechamento de turno" do Diamante no Google Drive.
//
// Quem chama: o agendamento da noite (pg_cron, cabeçalho x-cron) ou o botão "Buscar no Drive agora"
// (usuário logado e autorizado). Entra no Drive com uma conta de serviço do Google que só enxerga a
// pasta da conferência (segredo GOOGLE_SA_KEY, colado no painel do Supabase; nunca no código),
// lê os PDFs novos com o mesmo leitor do sistema (diamante.js) e grava cada cupom no seu fechamento.
// O PDF não é guardado: só o cupom lido (nomes abreviados pelo banco) e a situação de cada arquivo.
//
// Publicar: copiar sistema/js/diamante.js para esta pasta (o teste confere) e fazer o deploy com
// verify_jwt = false (a função confere sozinha quem chamou).
import "./diamante.js";
import { createClient } from "npm:@supabase/supabase-js@2.109.0";
import { getDocumentProxy } from "npm:unpdf@0.12.1";

// deno-lint-ignore no-explicit-any
const Dm = (globalThis as any).Diamante;
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const POR_CHAMADA = 5;          // PDFs lidos por chamada (limite de processamento da função)
const DIAS = 40;                // olha só arquivos dos últimos 40 dias
const MAX_PDF = 5 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

type Caixa = { id: string; curto?: string; nome?: string; terminal: string };
type Arquivo = { id: string; name: string; modifiedTime: string; size?: string };

// ---------- Google: token da conta de serviço (JWT assinado com RS256) ----------
function b64url(dados: Uint8Array | string) {
  const bytes = typeof dados === "string" ? new TextEncoder().encode(dados) : dados;
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function tokenGoogle(): Promise<string> {
  const bruto = Deno.env.get("GOOGLE_SA_KEY");
  if (!bruto) throw new ErroAviso("A busca no Drive ainda não foi configurada (falta a chave da conta de serviço do Google no Supabase).");
  let chave: { client_email: string; private_key: string };
  try { chave = JSON.parse(bruto); } catch { throw new ErroAviso("A chave do Google guardada no Supabase não é um JSON válido."); }
  const pem = chave.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const agora = Math.floor(Date.now() / 1000);
  const corpo = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64url(JSON.stringify({
    iss: chave.client_email, scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token", iat: agora, exp: agora + 3600,
  }));
  const assinatura = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k, new TextEncoder().encode(corpo)));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: corpo + "." + b64url(assinatura) }),
  });
  if (!r.ok) throw new ErroAviso("O Google recusou a chave da conta de serviço (" + r.status + "). Confira a chave no Supabase.");
  return (await r.json()).access_token;
}

// Todos os PDFs que a conta de serviço enxerga (só a pasta compartilhada com ela)
async function listarPdfs(token: string): Promise<Arquivo[]> {
  const desde = new Date(Date.now() - DIAS * 86400000).toISOString();
  const lista: Arquivo[] = [];
  let pagina = "";
  do {
    const u = new URL("https://www.googleapis.com/drive/v3/files");
    u.searchParams.set("q", `mimeType = 'application/pdf' and trashed = false and modifiedTime > '${desde}'`);
    u.searchParams.set("fields", "nextPageToken, files(id, name, modifiedTime, size)");
    u.searchParams.set("pageSize", "200");
    u.searchParams.set("includeItemsFromAllDrives", "true");
    u.searchParams.set("supportsAllDrives", "true");
    if (pagina) u.searchParams.set("pageToken", pagina);
    const r = await fetch(u, { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) throw new ErroAviso("Não consegui listar os arquivos do Drive (" + r.status + ").");
    const j = await r.json();
    lista.push(...(j.files || []));
    pagina = j.nextPageToken || "";
  } while (pagina && lista.length < 2000);
  return lista;
}

async function baixar(token: string, id: string): Promise<Uint8Array> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error("Não consegui baixar o arquivo do Drive (" + r.status + ").");
  return new Uint8Array(await r.arrayBuffer());
}

// Mesmo caminho do navegador: itens do pdf.js -> Diamante.textoDeItensPdf -> lerCupom
async function lerPdf(dados: Uint8Array) {
  const doc = await getDocumentProxy(dados);
  const paginas: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    paginas.push(Dm.textoDeItensPdf(tc.items));
  }
  return Dm.lerCupom(paginas.join("\n"));
}

class ErroAviso extends Error {}

// ---------- quem chamou ----------
// deno-lint-ignore no-explicit-any
async function quemChamou(req: Request, sb: any): Promise<string | null> {
  const cron = req.headers.get("x-cron");
  if (cron) {
    const { data } = await sb.from("segredos_internos").select("valor").eq("nome", "cupons_drive_cron").maybeSingle();
    return data && data.valor && data.valor === cron ? "noite" : null;
  }
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const usuario = createClient(URL_SB, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await usuario.rpc("autorizado");
  return !error && data === true ? "botao" : null;
}

// deno-lint-ignore no-explicit-any
async function lerCaixas(sb: any, doCliente: unknown): Promise<Caixa[]> {
  const validos = (x: unknown): x is Caixa[] => Array.isArray(x) && x.length > 0 && x.length <= 20 &&
    x.every((c) => c && typeof c.id === "string" && /^[a-z0-9_-]{1,40}$/i.test(c.id) && /^\d{1,6}$/.test(String(c.terminal || "")));
  if (validos(doCliente)) {
    const caixas = doCliente.map((c) => ({ id: c.id, curto: String(c.curto || c.id).slice(0, 40), terminal: String(c.terminal) }));
    const valor = JSON.stringify(caixas);
    if (valor.length <= 500) await sb.from("configuracoes").upsert({ chave: "drive_caixas", valor }, { onConflict: "chave" });
    return caixas;
  }
  const { data } = await sb.from("configuracoes").select("valor").eq("chave", "drive_caixas").maybeSingle();
  try { const c = JSON.parse((data && data.valor) || ""); if (validos(c)) return c; } catch { /* sem caixas salvos */ }
  throw new ErroAviso("Os caixas ainda não foram enviados para a busca automática: toque uma vez em \"Buscar no Drive agora\".");
}

// deno-lint-ignore no-explicit-any
async function fechamentos(sb: any, datas: string[]) {
  if (!datas.length) return [];
  const ord = [...datas].sort();
  const { data, error } = await sb.from("conferencias").select("id, tipo, caixa, data, hora, cupom, pendente, total_centavos")
    .eq("tipo", "fechamento").gte("data", ord[0]).lte("data", ord[ord.length - 1]);
  if (error) throw new Error("Não consegui ler os fechamentos: " + error.message);
  return data || [];
}

// Decide e grava um cupom; devolve a situação
// deno-lint-ignore no-explicit-any
async function aplicar(sb: any, caixas: Caixa[], confs: any[], arq: { id: string; nome: string; modificado: string | null },
  // deno-lint-ignore no-explicit-any
  leitura: any, forcar = false, aConferir = "") {
  const d = Dm.destinoAutomatico(caixas, confs, leitura, forcar);
  // cupom que ficou para você conferir não é gravado sozinho depois (só muda se já foi gravado à mão)
  if (aConferir && d.situacao === "gravado") { d.situacao = "conferir"; d.conferencia = null; d.mensagem = aConferir; }
  const c = leitura && leitura.cupom;
  if (d.situacao === "gravado") {
    const { error } = await sb.from("conferencias").update({ cupom: c, pendente: false }).eq("id", d.conferencia);
    if (error) { d.situacao = "conferir"; d.mensagem = "Não consegui gravar no fechamento: " + error.message; d.conferencia = null; }
    else {
      const alvo = confs.find((x) => x.id === d.conferencia);
      if (alvo) alvo.cupom = c;   // ocupado para os próximos cupons desta chamada
    }
  }
  const linha = {
    arquivo_id: arq.id, arquivo_nome: arq.nome.slice(0, 200), modificado: arq.modificado,
    cupom: c || null, caixa: d.caixa, data: (c && c.data) || null, situacao: d.situacao,
    conferencia: d.conferencia, mensagem: String(d.mensagem || "").slice(0, 1000), lido_em: new Date().toISOString(),
  };
  const { error } = await sb.from("cupons_drive").upsert(linha, { onConflict: "arquivo_id" });
  if (error) throw new Error("Não consegui guardar o resultado: " + error.message);
  return d.situacao as string;
}

// deno-lint-ignore no-explicit-any
async function buscar(sb: any, caixas: Caixa[], origem: string) {
  const token = await tokenGoogle();
  const arquivos = await listarPdfs(token);
  const ids = arquivos.map((a) => a.id);
  const { data: vistos, error } = await sb.from("cupons_drive")
    .select("arquivo_id, arquivo_nome, modificado, situacao, cupom, data, mensagem")
    .gte("lido_em", new Date(Date.now() - (DIAS + 30) * 86400000).toISOString());
  if (error) throw new Error("Não consegui ler os cupons já buscados: " + error.message);
  // deno-lint-ignore no-explicit-any
  const porId = new Map<string, any>((vistos || []).map((v: any) => [v.arquivo_id, v]));
  const novos = arquivos.filter((a) => {
    const v = porId.get(a.id);
    return !v || new Date(v.modificado).getTime() !== new Date(a.modifiedTime).getTime();
  }).sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime));
  const agora = novos.slice(0, POR_CHAMADA);
  // cupons que esperavam a contagem do fechamento (ou que você ainda não conferiu): tenta de novo sem baixar
  // deno-lint-ignore no-explicit-any
  const esperando = (vistos || []).filter((v: any) => ["sem_fechamento", "conferir"].includes(v.situacao) && v.cupom
    && ids.includes(v.arquivo_id)
    && !agora.some((a) => a.id === v.arquivo_id));

  const resumo: Record<string, number> = { gravado: 0, ja_tinha: 0, sem_fechamento: 0, conferir: 0, erro: 0 };
  const lidos: { arq: Arquivo; leitura: unknown }[] = [];
  for (const a of agora) {
    try {
      if (Number(a.size || 0) > MAX_PDF) throw new Error("Arquivo grande demais para um cupom.");
      lidos.push({ arq: a, leitura: await lerPdf(await baixar(token, a.id)) });
    } catch (e) {
      lidos.push({ arq: a, leitura: { cupom: null, erros: [(e as Error).message || "Não consegui ler o PDF."] } });
    }
  }
  const datas = new Set<string>();
  // deno-lint-ignore no-explicit-any
  lidos.forEach((x: any) => x.leitura.cupom && x.leitura.cupom.data && datas.add(x.leitura.cupom.data));
  // deno-lint-ignore no-explicit-any
  esperando.forEach((v: any) => v.data && datas.add(v.data));
  const confs = await fechamentos(sb, [...datas]);

  for (const x of lidos) {
    const s = await aplicar(sb, caixas, confs, { id: x.arq.id, nome: x.arq.name, modificado: x.arq.modifiedTime }, x.leitura);
    resumo[s] = (resumo[s] || 0) + 1;
  }
  for (const v of esperando) {
    const s = await aplicar(sb, caixas, confs, { id: v.arquivo_id, nome: v.arquivo_nome, modificado: v.modificado },
      { cupom: v.cupom, erros: [] }, false, v.situacao === "conferir" ? v.mensagem || "Confira este cupom." : "");
    if (s !== v.situacao) resumo[s] = (resumo[s] || 0) + 1;
  }
  const restantes = novos.length - agora.length;
  const quando = new Date().toISOString();
  await sb.from("configuracoes").upsert({ chave: "drive_ultima_busca",
    valor: JSON.stringify({ quando, origem, lidos: agora.length, restantes, ...resumo }).slice(0, 500) }, { onConflict: "chave" });
  return { ok: true, quando, arquivos: arquivos.length, lidos: agora.length, restantes, ...resumo };
}

// "Gravar assim mesmo" ou "Ignorar" um cupom que ficou para conferir
// deno-lint-ignore no-explicit-any
async function decidir(sb: any, caixas: Caixa[], acao: string, arquivoId: string) {
  const { data: v } = await sb.from("cupons_drive").select("*").eq("arquivo_id", arquivoId).maybeSingle();
  if (!v) throw new ErroAviso("Esse arquivo não está na lista do Drive.");
  if (acao === "ignorar") {
    await sb.from("cupons_drive").update({ situacao: "ignorado", mensagem: "Ignorado por você." }).eq("arquivo_id", arquivoId);
    return { ok: true, situacao: "ignorado" };
  }
  if (!v.cupom) throw new ErroAviso("Esse arquivo não tem um cupom lido para gravar.");
  const confs = await fechamentos(sb, [v.data]);
  const s = await aplicar(sb, caixas, confs, { id: v.arquivo_id, nome: v.arquivo_nome, modificado: v.modificado },
    { cupom: v.cupom, erros: [] }, true);
  const { data: depois } = await sb.from("cupons_drive").select("situacao, mensagem").eq("arquivo_id", arquivoId).single();
  return { ok: s === "gravado", situacao: s, mensagem: depois && depois.mensagem };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ erro: "Use POST." }, 405);
  const sb = createClient(URL_SB, SERVICO, { auth: { persistSession: false } });
  try {
    const origem = await quemChamou(req, sb);
    if (!origem) return resposta({ erro: "Sem permissão para buscar os cupons." }, 401);
    // deno-lint-ignore no-explicit-any
    let corpo: any = {};
    try { corpo = await req.json(); } catch { corpo = {}; }
    const caixas = await lerCaixas(sb, origem === "botao" ? corpo.caixas : null);
    const acao = String(corpo.acao || "buscar");
    if (acao === "gravar" || acao === "ignorar") {
      if (origem !== "botao" || !/^[A-Za-z0-9_-]{10,100}$/.test(String(corpo.arquivo_id || ""))) {
        return resposta({ erro: "Pedido inválido." }, 400);
      }
      return resposta(await decidir(sb, caixas, acao, corpo.arquivo_id));
    }
    return resposta(await buscar(sb, caixas, origem));
  } catch (e) {
    if (e instanceof ErroAviso) return resposta({ erro: e.message }, 200);
    console.error(e);
    return resposta({ erro: "Erro na busca do Drive: " + ((e as Error).message || String(e)) }, 500);
  }
});
