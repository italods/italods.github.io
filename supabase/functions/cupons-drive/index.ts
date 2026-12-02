// Sistema Veneza — recebe os cupons "Fechamento de turno" do Diamante que estão no Google Drive.
//
// Quem manda os PDFs: um Google Apps Script na conta da loja (supabase/apps-script/cupons-drive.gs),
// que roda a cada 5 minutos com a senha de segredos_internos no cabeçalho x-cron:
//   acao "verificar": manda a lista de PDFs da pasta; a função responde se é hora de rodar (19h às 23h59
//     ou pedido do botão nos últimos 15 min) e quais arquivos ainda não foram lidos (até 5 por vez);
//   acao "pdf": manda um PDF (base64); a função lê com o mesmo leitor do sistema (diamante.js) e grava
//     o cupom no seu fechamento. O PDF não é guardado.
// O botão "Buscar no Drive agora" (usuário autorizado) só deixa o pedido e tenta de novo os que esperavam.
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
const POR_VEZ = 5;              // PDFs pedidos a cada rodada do script (a cada 5 minutos)
const DIAS = 40;                // olha só arquivos dos últimos 40 dias
const MAX_PDF = 5 * 1024 * 1024;
const PEDIDO_MIN = 15;          // o pedido do botão vale por 15 minutos

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

