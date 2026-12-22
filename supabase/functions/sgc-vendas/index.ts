// Sistema Veneza — recebe os relatórios de vendas do SGC (sistema antigo da loja) que estão no Google Drive.
//
// Quem manda os PDFs: o Apps Script da loja (supabase/apps-script/sgc.gs, rodado à mão uma vez), com a mesma senha
// dos cupons (segredos_internos "cupons_drive_cron") no cabeçalho x-cron:
//   acao "verificar": lista de PDFs da pasta "Vendas-Mes-a-Mes"; responde quais ainda não foram lidos (ou mudaram);
//     com "refazer": true pede todos de novo;
//   acao "pdf": um PDF em base64; lê com sgc.js e grava cada mês inteiro em vendas_sgc (substitui o mês).
// O PDF não é guardado. Resumo de cada arquivo em sgc_arquivos.
//
// Publicar: copiar sistema/js/sgc.js para esta pasta (o teste confere) e fazer o deploy com verify_jwt = false.
import "./sgc.js";
import { createClient } from "npm:@supabase/supabase-js@2.109.0";
import { getDocumentProxy } from "npm:unpdf@0.12.1";

// deno-lint-ignore no-explicit-any
const S = (globalThis as any).Sgc;
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAX_PDF = 2 * 1024 * 1024;
const ID_OK = /^[A-Za-z0-9_-]{10,100}$/;

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

// deno-lint-ignore no-explicit-any
async function senhaOk(req: Request, sb: any) {
  const cron = req.headers.get("x-cron");
  if (!cron) return false;
  const { data } = await sb.from("segredos_internos").select("valor").eq("nome", "cupons_drive_cron").maybeSingle();
  return !!(data && data.valor && data.valor === cron);
}

type Arquivo = { id: string; nome: string; modificado: string; tamanho?: number };

// deno-lint-ignore no-explicit-any
async function verificar(sb: any, arquivos: Arquivo[], refazer: boolean) {
  const lista = (Array.isArray(arquivos) ? arquivos : []).filter((a) => a && ID_OK.test(String(a.id)) &&
    (!a.tamanho || a.tamanho <= MAX_PDF)).slice(0, 300);
  const { data } = await sb.from("sgc_arquivos").select("arquivo_id, modificado, situacao");
  const lidos: Record<string, { modificado: string; situacao: string }> = {};
  (data || []).forEach((r: { arquivo_id: string; modificado: string; situacao: string }) => { lidos[r.arquivo_id] = r; });
  const pedir = lista.filter((a) => {
    if (refazer) return true;
    const l = lidos[a.id];
    return !l || l.situacao === "erro" || !l.modificado || new Date(l.modificado).getTime() !== new Date(a.modificado).getTime();
  }).map((a) => a.id);
  return { pedir, ja_lidos: lista.length - pedir.length };
}

async function textoDoPdf(dados: Uint8Array) {
  const doc = await getDocumentProxy(dados);
  const paginas: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    paginas.push(S.textoDeItensPdf(tc.items));
  }
  return paginas.join("\n");
}

// deno-lint-ignore no-explicit-any
async function receberPdf(sb: any, corpo: any) {
  const id = String(corpo.arquivo_id), nome = String(corpo.nome || "").slice(0, 200);
  const modificado = corpo.modificado ? new Date(corpo.modificado).toISOString() : null;
  // deno-lint-ignore no-explicit-any
  const registro = async (r: any) => {
    await sb.from("sgc_arquivos").upsert({ arquivo_id: id, nome, modificado, lido_em: new Date().toISOString(), meses: null,
      produtos: null, vendido_centavos: null, detalhe: null, ...r }, { onConflict: "arquivo_id" });
    return { arquivo: nome, ...r };
  };
  let texto = "";
  try {
    const bytes = Uint8Array.from(atob(String(corpo.pdf || "")), (c) => c.charCodeAt(0));
    if (!bytes.length || bytes.length > MAX_PDF) return await registro({ situacao: "erro", detalhe: "PDF vazio ou grande demais" });
    texto = await textoDoPdf(bytes);
  } catch (e) {
    return await registro({ situacao: "erro", detalhe: "Não abriu o PDF: " + String((e as Error).message || e).slice(0, 200) });
  }
  const r = S.lerRelatorio(texto);
  if (!r.ehSgc) return await registro({ situacao: "nao_e_sgc", detalhe: "Não é o relatório de itens vendidos do SGC" });
  const avisos: string[] = [];
  r.ignorados.forEach((g: { periodo: string; motivo: string }) => avisos.push(g.periodo + ": " + g.motivo));
  if (r.naoLidas.length) avisos.push("Linhas não lidas: " + r.naoLidas.join(" / "));
  if (!r.meses.length) return await registro({ situacao: "sem_meses", detalhe: (avisos.join(" · ") || "Nenhum mês inteiro").slice(0, 900) });
  let produtos = 0, vendido = 0;
  for (const m of r.meses) {
    const { data, error } = await sb.rpc("sgc_gravar_mes", { p_mes: m.mes, p_arquivo: nome, p_itens: m.itens });
    if (error) return await registro({ situacao: "erro", detalhe: ("Ao gravar " + m.mes + ": " + error.message).slice(0, 900) });
    produtos += Number(data) || 0;
    vendido += m.vendido;
  }
  return await registro({ situacao: "gravado", meses: r.meses.map((m: { mes: string }) => m.mes.slice(0, 7)).join(", "),
    produtos, vendido_centavos: vendido, detalhe: avisos.join(" · ").slice(0, 900) || null });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return resposta({ erro: "Use POST." }, 405);
  const sb = createClient(URL_SB, SERVICO, { auth: { persistSession: false } });
  try {
    if (!(await senhaOk(req, sb))) return resposta({ erro: "Sem permissão." }, 401);
    // deno-lint-ignore no-explicit-any
    let corpo: any = {};
    try { corpo = await req.json(); } catch { corpo = {}; }
    if (corpo.acao === "verificar") return resposta(await verificar(sb, corpo.arquivos, corpo.refazer === true));
    if (corpo.acao === "pdf" && ID_OK.test(String(corpo.arquivo_id || ""))) return resposta(await receberPdf(sb, corpo));
    return resposta({ erro: "Pedido inválido." }, 400);
  } catch (e) {
    console.error(e);
    return resposta({ erro: "Erro: " + ((e as Error).message || String(e)) }, 500);
  }
});