type Caixa = { id: string; curto?: string; nome?: string; terminal: string };
type Arquivo = { id: string; nome: string; modificado: string; tamanho?: number };
const ID_OK = /^[A-Za-z0-9_-]{10,100}$/;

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
async function lerCaixas(sb: any, doCliente: unknown, doScript: unknown = null): Promise<Caixa[]> {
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
  if (validos(doScript)) return doScript;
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
async function lerConfig(sb: any, chave: string): Promise<string> {
  const { data } = await sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  return (data && data.valor) || "";
}
// deno-lint-ignore no-explicit-any
async function gravarConfig(sb: any, chave: string, valor: string) {
  await sb.from("configuracoes").upsert({ chave, valor: valor.slice(0, 500) }, { onConflict: "chave" });
}

// Horário do Piauí (UTC−3, sem horário de verão)
function horaLocal() { return new Date(Date.now() - 3 * 3600000).getUTCHours(); }

// Tenta de novo, sem baixar, os cupons que esperavam a contagem do fechamento (ou que você ainda não conferiu)
// deno-lint-ignore no-explicit-any
async function tentarDeNovo(sb: any, caixas: Caixa[]) {
  const { data: vistos, error } = await sb.from("cupons_drive")
    .select("arquivo_id, arquivo_nome, modificado, situacao, cupom, data, mensagem")
    .in("situacao", ["sem_fechamento", "conferir"])
    .gte("data", new Date(Date.now() - DIAS * 86400000).toISOString().slice(0, 10));
  if (error) throw new Error("Não consegui ler os cupons que esperavam: " + error.message);
  // deno-lint-ignore no-explicit-any
  const esperando = (vistos || []).filter((v: any) => v.cupom && v.data);
  const resumo: Record<string, number> = {};
  if (!esperando.length) return resumo;
  // deno-lint-ignore no-explicit-any
  const confs = await fechamentos(sb, esperando.map((v: any) => v.data));
  for (const v of esperando) {
    const s = await aplicar(sb, caixas, confs, { id: v.arquivo_id, nome: v.arquivo_nome, modificado: v.modificado },
      { cupom: v.cupom, erros: [] }, false, v.situacao === "conferir" ? v.mensagem || "Confira este cupom." : "");
    if (s !== v.situacao) resumo[s] = (resumo[s] || 0) + 1;
  }
  return resumo;
}

// Resumo da última busca (aparece na tela): soma o que cada PDF deu
// deno-lint-ignore no-explicit-any
async function anotar(sb: any, mudar: (r: any) => void) {
  // deno-lint-ignore no-explicit-any
  let r: any = {};
  try { r = JSON.parse(await lerConfig(sb, "drive_ultima_busca")) || {}; } catch { r = {}; }
  mudar(r);
  r.quando = new Date().toISOString();
  await gravarConfig(sb, "drive_ultima_busca", JSON.stringify(r));
}

// O script manda a lista da pasta; respondemos se é hora e quais PDFs ele deve mandar
// deno-lint-ignore no-explicit-any
async function verificar(sb: any, caixas: Caixa[], arquivosBrutos: unknown) {
  const pedido = Date.parse(await lerConfig(sb, "drive_pedido")) || 0;
  const porPedido = Date.now() - pedido < PEDIDO_MIN * 60000;
  const hora = horaLocal();
  if (!porPedido && !(hora >= 19 && hora <= 23)) return { ok: true, rodar: false };
  const arquivos: Arquivo[] = (Array.isArray(arquivosBrutos) ? arquivosBrutos : []).slice(0, 1000)
    // deno-lint-ignore no-explicit-any
    .filter((a: any) => a && ID_OK.test(String(a.id)) && !isNaN(Date.parse(a.modificado)))
    // deno-lint-ignore no-explicit-any
    .map((a: any) => ({ id: String(a.id), nome: String(a.nome || "").slice(0, 200), modificado: String(a.modificado), tamanho: Number(a.tamanho) || 0 }));
  const { data: vistos, error } = await sb.from("cupons_drive").select("arquivo_id, modificado")
    .in("arquivo_id", arquivos.length ? arquivos.map((a) => a.id) : ["nenhum-arquivo"]);
  if (error) throw new Error("Não consegui ler os cupons já buscados: " + error.message);
  // deno-lint-ignore no-explicit-any
  const porId = new Map<string, string>((vistos || []).map((v: any) => [v.arquivo_id, v.modificado]));
  const novos = arquivos.filter((a) => {
    const m = porId.get(a.id);
    return !m || new Date(m).getTime() !== new Date(a.modificado).getTime();
  }).sort((a, b) => a.modificado.localeCompare(b.modificado));
  const grandes = novos.filter((a) => a.tamanho > MAX_PDF);
  for (const a of grandes) {
    await sb.from("cupons_drive").upsert({ arquivo_id: a.id, arquivo_nome: a.nome, modificado: a.modificado, situacao: "erro",
      mensagem: "Arquivo grande demais para um cupom.", lido_em: new Date().toISOString() }, { onConflict: "arquivo_id" });
  }
  const pedir = novos.filter((a) => a.tamanho <= MAX_PDF).slice(0, POR_VEZ).map((a) => a.id);
  const resumo = await tentarDeNovo(sb, caixas);
  if (porPedido) await gravarConfig(sb, "drive_pedido", "");
  // deno-lint-ignore no-explicit-any
  await anotar(sb, (r: any) => {
    const nova = porPedido || !r.rodada || Date.now() - Date.parse(r.rodada) > 30 * 60000;
    if (nova) { Object.keys(r).forEach((k) => delete r[k]); r.rodada = new Date().toISOString(); }
    r.origem = porPedido ? "pedido" : "noite";
    r.arquivos = arquivos.length;
    r.faltam = pedir.length;
    r.restantes = Math.max(0, novos.length - grandes.length - pedir.length);
    Object.keys(resumo).forEach((k) => (r[k] = (r[k] || 0) + resumo[k]));
    if (grandes.length) r.erro = (r.erro || 0) + grandes.length;
  });
  return { ok: true, rodar: true, pedir };
}

// O script manda um PDF: lê e grava
// deno-lint-ignore no-explicit-any
async function receberPdf(sb: any, caixas: Caixa[], corpo: any) {
  const nome = String(corpo.nome || "").slice(0, 200);
  const modificado = isNaN(Date.parse(corpo.modificado)) ? null : String(corpo.modificado);
  const b64 = String(corpo.pdf || "");
  // deno-lint-ignore no-explicit-any
  let leitura: any;
  if (!b64 || b64.length > MAX_PDF * 1.4) leitura = { cupom: null, erros: ["Arquivo vazio ou grande demais para um cupom."] };
  else {
    try { leitura = await lerPdf(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); }
    catch (e) { leitura = { cupom: null, erros: ["Não consegui ler o PDF: " + ((e as Error).message || "arquivo estragado") + "."] }; }
  }
  const datas = leitura.cupom && leitura.cupom.data ? [leitura.cupom.data] : [];
  const confs = await fechamentos(sb, datas);
  const s = await aplicar(sb, caixas, confs, { id: corpo.arquivo_id, nome, modificado }, leitura);
  // deno-lint-ignore no-explicit-any
  await anotar(sb, (r: any) => { r[s] = (r[s] || 0) + 1; r.faltam = Math.max(0, (r.faltam || 1) - 1); r.lidos = (r.lidos || 0) + 1; });
  return { ok: true, situacao: s };
}

// Botão "Buscar no Drive agora": deixa o pedido para o script e tenta de novo os que esperavam
// deno-lint-ignore no-explicit-any
async function pedir(sb: any, caixas: Caixa[]) {
  const quando = new Date().toISOString();
  await gravarConfig(sb, "drive_pedido", quando);
  const resumo = await tentarDeNovo(sb, caixas);
  return { ok: true, pedido: quando, ...resumo };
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
    const caixas = await lerCaixas(sb, origem === "botao" ? corpo.caixas : null, origem === "noite" ? corpo.caixas : null);
    const acao = String(corpo.acao || "buscar");
    if (origem === "noite") {
      if (acao === "verificar") return resposta(await verificar(sb, caixas, corpo.arquivos));
      if (acao === "pdf" && ID_OK.test(String(corpo.arquivo_id || ""))) return resposta(await receberPdf(sb, caixas, corpo));
      return resposta({ erro: "Pedido inválido." }, 400);
    }
    if (acao === "gravar" || acao === "ignorar") {
      if (!ID_OK.test(String(corpo.arquivo_id || ""))) return resposta({ erro: "Pedido inválido." }, 400);
      return resposta(await decidir(sb, caixas, acao, corpo.arquivo_id));
    }
    return resposta(await pedir(sb, caixas));
  } catch (e) {
    if (e instanceof ErroAviso) return resposta({ erro: e.message }, 200);
    console.error(e);
    return resposta({ erro: "Erro na busca do Drive: " + ((e as Error).message || String(e)) }, 500);
  }
});
